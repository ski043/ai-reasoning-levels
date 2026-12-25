import { Disc, ListPlus, LoaderCircle, Pause, Play, Square, Type, Upload } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { player, useEditor } from '../../state/store.ts';
import { addTitle, setCanvas } from '../edit.ts';
import { aspectName, clock } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { useUi } from '../uiStore.ts';
import { chooseAndImport } from '../upload.ts';
import { addAllInOrder, footageToAdd } from '../library/addFiles.ts';
import { recordMenu } from '../library/MediaTab.tsx';
import { cancelVoiceOver, pauseVoiceOver, stopVoiceOver, useVoice } from '../library/voice.ts';
import { isFramed, Overlay, startTextEditing, usePicture } from './Overlay.tsx';
import { LevelMeter } from './LevelMeter.tsx';
import { makeVersion, needsReframe, reframe, sameShape } from './reframe.ts';
import { askPart } from './VersionDialog.tsx';
import type { Size } from './reframe.ts';
import type { Project } from '../../../../shared/types.ts';
import { TextEditor } from './TextEditor.tsx';
import { Transport } from './Transport.tsx';

/** true once the user picked this project's format, so it is not argued with */
function formatChosen(p: Project): boolean {
  // anything but the default size was asked for; `shape:` is the old "keep as it is"
  return p.width !== 1920 || p.height !== 1080 || loadPref(`format:${p.id}`, false) || loadPref(`shape:${p.id}`, false);
}

/** the first footage is vertical and nobody has said what shape the video should be */
function ShapeHint() {
  const project = useEditor((s) => s.project)!;
  const first = useEditor((s) => {
    const c = s.project?.clips[0];
    return c ? s.media[c.mediaId] : undefined;
  });
  const [, setDismissed] = useState(0);
  if (!first?.width || !first.height || formatChosen(project)) return null;
  if (first.width / first.height >= 0.8) return null;
  return (
    <div className="shape-hint">
      <span>This footage is vertical. Make the video 9:16?</span>
      <button className="btn primary" onClick={() => setCanvas(1080, 1920)}>
        Switch to 9:16
      </button>
      <button className="btn" onClick={() => (savePref(`format:${project.id}`, true), setDismissed((n) => n + 1))}>
        Keep {aspectName(project.width, project.height)}
      </button>
    </div>
  );
}

/**
 * The size the picture had before the user changed its shape, while what that left behind
 * (bars around footage, titles over the edge) has not been dealt with.
 */
function useShapeChange(): { from: Size | null; done(): void } {
  const [offer, setOffer] = useState<{ id: string; from: Size } | null>(null);
  useEffect(() => {
    let last = useEditor.getState().project;
    return useEditor.subscribe((s) => {
      const p = s.project;
      if (!p || p === last) return;
      const before = last;
      last = p;
      if (before?.id !== p.id) return setOffer(null);
      if (before.width === p.width && before.height === p.height) return;
      const changed = s.past.at(-1)?.label === 'Change format';
      if (changed) savePref(`format:${p.id}`, true);
      setOffer((old) => {
        const from = old?.from ?? { width: before.width, height: before.height };
        // back to the old shape (or only another resolution): nothing to fix
        return sameShape(from, p) || !(changed || old) ? null : { id: p.id, from };
      });
    });
  }, []);
  const project = useEditor((s) => s.project?.id);
  return { from: offer && offer.id === project ? offer.from : null, done: () => setOffer(null) };
}

function ShapeOffer({ from, done }: { from: Size; done(): void }) {
  const project = useEditor((s) => s.project)!;
  const media = useEditor((s) => s.media);
  if (!needsReframe(project, media)) return null;
  const name = aspectName(project.width, project.height);
  const fill = () => {
    useEditor.getState().apply('Fill the frame', (d) => reframe(d, media, from));
    done();
  };
  const onACopy = async () => {
    const { width, height } = project;
    const part = await askPart(width, height);
    if (!part) return;
    // this video goes back to its old shape; the new shape goes to a copy
    setCanvas(from.width, from.height);
    done();
    await makeVersion(width, height, part);
  };
  return (
    <div className="shape-hint" role="status">
      <span>Not everything fits the {name} frame yet.</span>
      <button className="btn primary" onClick={fill} data-tip="Footage fills the frame, titles and captions stay inside it">
        Fill the frame
      </button>
      <button className="btn" onClick={() => void onACopy()} data-tip={`Keep this video ${aspectName(from.width, from.height)} and do it on a copy`}>
        Use a copy instead
      </button>
      <button className="btn ghost" onClick={done}>
        Leave it
      </button>
    </div>
  );
}

/** how to frame footage that is larger than the picture */
function ReframeNote() {
  const { project, boxes } = usePicture();
  const selection = useEditor((s) => s.selection);
  const playing = useEditor((s) => s.playing);
  const plan = player.getPlan();
  if (!project || !plan || playing || project.width / project.height > 1.2) return null;
  const framing = boxes.some((b) => selection.includes(b.id) && (b.kind === 'clip' || b.kind === 'overlay') && isFramed(b, plan));
  return framing ? <div className="stage-note">Drag the picture sideways to frame it</div> : null;
}

