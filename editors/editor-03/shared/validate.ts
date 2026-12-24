import type { MediaInfo, Project } from './model.ts';
import { durOf } from './model.ts';

// Returns a message people can understand, or null when the project is fine.

const EPS = 0.002, MEDIA_EPS = 0.05;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const obj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const COLOR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function validateProject(p: unknown, media: (id: string) => MediaInfo | undefined): string | null {
  if (!obj(p)) return 'The project must be a JSON object.';
  if (typeof p.name !== 'string') return 'The project needs a name.';
  if (p.name.length > 500) return 'The project name is too long.';
  for (const k of ['width', 'height'] as const) {
    if (!Number.isInteger(p[k]) || p[k] < 16 || p[k] > 8192) return `The project's ${k} must be a whole number from 16 to 8192.`;
    if (p[k] % 2) return `The project's ${k} must be an even number, H.264 video cannot store odd sizes.`;
  }
  if (!num(p.fps) || p.fps < 1 || p.fps > 240) return 'The frame rate must be a number from 1 to 240.';
  for (const k of ['clips', 'audio', 'titles'] as const) if (!Array.isArray(p[k])) return `The project needs a list called "${k}".`;
  for (const k of ['overlays', 'graphics', 'markers', 'bin'] as const) if (p[k] !== undefined && !Array.isArray(p[k])) return `"${k}" must be a list.`;

  let ids = new Set<string>();
  const id = (o: unknown, what: string): string | null => {
    if (!obj(o)) return `${what} must be an object.`;
    if (typeof o.id !== 'string' || !o.id) return `${what} needs an id.`;
    if (ids.has(o.id)) return `The id "${o.id}" is used twice.`;
    ids.add(o.id); return null;
  };
  const optNum = (o: Record<string, any>, what: string, lim: Record<string, [number, number]>): string | null => {
    for (const [k, [lo, hi]] of Object.entries(lim)) if (o[k] !== undefined && (!num(o[k]) || o[k] < lo || o[k] > hi)) return `${what}: "${k}" must be a number from ${lo} to ${hi}.`;
    return null;
  };
  const shape = (o: Record<string, any>, what: string): string | null => {
    for (const k of ['color', 'look', 'fx', 'key', 'crop', 'border', 'transition', 'animIn', 'animOut', 'audioFx', 'kf', 'stroke', 'shadow', 'bg'])
      if (o[k] !== undefined && !obj(o[k]) && !(k === 'color' && typeof o[k] === 'string') && !(k === 'shadow' && num(o[k])) && !(k === 'stroke' && num(o[k]))) return `${what}: "${k}" is not valid.`;
    if (o.kf) for (const [k, ks] of Object.entries(o.kf)) {
      if (!Array.isArray(ks) || ks.some((x: any) => !obj(x) || !num(x.t) || !num(x.v))) return `${what}: the keyframes of "${k}" are not valid.`;
      for (let i = 1; i < ks.length; i++) if ((ks[i] as any).t < (ks[i - 1] as any).t) return `${what}: the keyframes of "${k}" are not in order.`;
    }
    for (const k of ['transition', 'animIn', 'animOut']) if (o[k] && (typeof o[k].type !== 'string' || !num(o[k].duration) || o[k].duration < 0)) return `${what}: "${k}" needs a type and a duration.`;
    if (o.crop) { const c = o.crop; if (![c.l, c.t, c.r, c.b].every((v) => num(v) && v >= 0 && v < 1) || c.l + c.r >= 1 || c.t + c.b >= 1) return `${what}: the crop is not valid.`; }
    if (o.key && (!COLOR.test(o.key.color) || !['tolerance', 'softness', 'spill'].every((k) => num(o.key[k])))) return `${what}: the colour key is not valid.`;
    return null;
  };
  const timed = (c: any, what: string, sound: boolean): string | null => {
    const e = id(c, what); if (e) return e;
    const m = typeof c.mediaId === 'string' ? media(c.mediaId) : undefined;
    if (!m) return `${what} uses media that does not exist (${JSON.stringify(c.mediaId ?? null)}).`;
    if (sound && !m.hasAudio) return `${what} uses "${m.name}", which has no sound.`;
    if (!sound && m.type === 'audio') return `${what} uses "${m.name}", which has no picture.`;
    if (!num(c.start) || c.start < 0) return `${what}: "start" must be 0 or more.`;
    if (!num(c.in) || c.in < 0) return `${what}: "in" must be 0 or more.`;
    if (!num(c.out) || c.out <= c.in) return `${what}: "out" must be greater than "in".`;
    if (m.duration !== null && c.out > m.duration + MEDIA_EPS) return `${what} uses a part outside the file: "${m.name}" is ${m.duration.toFixed(2)} seconds long.`;
    if (!num(c.volume) || c.volume < 0 || c.volume > 2) return `${what}: "volume" must be from 0 to 2.`;
    for (const k of ['fadeIn', 'fadeOut']) if (!num(c[k]) || c[k] < 0) return `${what}: "${k}" must be 0 or more.`;
    if (c.start + (c.out - c.in) > 864000) return `${what} is too far along the timeline.`;
    return optNum(c, what, { speed: [0.05, 100], track: [0, 99], scale: [0, 1000], opacity: [0, 1], x: [-100, 100], y: [-100, 100], rotation: [-1e6, 1e6], duck: [0, 100], radius: [0, 1] }) ?? shape(c, what);
  };
  const noOverlap = (list: any[], where: string): string | null => {
    const s = [...list].sort((a, b) => a.start - b.start);
    for (let i = 1; i < s.length; i++) if (s[i].start < s[i - 1].start + durOf(s[i - 1]) - EPS) return `The clips "${s[i - 1].id}" and "${s[i].id}" overlap${where}.`;
    return null;
  };
  const span = (t: any, what: string): string | null => {
    if (!num(t.start) || t.start < 0) return `${what}: "start" must be 0 or more.`;
    if (!num(t.end) || t.end <= t.start) return `${what}: "end" must be after "start".`;
    return t.end > 864000 ? `${what} is too far along the timeline.` : null;
  };

  let err: string | null = null;
  for (let i = 0; i < p.clips.length; i++) if ((err = timed(p.clips[i], `Clip ${i + 1}`, false))) return err;
  if ((err = noOverlap(p.clips, ''))) return err;
  ids = new Set();
  for (let i = 0; i < p.audio.length; i++) if ((err = timed(p.audio[i], `Audio ${i + 1}`, true))) return err;
  ids = new Set();
  const over: any[] = p.overlays ?? [];
  for (let i = 0; i < over.length; i++) if ((err = timed(over[i], `Overlay ${i + 1}`, false))) return err;
  for (const t of new Set(over.map((c) => c.track ?? 1))) if ((err = noOverlap(over.filter((c) => (c.track ?? 1) === t), ` on video track ${t}`))) return err;
  ids = new Set();
  for (let i = 0; i < p.titles.length; i++) {
    const t = p.titles[i], what = `Title ${i + 1}`;
    if ((err = id(t, what) ?? span(t, what))) return err;
    if (typeof t.text !== 'string') return `${what} needs a text.`;
    if (!num(t.x) || !num(t.y)) return `${what} needs a position ("x" and "y").`;
    if (!num(t.size) || t.size <= 0 || t.size > 10) return `${what}: "size" must be greater than 0.`;
    if (typeof t.color !== 'string' || !COLOR.test(t.color)) return `${what}: "color" must look like #ffffff.`;
    if ((err = optNum(t, what, { opacity: [0, 1], scale: [0, 1000], track: [0, 99], width: [0, 100], leading: [0, 20], spacing: [-1, 20], weight: [1, 1000] }) ?? shape(t, what))) return err;
  }
  ids = new Set();
  const gs: any[] = p.graphics ?? [];
  for (let i = 0; i < gs.length; i++) {
    const g = gs[i], what = `Graphic ${i + 1}`;
    if ((err = id(g, what) ?? span(g, what))) return err;
    if (typeof g.kind !== 'string' || ![g.x, g.y, g.w, g.h].every(num) || typeof g.color !== 'string') return `${what} is not valid.`;
    if ((err = optNum(g, what, { opacity: [0, 1], scale: [0, 1000], track: [0, 99] }) ?? shape(g, what))) return err;
  }
  if (p.captions !== undefined) {
    if (!obj(p.captions) || !Array.isArray(p.captions.items) || !obj(p.captions.style)) return 'The captions are not valid.';
    const items = p.captions.items; ids = new Set();
    for (let i = 0; i < items.length; i++) { const what = `Caption ${i + 1}`; if ((err = id(items[i], what) ?? span(items[i], what))) return err; if (typeof items[i].text !== 'string') return `${what} needs a text.`; }
    if (!num(p.captions.style.size) || !num(p.captions.style.y) || !num(p.captions.style.width)) return 'The caption style is not valid.';
  }
  if (p.background !== undefined && (typeof p.background !== 'string' || !COLOR.test(p.background))) return '"background" must be a colour like #000000.';
  if (p.masterVolume !== undefined && (!num(p.masterVolume) || p.masterVolume < 0 || p.masterVolume > 4)) return '"masterVolume" must be from 0 to 4.';
  if (p.tracks !== undefined && !obj(p.tracks)) return '"tracks" is not valid.';
  return null;
}
export type { Project };
