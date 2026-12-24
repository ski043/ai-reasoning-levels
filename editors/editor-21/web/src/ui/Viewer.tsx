// The preview with its transport controls.

import { Camera, Frame, Maximize2, Minimize2, Pause, Play, Repeat, SkipBack, SkipForward, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { frameCount } from '../../../shared/model.ts';
import { exportStill } from '../actions.ts';
import { command, hint } from '../commands.ts';
import { Player, audioEngine } from '../engine/player.ts';
import { timecode } from '../format.ts';
import { useEditor } from '../state/editor.ts';
import { useTransport } from '../state/transport.ts';
import { useUi } from '../state/ui.ts';
import { ViewerOverlay } from './ViewerOverlay.tsx';

function TimeReadout() {
  const fps = useEditor((s) => s.project!.fps);
  const total = useEditor((s) => frameCount(s.project!) / s.project!.fps);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const write = () => ref.current && (ref.current.textContent = timecode(useTransport.getState().time, fps));
    write();
    return useTransport.subscribe(write);
  }, [fps]);
  return (
    <div className="timecode">
      <span ref={ref} data-testid="timecode" />
      <em>/ {timecode(total, fps)}</em>
    </div>
  );
}

function Meters() {
  const left = useRef<HTMLElement>(null);
  const right = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0;
    const shown = [0, 0];
    const tick = () => {
      const playing = useTransport.getState().playing;
      [left, right].forEach((ref, i) => {
        const level = playing ? audioEngine.levels[i]! : 0;
        shown[i] = Math.max(level, shown[i]! * 0.9);
        const db = 20 * Math.log10(shown[i]! + 1e-6);
        if (ref.current) ref.current.style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 48) / 48))})`;
      });
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="meters" aria-hidden>
      <div>
        <i ref={left} />
      </div>
      <div>
        <i ref={right} />
      </div>
    </div>
  );
}

function Volume() {
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('kerf.volume') ?? 1));
  useEffect(() => {
    audioEngine.setVolume(volume);
    localStorage.setItem('kerf.volume', String(volume));
  }, [volume]);
  return (
    <div className="volume">
      <button className="icon" onClick={() => setVolume(volume ? 0 : 1)} aria-label="Mute preview" title="Mute preview (does not change the video)">
        {volume ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>
      <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Preview volume" />
    </div>
  );
}

export function Viewer() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [failed, setFailed] = useState<string | null>(null);
  const playing = useTransport((s) => s.playing);
  const loop = useEditor((s) => s.view.loop);
  const safe = useEditor((s) => s.view.safeArea);
  const empty = useEditor((s) => frameCount(s.project!) === 0);
  const fullscreen = useUi((s) => s.fullscreen);

  useEffect(() => {
    let player: Player;
    try {
      player = new Player(canvas.current!);
    } catch (e) {
      setFailed((e as Error).message);
      return;
    }
    // Lets tests ask whether the exact frame is on screen.
    (window as unknown as { kerf: object }).kerf = { player, editor: useEditor, transport: useTransport, audioLevels: () => audioEngine.levels };
    player.onLayout = () => setSize({ width: parseFloat(canvas.current!.style.width), height: parseFloat(canvas.current!.style.height) });
    const observer = new ResizeObserver(([entry]) => player.resize(entry!.contentRect.width, entry!.contentRect.height));
    observer.observe(stage.current!);
    return () => {
      observer.disconnect();
      player.dispose();
    };
  }, []);

  return (
    <main className="viewer">
      <div className="stage" ref={stage}>
        <div className="picture" style={{ width: size.width || undefined, height: size.height || undefined }}>
          <canvas ref={canvas} data-testid="preview" onClick={() => playing && command('play').run()} />
          {!playing && size.width > 0 && <ViewerOverlay width={size.width} height={size.height} />}
          {safe && (
            <div className="guides">
              <b />
              <b />
              <b />
              <b />
              <span />
            </div>
          )}
          {empty && !failed && (
            <div className="viewer-empty">
              <strong>Your video starts here</strong>
              <span>Drop files anywhere, or add footage from the library.</span>
            </div>
          )}
        </div>
        {failed && <div className="viewer-empty">{failed}</div>}
      </div>
      <div className="transport">
        <div className="transport-left">
          <TimeReadout />
          <Meters />
        </div>
        <div className="transport-main">
          <button className="icon" onClick={command('start').run} title={hint('start')} aria-label="Go to start">
            <SkipBack size={16} />
          </button>
          <button className="icon" onClick={command('prevFrame').run} title={hint('prevFrame')} aria-label="Previous frame">
            <StepBack size={16} />
          </button>
          <button className="play" onClick={command('play').run} title={hint('play')} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <button className="icon" onClick={command('nextFrame').run} title={hint('nextFrame')} aria-label="Next frame">
            <StepForward size={16} />
          </button>
          <button className="icon" onClick={command('end').run} title={hint('end')} aria-label="Go to end">
            <SkipForward size={16} />
          </button>
        </div>
        <div className="transport-right">
          <Volume />
          <button className={loop ? 'icon on' : 'icon'} onClick={command('loop').run} title={hint('loop')} aria-label="Loop">
            <Repeat size={16} />
          </button>
          <button className={safe ? 'icon on' : 'icon'} onClick={command('safeArea').run} title={hint('safeArea')} aria-label="Guides">
            <Frame size={16} />
          </button>
          <button className="icon" onClick={() => exportStill(canvas.current)} title="Save this frame as a picture" aria-label="Save frame">
            <Camera size={16} />
          </button>
          <button className="icon" onClick={command('fullscreen').run} title={hint('fullscreen')} aria-label="Full screen">
            {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>
    </main>
  );
}
