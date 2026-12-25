// The rules behind "never lose work": what a tab may take over from a closed one, how items of
// deleted files are kept aside, which earlier versions are kept, and where the playhead goes.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createJournal, park, unpark } from '../../web/src/state/journal.ts';
import type { Journal, Presence, Store } from '../../web/src/state/journal.ts';
import { movedTo } from '../../web/src/ui/top/playhead.ts';
import { when } from '../../web/src/ui/top/when.ts';
import { bigChange, createProjectRepo, MAX_VERSIONS, openDatabase, thin } from '../../server/db.ts';
import type { VersionReason } from '../../server/db.ts';
import type { Clip, ProjectData, Title } from '../../shared/types.ts';

/** one browser whose locks, like real ones, are free only a moment after they are let go */
function browser() {
  const items = new Map<string, string>();
  const locks = new Set<string>();
  const store: Store = {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
  const tab = () => {
    let id: string | null = null;
    const mine = new Set<string>();
    const presence: Presence = {
      async hold(name) {
        if (locks.has(name)) return null;
        locks.add(name);
        mine.add(name);
        return () => new Promise<void>((done) => setTimeout(() => (locks.delete(name), mine.delete(name), done()), 5));
      },
    };
    const journal = createJournal(() => store, presence, { get: () => id, set: (next) => void (id = next) });
    return { journal, close: () => mine.forEach((name) => locks.delete(name)) };
  };
  return { items, tab };
}

const work = (data: string, base: number): Journal => ({ base, data, sent: [] });

test('older work of a closed tab is not taken over, and can be asked for right away', async () => {
  const b = browser();
  const closed = b.tab();
  await closed.journal.recover('p', 'version 1');
  closed.journal.write('p', work('typed on top of version 1', 1));
  closed.close();

  const next = b.tab();
  const follows = (j: Journal) => j.base === 4; // the server is at version 4 by now
  assert.equal(await next.journal.recover('p', 'version 4', follows), null, 'it must not replace the saved work');
  const left = await next.journal.leftovers('p', 'version 4');
  assert.deepEqual(left.map((l) => l.journal.data), ['typed on top of version 1']);
  left[0].drop();
  assert.equal(b.items.size, 0);
});

test('work that follows on the saved version is carried on and marked as taken over', async () => {
  const b = browser();
  const closed = b.tab();
  await closed.journal.recover('p', 'saved');
  closed.journal.write('p', work('one step ahead', 7));
  closed.close();
  const kept = await b.tab().journal.recover('p', 'saved', (j) => j.base === 7);
  assert.equal(kept?.data, 'one step ahead');
  assert.equal(kept?.adopted, true);
});

const clip = (id: string, mediaId: string, start: number, inn = 0, out = 3): Clip => ({ id, mediaId, start, in: inn, out, volume: 1, fadeIn: 0, fadeOut: 0 });
const project = (over: Partial<ProjectData> = {}): ProjectData => ({ name: 'p', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...over });

test('items of a deleted file are set aside for saving and come back where they were', () => {
  const before = project({
    clips: [clip('a', 'gone', 0), clip('b', 'here', 3)],
    overlays: [{ ...clip('o', 'gone', 1), track: 1 }],
    audio: [{ id: 's', mediaId: 'gone', start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }],
    watermark: { mediaId: 'gone', x: 0.9, y: 0.1, scale: 0.1, opacity: 1 },
  });
  const saved = park(before, (id) => id === 'gone');
  assert.deepEqual(saved.clips.map((c) => c.id), ['b']);
  assert.deepEqual(saved.overlays, []);
  assert.deepEqual(saved.audio, []);
  assert.equal(saved.watermark, undefined);
  const back = unpark(saved);
  assert.deepEqual(back.clips.map((c) => c.id).sort(), ['a', 'b']);
  assert.deepEqual(back.overlays?.map((c) => c.id), ['o']);
  assert.deepEqual(back.audio.map((c) => c.id), ['s']);
  assert.equal(back.watermark?.mediaId, 'gone');
  assert.equal(park(before, () => false), before, 'nothing moves while every file is there');
});

const HOUR = 3_600_000, DAY = 24 * HOUR;
const entry = (id: number, age: number, reason: VersionReason = 'auto') => ({ id, savedAt: 100 * DAY - age, reason });

test('the history keeps the recent hour in full, then less and less, and never a named version', () => {
  const recent = [1, 2, 3].map((id) => entry(id, id * 60_000));
  const old = [4, 5, 6].map((id) => entry(id, 2 * DAY + id * 1000)); // within the same hour, two days ago
  assert.deepEqual(thin([...recent, ...old], 100 * DAY).sort(), [5, 6]);

  const many = Array.from({ length: MAX_VERSIONS + 50 }, (_, i) => entry(i + 1, i * DAY, i >= MAX_VERSIONS + 40 ? 'named' : 'auto'));
  const dropped = new Set(thin(many, 100 * DAY));
  assert.equal(many.length - dropped.size, MAX_VERSIONS);
  assert.ok(many.filter((e) => e.reason === 'named').every((e) => !dropped.has(e.id)));
});

/** a project saved by one window, with the clock in our hands; lists what the history holds */
function savedWork() {
  const repo = createProjectRepo(openDatabase(':memory:'));
  const of = (n: number, name: string): ProjectData =>
    ({ name, width: 320, height: 180, fps: 30, clips: Array.from({ length: n }, (_, i) => clip(`c${i}`, 'm', i)), audio: [], titles: [] });
  let version = repo.insert('p', of(1, 'p'), 'a').version;
  let saves = 0;
  return {
    after(ms: number, clips: number) {
      mock.timers.tick(ms);
      version = repo.update('p', version, of(clips, `p${saves++}`), 'a')!.version;
    },
    held: () => repo.versions('p').map((v) => v.summary.clips),
  };
}

test('the state before a removal is never thinned away, however much is saved after it', (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 25, 10) });
  t.after(() => mock.timers.reset());
  // after a rest, too, where the state would otherwise pass for a routine entry
  for (const rest of [30_000, 5 * 60_000]) {
    const work = savedWork();
    for (let n = 2; n <= 40; n++) work.after(4000, n);
    work.after(rest, 10);
    for (let i = 0; i < 6; i++) work.after(90_000, 10);
    for (const later of [56 * 60_000, 24 * HOUR, 30 * DAY]) {
      work.after(later, 10);
      assert.ok(work.held().includes(40), `the 40 clips are still there (${work.held()})`);
    }
  }
});

