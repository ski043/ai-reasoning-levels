import { Download, Film, LoaderCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { frameCount } from '../../../../shared/model.ts';
import { type ExportJob, api } from '../../api.ts';
import { bytes, timecode } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { flush } from '../../state/persist.ts';
import { toast } from '../../state/toasts.ts';
import { Modal } from '../Dialogs.tsx';

type Quality = 'standard' | 'high' | 'max';

const QUALITIES: [Quality, string, string][] = [
  ['standard', 'Standard', 'Smaller file, quick'],
  ['high', 'High', 'Recommended for YouTube'],
  ['max', 'Maximum', 'Largest file, slowest'],
];

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

export function ExportDialog() {
  const project = useEditor((s) => s.project!);
  const [name, setName] = useState(project.name);
  const [quality, setQuality] = useState<Quality>(() => (localStorage.getItem('kerf.quality') as Quality) ?? 'high');
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [starting, setStarting] = useState(false);
  const [offline, setOffline] = useState(false);
  const frames = frameCount(project);

  const refresh = useCallback(async () => {
    try {
      const list = await api.listExports(project.id);
      setJobs(list.reverse());
      setOffline(false);
      return list.some((j) => j.status === 'queued' || j.status === 'running');
    } catch {
      setOffline(true);
      return true;
    }
  }, [project.id]);

  const running = jobs.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!running && !offline) return;
    const timer = setInterval(() => void refresh(), 500);
    return () => clearInterval(timer);
  }, [running, offline, refresh]);

  const start = async () => {
    setStarting(true);
    try {
      if (!(await flush())) throw new Error('Your latest changes have not reached the server yet. Try again in a moment.');
      localStorage.setItem('kerf.quality', quality);
      await api.startExport(project.id, quality, name.trim() || project.name);
      await refresh();
    } catch (e) {
      toast((e as Error).message, 'error', 7000);
    } finally {
      setStarting(false);
    }
  };

  const current = jobs[0];

  return (
    <Modal title="Export video">
      <div className="modal-body">
        <div className="field">
          <label htmlFor="export-name">File name</label>
          <input id="export-name" value={name} onChange={(e) => setName(e.target.value)} />
          <span className="suffix">.mp4</span>
        </div>
        <div className="quality" role="radiogroup" aria-label="Quality">
          {QUALITIES.map(([id, label, note]) => (
            <button key={id} role="radio" aria-checked={quality === id} className={quality === id ? 'on' : ''} onClick={() => setQuality(id)}>
              <strong>{label}</strong>
              <span>{note}</span>
            </button>
          ))}
        </div>
        <p className="specs">
          MP4 · H.264 + AAC · {project.width} × {project.height} · {project.fps} fps · {timecode(frames / project.fps, project.fps)}
        </p>
        <button className="primary big" onClick={() => void start()} disabled={starting || !frames} data-testid="start-export">
          {starting ? <LoaderCircle size={16} className="spin" /> : <Film size={16} />}
          {frames ? 'Export video' : 'The timeline is empty'}
        </button>
        {offline && <p className="warning">The server cannot be reached. Running exports continue there.</p>}

        {jobs.length > 0 && (
          <div className="exports">
            <h3>Exports of this project</h3>
            {jobs.map((job) => (
              <div key={job.id} className={`export-row ${job.status}`} data-testid="export-row" data-status={job.status}>
                <div>
                  <strong>{job.name}.mp4</strong>
                  <span>
                    {job.status === 'queued' && 'Waiting for its turn…'}
                    {job.status === 'running' && `Rendering… ${Math.floor(job.progress * 100)} %`}
                    {job.status === 'done' && `${when(job.finishedAt)} · ${bytes(job.size ?? 0)} · ${job.quality}`}
                    {job.status === 'failed' && (job.error ?? 'Failed')}
                    {job.status === 'cancelled' && 'Cancelled'}
                  </span>
                  {(job.status === 'queued' || job.status === 'running') && (
                    <div className="progress">
                      <i style={{ width: `${job.progress * 100}%` }} />
                    </div>
                  )}
                </div>
                {(job.status === 'queued' || job.status === 'running') && (
                  <button
                    className="wide"
                    onClick={() =>
                      void api
                        .cancelExport(job.id)
                        .catch((e: Error) => toast(e.message, 'error'))
                        .then(refresh)
                    }
                  >
                    Cancel
                  </button>
                )}
                {job.status === 'done' && (
                  <a className={job === current ? 'button primary' : 'button'} href={`/api/exports/${job.id}/file`} download={`${job.name}.mp4`} data-testid="download">
                    <Download size={14} /> Download
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
        {running && <p className="hint">You can close this window and keep editing. The export uses the timeline as it was when you started it.</p>}
      </div>
    </Modal>
  );
}
