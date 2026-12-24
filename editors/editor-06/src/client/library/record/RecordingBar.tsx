import { useEffect, useRef } from 'react';
import { Button, formatDuration, pressWithoutFocus } from '../../ui';
import { capturedSeconds, stopCapture, useCapture } from './capture';
import css from './RecordingBar.module.css';
import { recordedSeconds, stopVoice, useVoice } from './voice';

/** Reminds that a recording goes on when its panel is not open. */
export function RecordingBar({ onOpen }: { onOpen(): void }) {
  const voice = useVoice((s) => s.phase === 'recording'), capture = useCapture((s) => s.phase === 'recording'), time = useRef<HTMLSpanElement>(null), on = voice || capture;
  useEffect(() => {
    if (!on) return;
    const follow = () => { time.current!.textContent = formatDuration(voice ? recordedSeconds() : capturedSeconds()); }, timer = setInterval(follow, 250);
    follow();
    return () => clearInterval(timer);
  }, [on, voice]);
  if (!on) return null;
  return (
    <div className={css.bar} role="status">
      <button type="button" className={css.what} onMouseDown={pressWithoutFocus} onClick={onOpen}><i aria-hidden />Recording <span ref={time} className={css.time} /></button>
      <Button size="s" onClick={() => void (voice ? stopVoice() : stopCapture())}>Stop</Button>
    </div>
  );
}
