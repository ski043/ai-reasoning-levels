// Autosave against a fake server: nothing may get lost, whenever the page goes away and whatever the server does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Clip, Project } from '../src/shared/types';
import { emptyProject, FakeEvents, FakeServer, FakeStorage, killAllTabs, killTab, mediaItem, openTab, type Tab } from './state-fake';

let server: FakeServer, storage: FakeStorage;
const name = (n: string) => (p: ReturnType<typeof emptyProject>) => ({ ...p, name: n });
const passed = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const onServer = (id = 'p1') => server.projects.get(id)!;
const drafts = () => [...storage.data.keys()].filter((k) => k.startsWith('rushes.draft') || k.startsWith('rushes.sent'));
const open = async (session?: FakeStorage): Promise<Tab> => { const t = await openTab(server, storage, session); await t.openProject('p1'); return t; };
const save = (t: Tab) => t.state().save;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  server = new FakeServer();
  storage = new FakeStorage();
  server.projects.set('p1', emptyProject());
  server.media.set('A', mediaItem('A'));
  FakeEvents.all = [];
});
afterEach(async () => { await killAllTabs(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('saving', () => {
  it('does not save a project that was only opened', async () => {
    // A title without a track gets one in memory.
    server.projects.set('p1', emptyProject({ titles: [{ id: 't', text: 'x', start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }] }));
    const t = await open();
    expect(t.getProject()!.titles[0].track).toBe(1);
    await passed(10_000);
    expect([server.puts(), save(t).state, drafts()]).toEqual([0, 'saved', []]);
  });

  it('writes the draft at once and sends it half a second later', async () => {
    const t = await open();
    t.commit('Rename', name('a'));
    expect(storage.data.get(drafts()[0])).toContain('"name":"a"');
    expect(save(t).state).toBe('unsaved');
    await passed(450);
    expect(server.puts()).toBe(0);
    await passed(60);
    expect([onServer().name, onServer().version, save(t).state, drafts()]).toEqual(['a', 2, 'saved', []]);
  });

  it('sends at least every three seconds while changes keep coming', async () => {
    const t = await open();
    for (let i = 0; i < 40; i++) { t.commit('Rename', name(`n${i}`)); await passed(200); }
    expect(server.puts()).toBeGreaterThanOrEqual(2);
    expect(server.puts()).toBeLessThanOrEqual(3);
    await passed(600);
    expect(onServer().name).toBe('n39');
  });

  it('has one request on its way at a time and sends what came meanwhile afterwards', async () => {
    const t = await open();
    let now = 0, most = 0;
    server.after = async (m) => { if (m === 'PUT') { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 2000)); now--; } };
    t.commit('Rename', name('a'));
    await passed(600);
    t.commit('Rename', name('b'));
    await passed(800);
    t.commit('Rename', name('c'));
    expect(save(t).state).toBe('saving');
    await passed(6000);
    expect([most, onServer().name, onServer().version, save(t).state, drafts()]).toEqual([1, 'c', 3, 'saved', []]);
  });

  it('needs no request when a change is undone in time', async () => {
    const t = await open();
    t.commit('Rename', name('a'));
    t.undo();
    expect([save(t).state, drafts()]).toEqual(['saved', []]);
    await passed(5000);
    expect(server.puts()).toBe(0);
  });

  it('saves an undo that comes while the change is on its way', async () => {
    const t = await open();
    server.after = (m) => { if (m === 'PUT') return new Promise((r) => setTimeout(r, 1000)); };
    t.commit('Rename', name('a'));
    await passed(600);
    t.undo();
    await passed(5000);
    expect([onServer().name, onServer().version, save(t).state]).toEqual(['Test', 3, 'saved']);
  });

  it('does not save the middle of a drag', async () => {
    const t = await open();
    t.begin('Drag');
    for (let i = 0; i < 20; i++) { t.update(name(`x${i}`)); await passed(300); }
    expect([server.puts(), drafts()]).toEqual([0, []]);
    t.end();
    await passed(600);
    expect(onServer().name).toBe('x19');
  });
});

describe('reloading at any moment', () => {
  it('brings back a change made just before', async () => {
    const t = await open();
    t.commit('Rename', name('a'));
    const again = await open(t.session);
    expect(again.getProject()!.name).toBe('a');
    await passed(600);
    expect([onServer().name, save(again).state, drafts()]).toEqual(['a', 'saved', []]);
    again.undo();
    expect(again.getProject()!.name).toBe('Test');
  });

  it('notices that the server got the change although the answer was lost', async () => {
    const t = await open();
    server.after = (m) => { if (m === 'PUT') return new Promise(() => {}); };
    t.commit('Rename', name('a'));
    await passed(600);
    expect(onServer().version).toBe(2);
    server.after = () => {};
    const again = await open(t.session);
    expect([again.getProject()!.name, save(again).state, drafts()]).toEqual(['a', 'saved', []]);
    await passed(5000);
    expect(onServer().version).toBe(2);
  });

  it('keeps changes made while the lost save was on its way', async () => {
    const t = await open();
    server.after = (m) => { if (m === 'PUT') return new Promise(() => {}); };
    t.commit('Rename', name('a'));
    await passed(600);
    t.commit('Rename', name('b'));
    server.after = () => {};
    const again = await open(t.session);
    expect([again.getProject()!.name, save(again).state]).toEqual(['b', 'unsaved']);
    await passed(600);
    expect([onServer().name, onServer().version, save(again).state, drafts()]).toEqual(['b', 3, 'saved', []]);
  });

  it('finds the work of a closed tab from a new one, but leaves that of an open tab alone', async () => {
    const t = await open();
    t.commit('Rename', name('a'));
    expect((await open()).getProject()!.name).toBe('Test');
    // What the browser does when a tab is closed.
    t.releaseProject();
    const other = await open();
    expect(other.getProject()!.name).toBe('a');
    await passed(600);
    expect([onServer().name, drafts()]).toEqual(['a', []]);
  });

  it('shows the work even when the server does not answer', async () => {
    const t = await open();
    t.commit('Rename', name('a'));
    server.before = () => { throw new TypeError('failed'); };
    const again = await open(t.session);
    expect([again.getProject()!.name, save(again).state, again.state().status]).toEqual(['a', 'offline', 'ready']);
    server.before = () => {};
    await passed(5000);
    expect([onServer().name, save(again).state, drafts()]).toEqual(['a', 'saved', []]);
  });

  it('asks when the project was changed elsewhere in between, also after another reload', async () => {
    const t = await open();
    t.commit('Rename', name('mine'));
    server.projects.set('p1', emptyProject({ version: 4, name: 'theirs' }));
    let again = await open(t.session);
    await passed(10);
    expect([again.getProject()!.name, save(again).state, save(again).conflict]).toEqual(['mine', 'conflict', 'changed']);
    await passed(5000);
    again = await open(t.session);
    await passed(10);
    expect(save(again).state).toBe('conflict');
    expect(onServer().name).toBe('theirs');
    await again.keepMine();
    expect([onServer().name, onServer().version, save(again).state, drafts()]).toEqual(['mine', 5, 'saved', []]);
  });
});

describe('when the server is away', () => {
  it('keeps trying with growing pauses and saves in the end', async () => {
    const t = await open();
    let tries = 0;
    server.before = (m) => { if (m === 'PUT') { tries++; throw new TypeError('failed'); } };
    t.commit('Rename', name('a'));
    await passed(600);
    expect([tries, save(t).state]).toEqual([1, 'offline']);
    await passed(60_000);
    expect(tries).toBeGreaterThan(4);
    expect(tries).toBeLessThan(10);
    t.commit('Rename', name('b'));
    expect(save(t).state).toBe('offline');
    server.before = () => {};
    t.reconnected();
    await passed(10);
    expect([onServer().name, save(t).state]).toEqual(['b', 'saved']);
  });

  it('recovers silently when a request arrived but its answer did not', async () => {
    const t = await open();
    let lose = true;
    server.after = (m) => { if (m === 'PUT' && lose) { lose = false; throw new TypeError('failed'); } };
    t.commit('Rename', name('a'));
    await passed(600);
    expect([onServer().version, save(t).state]).toEqual([2, 'offline']);
    t.commit('Rename', name('b'));
    await passed(5000);
    expect([onServer().name, onServer().version, save(t).state, drafts()]).toEqual(['b', 3, 'saved', []]);
  });

  it('tells flushSave that it did not work', async () => {
    const t = await open();
    server.before = (m) => { if (m === 'PUT') throw new TypeError('failed'); };
    t.commit('Rename', name('a'));
    await expect(t.flushSave()).rejects.toMatchObject({ status: 0 });
    server.before = () => {};
    await t.flushSave();
    expect(onServer().name).toBe('a');
  });

  it('says what the server says when its disk is full, and saves as soon as there is room', async () => {
    const t = await open(), fetch = server.fetch;
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => (init?.method === 'PUT' ? new Response(JSON.stringify({ error: 'The disk is full.' }), { status: 507 }) : fetch(path, init)));
    t.commit('Rename', name('a'));
    await passed(600);
    expect(save(t)).toMatchObject({ state: 'offline', message: 'The disk is full.' });
    await expect(t.flushSave()).rejects.toMatchObject({ status: 507, message: 'The disk is full.' });
    vi.stubGlobal('fetch', fetch);
    await passed(20_000);
    expect([onServer().name, save(t).state]).toEqual(['a', 'saved']);
  });
});

