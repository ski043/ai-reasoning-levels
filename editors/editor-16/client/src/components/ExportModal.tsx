import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect } from 'react';
import { formatShortDuration, getProjectDuration } from '@shared/timelineMath';
import { getExportDownloadUrl } from '../api';
import { useEditorStore } from '../store/editorStore';

export function ExportModal() {
  const open = useEditorStore((s) => s.exportModalOpen);
  const setOpen = useEditorStore((s) => s.setExportModalOpen);
  const project = useEditorStore((s) => s.project);
  const exportsList = useEditorStore((s) => s.exports);
  const triggerExport = useEditorStore((s) => s.triggerExport);
  const pollExport = useEditorStore((s) => s.pollExport);
  const cancelExportJob = useEditorStore((s) => s.cancelExportJob);

  // Poll any queued or running exports every 500ms while modal is open
  useEffect(() => {
    if (!open) return;
    const activeJobs = exportsList.filter((e) => e.status === 'queued' || e.status === 'running');
    if (activeJobs.length === 0) return;

    const timer = setInterval(() => {
      for (const job of activeJobs) {
        void pollExport(job.id);
      }
    }, 450);

    return () => clearInterval(timer);
  }, [open, exportsList, pollExport]);

  if (!open || !project) return null;

  const duration = getProjectDuration(project);
  const hasRunning = exportsList.some((e) => e.status === 'queued' || e.status === 'running');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#141720] border border-[#282e3e] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#222736] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">Export MP4 video</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-[#222838] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Output Summary */}
          <div className="rounded-lg bg-[#0e1016] border border-[#222736] p-3.5 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-slate-500">Project</div>
              <div className="text-slate-100 font-medium truncate mt-0.5">{project.name}</div>
            </div>
            <div>
              <div className="text-slate-500">Duration</div>
              <div className="text-slate-100 font-medium tabular-nums mt-0.5">
                {duration > 0 ? formatShortDuration(duration) : 'Empty timeline'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Video codec</div>
              <div className="text-slate-200 tabular-nums mt-0.5">
                H.264 · {project.width}×{project.height} · {project.fps} fps
              </div>
            </div>
            <div>
              <div className="text-slate-500">Audio codec</div>
              <div className="text-slate-200 mt-0.5">AAC · 48 kHz Stereo · 192 kbps</div>
            </div>
          </div>

          <button
            type="button"
            disabled={duration <= 0}
            onClick={() => void triggerExport()}
            className="w-full h-10 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {hasRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Start another export</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Render MP4 on server</span>
              </>
            )}
          </button>

          {/* Export History & Active Progress */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-400">
              Exports ({exportsList.length})
            </div>

            {exportsList.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 bg-[#0e1016] rounded-lg border border-[#1f2432]">
                No exports yet. Click "Render MP4 on server" to create your finished video.
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-2 pr-0.5">
                {exportsList.map((job) => {
                  const pct = Math.round(job.progress * 100);
                  const isActive = job.status === 'queued' || job.status === 'running';
                  return (
                    <div
                      key={job.id}
                      className="rounded-lg bg-[#0e1016] border border-[#222736] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {job.status === 'done' && (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          )}
                          {isActive && (
                            <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                          )}
                          {job.status === 'failed' && (
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          )}
                          {job.status === 'cancelled' && (
                            <XCircle className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <span className="text-xs font-medium text-slate-200 capitalize">
                            {job.status === 'done'
                              ? 'Ready to download'
                              : job.status === 'running'
                                ? `Rendering... ${pct}%`
                                : job.status === 'queued'
                                  ? 'Queued...'
                                  : job.status}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono-code truncate">
                            {job.id.slice(0, 8)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isActive && (
                            <button
                              type="button"
                              onClick={() => void cancelExportJob(job.id)}
                              className="px-2 py-1 rounded bg-[#1d2230] hover:bg-rose-500/20 hover:text-rose-300 text-xs text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          {job.status === 'done' && (
                            <a
                              href={getExportDownloadUrl(job.id)}
                              download={`${project.name}.mp4`}
                              className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download MP4
                            </a>
                          )}
                        </div>
                      </div>

                      {isActive && (
                        <div className="h-1.5 rounded-full bg-[#1e2330] overflow-hidden">
                          <div
                            className="h-full bg-amber-400 transition-all duration-200"
                            style={{ width: `${Math.max(3, pct)}%` }}
                          />
                        </div>
                      )}

                      {job.error && (
                        <div className="text-[11px] text-rose-400 break-words">{job.error}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
