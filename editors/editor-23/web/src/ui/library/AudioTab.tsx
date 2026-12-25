import { LoaderCircle, Mic, Monitor, Music, Pause, Play, Plus, Square, Webcam } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.ts';
import { useEditor } from '../../state/store.ts';
import * as ops from '../../state/ops.ts';
import { SFX } from '../../../../shared/sfx.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import { Segmented, Select, Toggle } from '../common/fields.tsx';
import { clock, timecode } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { openRecorder } from '../uiStore.ts';
import { waitForMedia } from '../upload.ts';
import { addMediaToTimeline } from '../edit.ts';
import { addToLibrary } from './projectFiles.ts';
import { captureBlocked } from './capture.ts';
import { cancelVoiceOver, listMicrophones, pauseVoiceOver, startVoiceOver, stopVoiceOver, useVoice } from './voice.ts';

const pending = new Map<string, Promise<MediaItem>>();

/** the library item of a built-in sound, made on first use */
export async function builtInSound(id: string): Promise<MediaItem> {
  const known = loadPref<Record<string, string>>('sfxMedia', {});
  const have = useEditor.getState().media[known[id]];
  if (have) {
    return have.status === 'ready' ? have : waitForMedia(have.id);
  }
  let job = pending.get(id);
  if (!job) {
    job = (async () => {
      let item = await api.generate({ kind: 'sfx', sound: id });
      useEditor.getState().addMediaItem(item);
      savePref('sfxMedia', { ...loadPref('sfxMedia', {}), [id]: item.id });
      if (item.status === 'processing' || !item.duration) item = await waitForMedia(item.id);
      return item;
    })();
    pending.set(id, job);
    void job.finally(() => pending.delete(id)).catch(() => {});
  }
  return job;
}

export async function addBuiltInSound(id: string): Promise<void> {
  const def = SFX.find((s) => s.id === id)!;
  const music = def.group === 'Music';
  try {
    const project = useEditor.getState().project?.id;
    const item = await builtInSound(id);
    addToLibrary(project, [item.id]);
    addMediaToTimeline(item.id, {
      track: 'audio',
      time: useEditor.getState().playhead,
      adjust(d, added) {
        const f = ops.findItem(d, added);
        if (f?.kind !== 'audio') return;
        f.item.role = music ? 'music' : 'sfx';
        f.item.label = def.label.replace(/ \(.*\)$/, '');
        if (music) {
          f.item.volume = 0.45;
          f.item.fadeOut = 2;
        }
      },
    });
  } catch (e) {
    useEditor.getState().toast(e instanceof Error ? e.message : 'The sound could not be made.', 'error');
  }
}