describe('when the server refuses a project', () => {
  it('keeps the work, says why, does not repeat itself and goes on with the next change', async () => {
    const t = await open();
    server.refuse = (p) => (p.name === 'bad' ? 'The name is bad.' : null);
    t.commit('Rename', name('bad'));
    await passed(60_000);
    expect([server.puts(), save(t).state, save(t).message]).toEqual([1, 'unsaved', 'The name is bad.']);
    expect(drafts().length).toBeGreaterThan(0);
    await expect(t.flushSave()).rejects.toMatchObject({ message: 'The name is bad.' });
    t.commit('Rename', name('good'));
    await passed(600);
    expect([onServer().name, save(t).state, save(t).message, drafts()]).toEqual(['good', 'saved', null, []]);
  });
});

describe('with a server that fails at random', () => {
  it.each(Array.from({ length: 60 }, (_, seed) => seed))('loses nothing and never sees a conflict that is none (%i)', async (seed) => {
    let x = seed * 7919 + 1;
    const random = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    let faulty = true;
    const trouble = async () => {
      if (random() < 0.5) await new Promise((r) => setTimeout(r, random() * 3000));
      if (faulty && random() < 0.35) throw new TypeError('failed');
    };
    server.before = trouble;
    server.after = trouble;
    const opening = async (session?: FakeStorage) => { const t = await openTab(server, storage, session); for (;;) { void t.openProject('p1'); await passed(15_000); if (t.state().status === 'ready') return t; } };
    let t = await opening(), wanted = 'Test', step = 0;
    for (let i = 0; i < 60; i++) {
      const r = random();
      if (r < 0.55) { wanted = `s${++step}`; t.commit('Rename', name(wanted)); }
      else if (r < 0.65 && t.canUndo()) { t.undo(); wanted = t.getProject()!.name; }
      else if (r < 0.72) { t.reconnected(); }
      else if (r < 0.82) {
        // The page goes away: its timers and requests stop, what it stored stays.
        await killTab(t);
        t = await opening(t.session);
        expect(t.getProject()!.name).toBe(wanted);
      }
      await passed(random() * 2500);
      expect(save(t).state).not.toBe('conflict');
    }
    faulty = false;
    await passed(60_000);
    expect([onServer().name, t.getProject()!.name, save(t).state, drafts()]).toEqual([wanted, wanted, 'saved', []]);
  });
});

