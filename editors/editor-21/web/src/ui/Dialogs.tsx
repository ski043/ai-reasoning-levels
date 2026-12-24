import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { useUi } from '../state/ui.ts';
import { ExportDialog } from './dialogs/ExportDialog.tsx';
import { HelpDialog } from './dialogs/HelpDialog.tsx';
import { PaletteDialog } from './dialogs/PaletteDialog.tsx';
import { ProjectsDialog } from './dialogs/ProjectsDialog.tsx';
import { RecordDialog } from './dialogs/RecordDialog.tsx';
import { SilenceDialog } from './dialogs/SilenceDialog.tsx';
import { TrimDialog } from './dialogs/TrimDialog.tsx';

export function Modal({ title, children, wide, className }: { title: string; children: ReactNode; wide?: boolean; className?: string }) {
  const close = useUi((s) => s.close);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      before?.blur?.();
    };
  }, [close]);

  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`modal ${wide ? 'wide-modal' : ''} ${className ?? ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header>
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function Dialogs() {
  const dialog = useUi((s) => s.dialog);
  const subject = useUi((s) => s.subject);
  if (dialog === 'export') return <ExportDialog />;
  if (dialog === 'projects') return <ProjectsDialog />;
  if (dialog === 'help') return <HelpDialog />;
  if (dialog === 'palette') return <PaletteDialog />;
  if (dialog === 'silence') return <SilenceDialog />;
  if (dialog === 'record') return <RecordDialog />;
  if (dialog === 'trim' && subject) return <TrimDialog mediaId={subject} />;
  return null;
}