function Empty() {
  // the video has files already: say how they get onto the timeline instead of asking for more
  const waiting = useEditor((s) => (s.project ? footageToAdd(s.project, s.media).length : 0));
  if (waiting) {
    return (
      <div className="preview-empty">
        <strong>Now put it on the timeline</strong>
        <span>Double-click or drag a clip to the timeline.</span>
        <div>
          <button className="btn large primary" onClick={addAllInOrder}>
            <ListPlus size={15} /> {waiting === 1 ? 'Add it' : 'Add all in order'}
          </button>
          <button className="btn large" onClick={() => void chooseAndImport()}>
            <Upload size={15} /> Import more
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="preview-empty">
      <strong>Your video starts here</strong>
      <span>Drop footage anywhere in the window, or:</span>
      <div>
        <button className="btn large primary" onClick={() => void chooseAndImport()}>
          <Upload size={15} /> Import media
        </button>
        <button className="btn large" onClick={(e) => recordMenu(e.currentTarget)}>
          <Disc size={15} /> Record
        </button>
        <button className="btn large" onClick={() => addTitle({ text: 'My video', size: 0.14 })}>
          <Type size={15} /> Add a title
        </button>
      </div>
    </div>
  );
}

function VoiceBadge() {
  const phase = useVoice((s) => s.phase);
  const count = useVoice((s) => s.count);
  const seconds = useVoice((s) => s.seconds);
  const paused = useVoice((s) => s.paused);
  const silent = useVoice((s) => s.silent);
  if (phase === 'countdown') return <div className="countdown">{count}</div>;
  if (phase !== 'recording') return null;
  return (
    <div className={`recording-badge${paused ? ' paused' : ''}`}>
      <i />
      <span>
        {paused ? 'Paused' : 'Recording'} {clock(seconds)}
      </span>
      {silent && !paused && <em role="alert">No sound from the microphone</em>}
      <button className="btn" onClick={() => pauseVoiceOver(!paused)}>
        {paused ? <Play size={12} /> : <Pause size={12} />} {paused ? 'Resume' : 'Pause'}
      </button>
      <button className="btn destructive" onClick={() => void stopVoiceOver()}>
        <Square size={11} fill="currentColor" /> Stop
      </button>
      <button className="btn" onClick={cancelVoiceOver}>
        Discard
      </button>
    </div>
  );
}

export function Preview() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const width = useEditor((s) => s.project?.width ?? 16);
  const height = useEditor((s) => s.project?.height ?? 9);
  const empty = useEditor((s) => {
    const p = s.project;
    return !!p && !p.clips.length && !p.audio.length && !p.titles.length && !p.overlays?.length && !p.shapes?.length && !p.captions?.length;
  });
  const quality = useUi((s) => s.quality);
  const volume = useUi((s) => s.volume);
  const muted = useUi((s) => s.muted);
  const picking = useUi((s) => !!s.pick);
  const [buffering, setBuffering] = useState(false);
  const shape = useShapeChange();

  useEffect(() => {
    player.attach(canvas.current);
    return () => player.attach(null);
  }, []);

  useLayoutEffect(() => {
    const node = stage.current!;
    const fit = () => {
      const pad = document.fullscreenElement ? 0 : 28;
      const aw = Math.max(40, node.clientWidth - pad), ah = Math.max(40, node.clientHeight - pad);
      const k = Math.min(aw / width, ah / height);
      setSize({ w: Math.floor(width * k), h: Math.floor(height * k) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [width, height]);

  useEffect(() => {
    if (!size.h) return;
    const t = setTimeout(() => {
      const auto = Math.min(1080, Math.ceil((size.h * devicePixelRatio) / 2) * 2);
      player.setQuality(Math.min(height, quality === 'auto' ? Math.max(360, auto) : quality));
    }, 120);
    return () => clearTimeout(t);
  }, [quality, size.h, height]);

  useEffect(() => player.setVolume(muted ? 0 : volume), [volume, muted]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = player.subscribe((s) => {
      clearTimeout(timer);
      // only mention waiting when it lasts
      if (s.buffering) timer = setTimeout(() => setBuffering(true), 250);
      else setBuffering(false);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, []);

  return (
    <section className="preview" aria-label="Preview">
      <div className="preview-row">
        <div
          ref={stage}
          className="preview-stage"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target === e.currentTarget) {
              const { selection, project } = useEditor.getState();
              const title = project?.titles.find((t) => t.id === selection[0]);
              if (title) {
                e.preventDefault();
                e.stopPropagation();
                startTextEditing(title.id);
              }
            }
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              e.currentTarget.focus();
              useEditor.getState().select([]);
            }
          }}
        >
          <div className="preview-frame" style={{ width: size.w, height: size.h }}>
            <canvas ref={canvas} />
            <Overlay width={size.w} height={size.h} stage={stage} />
            <TextEditor width={size.w} />
            {empty && <Empty />}
            <VoiceBadge />
          </div>
          {!empty && (shape.from ? <ShapeOffer from={shape.from} done={shape.done} /> : <ShapeHint />)}
          {picking ? <div className="stage-note">Click the colour to remove. Esc cancels.</div> : <ReframeNote />}
          {buffering && (
            <div className="stage-buffering">
              <LoaderCircle size={14} className="spin" /> Loading
            </div>
          )}
        </div>
        <LevelMeter />
      </div>
      <Transport />
    </section>
  );
}