describe('two tabs that both work, with a server that fails at random', () => {
  let conflicts = 0;
  it.each(Array.from({ length: 40 }, (_, seed) => seed))('replaces nothing that was not saved, unless asked (%i)', async (seed) => {
    let x = seed * 6101 + 3;
    const random = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    let faulty = true, step = 0;
    server.before = async () => { if (random() < 0.4) await new Promise((r) => setTimeout(r, random() * 2000)); if (faulty && random() < 0.15) throw new TypeError('failed'); };
    server.after = async (m) => {
      if (m === 'PUT') for (const e of FakeEvents.all) e.send('project', { id: 'p1', version: onServer().version });
      if (faulty && random() < 0.15) throw new TypeError('failed');
    };
    const everSaved = (n: string) => n === 'Test' || [...server.versions.values()].some((p) => p.name === n);
    const start = async (session?: FakeStorage) => { const t = await openTab(server, storage, session); for (;;) { void t.openProject('p1'); await passed(12_000); if (t.state().status === 'ready') return t; } };
    const tabs = [{ t: await start(), wanted: 'Test' }, { t: await start(), wanted: 'Test' }];
    const check = () => { for (const tab of tabs) { const now = tab.t.getProject()!.name; if (now !== tab.wanted) { expect(everSaved(tab.wanted), `${tab.wanted} was replaced by ${now}`).toBe(true); tab.wanted = now; } } };
    const settle = async (tab: (typeof tabs)[number]) => {
      if (save(tab.t).state !== 'conflict') return;
      conflicts++;
      const mine = random() < 0.5;
      const done = (mine ? tab.t.keepMine() : tab.t.takeTheirs()).then(() => true, () => false);
      await passed(12_000);
      if (await done && !mine) tab.wanted = tab.t.getProject()!.name;
    };
    for (let i = 0; i < 50; i++) {
      const tab = tabs[random() < 0.5 ? 0 : 1], r = random();
      check();
      if (r < 0.5) { tab.wanted = `s${++step}`; tab.t.commit('Rename', name(tab.wanted)); }
      else if (r < 0.6) { await killTab(tab.t); tab.t = await start(tab.t.session); }
      else if (r < 0.8) await settle(tab);
      await passed(random() * 3000);
      check();
    }
    faulty = false;
    for (let i = 0; i < 6; i++) { await passed(20_000); for (const tab of tabs) { tab.t.reconnected(); await settle(tab); check(); } }
    await passed(20_000);
    expect(tabs.map(({ t }) => [t.getProject()!.name, save(t).state])).toEqual([[onServer().name, 'saved'], [onServer().name, 'saved']]);
    expect(drafts()).toEqual([]);
  });
  it('really met conflicts on the way', () => { expect(conflicts).toBeGreaterThan(40); });
});

