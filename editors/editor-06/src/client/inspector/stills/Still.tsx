import { useEffect, useRef } from 'react';
import type { Project } from '@shared/types';
import { player } from '../../engine/player';
import { drawStill, TILE_FPS, whenIdle } from './draw';
import css from './Still.module.css';

export interface Scene {
  project: Project;
  /** Shown at rest. */
  frame: number;
  /** Runs from here to there under the pointer. Missing: it does not move. */
  play?: { from: number; to: number };
}

const onView = new WeakMap<Element, (visible: boolean) => void>();
let watcher: IntersectionObserver | null = null;
const watch = () => (watcher ??= new IntersectionObserver((list) => { for (const e of list) onView.get(e.target)?.(e.isIntersecting); }, { rootMargin: '80px' }));

/** Frames an animation rests before it starts again. */
const PAUSE = 14;

/**
 * A picture drawn by the compositor, only while it is on screen. It moves while the pointer or the keyboard focus is on
 * the element marked with `data-live` around it.
 */
export function Still({ scene }: { scene: Scene | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(scene);
  live.current = scene;
  const redraw = useRef(() => {});

  useEffect(() => {
    const canvas = ref.current!, host = canvas.closest<HTMLElement>('[data-live]');
    let visible = false, active = false, raf = 0, begin = 0, last = -1, turn = 0;
    let take = () => {};

    const fit = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return false;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      return true;
    };
    const rest = () => {
      take();
      if (!visible || active) return;
      take = whenIdle(() => {
        const s = live.current;
        if (!s || active || !fit()) return;
        drawStill(canvas, s.project, s.frame);
        canvas.dataset.drawn = '';
      });
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const s = live.current;
      // Every second screen frame is enough for tiles, and playback needs the rest.
      if (!s?.play || (turn++ % (player.state.playing ? 4 : 2))) return;
      begin ||= now;
      const count = s.play.to - s.play.from, n = Math.floor(((now - begin) / 1000) * TILE_FPS) % (count + PAUSE);
      const frame = s.play.from + Math.min(n, count - 1);
      if (frame === last || !fit()) return;
      last = frame;
      drawStill(canvas, s.project, frame);
    };
    const start = () => {
      if (active || !live.current?.play || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      active = true;
      begin = 0; last = -1;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (!active) return;
      active = false;
      cancelAnimationFrame(raf);
      rest();
    };

    redraw.current = rest;
    onView.set(canvas, (now) => { visible = now; if (now) rest(); else stop(); });
    watch().observe(canvas);
    const size = new ResizeObserver(rest);
    size.observe(canvas);
    const off = new AbortController(), { signal } = off;
    host?.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') start(); }, { signal });
    host?.addEventListener('pointerleave', stop, { signal });
    host?.addEventListener('focusin', (e) => { if ((e.target as Element).matches(':focus-visible')) start(); }, { signal });
    host?.addEventListener('focusout', stop, { signal });
    return () => { active = false; cancelAnimationFrame(raf); take(); off.abort(); size.disconnect(); watch().unobserve(canvas); };
  }, []);

  useEffect(() => { redraw.current(); }, [scene]);
  return <canvas ref={ref} className={css.still} aria-hidden />;
}
