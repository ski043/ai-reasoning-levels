// "Line up by sound": listens to the selected items and puts them where they fit.
import type { AudioItem, Clip, Project } from '@shared/types';
import { messageOf } from '../../state/api';
import { quiet } from '../../state/elsewhere';
import { commit, getMedia, getProject, getSelectedItems, moment, notify, type CommitOptions } from '../../state/store';
import { findItem, isTrackLocked, itemsOn, type Placed } from '../ops';
import type { Match } from './match';
import { lineUp, lineUpAndLink, partnersOf, type Pair } from './op';
import type { Answer, Heard, Question } from './worker';

const KEY = 'line-up';
const say = (text: string, action?: { label: string; run: () => void }) => notify({ kind: 'info', key: KEY, text, ...(action ? { action } : {}) });
const mediaIdOf = (x: Placed) => (x.item as Clip).mediaId;
const nameOf = (id: string) => getMedia(id)?.name ?? 'a file';
const listOf = (names: string[]) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const stays = (names: string[]) => `${listOf(names)} ${names.length === 1 ? 'stays where it was' : 'stay where they were'}`;
const hasSound = (x: Placed) => x.kind !== 'title' && !!getMedia(mediaIdOf(x))?.hasAudio;

/** Who stays and who moves: the main track stays; without it a picture, otherwise the first one. */
function roles(items: Placed[]): { stay: Placed[]; move: Placed[] } {
  const clips = items.filter((x) => x.kind === 'clip'), rest = items.filter((x) => x.kind !== 'clip');
  const first = clips[0] ?? rest.find((x) => x.kind === 'overlay') ?? rest[0], stay = clips.length && rest.length ? clips : items.filter((x) => first && mediaIdOf(x) === mediaIdOf(first));
  const files = new Set(stay.map(mediaIdOf));
  return { stay, move: items.filter((x) => !stay.includes(x) && !files.has(mediaIdOf(x))) };
}
/** Only what plays forwards at normal speed can be compared. */
const isPlain = (x: Placed) => { const it = x.item as Clip; return (it.speed ?? 1) === 1 && !it.speedCurve && !it.reverse; };
/**
 * With one clip or recording on top, the main video is meant too: all of its clips, because the one below may show another
 * part of the recording. The closest come first. Music has none.
 */
function mainVideoFor(items: Placed[]): Placed[] {
  const p = getProject(), [x] = items;
  if (!p || !x || !items.every((o) => o.kind !== 'clip' && mediaIdOf(o) === mediaIdOf(x)) || (x.kind === 'audio' && ((x.item as AudioItem).pinned || (x.item as AudioItem).duck))) return [];
  const apart = (c: Placed) => Math.max(c.start - x.end, x.start - c.end, 0), all = itemsOn(p, 'main').filter((c) => hasSound(c) && mediaIdOf(c) !== mediaIdOf(x)).sort((a, b) => apart(a) - apart(b));
  const usable = all.filter((c) => isPlain(c) && getMedia(mediaIdOf(c))?.derived.audio !== 'failed');
  return usable.length ? usable : all;
}
/** `whole`: compared with the main video and not only with what is selected. */
function selected(): { stay: Placed[]; move: Placed[]; whole: boolean } {
  const items = getSelectedItems().filter(hasSound), video = mainVideoFor(items);
  return { ...roles([...video, ...items]), whole: video.length > 0 };
}
export const canLineUp = (): boolean => { const { stay, move } = selected(); return stay.length > 0 && move.length > 0; };

/** Why these cannot be compared, or null. */
function problemOf(all: Placed[], move: Placed[]): string | null {
  const p = getProject()!, waiting = all.find((x) => getMedia(mediaIdOf(x))?.derived.audio !== 'ready');
  if (waiting) return `The sound of ${nameOf(mediaIdOf(waiting))} is still being prepared. Try again in a moment.`;
  if (!all.every(isPlain)) return 'Only items that play forwards at normal speed can be lined up. Change the speed afterwards.';
  return move.some((x) => isTrackLocked(p, x.track)) ? 'An item on a locked track cannot be moved.' : null;
}

/** The part of a file that these items play. */
function heard(items: Placed[], mediaId: string): Heard {
  const own = items.filter((x) => mediaIdOf(x) === mediaId).map((x) => x.item as Clip);
  return { id: mediaId, used: [Math.min(...own.map((x) => x.in)), Math.max(...own.map((x) => x.out))] };
}
const ask = (worker: Worker, question: Question) => new Promise<Match | null>((resolve, reject) => {
  worker.onmessage = (e: MessageEvent<Answer>) => ('error' in e.data ? reject(new Error(e.data.error)) : resolve(e.data.match));
  worker.onerror = () => reject(new Error('The sound could not be compared.'));
  worker.postMessage(question);
});

