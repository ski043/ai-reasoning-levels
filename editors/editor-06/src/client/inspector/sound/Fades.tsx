// The sound of one item as it will be: its waveform with volume and fades, and handles on both fades.
import { useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { PEAKS_PER_SECOND } from '@shared/segments';
import { compileProject, fadeAt, propAt, sourceTimeAt } from '@shared/timing';
import type { AnyItem, Clip, MediaItem } from '@shared/types';
import { findItem, itemDuration, setProps } from '../../edit/ops';
import { begin, cancel, end, update, useEditor } from '../../state/store';
import { loadWaveform } from '../../timeline/peaks';
import { clamp, startDrag } from '../../ui';
import { useOnlyItem } from '../model/only';
import { prop, useScope } from '../model/shared';
import { Part } from '../parts/Part';
import { Note, NumberRow } from '../parts/rows';
import css from './Fades.module.css';

const FADE_IN = prop('fadeIn', 0, { keep: true }), FADE_OUT = prop('fadeOut', 0, { keep: true }), LENSES = [FADE_IN, FADE_OUT];

/** Whether transitions stand at the beginnings or ends of all these clips. They take the place of the fades, for picture and sound. */
function useCovered(side: 'from' | 'to'): boolean {
  const { ids } = useScope();
  return useEditor((s) => {
    const windows = s.project ? compileProject(s.project).transitions : [];
    // A clip that comes from black has no other sound to blend with, so its own still fades.
    return ids.length > 0 && ids.every((id) => windows.some((w) => w[side]?.id === id && !!w.from));
  });
}

/** `picture`: it fades along. `sound`: there is something to draw. */
export function FadesPart({ picture, sound }: { picture: boolean; sound: boolean }) {
  const { ids } = useScope(), only = useOnlyItem<Clip>();
  const longest = useEditor((s) => Math.max(0.1, ...ids.map((id) => { const x = s.project && findItem(s.project, id); return x ? itemDuration(x.item) : 0; })));
  const before = useCovered('to'), after = useCovered('from');
  const row = { min: 0, max: Math.min(10, longest), typedMax: longest, step: 0.05, precision: 2, unit: 's' };
  return (
    <Part id="fades" title="Fades" lenses={LENSES} hint={picture ? 'The picture fades together with the sound: from black on the main track, and from what is below on other tracks.' : undefined}>
      {only && sound && <FadeCurve item={only.item} covered={{ fadeIn: before, fadeOut: after }} />}
      <NumberRow lens={FADE_IN} label="Fade in" {...row} disabled={before} />
      <NumberRow lens={FADE_OUT} label="Fade out" {...row} disabled={after} />
      {(before || after) && <Note>{before && after ? 'The transitions at both ends are used instead of the fades.' : `The transition at the ${before ? 'start' : 'end'} is used instead of the fade.`}</Note>}
    </Part>
  );
}

const BAR = 3;
function paint(canvas: HTMLCanvasElement, item: Clip, m: MediaItem | undefined, peaks: Uint8Array | null): void {
  const ratio = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight, ctx = canvas.getContext('2d');
  if (!ctx || !w || !h) return;
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  const style = getComputedStyle(canvas), length = itemDuration(item), middle = h / 2;
  const gain = (t: number) => (item.muted ? 0 : propAt(item, 'volume', t, item.volume) * fadeAt(t, length, item.fadeIn, item.fadeOut));
  ctx.scale(ratio, ratio);
  if (peaks) {
    ctx.fillStyle = style.getPropertyValue('--ink-3');
    for (let x = 0; x < w; x += BAR) {
      const a = sourceTimeAt(item, (x / w) * length, null, m?.duration ?? null), b = sourceTimeAt(item, ((x + BAR) / w) * length, null, m?.duration ?? null);
      const from = Math.floor(Math.min(a, b) * PEAKS_PER_SECOND), to = Math.max(from + 1, Math.ceil(Math.max(a, b) * PEAKS_PER_SECOND));
      let top = 0;
      for (let i = from; i < to; i++) top = Math.max(top, peaks[2 * i] ?? 0);
      const half = Math.min(middle - 1, (top / 255) * gain(((x + BAR / 2) / w) * length) * (middle - 1));
      ctx.fillRect(x, middle - Math.max(0.5, half), BAR - 1, Math.max(1, 2 * half));
    }
  }
  // The way of the volume, as a line above the waveform.
  ctx.beginPath();
  for (let x = 0; x <= w; x++) { const y = h - 1.5 - Math.min(1, gain((x / w) * length) / Math.max(1, item.volume)) * (h - 3); if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
  ctx.strokeStyle = style.getPropertyValue('--ink');
  ctx.lineWidth = 1.25;
  ctx.stroke();
}

function FadeCurve({ item: own, covered }: { item: Clip; covered: { fadeIn: boolean; fadeOut: boolean } }) {
  const item = useMemo(() => ({ ...own, ...(covered.fadeIn ? { fadeIn: 0 } : {}), ...(covered.fadeOut ? { fadeOut: 0 } : {}) }), [own, covered.fadeIn, covered.fadeOut]);
  const canvas = useRef<HTMLCanvasElement>(null), media = useEditor((s) => s.media[item.mediaId]), length = itemDuration(item), ready = media?.derived.audio;
  useEffect(() => {
    const el = canvas.current!;
    let peaks: Uint8Array | null = null, gone = false;
    const draw = () => paint(el, item, media, peaks);
    draw();
    void loadWaveform(item.mediaId).then((wave) => { if (!gone && wave) { peaks = wave.raw; draw(); } });
    const size = new ResizeObserver(draw);
    size.observe(el);
    return () => { gone = true; size.disconnect(); };
  }, [item, media, ready]);

  const drag = (side: 'fadeIn' | 'fadeOut') => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const width = canvas.current!.clientWidth, before = item[side], sign = side === 'fadeIn' ? 1 : -1;
    begin(side === 'fadeIn' ? 'Change fade in' : 'Change fade out');
    startDrag(e, {
      cursor: 'ew-resize',
      onMove: (_, dx) => { const v = Math.round(clamp(before + (sign * dx * length) / width, 0, length) * 100) / 100; update((p) => setProps(p, [(item as AnyItem).id], { [side]: v })); },
      onEnd: end, onCancel: cancel,
    });
  };
  // The number rows below do the same for the keyboard and for screen readers.
  return (
    <div className={css.curve}>
      <canvas ref={canvas} aria-hidden />
      {!covered.fadeIn && <span className={css.handle} style={{ left: `${(item.fadeIn / length) * 100}%` }} onPointerDown={drag('fadeIn')} title="Drag to change the fade in" />}
      {!covered.fadeOut && <span className={css.handle} style={{ left: `${(1 - item.fadeOut / length) * 100}%` }} onPointerDown={drag('fadeOut')} title="Drag to change the fade out" />}
    </div>
  );
}
