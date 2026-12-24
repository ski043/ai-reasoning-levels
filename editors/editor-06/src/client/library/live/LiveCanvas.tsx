import { useEffect, useRef } from 'react';
import type { Project } from '@shared/types';
import { player } from '../../engine/player';
import { drawFramed, drawStill, whenIdle } from './draw';
import css from './LiveCanvas.module.css';

/** `framed`: the project may have any shape; 'close' goes closer to what is there. */
export interface Shown { project: Project; frame: number; framed?: 'whole' | 'close' }
export interface TileScene {
  /** The same key means the same pictures. */
  key: string;
  /** Loads what the scene needs, such as a font. */
  prepare?(): Promise<unknown>;
  /** Called once the tile is visible. `still` is shown at rest; `play` runs at 30 frames per second under the pointer. */
  build(): { still: Shown; play?: { frames: number; at(n: number): Shown } };
}

// Finished stills, so that a panel is complete at once when it is opened again.
const stills = new Map<string, OffscreenCanvas>();
const KEPT = 240;
function keep(key: string, from: HTMLCanvasElement): void {
  if (typeof OffscreenCanvas === 'undefined') return;
  const copy = new OffscreenCanvas(from.width, from.height);
  copy.getContext('2d')!.drawImage(from, 0, 0);
  stills.delete(key);
  stills.set(key, copy);
  if (stills.size > KEPT) stills.delete(stills.keys().next().value!);
}

const seen = new WeakMap<Element, (visible: boolean) => void>();
let watcher: IntersectionObserver | null = null;
const onScreen = () => (watcher ??= new IntersectionObserver((list) => { for (const e of list) seen.get(e.target)?.(e.isIntersecting); }, { rootMargin: '120px' }));

const FPS = 30, REST = 14;
/** Milliseconds one picture may take before the animation runs at half speed of the screen, or a quarter. */
const SLOW = 9;

/**
 * A picture drawn by the compositor. It is drawn when it comes into view, and moves while the pointer or the keyboard
 * focus is on the element marked with `data-live` around it.
 */
export function LiveCanvas({ scene }: { scene: TileScene }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(scene);
  latest.current = scene;

  useEffect(() => {
    const canvas = ref.current!, host = canvas.closest<HTMLElement>('[data-live]');
    let visible = false, drawn = false, gone = false, raf = 0, active = false;
    let built: ReturnType<TileScene['build']> | null = null;
    let take = () => {};

    const fit = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return false;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; drawn = false; }
      return true;
    };
    const key = () => `${scene.key}/${canvas.width}x${canvas.height}`;
    const show = (s: Shown) => (s.framed ? drawFramed(canvas, s.project, s.frame, s.framed === 'close') : drawStill(canvas, s.project, s.frame));
    const ready = async () => { await latest.current.prepare?.().catch(() => { /* drawn with a font that is there */ }); built ??= latest.current.build(); };

    const drawRest = () => {
      if (gone || !visible || drawn || !fit() || active) return;
      const known = stills.get(key());
      if (known) { canvas.getContext('2d')!.drawImage(known, 0, 0); drawn = true; canvas.dataset.drawn = ''; return; }
      void ready().then(() => {
        if (gone || drawn) return;
        take();
        take = whenIdle(() => {
          if (gone || !visible || active || drawn || !fit() || !built) return;
          drawn = true;
          show(built.still).then(() => {
            if (gone || active || !drawn) return;
            keep(key(), canvas);
            canvas.dataset.drawn = '';
          }, () => { drawn = false; });
        });
      });
    };

    const start = async () => {
      if (active) return;
      active = true;
      await ready();
      const play = built?.play;
      if (!active || gone || !play || !fit()) { if (!play) active = false; return; }
      // For people who asked for less motion it runs once and stops.
      const once = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const begin = performance.now();
      let last = -1, cost = 0, turn = 0;
      const tick = (now: number) => {
        if (!active || gone) return;
        raf = requestAnimationFrame(tick);
        const skip = cost > 2 * SLOW ? 4 : cost > SLOW || player.state.playing ? 2 : 1;
        if (turn++ % skip) return;
        // On a busy computer the first frame may have begun before `begin`.
        const at = Math.max(0, Math.floor(((now - begin) / 1000) * FPS)), n = once ? Math.min(at, play.frames - 1) : at % (play.frames + REST);
        const frame = Math.min(n, play.frames - 1);
        if (frame === last) return;
        last = frame;
        const t = performance.now();
        void show(play.at(frame)).catch(() => {});
        cost = cost * 0.8 + (performance.now() - t) * 0.2;
      };
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (!active) return;
      active = false;
      cancelAnimationFrame(raf);
      drawn = false;
      drawRest();
    };

    seen.set(canvas, (now) => { visible = now; if (now) drawRest(); });
    onScreen().observe(canvas);
    const size = new ResizeObserver(() => { if (visible) drawRest(); });
    size.observe(canvas);
    const off = new AbortController(), { signal } = off;
    host?.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') void start(); }, { signal });
    host?.addEventListener('pointerleave', stop, { signal });
    host?.addEventListener('dragstart', stop, { signal });
    host?.addEventListener('focusin', (e) => { if ((e.target as Element).matches(':focus-visible')) void start(); }, { signal });
    host?.addEventListener('focusout', stop, { signal });
    return () => {
      gone = true;
      active = false;
      cancelAnimationFrame(raf);
      take();
      off.abort();
      size.disconnect();
      onScreen().unobserve(canvas);
    };
  }, [scene.key]);

  return <canvas ref={ref} className={css.canvas} aria-hidden />;
}
