import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, X, XCircle } from 'lucide-react';
import type { ExportItem, Project } from '../../../shared/types.js';
import { cancelExportApi, fetchExport, startExport } from '../api.js';

interface ExportModalProps {
  project: Project;
  onSaveBeforeExport: () => Promise<void>;
  onClose: () => void;
}

export function ExportModal({ project, onSaveBeforeExport, onClose }: ExportModalProps) {
  const [exportItem, setExportItem] = useState<ExportItem | null>(null);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleStart = async () => {
    setErr(null);
    setStarting(true);
    try {
      await onSaveBeforeExport();
      const item = await startExport(project.id);
      setExportItem(item);
    } catch (e) {
      setErr((e as Error).message || 'Failed to start export.');
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (!exportItem) return;
    if (exportItem.status === 'done' || exportItem.status === 'failed' || exportItem.status === 'cancelled') {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const updated = await fetchExport(exportItem.id);
        setExportItem(updated);
      } catch {
        // ignore transient poll error
      }
    }, 400);
    return () => clearInterval(timer);
  }, [exportItem]);

  const handleCancel = async () => {
    if (!exportItem) return;
    try {
      const updated = await cancelExportApi(exportItem.id);
      setExportItem(updated);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const pct = exportItem ? Math.round(exportItem.progress * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-xl bg-[#161a22] border border-[#2a303e] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#242a36]">
          <h2 className="text-sm font-semibold text-zinc-100">Export MP4</h2>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[#242a36] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2 text-xs bg-[#101319] p-3 rounded-lg border border-[#222732]">
            <div>
              <div className="text-zinc-500">Resolution</div>
              <div className="text-zinc-200 font-medium mt-0.5">
                {project.width}×{project.height}
              </div>
            </div>
            <div>
              <div className="text-zinc-500">Frame rate</div>
              <div className="text-zinc-200 font-medium mt-0.5">{project.fps} fps</div>
            </div>
            <div>
              <div className="text-zinc-500">Format</div>
              <div className="text-zinc-200 font-medium mt-0.5">H.264 / AAC</div>
            </div>
          </div>

          {err && (
            <div className="text-xs text-red-300 bg-red-950/50 border border-red-800/60 rounded-lg px-3 py-2">
              {err}
            </div>
          )}

          {!exportItem ? (
            <button
              onClick={handleStart}
              disabled={starting}
              className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              {starting && <Loader2 className="w-4 h-4 animate-spin" />}
              {starting ? 'Starting export...' : 'Start Export'}
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-zinc-200 capitalize">
                  {(exportItem.status === 'queued' || exportItem.status === 'running') && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                  )}
                  {exportItem.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                  {(exportItem.status === 'failed' || exportItem.status === 'cancelled') && (
                    <XCircle className="w-3.5 h-3.5 text-red-400" />
                  )}
                  {exportItem.status}
                </span>
                <span className="text-zinc-300 tabular-nums">{pct}%</span>
              </div>

              <div className="h-2 bg-[#232834] rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    exportItem.status === 'done'
                      ? 'bg-emerald-400'
                      : exportItem.status === 'failed' || exportItem.status === 'cancelled'
                        ? 'bg-red-400'
                        : 'bg-cyan-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              {exportItem.error && (
                <div className="text-xs text-red-300 bg-red-950/50 border border-red-800/60 rounded-lg px-3 py-2">
                  {exportItem.error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                {(exportItem.status === 'queued' || exportItem.status === 'running') && (
                  <button
                    onClick={handleCancel}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                  >
                    Cancel Export
                  </button>
                )}
                {exportItem.status === 'done' && (
                  <a
                    href={`/api/exports/${exportItem.id}/file`}
                    download={`${project.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'export'}.mp4`}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download MP4
                  </a>
                )}
                {(exportItem.status === 'failed' || exportItem.status === 'cancelled') && (
                  <button
                    onClick={handleStart}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-zinc-950 cursor-pointer"
                  >
                    Retry Export
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