test('a removal made one clip at a time can be taken back a day later', (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 25, 10) });
  t.after(() => mock.timers.reset());
  const work = savedWork();
  for (let n = 2; n <= 60; n++) work.after(4000, n);
  for (let n = 59; n >= 30; n--) work.after(5000, n);
  for (let i = 0; i < 4; i++) work.after(3 * 60_000, 30);
  for (const later of [2 * HOUR, 48 * HOUR]) work.after(later, 30);
  assert.ok(Math.max(...work.held()) >= 54, `most of the 60 clips can be had back (${work.held()})`);
  assert.ok(work.held().length < 20, `and routine entries are still thinned (${work.held()})`);
});

test('more removals than the history holds do not push out the state before them', (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 25, 10) });
  t.after(() => mock.timers.reset());
  // an evening of cutting a long recording down: far more big removals than there are places
  const work = savedWork();
  work.after(4000, 2000);
  for (let n = 1997; n >= 800; n -= 3) work.after(9000, n);
  work.after(90_000, 800);
  assert.ok(work.held().length <= MAX_VERSIONS);
  assert.ok(work.held().includes(2000), `the whole recording can be had back (${Math.max(...work.held())})`);
  // and it stays so through days of further work, with another big removal among it
  for (let i = 0; i < 400; i++) work.after(i % 50 ? 9000 : 26 * HOUR, i % 2 ? 790 : 800);
  work.after(5000, 100);
  for (let i = 0; i < 300; i++) work.after(9000, i % 2 ? 100 : 97);
  assert.ok(work.held().length <= MAX_VERSIONS);
  assert.ok(work.held().includes(2000), `still there (${Math.max(...work.held())})`);
  assert.ok(work.held().some((n) => n >= 790 && n <= 800), 'and what was there before the later removal');
});

