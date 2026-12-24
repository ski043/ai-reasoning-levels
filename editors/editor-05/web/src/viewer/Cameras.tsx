import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { runningIn } from '../../../shared/timeline/takes.ts';
import type { Clip } from '../../../shared/model/types.ts';
import { cameraName, choices, hasScenes } from '../edit/cameras.ts';
import { entryOf, frame } from '../edit/model.ts';
import { cursor, player, projectLength } from '../engine/index.ts';
import { clamp, cx, isMac } from '../lib/util.ts';
import { partHere, showCamera } from '../state/cameras.ts';
import { doc, mediaOf, store, useEditor, useEditorShallow } from '../state/editor.ts';

/** All cameras of the scene at the playhead, moving along with the viewer. A click cuts to one of them. */

const GAP = 6;

export const useScenes = (): boolean => {
  const s = useEditorShallow((x) => ({ doc: x.doc, media: x.media }));
  return useMemo(() => hasScenes(s.doc, (id) => s.media.get(id)), [s.doc, s.media]);
};

export function Cameras() {
  const shown = useEditorShallow((s) => ({ on: s.cameras, source: !!s.source }));
  const scenes = useScenes();
  return scenes && shown.on && !shown.source ? <Row /> : null;
}

/** The part at the playhead, and which of its cameras were running then. */
function useHere(): { id: string; running: string } {
  const [here, setHere] = useState({ id: '', running: '' });
  useEffect(() => {
    const look = () => {
      const time = Math.min(player.glance.value ?? cursor.value, projectLength() - frame(doc()) / 2);
      const e = partHere(time);
      const running = e ? choices(e, mediaOf).map((t) => { const { from, to } = runningIn(e.item as Clip, t, mediaOf(t.mediaId)); return time - e.start >= from - 1e-3 && time - e.start < to ? '1' : '0'; }).join('') : '';
      setHere((old) => (old.id === (e?.id ?? '') && old.running === running ? old : { id: e?.id ?? '', running }));
    };
    look();
    const stop = [cursor.listen(look), player.glance.listen(look), store.subscribe(look)];
    return () => stop.forEach((f) => f());
  }, []);
  return here;
}

function Row() {
  const { id, running } = useHere();
  const p = useEditor((s) => s.doc);
  const root = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 640, h: 90 });
  useLayoutEffect(() => {
    slot.current!.replaceChildren(player.tilesSlot);
    const outside = root.current!.parentElement!;
    const measure = () => setRoom({ w: root.current!.clientWidth, h: clamp(outside.clientHeight * 0.17, 54, 124) });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(outside);
    return () => { watch.disconnect(); player.setTiles(null); };
  }, []);
  const part = entryOf(p, id);
  const cameras = choices(part, mediaOf);
  const first = cameras.length > 0 ? mediaOf(cameras[0].mediaId) : undefined;
  const aspect = clamp((first?.width ?? 16) / (first?.height ?? 9), 0.6, 2.4);
  // Many cameras lie in two rows.
  const rows = cameras.length > 1 && (cameras.length * (room.h * aspect + GAP) - GAP) / room.w > 1.6 ? 2 : 1;
  const columns = Math.max(1, Math.ceil(cameras.length / rows));
  const wide = Math.min((room.w - GAP * (columns - 1)) / columns, (rows === 2 ? room.h * 0.72 : room.h) * aspect);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const [w, h, gap] = [Math.max(16, Math.round(wide * ratio)), Math.max(16, Math.round((wide / aspect) * ratio)), Math.round(GAP * ratio)];
  const above = part?.list === 'overlays' ? part.id : null;
  useEffect(() => { player.setTiles(cameras.length > 0 ? { width: w, height: h, gap, columns, part: above } : null); }, [w, h, gap, columns, above, cameras.length]);
  const place = (i: number): React.CSSProperties => ({ left: ((i % columns) * (w + gap)) / ratio, top: (Math.floor(i / columns) * (h + gap)) / ratio, width: w / ratio, height: h / ratio });
  return (
    <div ref={root} className="cameras" role="group" aria-label="Cameras of this scene">
      <div className="angles" hidden={cameras.length === 0} style={{ width: (columns * (w + gap) - gap) / ratio, height: (rows * (h + gap) - gap) / ratio }}>
        <div ref={slot} />
        {cameras.map((t, i) => {
          const on = t.mediaId === (part!.item as Clip).mediaId;
          const name = cameraName(mediaOf(t.mediaId));
          return (
            <button key={t.mediaId} type="button" style={place(i)} className={cx(on && 'on', running[i] === '0' && 'off')} aria-pressed={on} aria-label={`Camera ${i + 1}: ${name}`}
              data-tip={on ? name : `Cut to ${name}. With ${isMac ? '⌥' : 'Alt'} for the whole part.`} data-keys={i < 9 ? String(i + 1) : undefined} onClick={(e) => { showCamera(i + 1, e.altKey); e.currentTarget.blur(); }}>
              <b>{i + 1}</b><span className="cutoff">{running[i] === '0' ? 'Not running' : name}</span>
            </button>
          );
        })}
      </div>
      {cameras.length === 0 && <p className="quiet">There is only one camera at the playhead.</p>}
    </div>
  );
}
