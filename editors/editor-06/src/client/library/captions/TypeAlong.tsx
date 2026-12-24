import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Title } from '@shared/types';
import { playhead, seekTo } from '../../edit/actions';
import * as ops from '../../edit/ops';
import { player } from '../../engine/player';
import { usePlayer } from '../../state/hooks';
import { commit, getProject } from '../../state/store';
import { Button, formatDuration, IconButton, TextArea } from '../../ui';
import { typeAlong } from './state';
import css from './TypeAlong.module.css';

/** People hear a word before they start to type it. */
const REACTION = 0.8;
const SHOWN = 6, BACK = 3;

/** Writing captions while the video plays: Enter ends the caption at the playhead and starts the next one there. */
export function TypeAlong({ captions }: { captions: readonly Title[] }) {
  const [text, setText] = useState(''), playing = usePlayer((s) => s.playing), area = useRef<HTMLTextAreaElement>(null);
  /** End of the last caption, and when the present one was begun. */
  const last = useRef(playhead()), begun = useRef<number | null>(null);
  useEffect(() => { area.current?.focus(); return () => player.pause(); }, []);

  const write = (next: string) => {
    if (begun.current === null && next.trim()) begun.current = playhead();
    if (!next.trim()) begun.current = null;
    setText(next);
  };
  const finish = () => {
    const words = text.trim(), end = playhead();
    if (!words) return;
    const wanted = Math.max(last.current <= end ? last.current : 0, (begun.current ?? end) - REACTION), start = Math.min(wanted, end - 0.3);
    commit('Add caption', (p, ctx) => {
      const from = Math.max(0, start), to = Math.max(end, from + 0.3);
      // What was there before at this place is written anew.
      const old = ops.captionsOf(p).filter((c) => c.start < to - 0.02 && c.end > from + 0.02).map((c) => c.id);
      return ops.addCaptions(old.length ? ops.deleteItems(p, ctx, old, { ripple: false }) : p, ctx, [{ start: from, end: to, text: words }]);
    }, { coalesce: 'type-along', within: 0 });
    last.current = Math.max(end, start + 0.3);
    begun.current = null;
    setText('');
  };
  const play = () => { if (player.state.playing) player.pause(); else player.play(); area.current?.focus(); };
  const back = () => { const to = Math.max(0, playhead() - BACK); seekTo(to); last.current = Math.min(last.current, to); area.current?.focus(); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const use = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (e.key === 'Enter' && !e.shiftKey) use(finish);
    else if (e.key === 'Tab' && !e.shiftKey) use(play);
    else if (e.key === 'ArrowLeft' && e.altKey) use(back);
    else if (e.key === 'Escape') use(() => { if (player.state.playing) player.pause(); else typeAlong(false); });
  };
  const written = captions.filter((c) => c.start < (getProject() ? last.current + 0.05 : 0)).slice(-SHOWN);
  return (
    <div className={css.along}>
      <ol className={css.written} aria-label="Written so far">
        {written.map((c) => <li key={c.id}><span>{formatDuration(c.start, true)}</span><p>{c.text}</p></li>)}
      </ol>
      <TextArea ref={area} label="What is being said" minRows={2} maxRows={4} value={text} onChange={write} onKeyDown={onKeyDown} placeholder={playing ? 'Type what is said' : 'Press Tab to play, then type'} />
      <div className={css.buttons}>
        <Button icon={playing ? Pause : Play} onClick={play}>{playing ? 'Pause' : 'Play'}</Button>
        <IconButton icon={RotateCcw} label="Three seconds back" shortcut="Alt+ArrowLeft" onClick={back} />
        <span className={css.space} />
        <Button variant="primary" onClick={() => typeAlong(false)}>Done</Button>
      </div>
      <dl className={css.keys}>
        <div><dt>Enter</dt><dd>ends the caption here</dd></div>
        <div><dt>Tab</dt><dd>plays and pauses</dd></div>
        <div><dt>Shift+Enter</dt><dd>starts a second line</dd></div>
      </dl>
    </div>
  );
}
