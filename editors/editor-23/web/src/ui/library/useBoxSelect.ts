// Drawing a box over empty space in a scrolling grid selects the cards it touches.
import { useState } from 'react';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** `choose` receives the ids inside the box, added to what was selected when Cmd or Shift is held */
export function useBoxSelect(selected: () => string[], choose: (ids: string[]) => void) {
  const [box, setBox] = useState<Box | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const scroller = e.currentTarget;
    if (e.button !== 0 || (e.target as Element).closest('.media-card, button, input, label, .uploads, [data-no-box]')) return;
    const at = scroller.getBoundingClientRect();
    // a press on the scrollbar is not the start of a box
    if (e.clientX - at.left > scroller.clientWidth) return;
    const keep = e.metaKey || e.ctrlKey || e.shiftKey ? selected() : [];
    const start = { x: e.clientX - at.left, y: e.clientY - at.top + scroller.scrollTop };
    let pointer = { x: e.clientX, y: e.clientY };
    let moved = false;
    e.preventDefault(); // no text selection while dragging
    scroller.focus({ preventScroll: true });
    scroller.setPointerCapture(e.pointerId);

    const update = () => {
      const r = scroller.getBoundingClientRect();
      const x = Math.max(0, Math.min(scroller.clientWidth, pointer.x - r.left));
      const y = Math.max(0, Math.min(r.height, pointer.y - r.top)) + scroller.scrollTop;
      const next = { x: Math.min(start.x, x), y: Math.min(start.y, y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) };
      if (!moved && next.w < 4 && next.h < 4) return;
      moved = true;
      setBox(next);
      const hit: string[] = [];
      for (const card of scroller.querySelectorAll<HTMLElement>('[data-media-id]')) {
        const c = card.getBoundingClientRect();
        const cx = c.left - r.left, cy = c.top - r.top + scroller.scrollTop;
        if (cx < next.x + next.w && cx + c.width > next.x && cy < next.y + next.h && cy + c.height > next.y) hit.push(card.dataset.mediaId!);
      }
      choose([...new Set([...keep, ...hit])]);
    };
    // near the top or bottom edge the list moves along
    const scrolling = setInterval(() => {
      const r = scroller.getBoundingClientRect();
      const step = pointer.y > r.bottom - 28 ? 12 : pointer.y < r.top + 28 ? -12 : 0;
      if (!step || !moved) return;
      scroller.scrollTop += step;
      update();
    }, 30);
    const move = (ev: PointerEvent) => {
      pointer = { x: ev.clientX, y: ev.clientY };
      update();
    };
    const end = () => {
      clearInterval(scrolling);
      scroller.removeEventListener('pointermove', move);
      scroller.removeEventListener('pointerup', end);
      scroller.removeEventListener('pointercancel', end);
      scroller.removeEventListener('lostpointercapture', end);
      setBox(null);
      if (!moved) choose(keep);
    };
    scroller.addEventListener('pointermove', move);
    scroller.addEventListener('pointerup', end);
    scroller.addEventListener('pointercancel', end);
    scroller.addEventListener('lostpointercapture', end);
  };

  return { box, onPointerDown };
}
