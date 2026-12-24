// The parts of the application that can be checked without a browser.
import { describe, expect, it } from 'vitest';
import type { ExportJob, MediaItem, Project } from '../src/shared/types';
import { findProblems, loudnessFinding, loweringFinding } from '../src/client/app/export/checks';
import { demandOf, estimateSize, gifChoices, noteProgress, secondsLeft, sizeChoices } from '../src/client/app/export/estimate';
import { estimateLoudness, integrated } from '../src/client/app/export/loudness';
import { chaptersOf, safeName } from '../src/client/app/export/start';
import { match } from '../src/client/app/palette/fuzzy';
import { arrange } from '../src/client/app/projects/overview';
import { addressOf, parseRoute } from '../src/client/app/route';
import { byDay, contentOf, difference, lastOfMinutes } from '../src/client/app/versions/history';
import { exportProgress } from '../src/client/app/title';
import { aspectName, fileSize, timeAgo, timeLeft } from '../src/client/app/words';
import type { ProjectSummary } from '../src/client/state/api';

const media: MediaItem = { id: 'A', name: 'a.mp4', type: 'video', duration: 60, width: 1920, height: 1080, hasAudio: true, fps: 30, previewFps: 30, size: 1, createdAt: '', loudness: -20, peak: -3, codec: 'h264', hdr: false, alpha: false, derived: { audio: 'ready', video: 'ready', progress: 1 } };
const lookup = (id: string) => (id === 'A' ? media : undefined);
const clip = (id: string, start: number, len: number, o = {}) => ({ id, mediaId: 'A', start, in: 0, out: len, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const title = (id: string, start: number, end: number, o = {}) => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track: 1, ...o });
const upper = (id: string, start: number, len: number, o = {}) => ({ id, kind: 'media' as const, mediaId: 'A', track: 1, start, in: 0, out: len, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const project = (o: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'n', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...o });
const job = (o: Partial<ExportJob> = {}): ExportJob => ({ id: 'e', projectId: 'p', status: 'done', progress: 1, error: null, name: 'n', createdAt: '', finishedAt: null, width: 1920, height: 1080, fps: 30, duration: 60, size: null, options: {}, chapters: [], captionCount: 0, projectName: 'n', ...o });

it('addresses lead to a project, the list, or the start', () => {
  for (const [text, route] of [['', { view: 'home' }], ['?project=p1', { view: 'project', id: 'p1' }], ['?projects', { view: 'projects' }], ['?project=', { view: 'home' }]] as const) expect(parseRoute(text)).toEqual(route);
  for (const r of [{ view: 'home' }, { view: 'project', id: 'a&b' }, { view: 'projects' }] as const) expect(parseRoute(addressOf(r).slice(1))).toEqual(r);
});

it('says times, sizes and shapes the way people do', () => {
  const now = new Date(2026, 2, 10, 14, 0);
  const ago = (ms: number) => timeAgo(now.getTime() - ms, now);
  expect([ago(5000), ago(60_000), ago(3_000_000), ago(2 * 3_600_000), ago(20 * 3_600_000), ago(3 * 86_400_000)]).toEqual(['just now', '1 minute ago', '50 minutes ago', '2 hours ago', 'yesterday', '3 days ago']);
  expect([fileSize(400), fileSize(850_000), fileSize(3_400_000), fileSize(48_200_000), fileSize(1_250_000_000)]).toEqual(['1 KB', '850 KB', '3.4 MB', '48 MB', '1.3 GB']);
  expect([4, 33, 61, 3569, 3600, 7049, 7100, 7200, 3 * 3600 + 700].map(timeLeft)).toEqual(['a few seconds left', 'about 40 seconds left', 'about 1 minute left', 'about 59 minutes left', 'about 1 hour left', 'about 1 hour 55 minutes left', 'about 2 hours left', 'about 2 hours left', 'about 3 hours 10 minutes left']);
  expect([aspectName(1920, 1080), aspectName(1080, 1350), aspectName(2560, 1080), aspectName(1998, 1080)]).toEqual(['16:9', '4:5', '21:9', '1.85:1']);
});

describe('search', () => {
  const best = (query: string, labels: string[]) => labels.map((l) => ({ l, s: match(query, l)?.score ?? -1 })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).map((x) => x.l);
  it('prefers beginnings, forgives missing letters, and takes words in any order', () => {
    expect(best('spl', ['Hide or show both side panels', 'Split all tracks', 'Split'])[0]).toBe('Split');
    expect(best('tracks all', ['Split all tracks', 'Split'])).toEqual(['Split all tracks']);
    // "orange" has the letters of "range", but nobody means it.
    expect(match('range', 'Set in point', 'mark range')!.score).toBeGreaterThan(match('range', 'Teal and orange')!.score);
    expect(best('adtit', ['Add a title', 'Add marker'])).toEqual(['Add a title']);
    expect(match('zzz', 'Split')).toBeNull();
    expect(match('chapters', 'Add chapter')?.marks).toHaveLength(7);
    expect(match('glass', 'Glasgow')).toBeNull();
    expect(match('uber', 'Über Rushes')?.marks).toEqual([0, 1, 2, 3]);
  });
  it('finds things by the names other programs use', () => {
    expect(match('razor', 'Split', 'cut razor blade')).not.toBeNull();
    expect(match('split', 'Split', 'cut')!.score).toBeGreaterThan(match('cut', 'Split', 'cut')!.score);
  });
});

it('sorts and filters projects', () => {
  const p = (name: string, updatedAt: string, duration: number): ProjectSummary => ({ id: name, name, version: 1, width: 1, height: 1, fps: 30, duration, createdAt: updatedAt, updatedAt, posterMediaId: null, clipCount: 1, blank: false });
  const list = [p('Episode 10', '2026-01-01', 5), p('Episode 2', '2026-01-03', 9), p('Café tour', '2026-01-02', 1)], names = (l: ProjectSummary[]) => l.map((x) => x.name);
  expect(names(arrange(list, '', 'changed'))).toEqual(['Episode 2', 'Café tour', 'Episode 10']);
  expect(names(arrange(list, '', 'name'))).toEqual(['Café tour', 'Episode 2', 'Episode 10']);
  expect(names(arrange(list, '', 'length'))).toEqual(['Episode 2', 'Episode 10', 'Café tour']);
  expect(names(arrange(list, 'cafe', 'name'))).toEqual(['Café tour']);
});

describe('checks before exporting', () => {
  const found = (p: Project, range?: { start: number; end: number }) => findProblems({ project: p, media: lookup, ctx: null, range }).map((f) => f.id);
  it('sees nothing in a clean video, and nothing in an empty one', () => {
    expect(found(project({ clips: [clip('a', 0, 5), clip('b', 5, 5)] }))).toEqual([]);
    expect(found(project())).toEqual([]);
  });
  it('finds gaps, but not where a title card or an overlay fills them', () => {
    const gap = { clips: [clip('a', 0, 5), clip('b', 7, 5)] };
    expect(findProblems({ project: project(gap), media: lookup, ctx: null })[0]).toMatchObject({ id: 'gaps', at: 5, title: 'A gap at 0:05', fix: { id: 'close-gaps' } });
    expect(found(project({ ...gap, titles: [title('Card', 4, 8)] }))).toEqual([]);
    expect(found(project({ ...gap, titles: [title('Only a caption', 4, 8, { caption: true })] }))).toEqual(['gaps']);
    expect(found(project(gap), { start: 0, end: 4 })).toEqual([]);
  });
  it('finds missing files, solo and hidden tracks, slivers, captions on top of each other, and sound without a picture', () => {
    expect(found(project({ clips: [clip('a', 0, 5, { mediaId: 'gone' })] }))).toEqual(['missing']);
    expect(found(project({ clips: [clip('a', 0, 5), clip('b', 5, 1 / 30), clip('c', 5 + 1 / 30, 5)] }))).toEqual(['flash']);
    expect(found(project({ clips: [clip('a', 0, 9)], titles: [title('one', 0, 3, { caption: true }), title('two', 2, 4, { caption: true, track: 2 })] }))).toEqual(['captions']);
    expect(found(project({ clips: [clip('a', 0, 5)], audio: [{ ...clip('s', 0, 9), track: 1 }] }))).toEqual(['tail']);
    expect(found(project({ clips: [clip('a', 0, 5)], audio: [{ ...clip('s', 0, 5), track: 1 }], tracks: { a1: { solo: true } } }))).toEqual(['solo']);
  });
  it('finds pictures on top that are cut off at the edge or leave strips', () => {
    const files: Record<string, MediaItem> = { A: media, tall: { ...media, id: 'tall', name: 'phone.mov', width: 1080, height: 1920 }, logo: { ...media, id: 'logo', name: 'logo.png', type: 'image', width: 400, height: 400, alpha: true } };
    const on = (overlays: Project['overlays'], o: Partial<Project> = {}, range?: { start: number; end: number }) => findProblems({ project: project({ clips: [clip('a', 0, 10)], overlays, ...o }), media: (id) => files[id], ctx: null, range });
    expect(on([upper('b', 1, 4), upper('inset', 1, 4, { track: 2, scale: 0.3, x: 0.8, y: 0.2 }), upper('logo', 0, 9, { mediaId: 'logo', scale: 0.15, x: 0.95, y: 0.1, track: 3 })])).toEqual([]);
    // A picture of another shape at its full size, and the same after it was made to fill or got a mask.
    expect(on([upper('b', 1, 4, { mediaId: 'tall' })])).toMatchObject([{ id: 'strips', at: 3, ids: ['b'], title: '“phone.mov” does not fill the picture', detail: 'What lies below shows on both sides.', fix: { id: 'fill' } }]);
    expect(on([upper('b', 1, 4), upper('c', 5, 4)], { width: 1080, height: 1920 })).toMatchObject([{ id: 'strips', ids: ['b', 'c'], title: '2 items on top do not fill the picture', detail: 'What lies below shows above and below.' }]);
    expect(on([upper('b', 1, 4, { mediaId: 'tall', fit: 'cover' }), upper('c', 5, 4, { mediaId: 'tall', mask: { type: 'circle' } })])).toEqual([]);
    expect(on([upper('logo', 1, 4, { mediaId: 'logo' })])).toEqual([]);
    // Over the edge all the time, only on the way in, or zoomed in on purpose.
    expect(on([upper('logo', 1, 4, { mediaId: 'logo', scale: 0.15, x: 0.98 })])).toMatchObject([{ id: 'cut-off', tone: 'note', at: 3, title: '“logo.png” sticks out of the picture' }]);
    expect(on([upper('logo', 1, 4, { mediaId: 'logo', scale: 0.15, x: 0.98 })], {}, { start: 6, end: 9 })).toEqual([]);
    expect(on([upper('b', 1, 4, { scale: 0.3, keyframes: { x: [{ t: 0, v: -0.2 }, { t: 1, v: 0.3 }] } })])).toEqual([]);
    expect(on([upper('b', 1, 4, { scale: 1.4, x: 0.6 })])).toEqual([]);
  });
  it('says when lowered music is loud while people speak', () => {
    const p = project({ clips: [clip('a', 0, 9)], audio: [{ ...clip('s', 2, 5), track: 1 }, { ...clip('t', 7, 5), track: 1 }] });
    expect(loweringFinding(p, [], lookup)).toBeNull();
    expect(loweringFinding(p, ['s'], lookup)).toMatchObject({ title: '“a.mp4” is loud while people speak', at: 2, ids: ['s'], fix: { id: 'lower', label: 'Update' } });
    expect(loweringFinding(p, ['s', 't'], lookup, { start: 8, end: 9 })).toMatchObject({ ids: ['t'] });
    expect(loweringFinding(p, ['s'], lookup, { start: 8, end: 9 })).toBeNull();
  });
  it('compares the sound with what YouTube likes', () => {
    expect(loudnessFinding(null, -14)).toBeNull();
    expect(loudnessFinding(-15, -14)).toBeNull();
    expect(loudnessFinding(-24, -14)).toMatchObject({ tone: 'problem', title: 'The sound is quiet' });
    expect(loudnessFinding(-6, -14)).toMatchObject({ tone: 'note', title: 'The sound is very loud' });
  });
});

describe('loudness from waveforms', () => {
  // 60 s of an even tone: peak and rms are the same in every hundredth of a second.
  const peaks = new Map([['A', new Uint8Array(60 * 100 * 2).map((_, i) => (i % 2 ? 40 : 60))]]);
  it('gives what was measured for the file, and follows the volume', () => {
    const p = (o = {}, m = {}) => project({ clips: [clip('a', 0, 30, o)], ...m });
    expect(estimateLoudness(p(), lookup, peaks)).toBeCloseTo(-20, 1);
    expect(estimateLoudness(p({ volume: 0.5 }), lookup, peaks)).toBeCloseTo(-26, 1);
    expect(estimateLoudness(p({}, { master: { volume: 2 } }), lookup, peaks)).toBeCloseTo(-14, 1);
    expect(estimateLoudness(p({ volume: 0 }), lookup, peaks)).toBeNull();
  });
  it('ignores silence between words', () => {
    const talk = Array.from({ length: 200 }, (_, i) => (i % 40 < 20 ? 0.01 : 0)), even = Array.from({ length: 200 }, () => 0.01);
    expect(integrated(even)! - integrated(talk)!).toBeLessThan(1.5);
    expect(integrated([0, 0, 0, 0, 0])).toBeNull();
  });
});

describe('sizes and times of exports', () => {
  it('offers the project size and the usual ones, also for tall videos', () => {
    expect(sizeChoices({ width: 1920, height: 1080 }).map((s) => [s.label, s.width, s.lines])).toEqual([['Like the project', 1920, 1080], ['4K, 2160p', 3840, 2160], ['1440p', 2560, 1440], ['720p', 1280, 720]]);
    expect(sizeChoices({ width: 1080, height: 1920 }).at(-1)).toMatchObject({ label: '720p', width: 720, height: 1280 });
  });
  it('learns from what earlier exports took', () => {
    const shape = { width: 1920, height: 1080, fps: 30, duration: 60 }, rule = estimateSize(shape, 'standard');
    expect(estimateSize(shape, 'high')).toBeGreaterThan(rule);
    expect(estimateSize(shape, 'standard', 1, [job({ size: rule / 4 })])).toBeCloseTo(rule / 4, -3);
    // A sound file says nothing about videos.
    expect(estimateSize(shape, 'standard', 1, [job({ size: 100, options: { format: 'mp3' } })])).toBe(rule);
  });
  it('knows sound files, and sizes for a GIF', () => {
    const shape = { width: 1920, height: 1080, fps: 30, duration: 60 };
    expect(estimateSize(shape, 'standard', 1, [], 'wav')).toBeCloseTo(60 * 192_000, -4);
    expect(estimateSize(shape, 'high', 3, [], 'mp3')).toBeLessThan(estimateSize(shape, 'draft', 0.2, [], 'wav') / 4);
    expect(gifChoices({ width: 1080, height: 1920 }).every((c) => c.width < c.lines)).toBe(true);
  });
  it('looks at how much the footage itself took', () => {
    const p = project({ clips: [clip('a', 0, 10)] }), of = (megabits: number) => demandOf(p, () => ({ ...media, hasAudio: false, size: (megabits * 1e6 * 60) / 8 }));
    expect(of(1)).toBeLessThan(0.35);
    expect(of(20)).toBeGreaterThan(1.2);
    expect(of(400)).toBeLessThan(3.5);
    expect(demandOf(project({ titles: [title('t', 0, 5)] }), lookup)).toBeLessThan(0.2);
  });
  it('knows the time left after the first percent', () => {
    noteProgress({ id: 'x', status: 'running', progress: 0.1 }, 0);
    expect(secondsLeft({ id: 'x', progress: 0.105 }, 5000)).toBeNull();
    expect(secondsLeft({ id: 'x', progress: 0.3 }, 10_000)).toBeCloseTo(35);
    noteProgress({ id: 'x', status: 'done', progress: 1 }, 11_000);
    expect(secondsLeft({ id: 'x', progress: 0.3 }, 12_000)).toBeNull();
  });
  it('adds up progress, for one project or all', () => {
    const list = { a: job({ id: 'a', status: 'running', progress: 0.5, duration: 30 }), b: job({ id: 'b', status: 'queued', progress: 0, duration: 30 }), c: job({ id: 'c', status: 'running', progress: 1, projectId: 'other', duration: 60 }) };
    expect(exportProgress(list, 'p')).toEqual({ count: 2, part: 0.25 });
    expect(exportProgress(list)).toEqual({ count: 3, part: 0.625 });
    expect(exportProgress({ d: job() })).toBeNull();
  });
});

describe('files that go with an export', () => {
  it('writes the chapters the export was made with, for the description', () => {
    const chapters = [{ t: 0, name: 'Start' }, { t: 20, name: 'Middle' }, { t: 40, name: 'End' }];
    expect(chaptersOf(job({ chapters }))).toMatchObject({ text: '0:00 Start\n0:20 Middle\n0:40 End', problems: [] });
    expect(chaptersOf(job()).list).toEqual([]);
  });
  it('makes names that every file system takes', () => {
    expect([safeName('Day 1: "sea/side"?'), safeName('  '), safeName('..hidden')]).toEqual(['Day 1 sea side', 'Untitled', 'hidden']);
  });
});

describe('version history', () => {
  const v = (version: number, savedAt: string) => ({ version, savedAt, name: '', clips: 1, duration: 1 });
  it('groups by day and keeps the last of each minute', () => {
    const now = new Date(2026, 2, 10, 12), at = (d: number, h: number, m: number, s = 0) => new Date(2026, 2, d, h, m, s).toISOString();
    const list = [v(5, at(10, 9, 30, 40)), v(4, at(10, 9, 30, 10)), v(3, at(10, 9, 29)), v(2, at(9, 8, 0)), v(1, at(2, 8, 0))];
    expect(lastOfMinutes(list).map((x) => x.version)).toEqual([5, 3, 2, 1]);
    expect(byDay(list, now).map((d) => [d.name, d.versions.length])).toEqual([['Today', 3], ['Yesterday', 1], [expect.stringMatching(/2/), 1]]);
  });
  it('says what is in a version and what is different', () => {
    const now = project({ clips: [clip('a', 0, 5), clip('b', 5, 5)], titles: [title('x', 0, 2)] }), old = project({ clips: [clip('a', 0, 25)] });
    expect(contentOf(now)).toBe('2 clips, 1 title');
    expect(contentOf(project())).toBe('Empty');
    expect(difference(now, old)).toBe('0:15 longer, 1 clip fewer, 1 title fewer');
    expect(difference(now, { ...now, version: 7, name: 'other' })).toBe('The same as now');
    expect(difference(now, { ...now, background: '#ffffff' })).toBe('The same parts, but changed in place or look');
  });
});
