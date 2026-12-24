import { useLayoutEffect, useRef } from 'react';
import { afterPaint, repaint } from './live';
import { LOUPE, look, loupe } from './pick';
import { pictureRect, viewer } from './view';
import css from './Stage.module.css';

const AWAY = 22;
/** Enlarges the pixels around the pointer and names the colour that a click takes. */
export function Loupe() {
  const box = useRef<HTMLDivElement>(null), glass = useRef<HTMLCanvasElement>(null), chip = useRef<HTMLSpanElement>(null), code = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const show = () => {
      const el = box.current!, r = pictureRect(), at = loupe.get() ?? { x: r.x + r.w / 2, y: r.y + r.h / 2 }, seen = look(at);
      el.hidden = !seen;
      if (!seen) return;
      const { area } = viewer(), w = el.offsetWidth, h = el.offsetHeight;
      const x = at.x + AWAY + w > area.w ? at.x - AWAY - w : at.x + AWAY, y = at.y - AWAY - h < 0 ? at.y + AWAY : at.y - AWAY - h;
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.min(y, area.h - h))}px)`;
      glass.current!.getContext('2d')!.putImageData(seen.pixels, 0, 0);
      chip.current!.style.background = seen.hex;
      code.current!.textContent = seen.hex;
    };
    show();
    // The picture changes once more after its colours were taken off.
    const again = setInterval(show, 200), off = [loupe.subscribe(show), afterPaint(show)];
    repaint();
    return () => { clearInterval(again); off.forEach((stop) => stop()); loupe.move(null); };
  }, []);
  return (
    <div ref={box} className={css.loupe}>
      <canvas ref={glass} className={css.glass} width={LOUPE} height={LOUPE} aria-hidden />
      <span className={css.middle} aria-hidden />
      <span className={css.found}><span ref={chip} className={css.chip} /><span ref={code} role="status" /></span>
    </div>
  );
}
