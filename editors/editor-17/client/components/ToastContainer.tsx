import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useEditorStore } from '../store/editorStore.ts';

export const ToastContainer: React.FC = () => {
  const toasts = useEditorStore((s) => s.toasts);
  const dismiss = useEditorStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-13 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-xl text-xs backdrop-blur-md ${
            t.kind === 'error'
              ? 'bg-[#2a1215]/95 border-red-500/40 text-red-100'
              : t.kind === 'success'
                ? 'bg-[#0f241c]/95 border-emerald-500/40 text-emerald-100'
                : 'bg-[#171c26]/95 border-[#2d3648] text-slate-100'
          }`}
        >
          {t.kind === 'error' && <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />}
          {t.kind === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
          {t.kind === 'info' && <Info className="w-4 h-4 text-amber-400 shrink-0" />}
          <span className="flex-1 leading-snug">{t.text}</span>
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="p-0.5 text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
