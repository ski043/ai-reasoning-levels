// Any element with data-tip (and optionally data-keys) gets a tooltip.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface Tip {
  text: string;
  keys?: string;
  rect: DOMRect;
  side?: string;
}

export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: HTMLElement | null = null;
    let lastShown = 0;
    let visible = false;
    const hide = () => {
      clearTimeout(timer);
      if (visible) lastShown = performance.now();
      visible = false;
      setTip(null);
      setPos(null);
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
      if (el === current) return;
      current = el;
      hide();
      if (!el?.dataset.tip) return;
      const delay = performance.now() - lastShown < 400 ? 60 : 500;
      timer = setTimeout(() => {
        if (!el.isConnected) return;
        visible = true;
        setTip({ text: el.dataset.tip!, keys: el.dataset.keys, rect: el.getBoundingClientRect(), side: el.dataset.side });
      }, delay);
    };
    const down = () => {
      hide();
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('wheel', hide, { capture: true, passive: true });
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('wheel', hide, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    const r = tip.rect;
    let left: number, top: number;
    if (tip.side === 'right') {
      left = r.right + 8;
      top = r.top + r.height / 2 - h / 2;
    } else {
      left = r.left + r.width / 2 - w / 2;
      top = r.bottom + 7;
      if (top + h > innerHeight - 6 || tip.side === 'top') top = r.top - h - 7;
    }
    setPos({ left: Math.max(6, Math.min(left, innerWidth - w - 6)), top: Math.max(6, top) });
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={ref} className="tooltip" role="tooltip" style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}>
      <span>{tip.text}</span>
      {tip.keys && <kbd>{tip.keys}</kbd>}
    </div>
  );
}
