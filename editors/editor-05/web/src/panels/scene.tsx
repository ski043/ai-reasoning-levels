import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import type { Clip, Project } from '../../../shared/model/types.ts';
import { player } from '../engine/index.ts';
import { cx } from '../lib/util.ts';
import { useEditor } from '../state/editor.ts';
import { anchorOf, openMenu, type MenuItem } from '../ui/float.tsx';
import { IconButton } from '../ui/kit.tsx';

/** Small pictures in panels, drawn by the real renderer. They move while the pointer is on them. */

export const SCENE = { width: 256, height: 144 };

export const sceneProject = (part: Partial<Project>): Project => ({ id: 'scene', version: 0, name: '', width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [], ...part });
export const sceneClip = (mediaId: string, part: Partial<Clip> = {}): Clip => ({ id: `s${mediaId}`, mediaId, start: 0, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'fill', ...part });

const drawn = new Map<string, ImageBitmap>();

export interface SceneProps {
  /** Pictures with the same name are drawn only once. */
  name: string;
  make: () => Project;
  /** Moment that is shown at rest, and how long the movement takes. */
  at: number;
  seconds?: number;
  playing: boolean;
}

export function ScenePicture({ name, make, at, seconds, playing }: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const show = (image: ImageBitmap) => canvas.current?.getContext('2d')?.drawImage(image, 0, 0);
  useEffect(() => {
    const watch = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); watch.disconnect(); } }, { rootMargin: '160px' });
    watch.observe(canvas.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!near || playing) return;
    const known = drawn.get(name);
    if (known) { show(known); return; }
    return player.scene({ project: make(), time: at, ...SCENE }, (image) => {
      if (!image) return;
      if (drawn.size > 400) drawn.delete(drawn.keys().next().value!);
      drawn.set(name, image);
      show(image);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, near, playing, at]);
  useEffect(() => {
    if (!playing || !seconds) return;
    const project = make();
    const start = performance.now();
    let stop: () => void = () => undefined;
    let over = false;
    const step = () => {
      if (over) return;
      const time = ((performance.now() - start) / 1000) % (seconds + 0.35);
      stop = player.scene({ project, time: Math.min(time, seconds - 0.034), ...SCENE }, (image) => {
        if (image) { show(image); image.close(); }
        requestAnimationFrame(step);
      });
    };
    step();
    return () => { over = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, seconds, name]);
  return <canvas ref={canvas} width={SCENE.width} height={SCENE.height} />;
}

/** A card with a moving picture that can be clicked, added with the plus, or dragged. */
export function SceneCard({ label, on, onUse, onDrag, plus = true, menu, ...scene }: Omit<SceneProps, 'playing'> & { label: string; on?: boolean; plus?: boolean; onUse: () => void; onDrag?: (e: React.PointerEvent) => void; menu?: () => MenuItem[] }) {
  const [over, setOver] = useState(false);
  return (
    <div className={cx('card', on && 'on')} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onPointerDown={(e) => { if (e.button === 0 && onDrag) onDrag(e); }} onContextMenu={menu && ((e) => { e.preventDefault(); openMenu(e, menu()); })}>
      <button type="button" className="pic" aria-label={label} aria-pressed={on} onClick={onDrag ? undefined : onUse} onKeyDown={(e) => { if (e.key === 'Enter') onUse(); }}>
        <ScenePicture {...scene} playing={over && !!scene.seconds} />
        {plus && <span className="plus"><Plus size={15} /></span>}
      </button>
      {menu && <IconButton small className="more" label={`More about ${label}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => openMenu(anchorOf(e.currentTarget), menu(), 'end')}><MoreHorizontal size={14} /></IconButton>}
      <span className="name">{label}</span>
    </div>
  );
}

/** Changes when the picture under the playhead changes, so cards can show it. */
export function useNow(): string {
  const doc = useEditor((s) => s.doc);
  const [now, setNow] = useState(() => (player.duration > 0 ? `${player.shown.value.frame}` : ''));
  useEffect(() => {
    let timer = 0;
    const update = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => { if (!player.state.get().playing) setNow(player.duration > 0 ? `${doc.id}:${doc.version}:${player.shown.value.frame}` : ''); }, 500);
    };
    update();
    const stop = player.shown.listen(update);
    return () => { clearTimeout(timer); stop(); };
  }, [doc]);
  return now;
}

export function Group({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return <section><h3 className="group">{title}<span className="grow" />{extra}</h3>{children}</section>;
}
