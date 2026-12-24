// Look through a file and mark the part to use before it goes on the timeline.

import { useEffect, useRef, useState } from 'react';
import { addMedia, mediaById } from '../../actions.ts';
import { timecode } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { useUi } from '../../state/ui.ts';
import { Modal } from '../Dialogs.tsx';
import { sheet, thumbsOf, onAssets, peaksFor } from '../timeline/assets.ts';

export function TrimDialog({ mediaId }: { mediaId: string }) {
  const media = mediaById(mediaId);
  const fps = useEditor((s) => s.project!.fps);
  const duration = media?.duration ?? 0;
  const [a, setA] = useState(0);
  const [b, setB] = useState(duration);
  const [at, setAt] = useState(0);
  const [playable, setPlayable] = useState(true);
  const [, setTick] = useState(0);
  const player = useRef<HTMLVideoElement>(null);
  const strip = useRef<HTMLCanvasElement>(null);
  const still = useRef<HTMLCanvasElement>(null);

  useEffect(() => onAssets(() => setTick((t) => t + 1)), []);

  const seek = (t: number) => {
    const time = Math.min(duration, Math.max(0, t));
    setAt(time);
    if (player.current) player.current.currentTime = time;
  };

  const draw = (canvas: HTMLCanvasElement, x: number, width: number, height: number, time: number) => {
    const info = thumbsOf(mediaId);
    if (!info) return;
    const n = Math.min(info.count - 1, Math.max(0, Math.floor(time / info.interval)));
    const per = info.columns * info.rows;
    const img = sheet(mediaId, Math.floor(n / per));
    if (!img) return;
    const i = n % per;
    canvas.getContext('2d')!.drawImage(img, (i % info.columns) * info.width, Math.floor(i / info.columns) * info.height, info.width, info.height, x, 0, width, height);
  };

  useEffect(() => {
    const canvas = strip.current;
    if (!canvas || !media) return;
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (media.type === 'video') {
      const w = canvas.height * ((media.width ?? 16) / (media.height ?? 9));
      for (let x = 0; x < canvas.width; x += w) draw(canvas, x, w, canvas.height, ((x + w / 2) / canvas.width) * duration);
    } else {
      const peaks = peaksFor(mediaId);
      g.fillStyle = '#5cc8b0';
      for (let x = 0; x < canvas.width; x++) {
        let v = 0;
        for (let j = Math.floor((x / canvas.width) * duration * 100); j < ((x + 1) / canvas.width) * duration * 100 && j < peaks.length; j++) v = Math.max(v, peaks[j]!);
        const h = Math.max(1, Math.sqrt(v / 255) * canvas.height);
        g.fillRect(x, (canvas.height - h) / 2, 1, h);
      }
    }
    if (still.current) draw(still.current, 0, still.current.width, still.current.height, at);
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'i') setA(Math.min(at, b - 1 / fps));
      else if (e.key === 'o') setB(Math.max(at, a + 1 / fps));
      else if (e.key === ' ') {
        e.preventDefault();
        const v = player.current;
        if (v) v.paused ? void v.play() : v.pause();
      } else if (e.key === 'Enter') add('main');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  if (!media) return null;

  const add = (kind: 'main' | 'overlay' | 'audio') => {
    useUi.getState().close();
    addMedia(mediaId, { range: [a, b], where: kind === 'overlay' ? { kind, track: 1 } : kind === 'audio' ? { kind, track: 1 } : undefined });
  };

  const drag = (which: 'a' | 'b' | 'at') => (e: React.PointerEvent) => {
    e.stopPropagation();
    const box = strip.current!.getBoundingClientRect();
    const move = (x: number) => {
      const t = Math.min(duration, Math.max(0, ((x - box.left) / box.width) * duration));
      if (which === 'a') setA(Math.min(t, b - 1 / fps));
      if (which === 'b') setB(Math.max(t, a + 1 / fps));
      seek(t);
    };
    move(e.clientX);
    const onMove = (ev: PointerEvent) => move(ev.clientX);
    const up = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
  };

  const percent = (t: number) => `${(t / duration) * 100}%`;

  return (
    <Modal title={media.name} wide>
      <div className="modal-body trim-dialog">
        <div className="trim-picture">
          {playable ? (
            <video ref={player} src={`/api/media/${mediaId}/file`} controls={media.type === 'audio'} onError={() => setPlayable(false)} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} onClick={(e) => (e.currentTarget.paused ? void e.currentTarget.play() : e.currentTarget.pause())} playsInline />
          ) : media.type === 'video' ? (
            <canvas ref={still} width={640} height={Math.round(640 * ((media.height ?? 9) / (media.width ?? 16)))} />
          ) : (
            <p className="hint">This format cannot be played here, but it edits and exports normally.</p>
          )}
        </div>
        <div className="trim-strip" onPointerDown={drag('at')}>
          <canvas ref={strip} width={720} height={56} />
          <div className="shade" style={{ left: 0, width: percent(a) }} />
          <div className="shade" style={{ left: percent(b), right: 0 }} />
          <button className="mark in" style={{ left: percent(a) }} onPointerDown={drag('a')} aria-label="Start of the part" />
          <button className="mark out" style={{ left: percent(b) }} onPointerDown={drag('b')} aria-label="End of the part" />
          <div className="cursor" style={{ left: percent(at) }} />
        </div>
        <p className="specs">
          {timecode(a, fps)} – {timecode(b, fps)} · {timecode(b - a, fps)} long · <kbd>I</kbd> and <kbd>O</kbd> mark, <kbd>Space</kbd> plays
        </p>
        <div className="row end">
          {media.type !== 'audio' && (
            <>
              {media.hasAudio && (
                <button className="wide" onClick={() => add('audio')}>
                  Sound only
                </button>
              )}
              <button className="wide" onClick={() => add('overlay')}>
                Add as overlay
              </button>
            </>
          )}
          <button className="primary" onClick={() => add('main')}>
            Add at playhead
          </button>
        </div>
      </div>
    </Modal>
  );
}
