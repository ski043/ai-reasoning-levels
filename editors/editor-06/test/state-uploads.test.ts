// Importing files with a fake XMLHttpRequest whose requests are finished by hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelAllUploads, cancelUpload, filesFromPaste, importFiles, isUploading, retryInterrupted, retryUpload, uploadProgress } from '../src/client/state/uploads';
import { importTo } from '../src/client/edit/actions';
import { setProps } from '../src/client/edit/ops';
import { begin, end, getProject, loadProject, mediaList, putMedia, resetEditor, select, undo, update, useEditor } from '../src/client/state/store';
import { emptyProject, mediaItem } from './state-fake';

class FakeRequest {
  static open: FakeRequest[] = [];
  upload: { onprogress?: (e: object) => void; onload?: () => void } = {};
  onload?: () => void; onerror?: () => void; onabort?: () => void; onloadend?: () => void;
  status = 0; responseText = ''; name = ''; path = '';
  open(_method: string, url: string) { this.path = url; this.name = new URL(url, 'http://x').searchParams.get('name')!; }
  setRequestHeader() {}
  send() { FakeRequest.open.push(this); }
  private leave() { FakeRequest.open = FakeRequest.open.filter((r) => r !== this); this.onloadend?.(); }
  abort() { this.onabort?.(); this.leave(); }
  fail() { this.onerror?.(); this.leave(); }
  answer(status: number, body: object) { this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); this.leave(); }
  static get(name: string) { return FakeRequest.open.find((r) => r.name === name)!; }
  static finish(name: string) { FakeRequest.get(name).answer(201, mediaItem(name)); return tick(); }
}
const tick = () => new Promise((r) => setTimeout(r));
const files = (...names: string[]) => names.map((n) => new File(['12345'], n));
const names = () => FakeRequest.open.map((r) => r.name);
const list = () => useEditor.getState().uploads.map((u) => `${u.name} ${u.status}`);

beforeEach(() => { resetEditor(); FakeRequest.open = []; vi.stubGlobal('XMLHttpRequest', FakeRequest); });
afterEach(() => { cancelAllUploads(); vi.unstubAllGlobals(); });