describe('in a browser that blocks everything a site could store', () => {
  const blocked = () => {
    const forbid = () => { throw new DOMException('Access is denied.', 'SecurityError'); };
    let asked = 0;
    vi.stubGlobal('localStorage', new Proxy({}, { get: forbid })); vi.stubGlobal('sessionStorage', new Proxy({}, { get: forbid }));
    vi.stubGlobal('navigator', { locks: { request: async () => { if (++asked > 20) throw new Error('asks for ever'); return forbid(); }, query: async () => forbid() } });
    return () => asked;
  };
  it('opens, saves and says that nothing is kept here', async () => {
    let asked = () => 0;
    const t = await openTab(server, storage, new FakeStorage(), () => { asked = blocked(); });
    await t.openProject('p1');
    expect(t.state().status).toBe('ready');
    t.commit('Rename', name('a'));
    await passed(20);
    expect([t.isDraftAtRisk(), t.state().notices.map((n) => n.key)]).toEqual([true, ['no-storage']]);
    await passed(5000);
    expect([onServer().name, save(t).state, t.isDraftAtRisk()]).toEqual(['a', 'saved', false]);
    expect(asked()).toBeLessThan(5);
  });
});

describe('several tabs', () => {
  /** Another tab saved this. */
  const elsewhere = (n: string) => { const v = onServer().version + 1; server.projects.set('p1', { ...onServer(), name: n, version: v }); FakeEvents.all.at(-1)!.send('project', { id: 'p1', version: v }); };

  it('updates an unchanged tab at once, says so once, and leaves the undo steps alone', async () => {
    const t = await open();
    t.commit('Add marker', (p) => ({ ...p, markers: [{ id: 'k', t: 1, name: '' }] }));
    await passed(600);
    elsewhere('x');
    await passed(10);
    elsewhere('y');
    await passed(10);
    expect([t.getProject()!.name, save(t).state, t.state().history.map((h) => h.label)]).toEqual(['y', 'saved', ['Opened', 'Add marker']]);
    expect(t.state().notices.map((n) => n.text)).toEqual(['Changed in another window: the project is now called “y”.']);
    await passed(5000);
    expect(server.puts()).toBe(1);
    t.undo();
    await passed(600);
    expect([onServer().name, onServer().markers, onServer().version]).toEqual(['y', [], 5]);
    t.redo();
    expect(t.getProject()).toMatchObject({ name: 'y', markers: [{ id: 'k', t: 1 }] });
  });

  it('comes to rest when a change is made and undone while the other version is loading', async () => {
    const t = await open();
    server.before = () => new Promise((r) => setTimeout(r, 1000));
    t.reconnected();
    await passed(100);
    t.commit('Rename', name('a'));
    t.undo();
    await passed(5000);
    expect([save(t).state, drafts(), server.puts()]).toEqual(['saved', [], 0]);
  });

  it('does not touch a running drag', async () => {
    const t = await open();
    t.begin('Drag');
    elsewhere('x');
    await passed(100);
    t.update(name('Test'));
    t.cancel();
    await passed(100);
    expect(t.getProject()!.name).toBe('x');
  });

  it('is not upset by the draft of a closed tab whose last save went through, after others built on it', async () => {
    const t = await open();
    server.after = (m) => { if (m === 'PUT') return new Promise(() => {}); };
    t.commit('Rename', name('a'));
    await passed(600);
    t.releaseProject();
    server.after = () => {};
    elsewhere('b');
    const other = await open();
    expect([other.getProject()!.name, save(other).state, drafts()]).toEqual(['b', 'saved', []]);
  });
  it('follows another tab that built on a save whose answer was lost', async () => {
    const t = await open();
    server.after = (m) => { if (m === 'PUT') { server.after = () => {}; server.projects.set('p1', { ...onServer(), name: 'b', version: 3 }); throw new TypeError('failed'); } };
    t.commit('Rename', name('a'));
    await passed(3000);
    expect([t.getProject()!.name, save(t).state, drafts()]).toEqual(['b', 'saved', []]);
  });

  const conflict = async () => {
    const t = await open();
    server.before = async (m) => { if (m === 'PUT') { server.before = () => {}; server.projects.set('p1', { ...onServer(), name: 'theirs', version: 2 }); } };
    t.commit('Rename', name('mine'));
    await passed(600);
    expect([save(t).state, t.getProject()!.name, onServer().name]).toEqual(['conflict', 'mine', 'theirs']);
    return t;
  };
  it('asks when both changed something, and sends nothing until that is decided', async () => {
    const t = await conflict();
    t.commit('Rename', name('mine 2'));
    await passed(20_000);
    expect([save(t).state, server.puts()]).toEqual(['conflict', 1]);
    await expect(t.flushSave()).rejects.toMatchObject({ status: 409 });
    await t.keepMine();
    expect([onServer().name, onServer().version, save(t).state, drafts()]).toEqual(['mine 2', 3, 'saved', []]);
  });
  it('takes the other version, and undo brings the own one back', async () => {
    const t = await conflict();
    await t.takeTheirs();
    expect([t.getProject()!.name, save(t).state, drafts()]).toEqual(['theirs', 'saved', []]);
    t.undo();
    await passed(600);
    expect([onServer().name, onServer().version]).toEqual(['mine', 3]);
  });
  it('saves a copy and goes on with it', async () => {
    const t = await conflict();
    const copy = await t.saveCopy();
    expect([copy.id, copy.name, t.getProject()!.id, save(t).state, drafts(), onServer().name]).toEqual(['n1', 'mine (my version)', 'n1', 'saved', [], 'theirs']);
    t.commit('Rename', name('more'));
    await passed(600);
    expect([onServer('n1').name, onServer().name]).toEqual(['more', 'theirs']);
    t.undo(); t.undo();
    await passed(600);
    expect(onServer('n1').version).toBe(3);
  });
  it('takes the other version by itself when the own changes are undone', async () => {
    const t = await conflict();
    t.undo();
    await passed(50);
    expect([t.getProject()!.name, save(t).state]).toEqual(['theirs', 'saved']);
  });
  it('keeps the work when the project was deleted elsewhere', async () => {
    const t = await open();
    server.projects.delete('p1');
    FakeEvents.all.at(-1)!.send('project-removed', { id: 'p1' });
    expect([save(t).state, save(t).conflict]).toEqual(['conflict', 'deleted']);
    t.commit('Rename', name('a'));
    const copy = await t.keepMine();
    expect([copy.name, onServer(copy.id).name, save(t).state, drafts()]).toEqual(['a', 'a', 'saved', []]);
  });
});

