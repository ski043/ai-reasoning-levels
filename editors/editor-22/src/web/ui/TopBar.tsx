import { useEffect, useState } from 'react';
import { Download, FolderOpen, Keyboard, Mic, Monitor, Redo2, Settings2, Undo2, Video, Circle } from 'lucide-react';
import { edit, setModal, useStore } from '../store.ts';
import { doRedo, doUndo } from '../actions.ts';
import { MOD } from '../shortcuts.ts';
import { Button, IconButton, showMenu } from './controls.tsx';

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#ff7a45" />
      <path d="M9 10.5 16 16l-7 5.5zM23 10.5 16 16l7 5.5z" fill="#1b0f08" />
      <rect x="15.1" y="5" width="1.8" height="22" rx="0.9" fill="#1b0f08" />
    </svg>
  );
}

const SAVE_TEXT = {
  saved: 'Saved',
  dirty: 'Saving…',
  saving: 'Saving…',
  offline: 'Offline – changes kept here',
  conflict: 'Changed elsewhere',
  error: 'Not saved',
} as const;

function ProjectName() {
  const name = useStore((s) => s.data?.name ?? '');
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const commit = () => {
    const next = text.trim();
    if (next && next !== name) edit('Rename', (p) => void (p.name = next));
    else setText(name);
  };
  return (
    <input
      type="text"
      className="project-name"
      aria-label="Project name"
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setText(name);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

export function TopBar() {
  const saveState = useStore((s) => s.saveState);
  const saveError = useStore((s) => s.saveError);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const format = useStore((s) => (s.data ? `${s.data.width}×${s.data.height} · ${Number(s.data.fps.toFixed(2))} fps` : ''));
  const exporting = useStore((s) => s.exportProgress);

  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        Cutwright
      </div>
      <Button variant="ghost" icon={FolderOpen} onClick={() => setModal({ type: 'projects' })}>
        Projects
      </Button>
      <ProjectName />
      <span className={`save-state ${saveState}`} title={saveError ?? 'Your work saves by itself'} data-testid="save-state">
        {SAVE_TEXT[saveState]}
      </span>
      <div className="spacer" />
      <IconButton icon={Undo2} label={`Undo (${MOD}Z)`} onClick={doUndo} disabled={!canUndo} />
      <IconButton icon={Redo2} label={`Redo (${MOD}⇧Z)`} onClick={doRedo} disabled={!canRedo} />
      <span className="divider" />
      <Button variant="ghost" icon={Settings2} title="Project settings" onClick={() => setModal({ type: 'settings' })}>
        <span className="format-button">{format}</span>
      </Button>
      <Button
        variant="ghost"
        icon={Circle}
        onClick={() => {
          const rect = document.activeElement?.getBoundingClientRect() ?? new DOMRect(window.innerWidth - 260, 44);
          showMenu(rect.left, rect.bottom + 4, [
            { label: 'Record voiceover', icon: Mic, onClick: () => setModal({ type: 'record', mode: 'voice' }) },
            { label: 'Record screen', icon: Monitor, onClick: () => setModal({ type: 'record', mode: 'screen' }) },
            { label: 'Record camera', icon: Video, onClick: () => setModal({ type: 'record', mode: 'camera' }) },
          ]);
        }}
      >
        Record
      </Button>
      <IconButton icon={Keyboard} label="Keyboard shortcuts (?)" onClick={() => setModal({ type: 'shortcuts' })} />
      <Button variant="primary" icon={Download} onClick={() => setModal({ type: 'export' })} title={`Export (${MOD}E)`}>
        {exporting === null ? 'Export' : `Exporting ${Math.round(exporting * 100)}%`}
      </Button>
    </header>
  );
}
