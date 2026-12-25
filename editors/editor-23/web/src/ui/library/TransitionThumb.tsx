import { useEffect, useRef } from 'react';
import type { TransitionType } from '../../../../shared/types.ts';
import { PH, PW, drawTransition } from './transitionPreview.ts';

export function TransitionThumb({ type, playing }: { type: TransitionType; playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    if (!playing) {
      drawTransition(ctx, type, type === 'fadeBlack' ? 0.28 : type === 'fadeWhite' ? 0.36 : 0.46);
      return;
    }
    let raf = 0;
    const from = performance.now();
    const tick = () => {
      const t = ((performance.now() - from) / 1000) % 1.7;
      drawTransition(ctx, type, Math.max(0, Math.min(1, (t - 0.25) / 1.1)));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [type, playing]);
  return <canvas ref={ref} width={PW} height={PH} />;
}
