import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { AudioLines } from 'lucide-react';
import type { MediaItem } from '@shared/types';
import { player } from '../../../engine/player';
import { messageOf, urls } from '../../../state/api';
import { nativeTransport, preparedTransport, type Transport } from './transport';
import css from './FilePlayer.module.css';

interface Way { way: 'native' | 'prepared'; /** Where to begin, and whether it runs already. */ at: number; plays: boolean }
/** Seconds after which the browser must have decoded some sound. */
const SOUND_BY = 0.4;

/** Shows a file large. The browser plays what it knows; other formats run from the prepared data. */
export function FilePlayer({ media: m, start = 0, ref }: { media: MediaItem; start?: number; ref: Ref<Transport | null> }) {
  const element = useRef<HTMLVideoElement & HTMLAudioElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [{ way, at, plays }, setWay] = useState<Way>({ way: 'native', at: start, plays: false }), [problem, setProblem] = useState<string | null>(null), [transport, setTransport] = useState<Transport | null>(null);
  useImperativeHandle<Transport | null, Transport | null>(ref, () => transport, [transport]);

  const usePrepared = () => { const el = element.current; setWay({ way: 'prepared', at: el?.currentTime || start, plays: !!el && !el.paused }); };

  useEffect(() => {
    if (m.type === 'image') return;
    player.pause();
    const failed = (e: unknown) => { if (way === 'native') usePrepared(); else setProblem(messageOf(e)); };
    const t = way === 'native' ? nativeTransport(element.current!, urls.mediaFile(m.id), failed) : preparedTransport(m, canvas.current, failed);
    if (way === 'native') element.current!.volume = player.state.volume;
    t.seek(at);
    if (plays) t.play();
    setTransport(t);
    return () => { t.close(); setTransport(null); };
  }, [m.id, way]);

  // A video whose picture the browser cannot decode still loads when it knows the sound.
  const checkPicture = () => { if (m.type === 'video' && !element.current?.videoWidth) usePrepared(); };
  /** The other way round: a picture that would play without its sound. Only some browsers tell. */
  const checkSound = () => {
    const el = element.current as (HTMLMediaElement & { webkitAudioDecodedByteCount?: number }) | null;
    if (el && m.hasAudio && el.currentTime - at > SOUND_BY && el.webkitAudioDecodedByteCount === 0) usePrepared();
  };
  const toggle = () => { if (transport?.playing) transport.pause(); else transport?.play(); };
  return (
    <div className={css.stage} data-way={way} data-type={m.type}>
      {m.type === 'image' ? <img src={urls.image(m.id)} alt={m.name} className={css.picture} />
        : way === 'prepared' ? (m.type === 'video' ? <canvas ref={canvas} className={css.picture} onClick={toggle} /> : <AudioLines size={32} className={css.icon} aria-hidden />)
        : m.type === 'video' ? <video ref={element} className={css.picture} playsInline preload="auto" onLoadedData={checkPicture} onTimeUpdate={checkSound} onError={usePrepared} onClick={toggle} />
        : <><AudioLines size={32} className={css.icon} aria-hidden /><audio ref={element} preload="auto" onError={usePrepared} /></>}
      {problem && <p className={css.problem} role="alert">{problem}</p>}
    </div>
  );
}