describe('importing', () => {
  it('runs three at a time and keeps the order, however they finish', async () => {
    const ready: string[] = [], done = importFiles(files('a', 'b', 'c', 'd', 'e'), { onReady: (m, i) => ready.push(`${m.id}${i}`) });
    await tick();
    expect(names()).toEqual(['a', 'b', 'c']);
    await FakeRequest.finish('c');
    expect([names(), ready, mediaList().map((m) => m.id)]).toEqual([['a', 'b', 'd'], [], ['c']]);
    await FakeRequest.finish('a');
    expect([ready, mediaList().map((m) => m.id)]).toEqual([['a0'], ['a', 'c']]);
    await FakeRequest.finish('e'); await FakeRequest.finish('b'); await FakeRequest.finish('d');
    expect((await done).map((m) => m.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([ready, mediaList().map((m) => m.id), list()]).toEqual([['a0', 'b1', 'c2', 'd3', 'e4'], ['a', 'b', 'c', 'd', 'e'], []]);
    expect(isUploading()).toBe(false);
  });

  it('keeps what events already told about a file', async () => {
    const done = importFiles(files('a'));
    await tick();
    putMedia(mediaItem('a', { loudness: -20 }));
    await FakeRequest.finish('a');
    await done;
    expect(mediaList().map((m) => m.loudness)).toEqual([-20]);
  });

  it('shows progress', async () => {
    void importFiles(files('a', 'b'));
    await tick();
    FakeRequest.get('a').upload.onprogress!({ loaded: 5, total: 5, lengthComputable: true });
    expect([list(), uploadProgress()]).toEqual([['a processing', 'b uploading'], { files: 2, left: 2, part: 0.5 }]);
  });

  it('shows each error and goes on; a retry is handed over at once', async () => {
    const ready: string[] = [];
    const done = importFiles([...files('a', 'b'), new File([], 'empty')], { onReady: (m) => ready.push(m.id) });
    await tick();
    FakeRequest.get('a').answer(400, { error: 'a cannot be used.' });
    await FakeRequest.finish('b');
    expect((await done).map((m) => m.id)).toEqual(['b']);
    expect(useEditor.getState().uploads.map((u) => [u.name, u.error])).toEqual([['a', 'a cannot be used.'], ['empty', 'This file is empty.']]);
    retryUpload(useEditor.getState().uploads[0].id);
    await tick();
    await FakeRequest.finish('a');
    expect([ready, mediaList().map((m) => m.id), list()]).toEqual([['b', 'a'], ['a', 'b'], ['empty failed']]);
  });

  it('names the project it was imported in, and offers a retry only where that can help', async () => {
    useEditor.setState({ project: { ...emptyProject(), id: 'p 1' } });
    void importFiles(files('a', 'b', 'c'));
    useEditor.setState({ project: null });
    await tick();
    expect(FakeRequest.get('a').path).toBe('/api/media?name=a&project=p%201');
    FakeRequest.get('a').answer(400, { error: 'a cannot be used.' });
    FakeRequest.get('b').answer(507, { error: 'The disk is full.' });
    FakeRequest.get('c').fail();
    await tick();
    expect(useEditor.getState().uploads.map((u) => u.canRetry)).toEqual([false, true, true]);
  });

  it('cancels running and waiting files without holding up the others', async () => {
    const done = importFiles(files('a', 'b', 'c', 'd', 'e'));
    await tick();
    const id = (n: string) => useEditor.getState().uploads.find((u) => u.name === n)!.id;
    cancelUpload(id('a')); cancelUpload(id('e'));
    await tick();
    expect([names(), list().length]).toEqual([['b', 'c', 'd'], 3]);
    for (const n of ['b', 'c', 'd']) await FakeRequest.finish(n);
    expect((await done).map((m) => m.id)).toEqual(['b', 'c', 'd']);
  });

  it('goes on by itself with uploads that were interrupted', async () => {
    void importFiles(files('a'));
    await tick();
    FakeRequest.get('a').fail();
    await tick();
    expect(list()).toEqual(['a failed']);
    retryInterrupted();
    await tick();
    expect([names(), list()]).toEqual([['a'], ['a uploading']]);
  });

  it('gives pasted pictures a name of their own', () => {
    const data = { files: [new File(['1'], 'image.png', { type: 'image/png' }), new File(['1'], 'me.jpg')] } as unknown as DataTransfer;
    expect(filesFromPaste(data, new Date(2026, 0, 2, 13, 4, 5)).map((f) => f.name)).toEqual(['Pasted image 2026-01-02 13.04.05.png', 'me.jpg']);
  });
});

describe('files that go onto the timeline when they are ready', () => {
  const clips = () => getProject()!.clips.map((c) => c.mediaId), chosen = () => useEditor.getState().selection.ids.map((id) => getProject()!.clips.find((c) => c.id === id)?.mediaId);
  const steps = () => useEditor.getState().history.map((h) => h.label);
  beforeEach(() => { loadProject(emptyProject()); });

  it('are selected one after the other while nobody does anything', async () => {
    const done = importTo(files('a', 'b'), {});
    await tick();
    await FakeRequest.finish('a');
    expect([clips(), chosen()]).toEqual([['a'], ['a']]);
    await FakeRequest.finish('b');
    await done;
    expect([clips(), chosen(), steps()]).toEqual([['a', 'b'], ['b'], ['Opened', 'Add files']]);
  });

  it('leave what the person selected since then, and do not break off a drag', async () => {
    const done = importTo(files('a', 'b', 'c'), {});
    await tick();
    await FakeRequest.finish('a');
    const [first] = getProject()!.clips;
    select([first.id]);
    begin('Change volume');
    update((p) => setProps(p, [first.id], { volume: 0.5 }));
    await FakeRequest.finish('b'); await FakeRequest.finish('c');
    expect([clips(), useEditor.getState().gesture?.label]).toEqual([['a'], 'Change volume']);
    update((p) => setProps(p, [first.id], { volume: 0.3 }));
    end();
    await done;
    expect([clips(), chosen(), getProject()!.clips[0].volume]).toEqual([['a', 'b', 'c'], ['a'], 0.3]);
    expect(steps()).toEqual(['Opened', 'Add files', 'Change volume', 'Add files']);
    undo();
    expect([clips(), getProject()!.clips[0].volume]).toEqual([['a'], 0.3]);
  });

  it('do not go into a project that was opened in the meantime', async () => {
    const done = importTo(files('a'), {});
    await tick();
    loadProject({ ...emptyProject(), id: 'other' });
    await FakeRequest.finish('a');
    await done;
    expect([clips(), steps()]).toEqual([[], ['Opened']]);
  });
});
