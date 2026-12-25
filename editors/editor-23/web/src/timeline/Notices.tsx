// Messages with buttons about something the editor did on its own (music trimmed to the
// picture, ducking turned on). They sit with the other messages.
import { Info, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useEditor } from '../state/store.ts';

export function Notices() {
  const notices = useEditor((s) => s.notices);
  const dismiss = useEditor((s) => s.dismissNotice);
  if (!notices.length) return null;
  const list = notices.map((n) => (
    <div key={n.id} className="toast notice">
      <Info size={15} />
      <span>{n.text}</span>
      {n.actions.map((a) => (
        <button
          key={a.label}
          className="btn act"
          onClick={() => {
            dismiss(n.id);
            a.run();
          }}
        >
          {a.label}
        </button>
      ))}
      <button className="btn ghost icon" onClick={() => dismiss(n.id)} aria-label="Dismiss">
        <X size={13} />
      </button>
    </div>
  ));
  const host = document.querySelector('.toasts');
  return host ? createPortal(list, host) : <div className="toasts" role="status">{list}</div>;
}
