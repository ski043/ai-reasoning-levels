import { Mic, Pause, Play, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clock, seconds } from '../../format.ts';
import { type Sound, addLibrarySound, sounds } from '../../library.ts';
import { useUi } from '../../state/ui.ts';
import { draggable } from './Library.tsx';

export function AudioTab() {
  const [list, setList] = useState<Sound[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    void sounds().then(setList);
    return () => player.current?.pause();
  }, []);

  const listen = (s: Sound) => {
    player.current?.pause();
    if (playing === s.id) return setPlaying(null);
    player.current = new Audio(`/library/${s.file}`);
    player.current.onended = () => setPlaying(null);
    void player.current.play();
    setPlaying(s.id);
  };

  const row = (s: Sound) => (
    <div className="sound" key={s.id} {...draggable('sound', s.id)} data-sound={s.id}>
      <button className="icon" onClick={() => listen(s)} aria-label={`Listen to ${s.name}`}>
        {playing === s.id ? <Pause size={13} /> : <Play size={13} />}
      </button>
      <div>
        <strong>{s.name}</strong>
        <span>
          {s.mood} · {s.duration > 10 ? clock(s.duration) : seconds(s.duration)}
        </span>
      </div>
      <button className="icon" onClick={() => void addLibrarySound(s.id)} aria-label={`Add ${s.name}`} title="Add at the playhead">
        <Plus size={15} />
      </button>
    </div>
  );

  return (
    <div className="panel">
      <button className="wide" onClick={() => useUi.getState().open('record')}>
        <Mic size={16} />
        Record a voice-over
      </button>
      <h3>Music</h3>
      {list.filter((s) => s.kind === 'music').map(row)}
      <p className="hint">Added music fades in and out and lowers itself while someone is speaking. Change that in the inspector.</p>
      <h3>Sound effects</h3>
      {list.filter((s) => s.kind === 'sfx').map(row)}
      <p className="hint">All sounds are made for Kerf and free to use in your videos.</p>
    </div>
  );
}
