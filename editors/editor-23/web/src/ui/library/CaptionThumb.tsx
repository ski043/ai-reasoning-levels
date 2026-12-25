import { useEffect, useRef } from 'react';
import { captionLayer } from '../../../../shared/plan.ts';
import type { Caption, CaptionStyle, ProjectData } from '../../../../shared/types.ts';
import { drawRasterLayer, forgetRasters, measureCtx } from '../draw.ts';
import { useUi } from '../uiStore.ts';

const W = 320, H = 130;
const sample: Caption = {
  id: 'p', start: 0, end: 2.4, text: 'say it loud',
  words: [{ text: 'say', start: 0, end: 0.6 }, { text: 'it', start: 0.8, end: 1.2 }, { text: 'loud', start: 1.4, end: 2.2 }],
};

export function CaptionThumb({ style, playing }: { style: CaptionStyle; playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fontsReady = useUi((s) => s.fontsReady);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    if (fontsReady) forgetRasters();
    const project: ProjectData = { name: '', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], captionStyle: { ...style, y: 0.5, size: (style.size ?? 0.055) * 1.45 } };
    const paint = (t: number) => {
      ctx.clearRect(0, 0, W, H);
      const layer = captionLayer(sample, project, t, W * 1.6, H * 2.6, measureCtx());
      if (!layer) return;
      ctx.save();
      ctx.translate(W / 2 - layer.cx, H / 2 - layer.cy);
      drawRasterLayer(ctx, layer, 1);
      ctx.restore();
    };
    if (!playing) return paint(1.5);
    let raf = 0;
    const from = performance.now();
    const tick = () => {
      paint(((performance.now() - from) / 1000) % 2.4);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [style, playing, fontsReady]);
  return <canvas ref={ref} width={W} height={H} />;
}
