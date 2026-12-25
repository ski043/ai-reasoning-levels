// Inspector parts that are shared between pages: "use on all clips", punch-in, ducking and
// the sound of a separately recorded microphone.
import { AudioLines, Mic, ZoomIn } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { DEFAULT_DUCKING, DEFAULT_PUNCH, settingTargets } from '../../state/ops.ts';
import type { Found, SettingGroup } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { sourceTime } from '../../../../shared/timeline.ts';
import type { AudioClip, Clip, Transform } from '../../../../shared/types.ts';
import { CommitInput, Field, Section, Select, Toggle } from '../common/fields.tsx';
import { Slider, percent } from '../common/Slider.tsx';
import { sourceFrame } from '../frames.ts';
import { plural } from '../format.ts';
import * as actions from './actions.ts';
import { ItemSlider, editItems, endGesture, idsOf } from './common.tsx';

const clipOf = (f: Found) => f.item as Clip;

// ---------------------------------------------------------------- the same on other clips

/** one clip's settings for all the others, or all the others from the same file */
export function UseOn({ items, groups, what }: { items: Found[]; groups: SettingGroup[]; what: string }) {
  const project = useEditor((s) => s.project)!;
  const media = useEditor((s) => s.media);
  if (items.length !== 1) return null;
  const { id } = items[0].item;
  const all = settingTargets(project, media, id, 'all', groups).length;
  const file = settingTargets(project, media, id, 'file', groups).length;
  if (!all && !file) return null;
  const role = (items[0].item as AudioClip).role;
  const allLabel = items[0].kind !== 'audio' ? 'All clips' : role === 'music' ? 'All music' : role === 'voice' ? 'All voice sounds' : 'All effects';
  return (
    <div className="use-on">
      <span>Use these settings on</span>
      <div className="btn-row">
        <button className="btn" disabled={!all} data-tip={all ? plural(all, 'other clip') : undefined} onClick={() => actions.applyEverywhere(id, 'all', groups, what)}>
          {allLabel}
        </button>
        <button className="btn" disabled={!file} data-tip={file ? `${plural(file, 'other clip')} from the same file` : 'No other clip comes from this file'} onClick={() => actions.applyEverywhere(id, 'file', groups, what)}>
          All from this file
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- punch-in

/** the frame of the clip with the part a punch-in shows; click or drag to choose it */
function FramingPicker({ items }: { items: Found[] }) {
  const clip = clipOf(items[0]);
  const item = useEditor((s) => s.media[clip.mediaId]);
  const project = useEditor((s) => s.project)!;
  const [shot, setShot] = useState<HTMLCanvasElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const punch = clip.punch ?? DEFAULT_PUNCH;
  const crop: NonNullable<Transform['crop']> = clip.transform?.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };

  useEffect(() => {
    let alive = true;
    const at = Math.max(clip.in, Math.min(clip.out - 0.05, sourceTime(clip, Math.max(clip.start, useEditor.getState().playhead))));
    if (item) sourceFrame(item, at, 384).then((c) => alive && setShot(c)).catch(() => alive && setShot(null));
    return () => {
      alive = false;
    };
  }, [item?.id, clip.in, item?.status]);

  const width = (item?.width || project.width) * (1 - crop.left - crop.right);
  const height = (item?.height || project.height) * (1 - crop.top - crop.bottom);
  const W = 240, H = Math.round(Math.min(200, Math.max(60, (W * height) / width)));
  const half = 0.5 / punch.zoom;
  const at = (v: number) => Math.max(half, Math.min(1 - half, v));

  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    if (shot) g.drawImage(shot, crop.left * shot.width, crop.top * shot.height, (1 - crop.left - crop.right) * shot.width, (1 - crop.top - crop.bottom) * shot.height, 0, 0, W, H);
    const x = (at(punch.x) - half) * W, y = (at(punch.y) - half) * H, w = W / punch.zoom, h = H / punch.zoom;
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.beginPath();
    g.rect(0, 0, W, H);
    g.rect(x, y, w, h);
    g.fill('evenodd');
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
  }, [shot, punch.x, punch.y, punch.zoom, W, H, crop.left, crop.top, crop.right, crop.bottom]);

  const place = (x: number, y: number) =>
    editItems<Clip>('Punch-in framing', idsOf(items), (c) => {
      if (c.punch) c.punch = { ...c.punch, x: Math.round(at(x) * 1000) / 1000, y: Math.round(at(y) * 1000) / 1000 };
    }, `punch-framing:${idsOf(items).join()}`);
  const drag = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    place((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const move = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    place(at(punch.x) + move[0], at(punch.y) + move[1]);
  };
  return (
    <canvas
      ref={canvas}
      className="framing"
      width={W}
      height={H}
      tabIndex={0}
      role="slider"
      aria-label="Framing: drag, or use the arrow keys"
      aria-valuetext={`${Math.round(punch.x * 100)}% across, ${Math.round(punch.y * 100)}% down`}
      onPointerDown={drag}
      onPointerMove={drag}
      onPointerUp={endGesture}
      onKeyDown={key}
      onBlur={endGesture}
    />
  );
}

