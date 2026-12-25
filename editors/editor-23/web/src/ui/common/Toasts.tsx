import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useEditor } from '../../state/store.ts';

export function Toasts() {
  const toasts = useEditor((s) => s.toasts);
  const dismiss = useEditor((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.slice(-4).map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          {t.tone === 'error' ? <CircleAlert size={15} /> : t.tone === 'success' ? <CircleCheck size={15} /> : <Info size={15} />}
          <span>{t.text}</span>
          <button className="btn ghost icon" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
