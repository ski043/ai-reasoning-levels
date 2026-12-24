import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Play,
  StopCircle,
  X,
  XCircle,
  AlertCircle,
} from 'lucide-react';
import { formatTimecode, getProjectDuration } from '../../shared/time.ts';
import { getExportFileUrl } from '../api.ts';
import { useEditorStore } from '../store/editorStore.ts';

export const ExportModal: React.FC = () => {
  const open = useEditorStore((s) => s.exportModalOpen);
  const setOpen = useEditorStore((s) => s.setExportModalOpen);
  const project = useEditorStore((s) => s.project);
  const exportsList = useEditorStore((s) => s.exports);
  const triggerExport = useEditorStore((s) => s.triggerExport);
  const cancelExportJob = useEditorStore((s) => s.cancelExportJob);

  const [starting, setStarting] = useState(false);
  const [previewExportId, setPreviewExportId] = useState<string | null>(null);

  if (!open || !project) return null;

  const duration = getProjectDuration(project);
  const canExport = duration > 0 && !starting;

  const handleStart = async () => {
    setStarting(true);
    try {
      await triggerExport();
    } finally {
      setStarting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#141820] border border-[#2a3242] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#232936] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Export Finished Video</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#222836]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary & Start Export */}
        <div className="p-5 border-b border-[#232936] space-y-4">
          <div className="grid grid-cols-4 gap-2.5">
            <div className="bg-[#0e1116] border border-[#222836] rounded-lg p-2.5">
              <div className="text-[11px] text-slate-500">Resolution</div>
              <div className="text-xs font-mono-code font-medium text-white mt-0.5">
                {project.width}×{project.height}
              </div>
            </div>
            <div className="bg-[#0e1116] border border-[#222836] rounded-lg p-2.5">
              <div className="text-[11px] text-slate-500">Frame Rate</div>
              <div className="text-xs font-mono-code font-medium text-white mt-0.5">
                {project.fps} fps
              </div>
            </div>
            <div className="bg-[#0e1116] border border-[#222836] rounded-lg p-2.5">
              <div className="text-[11px] text-slate-500">Duration</div>
              <div className="text-xs font-mono-code font-medium text-white mt-0.5">
                {formatTimecode(duration, project.fps, false)}
              </div>
            </div>
            <div className="bg-[#0e1116] border border-[#222836] rounded-lg p-2.5">
              <div className="text-[11px] text-slate-500">Format</div>
              <div className="text-xs font-mono-code font-medium text-white mt-0.5">
                MP4 · H.264/AAC
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              Rendered server-side with FFmpeg. You can keep editing while exports run in the background.
            </p>
            <button
              type="button"
              disabled={!canExport}
              onClick={handleStart}
              className="shrink-0 flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:pointer-events-none text-[#0c0e12] transition-colors cursor-pointer"
            >
              {starting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 stroke-[2.5]" />
              )}
              <span>Start Export</span>
            </button>
          </div>
          {duration <= 0 && (
            <div className="text-xs text-amber-400/90 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5" />
              Add at least one clip, audio file, or title to your timeline before exporting.
            </div>
          )}
        </div>

        {/* Inline Export Preview Player */}
        {previewExportId && (
          <div className="p-4 bg-[#0b0d11] border-b border-[#232936]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-300 font-medium">Rendered Output Preview</span>
              <button
                type="button"
                onClick={() => setPreviewExportId(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close preview
              </button>
            </div>
            <video
              key={previewExportId}
              src={getExportFileUrl(previewExportId)}
              controls
              autoPlay
              className="w-full max-h-60 rounded-lg bg-black border border-[#232936]"
            />
          </div>
        )}

        {/* Export Queue & History */}
        <div className="p-5 overflow-y-auto flex-1 space-y-2.5">
          <div className="text-xs font-medium text-slate-400">
            Export History ({exportsList.length})
          </div>

          {exportsList.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-[#252c38] rounded-lg">
              No exports yet for this project.
            </div>
          ) : (
            exportsList.map((job) => {
              const pct = Math.round(job.progress * 100);
              const isActive = job.status === 'queued' || job.status === 'running';
              return (
                <div
                  key={job.id}
                  className="bg-[#0e1116] border border-[#232936] rounded-lg p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {job.status === 'done' && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      {isActive && <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />}
                      {job.status === 'failed' && <XCircle className="w-4 h-4 text-red-400 shrink-0" />}
                      {job.status === 'cancelled' && (
                        <StopCircle className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <span className="text-xs font-mono-code text-slate-200 truncate">{job.id}</span>
                      <span
                        className={`text-[11px] px-1.5 py-0.5 rounded font-medium capitalize ${
                          job.status === 'done'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : isActive
                              ? 'bg-amber-500/15 text-amber-300'
                              : job.status === 'failed'
                                ? 'bg-red-500/15 text-red-300'
                                : 'bg-slate-700/40 text-slate-400'
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isActive && (
                        <>
                          <span className="text-xs font-mono-code text-amber-300 mr-1">{pct}%</span>
                          <button
                            type="button"
                            onClick={() => void cancelExportJob(job.id)}
                            className="px-2 py-1 rounded text-xs text-red-300 hover:bg-red-500/20 border border-red-500/30 transition-colors"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      {job.status === 'done' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewExportId(job.id)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded text-xs text-slate-200 bg-[#1c222e] hover:bg-[#262f40] border border-[#2d3648] transition-colors"
                          >
                            <Play className="w-3 h-3" />
                            Watch
                          </button>
                          <a
                            href={getExportFileUrl(job.id)}
                            download
                            className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-emerald-500 hover:bg-emerald-400 text-[#0c0e12] transition-colors"
                          >
                            <Download className="w-3 h-3" />
                            Download MP4
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  {isActive && (
                    <div className="h-1.5 w-full bg-[#1a202c] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-500 transition-all duration-300"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  )}

                  {job.error && (
                    <div className="text-xs text-red-300/90 bg-red-950/30 border border-red-500/20 rounded px-2.5 py-1.5 break-all">
                      {job.error}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
