import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const P: Record<string, string> = {
  play: 'M7 4.5v15l13-7.5z', pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', prev: 'M6 5h2v14H6zM20 5v14l-10-7z', next: 'M16 5h2v14h-2zM4 5l10 7-10 7z',
  stepb: 'M15 5l-8 7 8 7z', stepf: 'M9 5l8 7-8 7z',
  undo: 'M9 7V3L2 9l7 6v-4h5a5 5 0 010 10h-3v2.5h3a7.5 7.5 0 000-15z', redo: 'M15 7V3l7 6-7 6v-4h-5a5 5 0 000 10h3v2.5h-3a7.5 7.5 0 010-15z',
  media: 'M3 5h18v14H3zm2 2v10h14V7zm4 2l6 3-6 3z', text: 'M4 4h16v4h-2V6.5h-4.7v11H16V20H8v-2.5h2.7v-11H6V8H4z',
  transition: 'M3 5l8 7-8 7zm18 0l-8 7 8 7z', looks: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 2v14a7 7 0 010-14z',
  effects: 'M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4zM19 16l1 2.5 2.5 1-2.5 1L19 23l-1-2.500-2.500-1 2.500-1z',
  captions: 'M3 5h18v14H3zm2 2v10h14V7zm1.5 6.500h6V15h-6zm7.500 0h3.500V15H14zM6.500 10.500h3.500V12H6.500zm5 0h6V12h-6z',
  music: 'M9 4l11-2v13.500a3 3 0 11-2-2.800V6.400L11 7.700v10.800a3 3 0 11-2-2.800z',
  upload: 'M12 3l6 6h-4v7h-4V9H6zM4 18h16v3H4z', trash: 'M8 3h8l1 2h4v2H3V5h4zm-2 6h12l-1 12H7z', plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z',
  split: 'M11 2h2v20h-2zM3 7h6v10H3zm12 0h6v10h-6z', cursor: 'M5 3l14 10h-6.500l3.500 7-3 1.500-3.500-7L5 19z',
  blade: 'M14 3l7 7-9.500 3.500L3 22l-1-1 8.500-8.500z', trimL: 'M4 4h2v16H4zm5 3h11v10H9z', trimR: 'M18 4h2v16h-2zM4 7h11v10H4z',
  snap: 'M5 3h5v8a2 2 0 004 0V3h5v8a7 7 0 01-14 0zm1.500 1.500v2h2v-2zm9 0v2h2v-2z', magnet: 'M3 8h12v3H3zm0 5h12v3H3zM17 6l5 6-5 6z',
  marker: 'M6 3h12v18l-6-5-6 5z', zoomIn: 'M10 3a7 7 0 015.600 11.200l5.200 5.200-1.400 1.400-5.200-5.200A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10zm-1 2h2v2h2v2h-2v2H9v-2H7V9h2z',
  fit: 'M3 3h6v2H5v4H3zm12 0h6v6h-2V5h-4zM3 15h2v4h4v2H3zm16 0h2v6h-6v-2h4zM8 8h8v8H8z',
  full: 'M3 3h7v2H5v5H3zm11 0h7v7h-2V5h-5zM3 14h2v5h5v2H3zm16 0h2v7h-7v-2h5z', loop: 'M7 6h11v3l4-4-4-4v3H5v7h2zm10 12H6v-3l-4 4 4 4v-3h13v-7h-2z',
  eye: 'M12 5c5 0 9 4.500 10 7-1 2.500-5 7-10 7S3 14.500 2 12c1-2.500 5-7 10-7zm0 3a4 4 0 100 8 4 4 0 000-8z', eyeOff: 'M3 4.500L4.500 3 21 19.500 19.500 21l-3-3c-7 3-13-2-14.500-6 1-2 2.500-3.500 4-4.600zM12 5c5 0 9 4.500 10 7-.400 1-1.300 2.400-2.700 3.700L9 5.500C10 5.200 11 5 12 5z',
  vol: 'M3 9h4l5-5v16l-5-5H3zm12-1a5 5 0 010 8z', mute: 'M3 9h4l5-5v16l-5-5H3zm12 0l2 2 2-2 1.500 1.500-2 2 2 2L19 16l-2-2-2 2-1.500-1.500 2-2-2-2z',
  lock: 'M7 10V8a5 5 0 0110 0v2h2v11H5V10zm2 0h6V8a3 3 0 00-6 0z', unlock: 'M7 10V8a5 5 0 019.900-1h-2.100A3 3 0 009 8v2h10v11H5V10z',
  folder: 'M3 5h6l2 2h10v12H3z', keyboard: 'M2 6h20v12H2zm2 2v2h2V8zm4 0v2h2V8zm4 0v2h2V8zm4 0v2h4V8zM4 12v1h2v-1zm4 0v1h2v-1zm4 0v1h2v-1zm4 0v1h4v-1zM7 15v1.500h10V15z',
  export: 'M12 3l6 6h-4v8h-4V9H6zM4 19h16v2H4z', close: 'M6 4.600l6 6 6-6L19.400 6l-6 6 6 6-1.400 1.400-6-6-6 6L4.600 18l6-6-6-6z',
  mic: 'M12 2a3 3 0 013 3v7a3 3 0 01-6 0V5a3 3 0 013-3zM5 11h2a5 5 0 0010 0h2a7 7 0 01-6 6.900V22h-2v-4.100A7 7 0 015 11z',
  camera: 'M4 7h4l2-3h4l2 3h4v13H4zm8 2.500a4 4 0 100 8 4 4 0 000-8z', check: 'M9 16.200l-4.200-4.200L3.400 13.400 9 19 21 7l-1.400-1.400z',
  guides: 'M8 3h1.500v18H8zm6.500 0H16v18h-1.500zM3 8h18v1.500H3zm0 6.500h18V16H3z', diamond: 'M12 3l9 9-9 9-9-9z',
  copy: 'M8 3h12v14H8zm2 2v10h8V5zM4 7h2v12h10v2H4z',
};