test('the state before one big removal stays, although later work grows past it', (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 25, 10) });
  t.after(() => mock.timers.reset());
  const work = savedWork();
  work.after(4000, 500);
  work.after(4000, 250); // half of it goes in one stroke
  for (let n = 252; n <= 900; n += 2) work.after(9000, n);
  for (let i = 0; i < 300; i++) work.after(9000, i % 2 ? 900 : 896);
  work.after(2 * HOUR, 900);
  assert.ok(work.held().length <= MAX_VERSIONS);
  assert.ok(work.held().includes(500), `what was there before it (${work.held()})`);
});

test('a change that takes a lot away is one to keep the state before', () => {
  const clips = Array.from({ length: 8 }, (_, i) => clip(`c${i}`, 'm', i * 3));
  const full = project({ clips });
  assert.equal(bigChange(full, project({ clips: clips.slice(0, 2) })), true);
  assert.equal(bigChange(full, project({ clips: clips.map((c) => ({ ...c, volume: 0.5 })) })), false);
  const title = { id: 't', text: 'x', start: 0, end: 2 } as Title;
  assert.equal(bigChange(full, project({ clips, titles: [title] })), false);
});

test('the playhead goes with the picture it was on', () => {
  const before = project({ clips: [clip('a', 'm', 0, 0, 10)] });
  // 2-4 s of the source cut out
  const after = project({ clips: [clip('a', 'm', 0, 0, 2), clip('b', 'm', 2, 4, 10)] });
  assert.equal(movedTo(before, after, 1), 1);
  assert.equal(movedTo(before, after, 7), 5);
  assert.equal(movedTo(before, after, 3), 2, 'the moment itself is gone: where the cut is');
  assert.equal(movedTo(before, after, 12), null, 'there was no picture there');
});

test('times read as today, yesterday or a date', () => {
  const now = new Date(2026, 11, 25, 15, 0).getTime();
  assert.equal(when(new Date(2026, 11, 25, 9, 5).getTime(), now), '09:05');
  assert.equal(when(new Date(2026, 11, 24, 23, 0).getTime(), now), 'yesterday 23:00');
  assert.match(when(new Date(2026, 11, 2, 8, 30).getTime(), now), /^2 Dec, 08:30$/);
  assert.equal(when(undefined, now), 'an unknown time');
});

test('a deleted project and its history are removed for good only after the waiting time', () => {
  const repo = createProjectRepo(openDatabase(':memory:'));
  const project = (name: string): ProjectData => ({ name, width: 320, height: 180, fps: 30, clips: [], audio: [], titles: [] });
  repo.insert('old', project('old'));
  repo.insert('fresh', project('fresh'));
  repo.insert('kept', project('kept'));
  repo.keepVersion('old', project('earlier'), 'named');
  assert.ok(repo.remove('old'));
  const between = new Date(Date.now() + 5);
  while (Date.now() <= between.getTime()) {
    /* the second one is deleted a moment later */
  }
  assert.ok(repo.remove('fresh'));
  assert.equal(repo.purge(between), 1, 'only what was deleted before the limit');
  assert.deepEqual(repo.deleted().map((p) => p.id), ['fresh']);
  assert.equal(repo.nameOf('old'), null);
  assert.deepEqual(repo.versions('old'), [], 'its history goes with it');
  assert.ok(repo.get('kept'), 'a project that was not deleted is never purged');
  assert.equal(repo.purge(new Date(Date.now() + 60_000)), 1);
  assert.equal(repo.restore('fresh'), null);
  assert.ok(repo.get('kept'));
});
