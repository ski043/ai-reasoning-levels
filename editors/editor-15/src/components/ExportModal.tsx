import { AlertCircle, CheckCircle2, Download, Film, Loader2, X, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  cancelExport,
  getExport,
  getExportDownloadUrl,
  listProjectExports,
  startExport,
} from '../api';
import type { ExportItem, Project } from '../types';
import { formatTimecode, getProjectDuration } from '../utils/timeline';

interface ExportModalProps {
  project: Project;
  onFlushSave: () => Promise<boolean>;
  onClose: () => void;
}

export function ExportModal({ project, onFlushSave, onClose }: ExportModalProps) {
  const [exportsList, setExportsList] = useState<ExportItem[]>([]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const duration = getProjectDuration(project);

  useEffect(() => {
    let active = true;
    void listProjectExports(project.id).then((list) => {
      if (active) setExportsList(list);
    });
    return () => {
      active = false;
    };
  }, [project.id]);

  // Poll any queued/running exports
  useEffect(() => {
    const pending = exportsList.filter((e) => e.status === 'queued' || e.status === 'running');
    if (pending.length === 0) return;

    const timer = setInterval(() => {
      void Promise.all(pending.map((e) => getExport(e.id).catch(() => e))).then((updated) => {
        const map = new Map(updated.map((u) => [u.id, u]));
        setExportsList((prev) => prev.map((item) => map.get(item.id) ?? item));
      });
    }, 500);

    return () => clearInterval(timer);
  }, [exportsList]);

  const handleStartExport = async () => {
    setError(null);
    setStarting(true);
    try {
      const saved = await onFlushSave();
      if (!saved) {
        setError('Please resolve save errors before exporting.');
        return;
      }
      const created = await startExport(project.id);
      setExportsList((prev) => [created, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start export');
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      const updated = await cancelExport(id);
      setExportsList((prev) => prev.map((e) => (e.id === id ? updated : e)));
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#151820] border border-[#2a2f3d] rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#232733] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Export MP4</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[#232734] text-[#8b93a7] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Summary */}
          <div className="bg-[#0e1015] border border-[#232733] rounded-lg p-3.5 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-white">{project.name}</div>
              <div className="text-[11px] text-[#8b93a7] mt-0.5">
                H.264 / AAC MP4 · {project.width}×{project.height} · {project.fps} fps ·{' '}
                {formatTimecode(duration, project.fps)}
              </div>
            </div>
            <button
              onClick={handleStartExport}
              disabled={starting}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {starting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Start export</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Export Queue & History */}
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {exportsList.length === 0 ? (
              <div className="text-center py-6 text-xs text-[#7c8498]">
                Click “Start export” to render your finished MP4 on the server.
              </div>
            ) : (
              exportsList.map((exp) => (
                <div
                  key={exp.id}
                  className="bg-[#181b23] border border-[#262b38] rounded-lg p-3 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      {(exp.status === 'queued' || exp.status === 'running') && (
                        <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                      )}
                      {exp.status === 'done' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                      {exp.status === 'failed' && <AlertCircle className="w-4 h-4 text-red-400" />}
                      {exp.status === 'cancelled' && <XCircle className="w-4 h-4 text-[#8b93a7]" />}
                      <span className="font-medium text-white capitalize">
                        {exp.status === 'done'
                          ? 'Ready to download'
                          : exp.status === 'running'
                          ? `Rendering… ${Math.round(exp.progress * 100)}%`
                          : exp.status}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {(exp.status === 'queued' || exp.status === 'running') && (
                        <button
                          onClick={() => handleCancel(exp.id)}
                          className="px-2.5 py-1 rounded bg-[#262b38] hover:bg-red-500/20 text-[11px] text-[#cbd2e1] hover:text-red-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                      {exp.status === 'done' && (
                        <a
                          href={getExportDownloadUrl(exp.id)}
                          download={`${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4`}
                          className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          Download MP4
                        </a>
                      )}
                    </div>
                  </div>

                  {(exp.status === 'queued' || exp.status === 'running') && (
                    <div className="h-1.5 bg-[#0e1015] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 transition-all duration-200"
                        style={{ width: `${Math.max(2, Math.round(exp.progress * 100))}%` }}
                      />
                    </div>
                  )}

                  {exp.error && <div className="text-[11px] text-red-400 break-words">{exp.error}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
