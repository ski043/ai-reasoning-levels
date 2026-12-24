import { CircleExclamationPoint } from 'lucide-react';
import { percentText } from '../app/words';
import { getMedia } from '../state/store';
import { Button, ProgressBar } from '../ui';
import { useSpeech, type Listening } from './state';
import { count, timeLeft } from './words';
import css from './ListeningStrip.module.css';

/** How far the recognition is, at the top of the panels that wait for it; or what went wrong. */
export function ListeningStrip({ listening: l, onCancel, onRetry }: { /** null: it has not begun yet. */ listening: Listening | null; onCancel(): void; onRetry(): void }) {
  const error = useSpeech((s) => (l?.failed.length ? s.known[l.failed[0]]?.error : null));
  if (l && !l.files.length) {
    return (
      <section className={css.strip} role="alert">
        <p className={css.line}><CircleExclamationPoint size={14} className={css.alarm} aria-hidden /><span className={css.error}>{error ?? `${getMedia(l.failed[0])?.name ?? 'A file'} could not be understood.`}</span></p>
        <div className={css.buttons}><Button size="s" onClick={onRetry}>Try again</Button><Button size="s" variant="quiet" onClick={onCancel}>Dismiss</Button></div>
      </section>
    );
  }
  // The first part of a file takes a moment, in which nothing would move.
  const part = l?.now && l.part > 0 ? l.part : null, rest = (l?.files.length ?? 0) - 1;
  return (
    <section className={css.strip} aria-label="Listening">
      <p className={css.line}>
        <span className={css.name}>{l?.now ? `Listening to ${getMedia(l.now)?.name ?? 'your file'}` : 'Getting ready'}</span>
        <Button size="s" variant="quiet" className={css.cancel} onClick={onCancel}>Cancel</Button>
      </p>
      <ProgressBar value={part} label="Listening" />
      <p className={css.detail}><span>{[part !== null && percentText(part), rest > 0 && count(rest, 'more file')].filter(Boolean).join(', ')}</span><span>{l?.left != null && timeLeft(l.left)}</span></p>
    </section>
  );
}
