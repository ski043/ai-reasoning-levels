import { ChevronDown, ChevronUp, CircleExclamationPoint, RotateCcw, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditor, type Upload } from '../../state/store';
import { cancelAllUploads, cancelUpload, retryUpload, uploadProgress } from '../../state/uploads';
import { Button, FileName, IconButton, ProgressBar, ProgressRing } from '../../ui';
import { fileSize, percentText, plural } from '../words';
import { cancelOpening, openPackage, useOpening } from './packages';
import css from './UploadTray.module.css';

/** Small files are through before anybody could read about them. */
const PATIENCE = 400;

/** What is on its way to the server, in the corner: files for the library, and a project that is opened from a file. */
export function UploadTray() {
  const importing = useDue(useEditor((s) => s.uploads.length > 0)), opening = useDue(useOpening((s) => !!s.opening)), box = useRef<HTMLElement>(null);
  useLift(box, importing || opening);
  if (!importing && !opening) return null;
  return <section ref={box} className={css.tray} aria-label="Imports">{opening && <Package />}{importing && <Imports />}</section>;
}

/** Turns true only when it lasts. */
function useDue(active: boolean): boolean {
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (!active) { setDue(false); return; }
    const t = setTimeout(() => setDue(true), PATIENCE);
    return () => clearTimeout(t);
  }, [active]);
  return due && active;
}

function Package() {
  const opening = useOpening((s) => s.opening);
  if (!opening) return null;
  const { file, loaded, error } = opening, name = file.name.replace(/\.rushes$/i, ''), title = error ? `“${name}” could not be opened` : `Opening “${name}”`, part = file.size ? loaded / file.size : 0;
  return (
    <div className={css.block}>
      <header className={css.head}>
        {error ? <CircleExclamationPoint className={css.alarm} aria-hidden /> : <ProgressRing value={part} label={title} size={16} className={css.ring} />}
        <h2 className={css.title} role="status" title={title}>{title}</h2>
        {!error && <span className={css.percent}>{percentText(part)}</span>}
        {error && <IconButton icon={RotateCcw} size="s" label="Try again" onClick={() => void openPackage(file)} />}
        <IconButton icon={X} size="s" label={error ? 'Dismiss' : 'Cancel opening'} onClick={cancelOpening} />
      </header>
      <p className={error ? css.why : css.how}>{error ?? (part < 1 ? `${fileSize(loaded)} of ${fileSize(file.size)}` : 'Putting the files in their places')}</p>
    </div>
  );
}

/** Progress of everything, and what went wrong, with a way to try again where that can help. */
function Imports() {
  const uploads = useEditor((s) => s.uploads), failed = uploads.filter((u) => u.status === 'failed'), [wide, setWide] = useState(false);
  const again = failed.filter((u) => u.canRetry), progress = uploadProgress(uploads), open = wide || failed.length > 0;
  const title = progress ? `Importing ${plural(progress.files, 'file')}` : `${plural(failed.length, 'file')} could not be imported`;
  return (
    <div className={css.block}>
      <header className={css.head}>
        {progress ? <ProgressRing value={progress.part} label={title} size={16} className={css.ring} /> : <CircleExclamationPoint className={css.alarm} aria-hidden />}
        <h2 className={css.title} role="status">{title}</h2>
        {progress && <span className={css.percent}>{percentText(progress.part)}</span>}
        {failed.length === 0 && <IconButton icon={wide ? ChevronDown : ChevronUp} size="s" label={wide ? 'Show less' : 'Show each file'} aria-expanded={wide} onClick={() => setWide(!wide)} />}
        <IconButton icon={X} size="s" label={progress ? 'Cancel all imports' : 'Dismiss'} onClick={cancelAllUploads} />
      </header>
      {open && <ul className={css.list}>{uploads.map((u) => <Line key={u.id} upload={u} />)}</ul>}
      {again.length > 1 && <footer className={css.foot}><Button size="s" icon={RotateCcw} onClick={() => again.forEach((u) => retryUpload(u.id))}>{again.length === failed.length ? 'Try all again' : `Try ${again.length} again`}</Button></footer>}
    </div>
  );
}

const STATE: Record<Upload['status'], (u: Upload) => string> = {
  queued: () => 'Waiting',
  uploading: (u) => `${fileSize(u.loaded)} of ${fileSize(u.size)}`,
  processing: () => 'Looking into the file',
  done: () => 'Imported',
  // Its name stands above already.
  failed: (u) => (u.error ?? 'This file could not be imported.').replace(`${u.name} cannot be used. `, ''),
};

function Line({ upload: u }: { upload: Upload }) {
  const failed = u.status === 'failed', part = u.status === 'processing' ? null : u.size ? u.loaded / u.size : 0;
  return (
    <li className={css.line}>
      <div className={css.words}>
        <span title={u.name}><FileName name={u.name} className={css.name} /></span>
        <span className={failed ? css.wrong : css.state} role={failed ? 'alert' : undefined}>{STATE[u.status](u)}</span>
        {!failed && u.status !== 'queued' && u.status !== 'done' && <ProgressBar value={part} label={u.name} className={css.bar} />}
      </div>
      {failed && u.canRetry && <IconButton icon={RotateCcw} size="s" label={`Try ${u.name} again`} onClick={() => retryUpload(u.id)} />}
      {u.status !== 'done' && <IconButton icon={X} size="s" label={failed ? `Dismiss ${u.name}` : `Cancel ${u.name}`} onClick={() => cancelUpload(u.id)} />}
    </li>
  );
}

/** Messages stand in the same corner, so they move up. */
function useLift(box: React.RefObject<HTMLElement | null>, shown: boolean) {
  useLayoutEffect(() => {
    const el = box.current, root = document.documentElement.style;
    if (!el || !shown) return;
    const watch = new ResizeObserver(() => root.setProperty('--toast-lift', `${el.offsetHeight + 8}px`));
    watch.observe(el);
    return () => { watch.disconnect(); root.removeProperty('--toast-lift'); };
  }, [box, shown]);
}
