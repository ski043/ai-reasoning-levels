// A live drawing of a title style, made with the same code that renders the video.
// Hovering plays its entrance animation.
import { useEffect, useRef, useState } from 'react';
import { titleLayer } from '../../../../shared/plan.ts';
import type { ProjectData, Title } from '../../../../shared/types.ts';
import { drawRasterLayer, forgetRasters, measureCtx } from '../draw.ts';
import { useUi } from '../uiStore.ts';

const STAGE: ProjectData = { name: '', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [] };
const W = 320, H = 180;

export function paintTitle(ctx: CanvasRenderingContext2D, partial: Partial<Title>, t: number): void {
  const title: Title = { text: 'Title', x: 0.5, y: 0.5, size: 0.09, color: '#ffffff', ...partial, id: 'preview', start: 0, end: 3, keyframes: undefined };
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#2b3348');
  bg.addColorStop(1, '#171a23');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const measure = measureCtx();
  // zoom in on the text so that small styles stay readable in a small card
  const rest = titleLayer({ ...title, animIn: null, animOut: null, rotation: 0 }, STAGE, 1, W, H, measure);
  const zoom = Math.max(1, Math.min(2.6, (W * 0.96) / rest.w, (H * 0.9) / rest.h));
  const layer = titleLayer(title, STAGE, t, W * zoom, H * zoom, measure);
  ctx.save();
  ctx.translate(W / 2 - title.x * W * zoom, H / 2 - title.y * H * zoom);
  drawRasterLayer(ctx, layer, 1);
  ctx.restore();
}

export function TitleThumb({ title, playing }: { title: Partial<Title>; playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fontsReady = useUi((s) => s.fontsReady);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    if (fontsReady) forgetRasters();
    if (!playing) {
      paintTitle(ctx, title, 1.6);
      return;
    }
    let raf = 0;
    const from = performance.now();
    const tick = () => {
      paintTitle(ctx, title, ((performance.now() - from) / 1000) % 2.8);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [title, playing, fontsReady]);
  return <canvas ref={ref} width={W} height={H} />;
}

export function useHover() {
  const [hover, setHover] = useState(false);
  return { hover, bind: { onPointerEnter: () => setHover(true), onPointerLeave: () => setHover(false), onFocus: () => setHover(true), onBlur: () => setHover(false) } };
}
