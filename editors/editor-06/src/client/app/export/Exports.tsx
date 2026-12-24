import { AudioLines, CircleSlash, CircleX, Film, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ExportJob } from '@shared/types';
import { isExportOver } from '../../state/store';
import { cx, EmptyState, formatDuration, IconButton, ProgressRing } from '../../ui';
import { clockTime, dayName, fileSize, percentText } from '../words';
import { Detail } from './Detail';
import { isSound } from './form';
import { askToRemove } from './remove';
import { exportName, formatOf } from './start';
import { useThumb } from './thumbs';
import css from './Export.module.css';

const linesOf = (j: ExportJob) => { const short = Math.min(j.width, j.height); return short === 2160 ? '4K' : `${short}p`; };
const whenOf = (t: string) => { const day = dayName(t); return day === 'Today' ? clockTime(t) : `${day}, ${clockTime(t)}`; };
/** "1080p", "MP3", "GIF, 480p" */
const kindOf = (j: ExportJob) => ({ mp4: linesOf(j), gif: `GIF, ${linesOf(j)}`, mp3: 'MP3', wav: 'WAV' })[formatOf(j)];

/** The two lines that tell exports apart: "2:04, part, 1080p" and "48 MB, 16:37". */
export function describeExport(j: ExportJob): [string, string] {
  const state = { queued: 'Waiting', running: percentText(j.progress), done: fileSize(j.size ?? 0), failed: 'Not finished', cancelled: 'Cancelled' }[j.status];
  return [`${formatDuration(j.duration)}${j.options.range ? ', part' : ''}, ${kindOf(j)}`, `${state}, ${whenOf(j.createdAt)}`];
}

interface ExportsProps {
  jobs: ExportJob[];
  chosen: string | null;
  onChoose(id: string): void;
  onAgain(job: ExportJob): void;
  onLeave(): void;
  busy: boolean;
}

/** Everything that was exported from this project, with the chosen one next to the list. */
export function Exports({ jobs, chosen, onChoose, onAgain, onLeave, busy }: ExportsProps) {
  if (!jobs.length) return <EmptyState className={css.empty} title="Nothing has been exported yet" detail="Finished videos stay here, ready to download again." />;
  const job = jobs.find((j) => j.id === chosen) ?? jobs[0], at = jobs.indexOf(job);
  const remove = async (j: ExportJob) => { const next = jobs[at + 1] ?? jobs[at - 1]; if ((await askToRemove(j)) && j === job && next) onChoose(next.id); };
  return (
    <div className={css.exports}>
      <ul
        className={css.list}
        role="listbox"
        aria-label="Exports of this project"
        tabIndex={0}
        aria-activedescendant={`export-${job.id}`}
        onKeyDown={(e) => {
          const next = { ArrowDown: jobs[at + 1], ArrowUp: jobs[at - 1], Home: jobs[0], End: jobs.at(-1) }[e.key];
          if (next || /^(Arrow(Up|Down)|Home|End)$/.test(e.key)) { e.preventDefault(); if (next) onChoose(next.id); }
          if ((e.key === 'Backspace' || e.key === 'Delete') && isExportOver(job)) { e.preventDefault(); void remove(job); }
        }}
      >
        {jobs.map((j) => <Line key={j.id} job={j} on={j === job} onChoose={() => onChoose(j.id)} onRemove={() => void remove(j)} />)}
      </ul>
      <Detail key={job.id} job={job} onAgain={() => onAgain(job)} onRemove={() => void remove(job)} onLeave={onLeave} busy={busy} />
    </div>
  );
}

function Line({ job: j, on, onChoose, onRemove }: { job: ExportJob; on: boolean; onChoose(): void; onRemove(): void }) {
  const line = useRef<HTMLLIElement>(null), [what, state] = describeExport(j);
  useEffect(() => { if (on) line.current?.scrollIntoView({ block: 'nearest' }); }, [on]);
  return (
    <li ref={line} id={`export-${j.id}`} role="option" aria-selected={on} aria-label={`${exportName(j)}, ${what}, ${state}`} className={cx(css.entry, on && css.on)} onClick={onChoose}>
      <ExportPicture job={j} />
      <span className={css.entryWords}><span className={css.entryName}>{exportName(j)}</span><span className={css.entryFacts}>{what}</span><span className={css.entryFacts}>{state}</span></span>
      {isExportOver(j) && <IconButton icon={Trash2} size="s" className={css.entryRemove} tabIndex={-1} label={`Remove ${exportName(j)}`} onClick={(e) => { e.stopPropagation(); onRemove(); }} />}
    </li>
  );
}

/** A small picture of the finished video; for everything else a sign of what became of it. */
export function ExportPicture({ job: j }: { job: ExportJob }) {
  const src = useThumb(j), sound = isSound(formatOf(j));
  return (
    <span className={css.thumb}>
      {src && <img src={src} alt="" draggable={false} />}
      {j.status === 'done' && !src && (sound ? <AudioLines size={16} aria-hidden /> : <Film size={16} aria-hidden />)}
      {j.status === 'failed' && <CircleX size={16} className={css.failed} aria-hidden />}
      {j.status === 'cancelled' && <CircleSlash size={16} aria-hidden />}
      {!isExportOver(j) && <ProgressRing value={j.status === 'queued' ? 0 : j.progress} label="Progress" size={16} className={css.busy} />}
    </span>
  );
}