describe('two people at work on different things', () => {
  const row = () => emptyProject({ clips: [0, 5, 10].map((start, i) => ({ id: `c${i}`, mediaId: 'A', start, in: 0, out: 5, volume: 1, fadeIn: 0, fadeOut: 0 })) });
  const look = (id: string, o: Partial<Clip>) => (p: Project): Project => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...o } : c)) });
  const without = (id: string) => (p: Project): Project => { let start = 0; return { ...p, clips: p.clips.filter((c) => c.id !== id).map((c) => { const at = start; start += c.out - c.in; return { ...c, start: at }; }) }; };
  const announce = () => { server.after = (m) => { if (m === 'PUT') for (const e of FakeEvents.all) e.send('project', { id: 'p1', version: onServer().version }); }; };
  const pair = async () => { server.projects.set('p1', row()); server.versions.set('p1/1', row()); announce(); return [await open(new FakeStorage()), await open(new FakeStorage())] as const; };
  const seen = (t: Tab) => t.getProject()!.clips.map((c) => `${c.id}@${c.start}${c.opacity ? ` opacity ${c.opacity}` : ''}${c.volume === 1 ? '' : ` volume ${c.volume}`}`).join(', ');

  it('get both without being asked, and each undoes only the own steps', async () => {
    const [a, b] = await pair();
    a.commit('Opacity', look('c1', { opacity: 0.5 }));
    a.commit('Volume', look('c2', { volume: 0.2 }));
    b.commit('Delete', without('c0'));
    await passed(3000);
    const both = 'c1@0 opacity 0.5, c2@5 volume 0.2';
    expect([seen(a), seen(b), save(a).state, save(b).state, drafts()]).toEqual([both, both, 'saved', 'saved', []]);
    expect([a, b].map((t) => t.state().notices.map((n) => n.text))).toEqual([['Changed in another window: 1 clip removed.'], ['Changed in another window: 2 clips changed.']]);
    a.undo();
    expect(seen(a)).toBe('c1@0 opacity 0.5, c2@5');
    a.undo();
    expect([seen(a), a.canUndo()]).toEqual(['c1@0, c2@5', false]);
    a.jumpTo(2);
    expect(seen(a)).toBe(both);
    b.undo();
    expect(seen(b)).toBe('c0@0, c1@5 opacity 0.5, c2@10 volume 0.2');
    await passed(3000);
    expect([seen(a), seen(b), onServer().clips.length]).toEqual([seen(b), 'c0@0, c1@5 opacity 0.5, c2@10 volume 0.2', 3]);
  });
  it('wait for the end of a drag', async () => {
    const [a, b] = await pair();
    a.commit('Opacity', look('c1', { opacity: 0.5 }));
    await passed(300);
    b.commit('Delete', without('c0'));
    b.begin('Volume');
    b.update(look('c2', { volume: 0.3 }));
    await passed(5000);
    expect([seen(b), save(b).state]).toEqual(['c1@0, c2@5 volume 0.3', 'saving']);
    b.end();
    await passed(3000);
    expect([seen(a), seen(b)]).toEqual(Array(2).fill('c1@0 opacity 0.5, c2@5 volume 0.3'));
  });
  it('get both after a reload as well', async () => {
    const [a, b] = await pair();
    a.commit('Volume', look('c2', { volume: 0.2 }));
    await killTab(a);
    b.commit('Delete', without('c0'));
    await passed(1000);
    const t = await open(a.session);
    await passed(1000);
    expect([seen(t), save(t).state, drafts()]).toEqual(['c1@0, c2@5 volume 0.2', 'saved', []]);
    t.undo();
    expect(seen(t)).toBe('c1@0, c2@5');
  });
  it('are asked about what stands against each other, and can still have the rest of both', async () => {
    const [a, b] = await pair();
    a.commit('Volume', look('c1', { volume: 0.2, opacity: 0.5 }));
    await passed(200);
    b.commit('Volume', (p) => without('c0')(look('c1', { volume: 0.8 })(p)));
    await passed(3000);
    expect([save(b).state, save(b).contradictions, seen(b)]).toEqual(['conflict', ['Volume of “A.mp4”'], 'c1@0 volume 0.8, c2@5']);
    await b.keepBoth();
    await passed(1000);
    expect([seen(a), seen(b), save(b)]).toMatchObject(['c1@0 opacity 0.5 volume 0.8, c2@5', 'c1@0 opacity 0.5 volume 0.8, c2@5', { state: 'saved', conflict: null, contradictions: undefined }]);
  });
  it('undo never takes back what the other one did later', async () => {
    const [a, b] = await pair(), volume = (v: number) => look('c1', { volume: v }), at = (t: Tab) => t.getProject()!.clips.find((c) => c.id === 'c1')?.volume;
    a.commit('Volume', volume(0.7));
    a.commit('Opacity', look('c2', { opacity: 0.5 }));
    await passed(1000);
    b.commit('Volume', volume(0.4));
    await passed(1000);
    expect([at(a), at(b)]).toEqual([0.4, 0.4]);
    a.undo(); a.undo();
    expect([seen(a), a.canUndo()]).toEqual(['c0@0, c1@5 volume 0.4, c2@10', false]);
    a.jumpTo(2);
    expect(at(a)).toBe(0.4);
    a.jumpTo(0);
    await passed(1000);
    expect([at(a), at(b)]).toEqual([0.4, 0.4]);
    b.undo();
    expect(at(b)).toBe(0.7);
  });
  it('redo does again what was done here', async () => {
    const [a, b] = await pair();
    a.commit('Volume', look('c1', { volume: 0.7 }));
    a.undo();
    b.commit('Volume', look('c1', { volume: 0.4 }));
    await passed(1000);
    expect(seen(a)).toBe('c0@0, c1@5 volume 0.4, c2@10');
    a.redo();
    expect(seen(a)).toBe('c0@0, c1@5 volume 0.7, c2@10');
    a.undo();
    expect(seen(a)).toBe('c0@0, c1@5 volume 0.4, c2@10');
  });
  it('undoing what was decided against the other one leads to what they had, for every step made meanwhile', async () => {
    const [a, b] = await pair(), volume = (v: number) => look('c1', { volume: v });
    server.before = async (m) => { if (m === 'PUT' && away) throw new TypeError('failed'); };
    let away = true;
    b.commit('Opacity', look('c0', { opacity: 0.1 }));
    b.commit('Volume', volume(0.4));
    b.commit('Opacity', look('c2', { opacity: 0.2 }));
    b.commit('Volume', volume(0.5));
    b.commit('Opacity', look('c2', { opacity: 0.3 }));
    await passed(1000);
    expect(save(b).state).toBe('offline');
    server.projects.set('p1', { ...volume(0.7)(row()), version: 2 });
    server.versions.set('p1/2', onServer());
    away = false;
    await passed(20_000);
    expect(save(b)).toMatchObject({ state: 'conflict', contradictions: ['Volume of “A.mp4”'] });
    await b.keepBoth();
    const steps = [seen(b)];
    while (b.canUndo()) { b.undo(); steps.push(seen(b)); }
    expect(steps).toEqual([
      'c0@0 opacity 0.1, c1@5 volume 0.5, c2@10 opacity 0.3', 'c0@0 opacity 0.1, c1@5 volume 0.5, c2@10 opacity 0.2', 'c0@0 opacity 0.1, c1@5 volume 0.4, c2@10 opacity 0.2',
      'c0@0 opacity 0.1, c1@5 volume 0.4, c2@10', 'c0@0 opacity 0.1, c1@5 volume 0.7, c2@10', 'c0@0, c1@5 volume 0.7, c2@10',
    ]);
    b.jumpTo(5);
    expect(seen(b)).toBe(steps[0]);
    await passed(1000);
    expect([seen(a), save(b).state]).toEqual([steps[0], 'saved']);
  });
  it('undoing "add" removes it whatever the other one did to it since', async () => {
    const [a, b] = await pair();
    a.commit('Add clip', (p) => ({ ...p, clips: [...p.clips, { ...p.clips[0], id: 'new', start: 15 }] }));
    await passed(1000);
    b.commit('Volume', look('new', { volume: 0.3 }));
    await passed(1000);
    expect(seen(a)).toBe('c0@0, c1@5, c2@10, new@15 volume 0.3');
    a.undo();
    await passed(1000);
    expect([seen(a), seen(b)]).toEqual(Array(2).fill('c0@0, c1@5, c2@10'));
    b.commit('Delete', without('c1'));
    await passed(1000);
    a.redo();
    expect(seen(a)).toBe('c0@0, c2@5, new@10 volume 0.3');
  });

  it.each(Array.from({ length: 20 }, (_, seed) => seed))('lose nothing, whatever the server and the pages do (%i)', async (seed) => {
    let x = seed * 5003 + 7, step = 0, faulty = true;
    const random = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
    server.projects.set('p1', row()); server.versions.set('p1/1', row());
    server.before = async () => { if (random() < 0.4) await new Promise((r) => setTimeout(r, random() * 2000)); if (faulty && random() < 0.15) throw new TypeError('failed'); };
    server.after = async (m) => { if (m === 'PUT') for (const e of FakeEvents.all) e.send('project', { id: 'p1', version: onServer().version }); if (faulty && random() < 0.15) throw new TypeError('failed'); };
    const start = async (session?: FakeStorage) => { const t = await openTab(server, storage, session); for (;;) { void t.openProject('p1'); await passed(12_000); if (t.state().status === 'ready') return t; } };
    const tabs = [await start(), await start()], wanted: Record<string, number>[] = [{}, {}];
    for (let n = 0; n < 40; n++) {
      const i = random() < 0.5 ? 0 : 1, t = tabs[i], r = random(), id = r < 0.3 ? `c${i}` : `m${i}${++step}`;
      if (r < 0.3) { wanted[i][id] = ++step; t.commit('Opacity', look(id, { opacity: step / 1000 })); }
      else if (r < 0.75) { wanted[i][id] = step; t.commit('Add marker', (p) => ({ ...p, markers: [...p.markers ?? [], { id, t: step / 30, name: '' }] })); }
      else if (r < 0.82 && t.canUndo() && Object.keys(wanted[i]).length) {
        const label = t.state().history[t.state().historyIndex].label, marks = t.getProject()!.markers ?? [], last = Object.keys(wanted[i]).filter((k) => k[0] === 'm').at(-1);
        if (label === 'Add marker' && last) { t.undo(); delete wanted[i][last]; expect(t.getProject()!.markers?.length ?? 0).toBe(marks.length - 1); }
      } else if (r < 0.88) { await killTab(t); tabs[i] = await start(t.session); }
      await passed(random() * 3000);
      for (const tab of tabs) expect(save(tab).state, save(tab).contradictions?.join()).not.toBe('conflict');
    }
    faulty = false;
    for (let i = 0; i < 4; i++) { await passed(20_000); tabs.forEach((t) => t.reconnected()); }
    await passed(20_000);
    const p = onServer(), all = { ...wanted[0], ...wanted[1] };
    expect(Object.fromEntries([...(p.markers ?? []).map((m) => [m.id, Math.round(m.t * 30)]), ...p.clips.filter((c) => c.opacity).map((c) => [c.id, Math.round(c.opacity! * 1000)])])).toEqual(all);
    for (const t of tabs) expect([t.getProject()!.clips, t.getProject()!.markers, save(t).state]).toEqual([p.clips, p.markers, 'saved']);
  });
});

