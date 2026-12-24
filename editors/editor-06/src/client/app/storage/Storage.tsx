import { Download, HardDrive, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ExportJob, StorageInfo } from '@shared/types';
import { api, messageOf, urls } from '../../state/api';
import { isExportOver, notify, useEditor } from '../../state/store';
import { Button, confirm, cx, Dialog, EmptyState, IconButton, Skeleton } from '../../ui';
import { useDeleted } from '../deleted/deleted';
import { DeletedList } from '../deleted/DeletedList';
import type { DialogPartProps } from '../dialog-state';
import { describeExport, ExportPicture } from '../export/Exports';
import { askToRemove, bytesOf, removeExports } from '../export/remove';
import { exportName, formatOf, safeName } from '../export/start';
import { keepTrying } from '../keep-trying';
import { download } from '../notices';
import { fileSize, plural } from '../words';
import { stepOf } from './room';
import css from './Storage.module.css';

/** What Rushes keeps on the disk of the server, and what can go. */
export function Storage({ open, onClose }: DialogPartProps) {
  const [info, setInfo] = useState<StorageInfo | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const all = useEditor((s) => s.exports), finished = useMemo(() => Object.values(all).filter(isExportOver).sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || b.createdAt.localeCompare(a.createdAt)), [all]);
  const [turn, setTurn] = useState(0), deleted = useDeleted(turn), again = () => setTurn((n) => n + 1);
  // Removing an export or bringing something back, here or anywhere else, changes the numbers.
  useEffect(() => keepTrying(api.storage, (s) => { setInfo(s); setError(null); }, setError), [turn, finished.length, deleted.length]);
  const empty = async () => {
    if (!info || !(await confirm({ title: `Delete ${plural(info.trash.count, 'file')} for good?`, detail: `This frees ${fileSize(info.trash.bytes)}. Undo cannot bring the files back after that, and earlier versions of projects that use them lose those clips.`, action: 'Delete for good', tone: 'danger' }))) return;
    setBusy(true);
    try { setInfo(await api.emptyTrash()); again(); } catch (e) { notify({ kind: 'error', text: `The deleted files are still there. ${messageOf(e)}` }); } finally { setBusy(false); }
  };
  const removeAll = async () => {
    if (await confirm({ title: `Remove all ${plural(finished.length, 'finished export')}?`, detail: `This frees ${fileSize(bytesOf(finished))}. What you downloaded stays, and so do the projects.`, action: 'Remove all', tone: 'danger' })) await removeExports(finished);
  };
  return (
    <Dialog open={open} onOpenChange={onClose} title="Storage" description="What Rushes keeps on the disk of the computer it runs on." size="m" footer={<Button size="l" onClick={onClose}>Done</Button>}>
      {error && !info && <EmptyState tone="error" title="This could not be loaded" detail={error} action={<Button onClick={again}>Try again</Button>} />}
      {!info && !error && <div className={css.waiting}><Skeleton height={12} /><Skeleton height={140} /></div>}
      {info && (
        <div className={css.sheet}>
          <Bar info={info} />
          <ul className={css.lines}>
            <Line name="Files in the library" bytes={info.media.bytes} text={plural(info.media.count, 'file')} />
            <Line name="Previews" bytes={info.previews.bytes} text="Smaller copies, so that playback is smooth. Rushes looks after them by itself." />
            <Line name="Finished exports" bytes={info.exports.bytes} text={info.exports.count ? plural(info.exports.count, 'file') : 'None'} />
            <Line name="Deleted files" bytes={info.trash.bytes} text={info.trash.count ? `${plural(info.trash.count, 'file')}. They go by themselves after 24 hours, or when an earlier version of a project no longer uses them.` : 'None'}>
              {info.trash.count > 0 && <Button size="s" busy={busy} onClick={() => void empty()}>Empty now</Button>}
            </Line>
          </ul>
          <DeletedList items={deleted} />
          <section className={css.finished} aria-label="Finished exports of all projects">
            <header><h3>Finished exports of all projects</h3>{finished.length > 1 && <Button size="s" variant="quiet" onClick={() => void removeAll()}>Remove all</Button>}</header>
            {!finished.length && <p className={css.none}>There are none. Finished videos stay here until you remove them.</p>}
            <ul>{finished.map((j) => <Finished key={j.id} job={j} />)}</ul>
          </section>
        </div>
      )}
    </Dialog>
  );
}

/** The disk as a line: what Rushes uses, everything else, and what is free. */
function Bar({ info }: { info: StorageInfo }) {
  const share = (bytes: number) => `${(bytes / Math.max(1, info.total)) * 100}%`, own = info.media.bytes + info.previews.bytes + info.exports.bytes + info.trash.bytes, short = stepOf(info.free) > 0;
  return (
    <div className={css.disk}>
      <p className={css.free}><HardDrive size={16} aria-hidden /><span><strong className={cx(short && css.short)}>{fileSize(info.free)} free</strong> of {fileSize(info.total)}. Rushes uses {fileSize(own)}.</span></p>
      <div className={css.bar} aria-hidden>
        <span className={css.own} style={{ width: share(own) }} />
        <span className={css.others} style={{ width: share(Math.max(0, info.total - info.free - own)) }} />
      </div>
      {short && <p className={css.short}>Room is getting short. Large imports and exports may fail.</p>}
    </div>
  );
}

function Line({ name, bytes, text, children }: { name: string; bytes: number; text: string; children?: ReactNode }) {
  return (
    <li className={css.line}>
      <span className={css.words}>{name}<span>{text}</span></span>
      {children}
      <span className={css.size}>{fileSize(bytes)}</span>
    </li>
  );
}

function Finished({ job: j }: { job: ExportJob }) {
  const [what, state] = describeExport(j), name = exportName(j), project = j.projectName || 'Untitled';
  return (
    <li className={css.export}>
      <ExportPicture job={j} />
      <span className={css.words}>{name}<span>{project === name ? '' : `${project}, `}{what}, {state}</span></span>
      {j.status === 'done' && <IconButton icon={Download} label={`Download ${name}`} onClick={() => download(urls.exportFile(j.id, true), `${safeName(name)}.${formatOf(j)}`)} />}
      <IconButton icon={Trash2} label={`Remove ${name}`} onClick={() => void askToRemove(j)} />
    </li>
  );
}
