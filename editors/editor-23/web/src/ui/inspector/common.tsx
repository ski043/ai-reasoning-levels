// Controls bound to the selected items: every change goes to all of them.
import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import { findItem, isLocked, snapFrame } from '../../state/ops.ts';
import type { Found, ItemKind } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import type { ClipKeyProp, Project } from '../../../../shared/types.ts';
import { Slider } from '../common/Slider.tsx';
import type { SliderProps } from '../common/Slider.tsx';
import { CommitInput } from '../common/fields.tsx';
import { parseTime, timecode } from '../format.ts';
import { isInside, keyAt, keysOf, localTime, readProp, toggleKey, writeProp } from '../props.ts';

export const endGesture = () => useEditor.getState().endGesture();

export const idsOf = (items: Found[]) => items.map((f) => f.item.id);

/** change every listed item in one undo step; what is on a locked track stays as it is */
export function editEach(label: string, ids: string[], recipe: (f: Found, d: Project) => void, merge?: string): void {
  useEditor.getState().apply(
    label,
    (d) => {
      for (const id of ids) {
        const f = findItem(d, id);
        if (f && !isLocked(d, f)) recipe(f, d);
      }
    },
    merge,
  );
}

/** same, for code that only cares about the item itself */
export function editItems<T>(label: string, ids: string[], recipe: (item: T) => void, merge?: string): void {
  editEach(label, ids, (f) => recipe(f.item as T), merge);
}

export function shared<T, V>(items: T[], get: (item: T) => V): { value: V; mixed: boolean } {
  const value = get(items[0]);
  const json = JSON.stringify(value);
  return { value, mixed: items.some((i) => JSON.stringify(get(i)) !== json) };
}

type Extra = Omit<SliderProps, 'value' | 'onChange' | 'onEnd' | 'mixed'>;

/** a slider over a plain field of the selected items */
export function ItemSlider<T>({ items, get, set, action, ...slider }: Extra & {
  items: Found[];
  get(item: T): number;
  set(item: T, v: number, d: Project): void;
  /** name in the undo history */
  action?: string;
}) {
  const ids = idsOf(items);
  const { value, mixed } = shared(items, (f) => get(f.item as T));
  return (
    <Slider
      {...slider}
      value={value}
      mixed={mixed}
      onChange={(v) => editEach(action ?? slider.label, ids, (f, d) => set(f.item as T, v, d), `${slider.label}:${ids.join()}`)}
      onEnd={endGesture}
    />
  );
}

/** the playhead in frames, frozen while playing so that the panel stays calm */
export function usePlayheadFrame(): number {
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const frame = useEditor((s) => (s.playing ? -1 : Math.round(s.playhead * fps)));
  return frame < 0 ? useEditor.getState().playhead : frame / fps;
}

function KeyButtons({ items, prop }: { items: Found[]; prop: ClipKeyProp }) {
  const project = useEditor((s) => s.project)!;
  const playhead = usePlayheadFrame();
  const first = items[0];
  const t = localTime(project, first, playhead);
  const keys = keysOf(first, prop);
  const here = isInside(first, playhead) && !!keyAt(first, prop, t, project.fps);
  const jump = (dir: 1 | -1) => {
    const times = (keys ?? []).map((k) => first.item.start + k.t).sort((a, b) => a - b);
    const next = dir > 0 ? times.find((x) => x > playhead + 0.5 / project.fps) : times.reverse().find((x) => x < playhead - 0.5 / project.fps);
    if (next !== undefined) useEditor.getState().seek(next);
  };
  const toggle = () => {
    const state = useEditor.getState();
    const now = state.playhead;
    if (!items.some((f) => isInside(f, now))) return state.toast('Move the playhead over the item to set a keyframe.');
    editEach(here ? 'Remove keyframe' : 'Add keyframe', idsOf(items), (f, d) => {
      if (isInside(f, now)) toggleKey(d, f, prop, localTime(d, f, now));
    });
  };
  return (
    <span className="keys">
      {keys && (
        <button className="key-nav" aria-label="Previous keyframe" data-tip="Previous keyframe" onClick={() => jump(-1)}>
          <ChevronLeft size={11} />
        </button>
      )}
      <button
        className={`key-toggle${here ? ' here' : ''}${keys ? ' animated' : ''}`}
        aria-label={here ? 'Remove keyframe' : 'Add keyframe'}
        aria-pressed={here}
        data-tip={here ? 'Remove the keyframe here' : keys ? 'Add a keyframe here' : 'Animate: add a keyframe here'}
        onClick={toggle}
      >
        <Diamond size={11} fill={here ? 'currentColor' : 'none'} />
      </button>
      {keys && (
        <button className="key-nav" aria-label="Next keyframe" data-tip="Next keyframe" onClick={() => jump(1)}>
          <ChevronRight size={11} />
        </button>
      )}
    </span>
  );
}

/** a slider for a property that can be animated with keyframes */
export function PropSlider({ items, prop, ...slider }: Extra & { items: Found[]; prop: ClipKeyProp }) {
  const project = useEditor((s) => s.project)!;
  const playhead = usePlayheadFrame();
  const ids = idsOf(items);
  const { value, mixed } = shared(items, (f) => readProp(f, prop, localTime(project, f, playhead)));
  return (
    <Slider
      {...slider}
      value={value}
      mixed={mixed}
      extra={<KeyButtons items={items} prop={prop} />}
      onChange={(v) => {
        const now = useEditor.getState().playhead;
        editEach(slider.label, ids, (f, d) => writeProp(d, f, prop, v, localTime(d, f, now)), `${prop}:${ids.join()}`);
      }}
      onEnd={endGesture}
    />
  );
}

/** a time shown and typed as a timecode */
export function TimeField({ label, value, onCommit, disabled }: { label: string; value: number; onCommit(t: number): void; disabled?: boolean }) {
  const fps = useEditor((s) => s.project?.fps ?? 30);
  return (
    <label className="time-field">
      <span>{label}</span>
      {disabled ? (
        <output>{timecode(value, fps)}</output>
      ) : (
        <CommitInput
          label={label}
          value={timecode(value, fps)}
          onCommit={(text) => {
            const t = parseTime(text, fps);
            if (t !== null) onCommit(Math.round(t * fps) / fps);
          }}
        />
      )}
    </label>
  );
}

export const snapTo = (p: Project, t: number) => snapFrame(p, t);

export const KIND_LABELS: Record<ItemKind, [string, string]> = {
  clip: ['Clip', 'clips'],
  overlay: ['Overlay', 'overlays'],
  audio: ['Sound', 'sounds'],
  title: ['Title', 'titles'],
  caption: ['Caption', 'captions'],
  shape: ['Shape', 'shapes'],
};