describe('deleting files', () => {
  const withClip = () => server.projects.set('p1', emptyProject({ clips: [{ id: 'c', mediaId: 'A', start: 0, in: 0, out: 5, volume: 1, fadeIn: 0, fadeOut: 0 }] }));

  it('removes the file from the timeline and the server, and undo brings both back', async () => {
    withClip();
    server.media.set('B', mediaItem('B'));
    const t = await open();
    t.deleteMedia(['A']);
    expect([t.getProject()!.clips.length, t.state().mediaOrder]).toEqual([0, ['B']]);
    await passed(100);
    expect([server.media.has('A'), onServer().clips.length]).toEqual([false, 0]);
    t.undo();
    await passed(1000);
    expect([server.media.has('A'), onServer().clips.length, t.state().mediaOrder, save(t).state]).toEqual([true, 1, ['A', 'B'], 'saved']);
    t.redo();
    await passed(1000);
    expect([server.media.has('A'), onServer().clips.length, t.state().mediaOrder]).toEqual([false, 0, ['B']]);
  });

  it('survives undo and redo faster than the server', async () => {
    withClip();
    const t = await open();
    server.before = () => new Promise((r) => setTimeout(r, 300));
    t.deleteMedia(['A']);
    for (const step of [t.undo, t.redo, t.undo, t.redo, t.undo]) { step(); await passed(170); }
    await passed(10_000);
    expect([server.media.has('A'), onServer().clips.length, t.state().mediaOrder, save(t).state]).toEqual([true, 1, ['A'], 'saved']);
  });

  it('brings the file back when the undone step is replaced by a new one right away', async () => {
    withClip();
    const t = await open();
    t.deleteMedia(['A']);
    await passed(100);
    t.undo();
    t.commit('Rename', name('new'));
    await passed(2000);
    expect([server.media.has('A'), onServer().clips.length, onServer().name]).toEqual([true, 1, 'new']);
  });

  it('takes the step back when another project uses the file', async () => {
    withClip();
    server.projects.set('p2', { ...onServer(), id: 'p2', name: 'Other' });
    const t = await open();
    t.deleteMedia(['A']);
    await passed(2000);
    expect([t.getProject()!.clips.length, t.state().mediaOrder, onServer().clips.length]).toEqual([1, ['A'], 1]);
    expect(t.state().notices.at(-1)).toMatchObject({ kind: 'error', text: 'A.mp4 was not deleted. It is used in "Other".' });
  });

  it('brings back only the file when more was done since', async () => {
    withClip();
    const t = await open();
    t.deleteMedia(['A']);
    const { action } = t.state().notices[0];
    t.commit('Rename', name('later'));
    await passed(1000);
    action!.run();
    await passed(1000);
    expect([server.media.has('A'), t.getProject()!.name, t.getProject()!.clips.length, t.state().mediaOrder]).toEqual([true, 'later', 0, ['A']]);
  });

  it('offers to remove what plays a file that is gone for good, because the project cannot be saved with it', async () => {
    withClip();
    const t = await open();
    t.deleteMedia(['A']);
    await passed(1000);
    server.deleted.clear();
    t.undo();
    await passed(2000);
    const notice = t.state().notices.find((n) => n.key === 'gone')!;
    expect([save(t).state, notice.action!.label]).toEqual(['unsaved', 'Remove it']);
    t.commit('Rename', name('later'));
    notice.action!.run();
    await passed(1000);
    expect([save(t).state, onServer().name, onServer().clips]).toEqual(['saved', 'later', []]);
  });
});
