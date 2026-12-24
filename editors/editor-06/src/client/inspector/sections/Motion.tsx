// How items come in, go out and move in between, as tiles that show it with the item itself; and slow camera moves.
import { X } from 'lucide-react';
import { useMemo } from 'react';
import { PICTURE_ANIMS, TEXT_ANIMS, type AnimInfo } from '@shared/render';
import { isTitle } from '@shared/timing';
import type { Anim, AnyItem, Clip, Overlay, Project, Title } from '@shared/types';
import { findItem, itemDuration, setProps, type ItemPatch } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { Button, Segmented, SliderField, stored } from '../../ui';
import { applyCamera, CAMERA_MOVES, clearCamera, hasCamera } from '../model/ken-burns';
import { gesture, MIXED, useScope, useShared, type Lens } from '../model/shared';
import { LiveTiles, type Choice } from '../parts/LiveTiles';
import { Part } from '../parts/Part';
import { Actions, Block, Note } from '../parts/rows';
import { boxOf, TILE, TILE_FPS, tileProject } from '../stills/draw';
import { useCalmProject, useItemPicture } from '../stills/hooks';
import type { Scene } from '../stills/Still';

type Way = 'in' | 'out' | 'loop';
const KEY = { in: 'animIn', out: 'animOut', loop: 'animLoop' } as const;
const WAYS: { value: Way; label: string }[] = [{ value: 'in', label: 'In' }, { value: 'out', label: 'Out' }, { value: 'loop', label: 'All the time' }];
const WORDS: Record<Way, string> = { in: 'entrance', out: 'exit', loop: 'movement' };
const LENSES = (Object.values(KEY)).map((key): Lens<Anim | undefined> => ({ initial: undefined, get: (it) => (it as Clip)[key], set: (_, v) => ({ [key]: v }) }));
const openWay = stored<Way>('inspector.motion', 'in');

/** The item as it is on tiles: in the middle and as large as is good for a small picture. */
export function forTile(p: Project, item: AnyItem): AnyItem {
  const { keyframes: _k, animIn: _i, animOut: _o, animLoop: _l, ...rest } = item as Clip;
  if (isTitle(item)) {
    const word = item.text.trim().split(/\s+/)[0]?.slice(0, 9) || 'Title';
    const title: Title = { ...(rest as unknown as Title), text: word, x: 0.5, y: 0.5, rotation: 0, scale: 1, opacity: 1, width: 3, size: 0.42, fadeIn: 0, fadeOut: 0, highlight: undefined };
    const box = boxOf({ ...p, ...TILE }, title, 0), over = box ? Math.max(1, box.w / (0.84 * TILE.width), box.h / (0.7 * TILE.height)) : 1;
    return { ...title, size: title.size / over };
  }
  const o = rest as unknown as Overlay;
  const middle = { ...o, x: 0.5, y: 0.5, rotation: 0, opacity: 1, effects: undefined, chroma: undefined };
  if (o.kind === 'shape' && o.shape) { const k = Math.min(0.62 / o.shape.h, 1 / o.shape.w); return { ...middle, scale: 1, shape: { ...o.shape, w: o.shape.w * k, h: o.shape.h * k, strokeWidth: o.shape.strokeWidth && Math.min(0.12, o.shape.strokeWidth * k) } }; }
  // Smaller than the tile, so it can be seen where it comes from.
  return { ...middle, scale: 0.8, fit: 'contain', crop: undefined, mask: undefined };
}

function sceneFor(p: Project, item: AnyItem, picture: string | null, info: AnimInfo): Scene {
  const anim = { type: info.id, duration: info.duration }, f = (s: number) => Math.round(s * TILE_FPS);
  if (info.category === 'loop') {
    const seconds = Math.min(6, Math.max(1.6, info.duration * 2));
    return { project: tileProject(p, { ...item, animLoop: anim } as AnyItem, picture, seconds), frame: f(info.duration * 0.3), play: { from: 0, to: f(seconds) } };
  }
  const rest = 0.7, total = rest + info.duration;
  return info.category === 'in'
    ? { project: tileProject(p, { ...item, animIn: anim } as AnyItem, picture, total), frame: f(info.duration * 0.42), play: { from: 0, to: f(total) } }
    : { project: tileProject(p, { ...item, animOut: anim } as AnyItem, picture, total), frame: f(rest + info.duration * 0.5), play: { from: f(rest * 0.4), to: f(total) } };
}

/** The item for tiles, and what its picture depends on. Moving or trimming it does not draw them again. */
function useTileItem() {
  const { ids } = useScope(), calm = useCalmProject(), item = calm ? findItem(calm, ids.at(-1) ?? '')?.item : undefined;
  const picture = useItemPicture(calm, item), small = calm && item && forTile(calm, item);
  const { start: _s, in: _in, out: _out, end: _e, ...look } = (small ?? {}) as Clip & Title;
  return { calm, small, picture, key: `${JSON.stringify(look)}/${picture}`, ready: !!small && (isTitle(small) || !('mediaId' in small) || !!picture) };
}

const FOR_PICTURES = PICTURE_ANIMS.filter((a) => !a.shapes);

