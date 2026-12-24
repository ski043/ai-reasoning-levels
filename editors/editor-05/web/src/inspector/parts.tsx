import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Clip, MediaItem } from '../../../shared/model/types.ts';
import { sourceTime } from '../../../shared/timeline/clip.ts';
import { cursor, player, seek } from '../engine/index.ts';
import { frame, tidy, type Entry, type Item } from '../edit/model.ts';
import { doc, mediaOf } from '../state/editor.ts';
import { framesOf, localTime, setValue, toggleKey, valueAt } from '../state/keys.ts';
import { patchSelected, type Lists } from '../state/live.ts';
import { Param, Row, Switch, type KeyState, type ParamProps } from '../ui/kit.tsx';
import { sceneClip, sceneProject } from '../panels/scene.tsx';

/** What all parts of the inspector have in common. */

interface Chosen { lists: Lists; entries: readonly Entry[] }
/** The selected items a group of controls belongs to. */
export const Selected = createContext<Chosen>({ lists: [], entries: [] });

export const useEntries = (): readonly Entry[] => useContext(Selected).entries;
export const useFirst = <T extends Item>(): T => useContext(Selected).entries[0].item as T;

/** Changes all selected items. Fields that are set to undefined disappear. */
export function usePatch<T extends Item>(): (label: string, key: string, change: (item: T, entry: Entry) => T) => void {
  const { lists } = useContext(Selected);
  return (label, key, change) => patchSelected<T>(label, key, lists, (item, e) => tidy(change(item, e)));
}

/** Follows the playhead, but only for controls that need it. */
export function useCursor(active: boolean): number {
  const [time, setTime] = useState(cursor.value);
  useEffect(() => {
    if (!active) return;
    setTime(cursor.value);
    let timer = 0;
    const stop = cursor.listen(() => {
      // While playing, numbers that change a few times per second are enough.
      if (timer) return;
      timer = window.setTimeout(() => { timer = 0; setTime(cursor.value); }, player.state.get().playing ? 100 : 0);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [active]);
  return active ? time : cursor.value;
}

export function keysFor({ lists, entries }: Chosen, props: readonly string[], bases: readonly number[], time: number): KeyState {
  const e = entries[0];
  const frames = framesOf(e, props);
  const at = localTime(e, time);
  const near = frame(doc()) * 0.6;
  const before = frames.filter((k) => k.t < at - near).at(-1);
  const after = frames.find((k) => k.t > at + near);
  const go = (t: number) => () => seek(e.start + t + 1e-4);
  return { some: frames.length > 0, here: frames.some((k) => Math.abs(k.t - at) < near), toggle: () => toggleKey(props, bases, lists), previous: before && go(before.t), next: after && go(after.t) };
}

export interface NumProps extends Omit<ParamProps, 'value' | 'onChange' | 'keys' | 'base'> {
  /** Name of the property, see `restOf`. */
  prop: string;
  base: number;
  keyed?: boolean;
  /** This value is shown as 0. */
  zero?: number;
}

/** Slider for a number of the selected items, with keyframes if they are possible. */
export function Num({ prop, base, keyed = true, zero = 0, ...rest }: NumProps) {
  const chosen = useContext(Selected);
  const e = chosen.entries[0];
  const time = useCursor(keyed && framesOf(e, [prop]).length > 0);
  const value = valueAt(e, prop, base, time);
  const mixed = chosen.entries.length > 1 && chosen.entries.some((o) => Math.abs(valueAt(o, prop, base, time) - value) > 1e-6);
  return (
    <Param
      {...rest} value={value - zero} base={base - zero} mixed={mixed} keys={keyed ? keysFor(chosen, [prop], [base], time) : undefined}
      onChange={(v) => setValue(`Change ${rest.label.toLowerCase()}`, prop, chosen.lists, v + zero)}
    />
  );
}

export function Toggle({ label, value, onChange, tip, icon }: { label: string; value: boolean; onChange: (on: boolean) => void; tip?: string; icon?: ReactNode }) {
  return <div className="param toggle"><span className="name still" data-tip={tip}>{icon}{label}</span><Switch value={value} onChange={onChange} label={label} /></div>;
}

export function Select<T extends string>({ label, value, options, onChange, tip }: { label: string; value: T; options: readonly { id: T; label: string; group?: string }[]; onChange: (value: T) => void; tip?: string }) {
  const groups = [...new Set(options.map((o) => o.group))];
  const list = (group: string | undefined) => options.filter((o) => o.group === group).map((o) => <option key={o.id} value={o.id}>{o.label}</option>);
  return (
    <Row label={label} tip={tip}>
      <select className="field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {groups.map((g) => (g ? <optgroup key={g} label={g}>{list(g)}</optgroup> : list(g)))}
      </select>
    </Row>
  );
}

/** Pixels of the untouched picture of a clip at the playhead, or in its middle. */
export async function pixelsOf(e: Entry, width = 96, height = 54): Promise<ImageData | null> {
  const clip = e.item as Clip;
  const media: MediaItem | undefined = mediaOf(clip.mediaId);
  if (!media || media.type === 'audio') return null;
  const local = cursor.value >= e.start && cursor.value < e.end ? cursor.value - e.start : (e.end - e.start) / 2;
  const at = media.type === 'image' ? 0 : Math.max(0, sourceTime(clip, local));
  const project = sceneProject({ clips: [sceneClip(media.id, { in: 0, out: Math.max(1, media.duration ?? 5), fit: 'stretch' })], fps: 30 });
  const image = await new Promise<ImageBitmap | null>((resolve) => {
    const timer = setTimeout(() => { stop(); resolve(null); }, 6000);
    const stop = player.scene({ project, time: at, width, height }, (picture) => { clearTimeout(timer); resolve(picture); });
  });
  if (!image) return null;
  const g = new OffscreenCanvas(width, height).getContext('2d')!;
  g.drawImage(image, 0, 0, width, height);
  image.close();
  return g.getImageData(0, 0, width, height);
}