export function PunchSection({ items }: { items: Found[] }) {
  const clips = items.map(clipOf);
  const mainClips = useEditor((s) => s.project?.clips.length ?? 0);
  const punched = useEditor((s) => !!s.project && [...s.project.clips, ...(s.project.overlays ?? [])].some((c) => c.punch));
  const on = clips.every((c) => c.punch);
  return (
    <Section title="Punch in" id="punch" modified={clips.some((c) => c.punch)} onReset={() => editItems<Clip>('Remove punch-in', idsOf(items), (c) => void delete c.punch)}>
      <Toggle label="Punch in (show a closer crop)" checked={on} onChange={() => actions.togglePunch(idsOf(items))} tip="Press U" />
      {on && (
        <>
          <ItemSlider<Clip>
            items={items}
            label="Zoom"
            min={1.02}
            max={2}
            typedMax={4}
            step={0.01}
            def={DEFAULT_PUNCH.zoom}
            get={(c) => c.punch?.zoom ?? DEFAULT_PUNCH.zoom}
            set={(c, v) => void (c.punch && (c.punch = { ...c.punch, zoom: v }))}
            {...percent}
          />
          <FramingPicker items={items} />
          <p className="hint">Drag over the picture to choose what stays in view, usually the face.</p>
        </>
      )}
      <button className="btn wide-button" disabled={mainClips < 2} onClick={actions.alternatePunch} data-tip={mainClips < 2 ? 'Needs at least two clips on the main track' : 'Wide, close, wide, close along the main track. One undo step.'}>
        <ZoomIn size={13} /> Alternate punch-in on every other cut
      </button>
      {punched && (
        <button className="btn wide-button" onClick={actions.removeAllPunches}>
          Remove all punch-ins
        </button>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- ducking

/** the video-wide setting that lowers music under speech, offered where the music is */
export function DuckSection() {
  const ducking = useEditor((s) => s.project?.ducking);
  const on = !!ducking?.enabled;
  const amount = ducking?.amount ?? DEFAULT_DUCKING.amount;
  const set = (enabled: boolean, value: number, merge?: string) =>
    useEditor.getState().apply(enabled ? 'Duck under speech' : 'Turn off ducking', (d) => void (d.ducking = { enabled, amount: value }), merge);
  return (
    <Section title="Duck under speech" id="duck">
      <Toggle label="Lower the music while someone speaks" checked={on} onChange={(v) => set(v, amount)} />
      {on && <Slider label="Lower by" value={amount} min={0} max={1} step={0.01} def={DEFAULT_DUCKING.amount} onChange={(v) => set(true, v, 'duck-amount')} onEnd={endGesture} {...percent} />}
      <p className="hint">{on ? 'The line on the music clip shows its level over time. Applies to all music in this video.' : 'Applies to all music in this video.'}</p>
    </Section>
  );
}

// ---------------------------------------------------------------- separate microphone

export function SoundSourceSection({ items }: { items: Found[] }) {
  const media = useEditor((s) => s.media);
  const order = useEditor((s) => s.mediaOrder);
  const busy = actions.useSync((s) => s.busy);
  const [chosen, setChosen] = useState('');
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const clips = items.map(clipOf);
  const video = clips[0].mediaId;
  if (!clips.every((c) => c.mediaId === video) || media[video]?.type !== 'video') return null;
  const from = clips[0].soundFrom;
  const name = media[video]?.name ?? 'the video';

  if (from) {
    const other = media[from.mediaId];
    const nudge = (seconds: number) => actions.nudgeSync(video, seconds);
    return (
      <Section title="Sound from another recording" id="sound-source">
        <p className="source-name" title={other?.name}>
          <Mic size={13} /> {other?.name ?? 'Missing file'}
        </p>
        <p className="hint">{actions.describeOffset(from.offset)} The camera's own sound is not used, in any clip from “{name}”.</p>
        <Field label="Offset (s)" tip="Seconds into the recording at which the camera file starts">
          <CommitInput
            label="Offset in seconds"
            value={from.offset.toFixed(3)}
            onCommit={(text) => {
              const v = Number(text.replace(',', '.'));
              if (Number.isFinite(v)) nudge(v - from.offset);
            }}
          />
        </Field>
        <div className="nudge-row">
          <span>Voice earlier</span>
          <button className="btn" aria-label="Voice earlier by 1 frame" onClick={() => nudge(1 / fps)}>1 frame</button>
          <button className="btn" aria-label="Voice earlier by 10 ms" onClick={() => nudge(0.01)}>10 ms</button>
        </div>
        <div className="nudge-row">
          <span>Voice later</span>
          <button className="btn" aria-label="Voice later by 1 frame" onClick={() => nudge(-1 / fps)}>1 frame</button>
          <button className="btn" aria-label="Voice later by 10 ms" onClick={() => nudge(-0.01)}>10 ms</button>
        </div>
        <button className="btn wide-button" onClick={() => actions.removeSync(video)}>
          Use the camera sound again
        </button>
      </Section>
    );
  }

  const recordings = order.map((id) => media[id]).filter((m) => m && m.type === 'audio' && m.status !== 'processing' && !!m.duration);
  return (
    <Section title="Separate microphone" id="sound-source" closed>
      {!media[video]?.hasAudio ? (
        <p className="hint">This video has no sound of its own, so a recording cannot be lined up with it.</p>
      ) : !recordings.length ? (
        <p className="hint">Recorded the voice separately? Import that file, then line it up here by its sound.</p>
      ) : (
        <>
          <p className="hint">Line a separately recorded file up with this video by its sound. It then replaces the camera sound and stays in step through cuts.</p>
          <Field label="Recording">
            <Select<string> label="Recording" placeholder="Choose a file" value={chosen} onChange={setChosen} options={recordings.map((m) => ({ value: m.id, label: m.name }))} />
          </Field>
          <button className="btn wide-button" disabled={!chosen || busy} onClick={() => void actions.syncBySound([video], chosen)}>
            <AudioLines size={13} /> {busy ? 'Comparing the sound…' : 'Sync by sound'}
          </button>
        </>
      )}
    </Section>
  );
}
