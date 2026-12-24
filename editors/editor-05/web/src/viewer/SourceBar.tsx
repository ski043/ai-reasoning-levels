import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Layers, ListPlus, Replace, X } from 'lucide-react';
import type { Clip, MediaItem } from '../../../shared/model/types.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { player } from '../engine/index.ts';
import { trackPointer } from '../lib/pointer.ts';
import { clamp } from '../lib/util.ts';
import { addToTimeline, placesFor, replaceWith } from '../state/actions.ts';
import { store, useEditor } from '../state/editor.ts';
import { drawFilm, drawWave } from '../timeline/ClipView.tsx';
import { waveOf } from '../timeline/pictures.ts';
import { Button, IconButton } from '../ui/kit.tsx';

/** Choosing a part of a file before it goes onto the timeline. */
export function SourceBar({ media }: { media: MediaItem }) {
  const source = useEditor((s) => s.source);
  const places = useEditor((s) => placesFor(media, s).length);
  const strip = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(600);
  const [version, redraw] = useState(0);
  const length = media.duration ?? 5;
  const height = 42;

  useLayoutEffect(() => {
    const measure = () => setWidth(strip.current!.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(strip.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => (media.hasAudio ? waveOf(media, false).listen(() => redraw((n) => n + 1)) : undefined), [media]);
  useLayoutEffect(() => {
    const el = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.round(width * ratio);
    el.height = Math.round(height * ratio);
    const g = el.getContext('2d')!;
    g.scale(ratio, ratio);
    const whole: Clip = { id: 'source', mediaId: media.id, start: 0, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0 };
    const zoom = width / length;
    if (media.type !== 'audio') drawFilm(g, whole, media, zoom, 0, width, height, () => redraw((n) => n + 1));
    if (media.hasAudio) drawWave(g, whole, media, zoom, 0, width, media.type === 'audio' ? 0 : height - 16, height, false, media.type === 'audio' ? 'audio' : 'overlays');
  }, [media, width, length, version]);
  useEffect(() => {
    const place = (t: number) => { if (head.current) head.current.style.left = `${(t / length) * 100}%`; };
    place(player.playhead.value);
    return player.playhead.listen(place);
  }, [length]);

  if (!source) return null;
  const still = media.type === 'image';
  const at = (x: number) => { const r = strip.current!.getBoundingClientRect(); return clamp((x - r.left) / r.width, 0, 1) * length; };
  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    player.seek(at(e.clientX), true);
    trackPointer(e, { threshold: 1, move: (m) => player.seek(at(m.x), true) });
  };
  const edge = (side: 'from' | 'to') => (e: React.PointerEvent) => {
    e.stopPropagation();
    trackPointer(e, {
      threshold: 1, cursor: 'ew-resize',
      move: (m) => {
        const now = store.get().source;
        if (!now) return;
        const t = Math.round(at(m.x) * 100) / 100;
        const next = side === 'from' ? { ...now, from: Math.min(t, now.to - 0.1) } : { ...now, to: Math.min(length, Math.max(t, now.from + 0.1)) };
        store.set({ source: next });
        player.seek(side === 'from' ? next.from : Math.max(0, next.to - 0.04));
      },
    });
  };
  const part = new Map([[media.id, { in: source.from, out: source.to }]]);
  const whole = source.from <= 0.001 && source.to >= length - 0.001;
  const add = (where: 'end' | 'insert' | 'over') => addToTimeline([media], where, whole ? undefined : part);
  return (
    <div className="sourcebar">
      <div ref={strip} className="strip" onPointerDown={scrub}>
        <canvas ref={canvas} style={{ width, height }} />
        {!still && (
          <>
            <span className="cutaway" style={{ left: 0, width: `${(source.from / length) * 100}%` }} />
            <span className="cutaway" style={{ right: 0, width: `${(1 - source.to / length) * 100}%` }} />
            <span className="part" style={{ left: `${(source.from / length) * 100}%`, right: `${(1 - source.to / length) * 100}%` }}>
              <b className="l" data-tip="Start of the part" data-keys="I" onPointerDown={edge('from')} /><b className="r" data-tip="End of the part" data-keys="O" onPointerDown={edge('to')} />
            </span>
          </>
        )}
        <i ref={head} />
      </div>
      <div className="line">
        <span className="cutoff grow"><strong>{media.name}</strong>{!still && <span className="mono">{formatDuration(source.to - source.from)}{whole ? '' : ` of ${formatDuration(length)}`}</span>}</span>
        <Button small kind="main" onClick={() => add('end')}><ListPlus size={14} />{media.type === 'audio' ? 'Add at the playhead' : 'Add to the end'}</Button>
        {media.type !== 'audio' && <Button small onClick={() => add('insert')}><ArrowDownToLine size={14} />Insert</Button>}
        {media.type !== 'audio' && <Button small onClick={() => add('over')}><Layers size={14} />On top</Button>}
        {places > 0 && <Button small data-tip={places === 1 ? 'Put it in place of the selected clip' : `Put it in place of the ${places} selected clips`} onClick={() => { replaceWith(media, placesFor(media).map((e) => e.id), whole ? undefined : source.from); store.set({ source: null }); }}><Replace size={14} />Replace</Button>}
        <IconButton small label="Back to the project" keys="esc" onClick={() => store.set({ source: null })}><X size={15} /></IconButton>
      </div>
    </div>
  );
}
