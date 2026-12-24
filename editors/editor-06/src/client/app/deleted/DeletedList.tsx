import { Clapperboard, FileAudio, FileVideo, Image, type LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, FileName } from '../../ui';
import { fileSize, timeAgo } from '../words';
import { bringItBack, type Deleted } from './deleted';
import css from './DeletedList.module.css';

const ICONS: Record<Deleted['kind'], LucideIcon> = { project: Clapperboard, video: FileVideo, audio: FileAudio, image: Image };
const KINDS: Record<Deleted['kind'], string> = { project: 'Project', video: 'Video', audio: 'Sound', image: 'Picture' };

/** Projects and files that can still come back. Nothing at all when there are none. */
export function DeletedList({ items }: { items: readonly Deleted[] }) {
  const [busy, setBusy] = useState<string | null>(null), list = useRef<HTMLUListElement>(null);
  if (!items.length) return null;
  const back = async (x: Deleted, at: number) => {
    setBusy(x.id);
    const done = await bringItBack(x);
    setBusy(null);
    // The line goes, and whoever works with the keyboard goes on with the next one.
    if (done) requestAnimationFrame(() => { const buttons = list.current?.querySelectorAll('button'); buttons?.[Math.min(at + 1, buttons.length - 1)]?.focus(); });
  };
  return (
    <section className={css.section} aria-label="Deleted in the last 24 hours">
      <h2 className={css.title}>Deleted in the last 24 hours</h2>
      <ul ref={list}>
        {items.map((x, i) => {
          const Icon = ICONS[x.kind];
          return (
            <li key={x.id} className={css.line}>
              <Icon size={16} className={css.icon} aria-hidden />
              <span className={css.words}>
                <span className={css.name} title={x.name}><FileName name={x.name} /></span>
                <span className={css.facts}>{KINDS[x.kind]}{x.size === undefined ? '' : `, ${fileSize(x.size)}`}, deleted {timeAgo(x.deletedAt)}</span>
              </span>
              <Button size="s" busy={busy === x.id} aria-label={`Bring back ${x.name}`} onClick={() => void back(x, i)}>Bring back</Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
