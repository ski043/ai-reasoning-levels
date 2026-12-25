// The unsaved work of each tab, kept until the server has it: one tab never takes or removes
// another's, and what a closed or crashed tab leaves behind is found again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { channelPresence, createJournal } from '../../web/src/state/journal.ts';
import type { Journal, Presence, Store } from '../../web/src/state/journal.ts';

/** one browser: its storage, and which names its open tabs hold */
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
  /** a tab; `session` is its sessionStorage, which a reload keeps and a duplicate copies */
  const tab = (session: { id: string | null } = { id: null }) => {
    const mine = new Set<string>();
    const presence: Presence = {
      async hold(name) {
        if (locks.has(name)) return null;
        locks.add(name);
        mine.add(name);
        return () => void (locks.delete(name), mine.delete(name));
      },
    };
    const journal = createJournal(() => store, presence, { get: () => session.id, set: (id) => void (session.id = id) });
    const close = () => mine.forEach((name) => locks.delete(name));
    return { journal, session, close };
  };
  return { items, tab };
}

const work = (data: string, base = 1): Journal => ({ base, data, sent: [] });

test('a tab never removes or overwrites what another tab has not saved', async () => {
  const b = browser();
  const a = b.tab(), other = b.tab();
  await a.journal.recover('p', 'server');
  await other.journal.recover('p', 'server');
  other.journal.write('p', work('split in B'));
  a.journal.write('p', work('marker in A'));
  a.journal.write('p', null); // A was saved
  // B reloads: its page is gone, its session id stays
  other.close();
  const back = b.tab(other.session);
  assert.equal((await back.journal.recover('p', 'server, newer'))?.data, 'split in B');
});

test('a tab that is still open keeps its work to itself; a closed one leaves it to the next', async () => {
  const b = browser();
  const a = b.tab();
  await a.journal.recover('p', 'server');
  a.journal.write('p', work('in A'));
  const second = b.tab();
  assert.equal(await second.journal.recover('p', 'server'), null);
  a.close();
  const third = b.tab();
  assert.equal((await third.journal.recover('p', 'server'))?.data, 'in A');
  assert.equal(b.items.size, 1, 'it moved, it was not copied');
  // and it now belongs to the third one
  assert.equal(await b.tab().journal.recover('p', 'server'), null);
});

test('a duplicated tab gets an id of its own', async () => {
  const b = browser();
  const first = b.tab();
  await first.journal.recover('p', 'server');
  first.journal.write('p', work('first'));
  const copy = b.tab({ id: first.session.id });
  assert.equal(await copy.journal.recover('p', 'server'), null);
  assert.notEqual(copy.session.id, first.session.id);
  copy.journal.write('p', work('copy'));
  assert.equal(b.items.size, 2);
});

test('of several left behind the newest comes first; what the server already has is dropped', async () => {
  const b = browser();
  b.items.set('rs:journal:p:old', JSON.stringify({ ...work('older'), at: 1 }));
  b.items.set('rs:journal:p:new', JSON.stringify({ ...work('newer'), at: 2 }));
  b.items.set('rs:journal:p:done', JSON.stringify({ ...work('server'), at: 3 }));
  b.items.set('rs:journal:p:junk', '{');
  b.items.set('rs:journal:pp:x', JSON.stringify(work('another project')));
  const tab = b.tab();
  assert.equal((await tab.journal.recover('p', 'server'))?.data, 'newer');
  assert.deepEqual([...b.items.keys()].sort(), ['rs:journal:p:old', `rs:journal:p:${tab.session.id}`, 'rs:journal:pp:x'].sort());
});

test('work kept by an earlier version of the editor is found, and leaving a project frees it', async () => {
  const b = browser();
  b.items.set('rs:journal:p', JSON.stringify(work('from before')));
  const a = b.tab();
  assert.equal((await a.journal.recover('p', 'server'))?.data, 'from before');
  await a.journal.claim('q');
  a.journal.keepOnly('q');
  await new Promise((r) => setTimeout(r));
  assert.equal((await b.tab().journal.recover('p', 'server'))?.data, 'from before');
});

test('without locks the tabs ask each other who holds what', async () => {
  const first = new BroadcastChannel('rs:test'), second = new BroadcastChannel('rs:test');
  try {
    const a = channelPresence(first), b = channelPresence(second);
    const release = await a.hold('x', 0);
    assert.ok(release);
    assert.equal(await b.hold('x', 0), null);
    release();
    assert.ok(await b.hold('x', 0));
  } finally {
    first.close();
    second.close();
  }
});
