import { CircleExclamationPoint } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Select, Row } from '../../ui';
import css from './parts.module.css';

/** What went wrong, with a way to try again. */
export function Problem({ text, onRetry }: { text: string; onRetry?(): void }) {
  return (
    <div className={css.problem} role="alert">
      <CircleExclamationPoint size={16} aria-hidden />
      <div><p>{text}</p>{onRetry && <Button size="s" onClick={onRetry}>Try again</Button>}</div>
    </div>
  );
}

/** Which microphone or camera. Their names are only known once one of them may be used; `known` changes then. */
export function DeviceRow({ label, kind, value, known, onChange }: { label: string; kind: 'audioinput' | 'videoinput'; value: string; known: unknown; onChange(id: string): void }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let gone = false;
    const look = () => void media.enumerateDevices().then((all) => { if (!gone) setDevices(all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.label)); });
    look();
    media.addEventListener('devicechange', look);
    return () => { gone = true; media.removeEventListener('devicechange', look); };
  }, [kind, known]);
  const options = [{ value: 'standard', label: 'System default' }, ...devices.map((d) => ({ value: d.deviceId, label: d.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/, '') }))];
  return <Row label={label}><Select value={options.some((o) => o.value === value) ? value : 'standard'} options={options} onChange={(id) => onChange(id === 'standard' ? '' : id)} width="100%" /></Row>;
}

const QUIET = 0.05, LOUD = 0.9, FLOOR = -54;
const share = (v: number) => (v > 0 ? Math.min(1, Math.max(0, 1 - (20 * Math.log10(v)) / FLOOR)) : 0);

/** How loud it is right now, and whether that is good. */
export function LevelBar({ read, active }: { read(): number; active: boolean }) {
  const bar = useRef<HTMLSpanElement>(null), [word, setWord] = useState('');
  useEffect(() => {
    if (!active) { setWord(''); return; }
    let raf = 0, shown = 0, top = 0, said = performance.now();
    const follow = (now: number) => {
      raf = requestAnimationFrame(follow);
      const v = read();
      shown = Math.max(share(v), shown - 0.02);
      top = Math.max(top, v);
      bar.current!.style.width = `${shown * 100}%`;
      bar.current!.dataset.level = v >= LOUD ? 'loud' : 'fine';
      if (now - said < 900) return;
      setWord(top >= LOUD ? 'Too loud, move away a little' : top < 0.004 ? 'Nothing to hear' : top < QUIET ? 'Quiet, come closer or speak up' : 'Good level');
      top = 0;
      said = now;
    };
    raf = requestAnimationFrame(follow);
    return () => { cancelAnimationFrame(raf); if (bar.current) bar.current.style.width = '0'; };
  }, [active, read]);
  return (
    <div className={css.level}>
      <div className={css.track} role="img" aria-label="Level of the microphone"><span ref={bar} className={css.fill} /></div>
      <span className={css.word}>{active ? word || 'Listening' : 'The microphone is off'}</span>
    </div>
  );
}
