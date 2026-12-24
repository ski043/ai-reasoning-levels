// What somebody else did, in a few words: "2 clips removed, 1 title added".
import type { AnyItem, Project } from '@shared/types';
import { NAMES, plural } from '../app/words';
import { alike } from './merge/values';

type Word = 'clip' | 'overlay' | 'title' | 'caption' | 'sound';
interface Seen { word: Word; /** null: it was not there. */ before: AnyItem | null; after: AnyItem | null }
/** What others touched, from its first state to its last one, so that several versions in a row can be told as one. */
export interface Changes { items: Map<string, Seen>; project: Map<string, string> }
export const noChanges = (): Changes => ({ items: new Map(), project: new Map() });

const WORDS: Word[] = ['clip', 'overlay', 'title', 'caption', 'sound'];
const MOST = 3;

function itemsOf(p: Project): Map<string, { word: Word; item: AnyItem }> {
  const out = new Map<string, { word: Word; item: AnyItem }>(), put = (word: Word, list: readonly AnyItem[] = []) => { for (const item of list) out.set(item.id, { word, item }); };
  put('clip', p.clips); put('overlay', p.overlays); put('sound', p.audio);
  put('title', p.titles.filter((t) => !t.caption)); put('caption', p.titles.filter((t) => t.caption));
  return out;
}
/** Everything but where the item is: all later clips have another time when one is removed. */
const content = (x: AnyItem) => ({ ...x, start: 0, track: 0, ...('end' in x ? { end: Math.round((x.end - x.start) * 1e4) } : {}) });
const place = (x: AnyItem) => [Math.round(x.start * 1e4), 'track' in x ? x.track : 0];

/** Adds what is different in `after`. */
export function addChanges(c: Changes, before: Project, after: Project): Changes {
  const old = itemsOf(before), now = itemsOf(after);
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const was = old.get(id), is = now.get(id);
    if (was?.item === is?.item || alike(was?.item, is?.item)) continue;
    c.items.set(id, { word: (is ?? was)!.word, before: c.items.has(id) ? c.items.get(id)!.before : was?.item ?? null, after: is?.item ?? null });
  }
  const tell = (key: string, a: unknown, b: unknown, text: string) => { if (!alike(a, b)) c.project.set(key, text); };
  const rest = ({ id: _i, version: _v, name: _n, width: _w, height: _h, fps: _f, clips: _c, overlays: _o, titles: _t, audio: _a, markers: _m, tracks: _k, ...more }: Project) => more;
  tell('name', before.name, after.name, `the project is now called “${after.name || 'Untitled'}”`);
  tell('size', [before.width, before.height], [after.width, after.height], 'another size');
  tell('fps', before.fps, after.fps, 'another frame rate');
  tell('markers', before.markers ?? [], after.markers ?? [], 'markers changed');
  tell('tracks', before.tracks ?? {}, after.tracks ?? {}, 'track settings changed');
  tell('rest', rest(before), rest(after), 'project settings changed');
  return c;
}

/** null when there is nothing to tell. */
export function describeChanges(c: Changes): string | null {
  const seen = [...c.items.values()], count = (what: string, is: (x: Seen) => boolean) => WORDS.flatMap((word) => {
    const n = seen.filter((x) => x.word === word && is(x)).length;
    return n ? [`${word === 'overlay' ? plural(n, NAMES.upper, NAMES.uppers) : plural(n, word)} ${what}`] : [];
  });
  const parts = [
    ...count('removed', (x) => !!x.before && !x.after), ...count('added', (x) => !x.before && !!x.after),
    ...count('changed', (x) => !!x.before && !!x.after && !alike(content(x.before), content(x.after))), ...c.project.values(),
  ];
  if (parts.length) return parts.length > MOST ? `${parts.slice(0, MOST).join(', ')} and more` : parts.join(', ');
  // Items also move because others were removed or trimmed. That goes without saying, unless nothing else happened.
  const moved = seen.filter((x) => x.before && x.after && !alike(place(x.before), place(x.after))).length;
  return moved ? `${moved === 1 ? '1 item' : `${moved} items`} moved` : null;
}
