import { AudioLines, Clapperboard, Image as ImageIcon } from 'lucide-react';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import type { MediaItem } from '@shared/types';
import { urls } from '../../state/api';
import { cx, startDrag } from '../../ui';
import { useBars } from '../common/peaks';
import { Wave } from '../common/Wave';
import { frameCount, frameText, rateOf } from './frames';
import { point, unpoint } from './pointed';
import { skimmer, type Skimmer } from './skim';
import { framesOf, partOf, setPart, useMediaState, type Part } from './state';
import css from './MediaThumb.module.css';

export const TYPE_ICON = { video: Clapperboard, audio: AudioLines, image: ImageIcon } as const;

export interface ThumbHandle {
  /** The place under the pointer, 0..1 from the left; null when it leaves. */
  skim(share: number | null): void;
  /** The keyboard focus came to the file, or left it. */
  focus(on: boolean): void;
}

/** Shows a frame of the file and makes it the one that I and O mean; and goes back to rest. */
interface Frames { show(frame: number): void; leave(): void }

/**
 * The picture of a file. Moving the pointer over it goes through the file; for this only elements of its own are
 * changed, React does not draw anything.
 */
export function MediaThumb({ media: m, small, ref }: { media: MediaItem; small?: boolean; ref: Ref<ThumbHandle> }) {
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), line = useRef<HTMLSpanElement>(null), label = useRef<HTMLSpanElement>(null);
  const part = useMediaState((s) => s.parts[m.id]), bars = useBars(m);
  const [broken, setBroken] = useState(false), moves = !!m.duration;

  // What the keyboard and the pointer need lives as long as the tile shows this file.
  const live = useRef(m);
  live.current = m;
  const skim = useRef<Skimmer | null>(null);
  useEffect(() => () => { skim.current?.close(); skim.current = null; root.current?.removeAttribute('data-drawn'); unpoint(m.id); }, [m.id]);

  const frames: Frames = useMemo(() => ({
    show(frame: number): void {
      const now = live.current, count = frameCount(now), at = Math.min(count - 1, Math.max(0, frame)), el = root.current;
      if (!el) return;
      point({ media: now, frame: at, show: frames.show });
      if (!now.duration) return;
      el.setAttribute('data-skims', '');
      line.current!.style.left = `${((at + 0.5) / count) * 100}%`;
      label.current!.textContent = frameText(at, rateOf(now));
      if (now.type !== 'video') return;
      skim.current ??= skimmer(canvas.current!, now, () => root.current?.setAttribute('data-drawn', ''));
      skim.current.show(at);
    },
    leave(): void { root.current?.removeAttribute('data-skims'); unpoint(live.current.id); },
  }), []);
  useImperativeHandle(ref, () => ({
    skim: (share) => (share === null ? frames.leave() : frames.show(Math.floor(share * frameCount(live.current)))),
    focus: (on) => (on ? frames.show(partOf(live.current.id) ? framesOf(live.current).first : 0) : frames.leave()),
  }), [frames]);

  const Icon = TYPE_ICON[m.type];
  return (
    <div ref={root} className={cx(css.thumb, small && css.small)} data-has-part={part ? '' : undefined}>
      {m.type === 'audio'
        ? bars ? <Wave bars={bars} id={m.id} /> : <Icon size={small ? 16 : 20} className={css.icon} aria-hidden />
        : broken ? <Icon size={small ? 16 : 20} className={css.icon} aria-hidden />
        : <img key={m.derived.video === 'ready' ? 'ready' : 'early'} src={urls.poster(m.id)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} onLoad={() => setBroken(false)} />}
      {m.type === 'video' && <canvas ref={canvas} className={css.frame} aria-hidden />}
      {moves && <PartBar media={m} part={part} fixed={!!small} frames={frames} />}
      {moves && <><span ref={line} className={css.line} aria-hidden /><span ref={label} className={css.time} aria-hidden /></>}
    </div>
  );
}

/** The wanted part of the file: a bar at the lower edge with a handle at both ends. `fixed`: too small for handles. */
function PartBar({ media: m, part, fixed, frames }: { media: MediaItem; part: Part | undefined; fixed: boolean; frames: Frames }) {
  const { first, last } = framesOf(m, part), count = frameCount(m), bar = useRef<HTMLDivElement>(null);
  const drag = (side: 'in' | 'out') => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    // Otherwise the browser starts to drag the whole tile.
    e.preventDefault();
    const width = bar.current!.clientWidth, before = part ? { first, last } : null;
    startDrag(e, {
      cursor: 'ew-resize',
      onMove: (_, dx) => {
        const by = Math.round((dx / width) * count);
        setPart(m, side === 'in' ? { first: Math.min(first + by, last), last } : { first, last: Math.max(last + by, first) });
        frames.show(framesOf(m)[side === 'in' ? 'first' : 'last']);
      },
      onCancel: () => { setPart(m, before); frames.leave(); },
      onEnd: frames.leave,
    });
  };
  const share = (frames: number) => `${(frames / count) * 100}%`;
  return (
    <div ref={bar} className={cx(css.part, part && css.set)} draggable={false}>
      <span className={css.range} style={{ left: share(first), right: share(count - last - 1) }} />
      {!fixed && <>
        <span className={cx(css.handle, css.in)} style={{ left: share(first) }} onPointerDown={drag('in')} title="Drag to choose where it starts, or press I" />
        <span className={cx(css.handle, css.out)} style={{ left: share(last + 1) }} onPointerDown={drag('out')} title="Drag to choose where it ends, or press O" />
      </>}
    </div>
  );
}
