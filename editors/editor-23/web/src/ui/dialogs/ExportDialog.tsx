// Render the video and follow the jobs: progress, cancel, download, remove.
import { Check, Download, Film, LoaderCircle, Trash2, TriangleAlert, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api.ts';
import type { ListedExport } from '../../api.ts';
import { useEditor } from '../../state/store.ts';
import { projectDuration } from '../../../../shared/timeline.ts';
import type { ExportOptions } from '../../../../shared/types.ts';
import { Field, Segmented, Toggle } from '../common/fields.tsx';
import { Modal } from '../common/Modal.tsx';
import { canNotify, cancelExport, fileNameOf, isActive, missingCount, refreshExports, removeExport, setNotify, startExport, timeLeft, useExports } from '../exports.ts';
import { clock, fileSize } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { safeFileName } from '../srt.ts';
import { openProjects } from '../top/ProjectsDialog.tsx';
import { when } from '../top/when.ts';
import { closeDialog } from '../uiStore.ts';
import { pictureGaps, reportGaps } from './gaps.ts';

type Resolution = 'project' | '720' | '1080' | '2160';
type Quality = NonNullable<ExportOptions['quality']>;

const BITS_PER_PIXEL: Record<Quality, number> = { high: 0.14, standard: 0.085, small: 0.045 };
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/** "1080p" counts the shorter side, so vertical video works the same way */
function dimensions(width: number, height: number, res: Resolution) {
  if (res === 'project') return { width, height, option: undefined as number | undefined };
  const k = Number(res) / Math.min(width, height);
  const h = even(height * k);
  return { width: even(width * k), height: h, option: h === height ? undefined : h };
}

interface JobProps {
  job: ListedExport;
  /** the newest finished one */
  latest: boolean;
  /** the video it is of, in a list of all of them */
  from?: string;
  onCancel(): void;
  onRemove(): void;
}

export function ExportJob({ job, latest, from, onCancel, onRemove }: JobProps) {
  const name = fileNameOf(job);
  const active = isActive(job);
  const made = when(job.finishedAt ?? job.createdAt);
  const facts = [job.width && job.height ? `${job.width}×${job.height}` : null, job.duration ? clock(job.duration) : null, job.size ? fileSize(job.size) : null].filter(Boolean);
  return (
    <li className={`export-job ${job.status}`}>
      <span className="export-icon">
        {job.status === 'done' ? <Check size={16} /> : job.status === 'failed' ? <TriangleAlert size={16} /> : job.status === 'cancelled' ? <X size={16} /> : <LoaderCircle size={16} className="spin" />}
      </span>
      <div className="export-text">
        <strong title={name}>
          <span>{name}</span>
          {latest && <em className="export-latest">Latest</em>}
        </strong>
        <small>
          {job.status === 'queued' && `Waiting to start · asked for ${when(job.createdAt)}`}
          {job.status === 'running' && [`Rendering… ${Math.round(job.progress * 100)}%`, timeLeft(job.eta)].filter(Boolean).join(' · ')}
          {job.status === 'done' && [`Rendered ${made}`, ...facts].join(' · ')}
          {job.status === 'failed' && `${job.error ?? 'Failed'} (${made})`}
          {job.status === 'cancelled' && `Cancelled ${made}`}
        </small>
        {from && <small className="export-from">From {from}</small>}
        {active && (
          <div className="progress" role="progressbar" aria-label={`Exporting ${name}`} aria-valuenow={Math.round(job.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${Math.max(2, job.progress * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="export-actions">
        {job.status === 'done' && (
          <a className="btn primary" href={api.exportFileUrl(job.id)} download={name}>
            <Download size={14} /> Download
          </a>
        )}
        {active ? (
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
        ) : (
          <button className="btn ghost icon" aria-label={`Remove ${name} (${made})`} data-tip="Remove from the list and delete the file" onClick={onRemove}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </li>
  );
}

/** black stretches in what is about to be exported */
function Gaps({ from, to }: { from: number; to: number }) {
  const project = useEditor((s) => s.project)!;
  const reports = reportGaps(project, pictureGaps(project, from, to), from, to, projectDuration(project));
  if (!reports.length) return null;
  const goTo = (t: number) => {
    closeDialog();
    useEditor.getState().select([]);
    useEditor.getState().seek(t);
  };
  return (
    <div className="export-gaps" role="status">
      {reports.slice(0, 3).map(({ gap, text, fix }) => (
        <p key={gap.start} className="notice">
          <TriangleAlert size={14} />
          <span>{text}</span>
          {fix && (
            <button type="button" className="btn" onClick={fix.run}>
              {fix.label}
            </button>
          )}
          <button type="button" className="link" onClick={() => goTo(gap.start)}>
            Go there
          </button>
        </p>
      ))}
      {reports.length > 3 && <p className="hint">And {reports.length - 3} more places without a picture.</p>}
    </div>
  );
}

export function ExportDialog() {
  const project = useEditor((s) => s.project)!;
  const saveStatus = useEditor((s) => s.saveStatus);
  const jobs = useExports((s) => (s.projectId === project.id ? s.list : []));
  const [name, setName] = useState(() => safeFileName(project.name));
  const [res, setRes] = useState<Resolution>(() => loadPref('exportRes', 'project' as Resolution));
  const [quality, setQuality] = useState<Quality>(() => loadPref('exportQuality', 'high' as Quality));
  const [starting, setStarting] = useState(false);
  const notify = useExports((s) => s.notify);
  const total = projectDuration(project);
  const inPoint = useEditor((s) => s.inPoint);
  const outPoint = useEditor((s) => s.outPoint);
  const marked = (() => {
    if (inPoint === null && outPoint === null) return null;
    const start = Math.max(0, inPoint ?? 0), end = Math.min(total, outPoint ?? total);
    return end - start >= 1 / project.fps - 1e-6 ? { start, end } : null;
  })();
  const [part, setPart] = useState<'all' | 'range'>('all');
  const range = part === 'range' ? marked : null;
  const duration = range ? range.end - range.start : total;
  const size = dimensions(project.width, project.height, res);
  const bytes = ((size.width * size.height * project.fps * BITS_PER_PIXEL[quality] + 192_000) * duration) / 8;
  const sorted = [...jobs].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const missing = useEditor((s) => missingCount(project, s.media));
  const latest = sorted.find((job) => job.status === 'done')?.id;

  useEffect(() => {
    void refreshExports(project.id);
  }, [project.id]);

  const start = async () => {
    setStarting(true);
    savePref('exportRes', res);
    savePref('exportQuality', quality);
    await startExport({ height: size.option, quality, name: safeFileName(name || project.name), ...(range ? { range } : {}) });
    setStarting(false);
  };

  return (
    <Modal title="Export video" onClose={closeDialog} width={620} className="export-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (duration > 0 && !starting) void start();
        }}
      >
        <Field label="File name">
          <div className="suffix-input">
            <input data-autofocus autoFocus className="input" aria-label="File name" value={name} maxLength={120} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
            <span>.mp4</span>
          </div>
        </Field>
        {marked && (
          <Field label="What">
            <Segmented
              className="wide"
              label="What to export"
              value={part}
              onChange={setPart}
              options={[
                { value: 'all', label: 'Whole video' },
                { value: 'range', label: `Marked range (${clock(marked.start)} to ${clock(marked.end)})`, tip: 'Only what lies between the in and out points' },
              ]}
            />
          </Field>
        )}
        <Field label="Resolution">
          <Segmented
            className="wide"
            label="Resolution"
            value={res}
            onChange={setRes}
            options={[
              { value: 'project', label: 'Project' },
              { value: '720', label: '720p' },
              { value: '1080', label: '1080p' },
              { value: '2160', label: '4K' },
            ]}
          />
        </Field>
        <Field label="Quality">
          <Segmented
            className="wide"
            label="Quality"
            value={quality}
            onChange={setQuality}
            options={[
              { value: 'high', label: 'High', tip: 'Best for uploading to YouTube' },
              { value: 'standard', label: 'Standard' },
              { value: 'small', label: 'Small', tip: 'Small file for messages and drafts' },
            ]}
          />
        </Field>
        <div className="export-summary">
          <span>
            <Film size={14} /> MP4 (H.264 + AAC) · {size.width}×{size.height} · {project.fps} fps · {clock(duration)}
          </span>
          {duration > 0 && <span className="dim">about {fileSize(bytes)}</span>}
        </div>
        {missing > 0 && (
          <p className="notice">
            <TriangleAlert size={14} /> {missing === 1 ? 'One item points to a file that no longer exists' : `${missing} items point to files that no longer exist`}. Replace or delete them before exporting.
          </p>
        )}
        {total > 0 && <Gaps from={range?.start ?? 0} to={range?.end ?? total} />}
        {saveStatus === 'offline' && (
          <p className="notice">
            <TriangleAlert size={14} /> The server is not reachable, so the latest changes cannot be saved yet.
          </p>
        )}
        <button type="submit" className="btn primary large wide-button" disabled={!(duration > 0) || starting || missing > 0}>
          {starting ? <LoaderCircle size={16} className="spin" /> : <Upload size={16} />}
          {duration > 0 ? (starting ? 'Starting…' : 'Export') : 'Add something to the timeline first'}
        </button>
        {canNotify() && <Toggle label="Notify me when it is done" checked={notify} onChange={(on) => void setNotify(on)} tip="A browser notification, if you are in another tab or window by then" />}
      </form>
      {sorted.length > 0 && (
        <>
          <h3 className="caps">Exports of this project</h3>
          <ul className="export-list">
            {sorted.map((job) => (
              <ExportJob key={job.id} job={job} latest={job.id === latest} onCancel={() => void cancelExport(job.id)} onRemove={() => void removeExport(job.id)} />
            ))}
          </ul>
        </>
      )}
      <button type="button" className="link export-all" onClick={() => openProjects('exports')}>
        Exports of all projects
      </button>
    </Modal>
  );
}
