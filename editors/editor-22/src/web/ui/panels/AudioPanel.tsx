// Music and sound: imported audio, built-in sound effects, voiceover, ducking.
import { useEffect, useRef, useState } from 'react';
import { Mic, Music, Pause, Play, Plus, Upload } from 'lucide-react';
import type { AudioClip } from '../../../shared/model.ts';
import { formatClock } from '../../../shared/time.ts';
import { edit, get, setModal, toast, useStore } from '../../store.ts';
import { addMediaToTimeline, importFiles, pickFiles, playhead } from '../../actions.ts';
import { uploadMedia, urls } from '../../api.ts';
import { upsertMedia } from '../../sync.ts';
import { startDrag } from '../../timeline/dnd.ts';
import { Button, IconButton, Slider } from '../controls.tsx';
import { Uploads } from './MediaPanel.tsx';

interface Effect {
  id: string;
  name: string;
  duration: number;
}

let effectCache: Effect[] | null = null;
const importing = new Set<string>();

async function addEffect(effect: Effect): Promise<void> {
  if (importing.has(effect.id)) return;
  importing.add(effect.id);
  try {
    const name = `${effect.name} (effect).wav`;
    let media = Object.values(get().media).find((m) => m.name === name);
    if (!media) {
      const blob = await (await fetch(`/sfx/${effect.id}.wav`)).blob();
      media = await uploadMedia(blob, name, () => {}).done;
      upsertMedia(media);
    }
    const end = addMediaToTimeline(media.id, { time: playhead(), target: 'audio' });
    if (end != null) {
      const id = get().selection[0];
      edit('Add sound', (p) => {
        const c = p.audio.find((a) => a.id === id);
        if (c) c.tag = 'sfx';
      }, { merge: `sfx-${id}` });
    }
  } catch (err) {
    toast((err as Error).message, 'error');
  } finally {
    importing.delete(effect.id);
  }
}

export function AudioPanel() {
  const media = useStore((s) => s.media);
  const data = useStore((s) => s.data)!;
  const [effects, setEffects] = useState<Effect[]>(effectCache ?? []);
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!effectCache) {
      void fetch('/sfx/index.json')
        .then((r) => r.json())
        .then((list: Effect[]) => setEffects((effectCache = list)));
    }
    return () => player.current?.pause();
  }, []);

  const preview = (key: string, src: string) => {
    player.current?.pause();
    if (playing === key) {
      setPlaying(null);
      return;
    }
    const audio = new Audio(src);
    player.current = audio;
    audio.onended = () => setPlaying(null);
    void audio.play();
    setPlaying(key);
  };

  const sounds = Object.values(media)
    .filter((m) => m.type === 'audio' && !m.name.endsWith(' (effect).wav'))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const ducked = data.audio.filter((a) => a.duck);
  const musicOnTimeline = data.audio.filter((a) => a.tag === 'music');

  return (
    <>
      <div className="panel-header">
        <h3>Audio</h3>
        <Button variant="primary" icon={Upload} onClick={() => void pickFiles('audio/*,video/*,.m4a,.flac,.ogg,.opus').then((files) => void (files.length && importFiles(files)))}>
          Import
        </Button>
      </div>
      <div className="panel-body">
        <Uploads />
        <Button icon={Mic} onClick={() => setModal({ type: 'record', mode: 'voice' })}>
          Record voiceover
        </Button>

        <div className="group-title">Music and sounds</div>
        {!sounds.length && <p className="panel-note">Import a song or a recording, then add it to the timeline.</p>}
        <div className="list">
          {sounds.map((m) => (
            <div key={m.id} className="list-row" draggable onDragStart={(e) => startDrag(e, { kind: 'media', id: m.id })}>
              <IconButton icon={playing === m.id ? Pause : Play} size={14} label={`Play ${m.name}`} onClick={() => preview(m.id, urls.file(m.id))} />
              <span className="main">{m.name}</span>
              <span className="meta">{formatClock(m.duration ?? 0)}</span>
              <IconButton icon={Plus} size={14} label={`Add ${m.name}`} onClick={() => addMediaToTimeline(m.id, { time: playhead(), target: 'audio' })} />
            </div>
          ))}
        </div>

        {(musicOnTimeline.length > 0 || ducked.length > 0) && (
          <>
            <div className="group-title">Auto-duck</div>
            <p className="panel-note">Lowers music while somebody is speaking.</p>
            <Button
              icon={Music}
              onClick={() => {
                const on = !musicOnTimeline.every((a) => a.duck);
                edit(on ? 'Duck music' : 'Stop ducking', (p) => {
                  for (const a of p.audio as AudioClip[]) {
                    if (a.tag !== 'music') continue;
                    if (on) a.duck = true;
                    else delete a.duck;
                  }
                });
                toast(on ? 'Music now makes room for speech.' : 'Ducking off.');
              }}
              disabled={!musicOnTimeline.length}
            >
              {musicOnTimeline.length && musicOnTimeline.every((a) => a.duck) ? 'Turn ducking off' : 'Duck all music'}
            </Button>
            <Slider label="How much quieter" value={data.duckAmount ?? 0.72} min={0} max={1} scale={100} suffix="%" reset={0.72} onChange={(v, gesture) => edit('Ducking', (p) => void (p.duckAmount = v), { merge: gesture })} />
          </>
        )}

        <div className="group-title">Sound effects</div>
        <div className="list">
          {effects.map((e) => (
            <div key={e.id} className="list-row">
              <IconButton icon={playing === e.id ? Pause : Play} size={14} label={`Play ${e.name}`} onClick={() => preview(e.id, `/sfx/${e.id}.wav`)} />
              <span className="main">{e.name}</span>
              <span className="meta">{e.duration.toFixed(1)} s</span>
              <IconButton icon={Plus} size={14} label={`Add ${e.name}`} onClick={() => void addEffect(e)} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