function SoundList({ music }: { music: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const wanted = useRef<string | null>(null);
  // making a sound can take a few seconds: say so, and do not add it twice
  const [adding, setAdding] = useState<string[]>([]);
  const add = async (id: string) => {
    if (adding.includes(id)) return;
    setAdding((a) => [...a, id]);
    await addBuiltInSound(id);
    setAdding((a) => a.filter((x) => x !== id));
  };

  useEffect(() => () => {
    wanted.current = null;
    audio.current?.pause();
  }, []);

  const preview = async (id: string) => {
    if (playing === id) {
      audio.current?.pause();
      setPlaying(null);
      return;
    }
    wanted.current = id;
    setBusy(id);
    try {
      const item = await builtInSound(id);
      if (wanted.current !== id) return;
      audio.current?.pause();
      const el = new Audio(api.mediaUrl(item.id, 'file'));
      el.onended = () => setPlaying(null);
      audio.current = el;
      await el.play();
      setPlaying(id);
    } catch (e) {
      useEditor.getState().toast(e instanceof Error ? e.message : 'The sound could not be played.', 'error');
    } finally {
      setBusy((b) => (b === id ? null : b));
    }
  };

  const list = SFX.filter((s) => (s.group === 'Music') === music);
  const groups = [...new Set(list.map((s) => s.group))];
  return (
    <>
      {groups.map((g) => (
        <section key={g}>
          {!music && <h3 className="caps">{g}</h3>}
          <ul className="sound-list">
            {list
              .filter((s) => s.group === g)
              .map((s) => (
                <li key={s.id} className={playing === s.id ? 'playing' : ''}>
                  <button className="round" onClick={() => void preview(s.id)} aria-label={playing === s.id ? `Stop ${s.label}` : `Listen to ${s.label}`}>
                    {busy === s.id ? <LoaderCircle size={13} className="spin" /> : playing === s.id ? <Pause size={13} /> : <Play size={13} />}
                  </button>
                  <span className="sound-name" onDoubleClick={() => void add(s.id)}>
                    {music && <Music size={13} />}
                    {s.label}
                  </span>
                  <button className="round accent" onClick={() => void add(s.id)} disabled={adding.includes(s.id)} aria-label={`Add ${s.label} at the playhead`} data-tip="Add at playhead">
                    {adding.includes(s.id) ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p className="hint">{music ? 'Music is added quietly and fades out. Turn on ducking in the project settings to lower it under speech.' : 'Sounds are made on this computer and are free to use.'}</p>
    </>
  );
}

function VoicePanel() {
  const v = useVoice();
  const playhead = useEditor((s) => (s.playing || v.phase !== 'idle' ? null : s.playhead));
  const fps = useEditor((s) => s.project?.fps ?? 30);
  useEffect(() => void listMicrophones(), []);
  const active = v.phase !== 'idle';
  const blocked = captureBlocked();
  return (
    <div className="voice-panel">
      <h3 className="caps">Voice-over</h3>
      {v.devices.length > 0 && (
        <Select
          label="Microphone"
          value={v.deviceId || v.devices[0].id}
          options={v.devices.map((d) => ({ value: d.id, label: d.label }))}
          onChange={(deviceId) => useVoice.setState({ deviceId })}
        />
      )}
      <Toggle label="Play the video while I talk" checked={v.playWhile} disabled={active} onChange={(playWhile) => useVoice.setState({ playWhile })} />
      <Toggle label="Silence the speakers meanwhile" tip="Keeps the video's sound out of your microphone. Turn off if you wear headphones." checked={v.mute} disabled={active} onChange={(mute) => useVoice.setState({ mute })} />
      <div className="level-bar" aria-hidden="true">
        <i style={{ width: `${Math.round(Math.sqrt(v.level) * 100)}%` }} />
      </div>
      {v.silent && <p className="error-note" role="alert">No sound from the microphone. Check that it is not muted and that the right one is chosen.</p>}
      {blocked && <p className="error-note">{blocked}</p>}
      {v.phase === 'idle' && !blocked && (
        <button className="btn large primary wide-button" onClick={() => void startVoiceOver()}>
          <Mic size={15} /> Record from {playhead === null ? 'the playhead' : timecode(playhead, fps)}
        </button>
      )}
      {(v.phase === 'arming' || v.phase === 'countdown') && (
        <button className="btn large wide-button" onClick={cancelVoiceOver}>
          {v.phase === 'arming' ? 'Waiting for the microphone… Cancel' : `Starting in ${v.count}… Cancel`}
        </button>
      )}
      {v.phase === 'recording' && (
        <div className="voice-actions">
          <button className="btn large destructive" onClick={() => void stopVoiceOver()}>
            <Square size={13} fill="currentColor" /> Stop · {clock(v.seconds)}
          </button>
          <button className="btn large" onClick={() => pauseVoiceOver(!v.paused)}>
            {v.paused ? <Play size={13} /> : <Pause size={13} />} {v.paused ? 'Resume' : 'Pause'}
          </button>
          <button className="btn large" onClick={cancelVoiceOver}>
            Discard
          </button>
        </div>
      )}
      {v.phase === 'saving' && (
        <button className="btn large wide-button" disabled>
          <LoaderCircle size={14} className="spin" /> Saving your recording…
        </button>
      )}
      {v.error && <p className="error-note">{v.error}</p>}
      <h3 className="caps">Screen and camera</h3>
      <div className="record-grid">
        <button onClick={() => openRecorder('screen')}>
          <Monitor size={20} />
          <span>Screen</span>
        </button>
        <button onClick={() => openRecorder('camera')}>
          <Webcam size={20} />
          <span>Camera</span>
        </button>
        <button onClick={() => openRecorder('both')}>
          <span className="both-icon">
            <Monitor size={20} />
            <Webcam size={12} />
          </span>
          <span>Both</span>
        </button>
      </div>
    </div>
  );
}

export function AudioTab() {
  const [view, setView] = useState(() => loadPref<'sounds' | 'music' | 'record'>('audioView', 'sounds'));
  return (
    <>
      <header className="panel-head">
        <h2>Audio</h2>
      </header>
      <div className="panel-tools">
        <Segmented
          className="wide"
          label="Audio section"
          value={view}
          onChange={(v) => (setView(v), savePref('audioView', v))}
          options={[
            { value: 'sounds', label: 'Sounds' },
            { value: 'music', label: 'Music' },
            { value: 'record', label: 'Record' },
          ]}
        />
      </div>
      <div className="panel-scroll">{view === 'record' ? <VoicePanel /> : <SoundList key={view} music={view === 'music'} />}</div>
    </>
  );
}