/** Compares every file that moves with those that stay; `all`: with each of them, not only until its items have a place. */
async function compare(p: Project, stay: Placed[], move: Placed[], all: boolean): Promise<{ pairs: Pair[]; strangers: string[] }> {
  const files = (items: Placed[]) => [...new Set(items.map(mediaIdOf))], pairs: Pair[] = [], strangers: string[] = [];
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'line-up' });
  try {
    for (const file of files(move)) {
      const before = pairs.length;
      for (const to of files(stay)) {
        if (!all && move.every((x) => mediaIdOf(x) !== file || partnersOf(p, pairs, x.id).length)) break;
        const match = await ask(worker, { a: heard(stay, to), b: heard(move, file) });
        if (match) for (const x of move) for (const s of stay) if (mediaIdOf(x) === file && mediaIdOf(s) === to) pairs.push({ id: x.id, to: s.id, match });
      }
      if (pairs.length === before) strangers.push(nameOf(file));
    }
  } finally { worker.terminate(); }
  return { pairs, strangers };
}

export const LINE_UP_AND_LINK = 'Line up by sound and mute the camera';
let busy = false;
export const isLiningUp = (): boolean => busy;

/** `link`: also mutes the camera, cuts the separate sound to its clips and links both. */
export async function lineUpSelection(link: boolean): Promise<void> {
  const { stay, move, whole } = selected(), project = getProject(), late = moment();
  if (busy || !stay.length || !move.length || !project) return;
  const problem = problemOf([...stay, ...move], move);
  if (problem) { say(problem); return; }
  busy = true;
  say(`Listening to ${listOf([...new Set([...stay, ...move].map((x) => nameOf(mediaIdOf(x))))].slice(0, 4))}`);
  try {
    const { pairs, strangers } = await compare(project, stay, move, link);
    await quiet();
    if (getProject()?.id !== project.id) return;
    if (!pairs.length) {
      const nothing = whole ? `Nothing in the main video has sound in common with ${listOf(strangers)}` : `${listOf([...new Set(stay.map((x) => nameOf(mediaIdOf(x))))].slice(0, 2))} and ${listOf(strangers)} have no sound in common`;
      say(`${nothing}, so nothing was moved. Both have to be recorded at the same time and place.`);
      return;
    }
    let placed: string[] = [];
    const run = (linked: boolean, o: CommitOptions = {}) => commit(linked ? LINE_UP_AND_LINK : 'Line up by sound', (p, ctx) => {
      const edit = (linked ? lineUpAndLink : lineUp)(p, ctx, pairs);
      placed = move.map((x) => x.id).filter((id) => edit.select.includes(id));
      return placed.length ? edit : p;
    }, o);
    const isDone = run(link, { late }), n = placed.length;
    const lost = [...new Set(move.filter((x) => pairs.some((o) => o.id === x.id) && !placed.includes(x.id) && findItem(getProject()!, x.id)).map((x) => nameOf(mediaIdOf(x))))];
    const missed = [
      ...(lost.length ? [`This moment is not in ${whole ? 'the video' : 'the other selected items'}, so ${stays(lost)}.`] : []),
      ...(strangers.length ? [`No common sound was found in ${listOf(strangers)}, so ${strangers.length === 1 ? 'it stays where it was' : 'they stay where they were'}.`] : []),
    ].join(' ');
    if (!n) {
      const skipped = whole && !itemsOn(getProject()!, 'main').every(isPlain) ? ' Clips that are faster, slower or reversed were not compared.' : '';
      say(missed ? missed + skipped : 'Nothing was moved.');
      return;
    }
    const offer = !link && pairs.some((x) => placed.includes(x.id) && findItem(getProject()!, x.to)?.kind !== 'audio') ? { label: 'Mute the camera and link', run: () => { run(true); } } : undefined;
    if (isDone || missed) say(`${isDone ? (n === 1 ? 'Lined up' : `${n} items lined up`) : 'Everything else was in line already'}.${missed && ` ${missed}`}`, offer);
    else say('Everything is in line already.', offer);
  } catch (e) { notify({ kind: 'error', key: KEY, text: messageOf(e) }); } finally { busy = false; }
}