export function MotionPart({ text = false, shapes = false }: { text?: boolean; shapes?: boolean }) {
  const { style } = useScope(), way = openWay.use(), key = KEY[way], catalogue = text ? TEXT_ANIMS : shapes ? PICTURE_ANIMS : FOR_PICTURES;
  const now = useShared((it) => (it as Clip)[key] ?? null), type = now === MIXED ? null : now?.type ?? '';
  const { calm, small, picture, key: look, ready } = useTileItem();
  const choices = useMemo<Choice[]>(() => catalogue.filter((a) => a.category === way).map((a) => ({ id: a.id, name: a.name, scene: ready && calm && small ? sceneFor(calm, small, picture, a) : null })),
    // `look` stands for everything the tiles show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [way, catalogue, look, ready]);
  const infoOf = (id: string) => catalogue.find((a) => a.category === way && a.id === id);
  const set = (p: Project, make: (item: AnyItem) => Anim | undefined) => setProps(p, style, (item) => ({ [key]: make(item) }) as ItemPatch);
  const pick = (id: string) => {
    const info = infoOf(id);
    commit(info ? `Set ${WORDS[way]} ${info.name}` : `Remove ${WORDS[way]}`, (p) => set(p, (item) => (info ? { type: id, duration: way === 'loop' ? info.duration : Math.min(info.duration, itemDuration(item) / 2) } : undefined)));
  };
  const length = useShared((it) => (it as Clip)[key]?.duration ?? 0), usual = (type && infoOf(type)?.duration) || 0.5;
  const longest = useEditor((s) => Math.max(0.2, ...style.map((id) => { const x = s.project && findItem(s.project, id); return x ? itemDuration(x.item) : 0; })));
  const whole = !!type && infoOf(type)?.whole;
  return (
    <Part id="motion" title="Animation" lenses={LENSES} hint={text || shapes ? undefined : 'Where a clip has a transition, the transition takes the place of the animation.'}>
      <Block><Segmented<Way> wide label="When" value={way} options={WAYS} onChange={openWay.set} /></Block>
      {whole && <Note>This movement lasts as long as the clip.</Note>}
      {type !== '' && !whole && (
        <SliderField
          label={way === 'loop' ? 'One round' : 'Length'} value={length === MIXED ? null : length} min={way === 'loop' ? 0.2 : 0.1} max={way === 'loop' ? 12 : Math.min(5, longest)} typedMax={way === 'loop' ? 60 : longest} step={0.05} precision={2} unit="s" defaultValue={usual}
          {...gesture<number>(`Change ${WORDS[way]} length`, (p, v) => set(p, (item) => { const a = (item as Clip)[key]; return a && { ...a, duration: v }; }))}
        />
      )}
      <LiveTiles id={`motion.${way}`} label={way === 'loop' ? 'Movements' : way === 'in' ? 'Entrances' : 'Exits'} many={way === 'loop' ? 'movements' : way === 'in' ? 'entrances' : 'exits'} none="None" choices={choices} value={type} onPick={pick} />
    </Part>
  );
}

// ---------------------------------------------------------------- camera moves

const strength = stored('inspector.camera', 0.2);

export function CameraPart() {
  const { ids } = useScope(), calm = useCalmProject(), item = calm ? findItem(calm, ids.at(-1) ?? '')?.item : undefined, picture = useItemPicture(calm, item);
  const amount = strength.use(), moving = useShared(hasCamera);
  const color = JSON.stringify([(item as Clip | undefined)?.color, (item as Clip | undefined)?.look]);
  const choices = useMemo<Choice[]>(() => CAMERA_MOVES.map((m) => {
    if (!calm || !picture) return { ...m, scene: null };
    const { color: c, look } = item as Clip, seconds = 2.4;
    const tile = tileProject(calm, { id: 'tile', mediaId: picture, start: 0, in: 0, out: seconds, volume: 1, fadeIn: 0, fadeOut: 0, color: c, look, fit: 'cover' } as Clip, picture, seconds);
    const project = withCamera(tile, m, Math.max(0.2, amount));
    return { id: m.id, name: m.name, scene: { project, frame: Math.round(seconds * TILE_FPS * 0.75), play: { from: 0, to: Math.round(seconds * TILE_FPS) } } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [picture, color, amount]);
  return (
    <Part id="camera" title="Camera move" hint="Slow moves over a photo or a quiet shot. They are made of keyframes for size and position, which you can change below.">
      <SliderField label="Strength" value={amount} min={0.05} max={0.8} step={0.01} scale={100} unit="%" defaultValue={0.2} onChange={(v) => strength.set(v)} />
      <LiveTiles id="camera" label="Camera moves" many="camera moves" choices={choices} value={null} few={6} onPick={(id) => { const m = CAMERA_MOVES.find((x) => x.id === id)!; commit(`Camera move: ${m.name}`, (p) => applyCamera(p, ids, m, amount)); }} />
      {moving !== false && <Actions><Button size="s" icon={X} onClick={() => { commit('Remove camera move', (p) => clearCamera(p, ids)); }}>Remove size and position keyframes</Button></Actions>}
      {moving === false && <Note>The move lasts as long as the clip.</Note>}
    </Part>
  );
}

/** The same move in a tile, whose picture is not a file and has no box of its own in the real project. */
function withCamera(tile: Project, move: (typeof CAMERA_MOVES)[number], grow: number): Project {
  const [clip] = tile.clips, end = clip.out;
  const place = (s: (typeof move)['from']) => ({ scale: 1 + grow * s.zoom, x: 0.5 + (s.x * grow * s.zoom) / 2, y: 0.5 + (s.y * grow * s.zoom) / 2 });
  const a = place(move.from), b = place(move.to), line = (k: 'scale' | 'x' | 'y') => [{ t: 0, v: a[k] }, { t: end, v: b[k] }];
  return { ...tile, clips: [{ ...clip, keyframes: { scale: line('scale'), x: line('x'), y: line('y') } }] };
}