export function Icon({ n, size = 16 }: { n: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={P[n] ?? P.plus} fill-rule="evenodd" /></svg>;
}

export function IconButton({ n, title, onClick, active, disabled, size, label }: { n: string; title: string; onClick: (e: MouseEvent) => void; active?: boolean; disabled?: boolean; size?: number; label?: string }) {
  return (
    <button class={`ib${active ? ' on' : ''}${label ? ' wide' : ''}`} title={title} aria-label={title} aria-pressed={active} disabled={disabled}
      onClick={(e) => { onClick(e); (e.currentTarget as HTMLElement).blur(); }}>
      <Icon n={n} size={size} />{label && <span>{label}</span>}
    </button>
  );
}

export const clock = (t: number, fps?: number) => {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t + 1e-6) % 60;
  const base = `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  if (!fps) return base;
  const f = Math.floor((t - Math.floor(t + 1e-6)) * fps + 0.01);
  return `${base}:${String(Math.max(0, f)).padStart(2, '0')}`;
};

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  return (
    <div class="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`modal${wide ? ' wide' : ''}`} role="dialog" aria-label={title}>
        <header><h2>{title}</h2><IconButton n="close" title="Close" onClick={onClose} /></header>
        {children}
      </div>
    </div>
  );
}

export interface MenuItem { label: string; key?: string; run: () => void; disabled?: boolean }
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: (MenuItem | null)[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos({ x: Math.min(x, innerWidth - r.width - 8), y: Math.min(y, innerHeight - r.height - 8) });
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    addEventListener('pointerdown', close, true);
    return () => removeEventListener('pointerdown', close, true);
  }, [x, y]);
  return (
    <div class="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {items.map((it) => it === null ? <hr /> : (
        <button role="menuitem" disabled={it.disabled} onClick={() => { onClose(); it.run(); }}><span>{it.label}</span><kbd>{it.key}</kbd></button>
      ))}
    </div>
  );
}

/** Follows the pointer until it is released. */
export function track(e: PointerEvent, move: (e: PointerEvent, dx: number, dy: number) => void, up?: (e: PointerEvent, moved: boolean) => void, threshold = 3) {
  const x0 = e.clientX, y0 = e.clientY;
  let moved = false;
  const onMove = (ev: PointerEvent) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < threshold) return;
    moved = true;
    move(ev, ev.clientX - x0, ev.clientY - y0);
  };
  const onUp = (ev: PointerEvent) => {
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    up?.(ev, moved);
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
}
