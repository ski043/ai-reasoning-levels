import { Command, Download, FolderOpen, History, Keyboard, Redo2, Undo2 } from 'lucide-react';
import { useEditor } from '../../state/store.ts';
import { Logo } from '../common/Logo.tsx';
import { CommitInput } from '../common/fields.tsx';
import { overall, timeLeft, useExports } from '../exports.ts';
import { MOD, SHIFT } from '../platform.ts';
import { openDialog } from '../uiStore.ts';
import { FormatMenu } from './FormatMenu.tsx';
import { SaveStatus } from './SaveStatus.tsx';
import { VersionHistory } from './VersionHistory.tsx';

function ExportButton() {
  const list = useExports((s) => s.list);
  const job = overall(list);
  const left = timeLeft(job?.eta);
  return (
    <button
      className={`btn primary export-button${job ? ' running' : ''}`}
      onClick={() => openDialog('export')}
      data-tip={job ? 'Show export progress' : 'Make the finished video file'}
      data-keys={`${MOD}E`}
    >
      {job ? (
        <>
          <i className="export-fill" style={{ width: `${job.progress * 100}%` }} />
          <span>
            Exporting {Math.round(job.progress * 100)}%{left && <span className="hide-narrow"> · {left}</span>}
          </span>
        </>
      ) : (
        <>
          <Download size={15} />
          <span>Export</span>
        </>
      )}
    </button>
  );
}

export function TopBar() {
  const name = useEditor((s) => s.project?.name ?? '');
  const undoLabel = useEditor((s) => s.past.at(-1)?.label);
  const redoLabel = useEditor((s) => s.future.at(-1)?.label);
  const history = useEditor((s) => s.historyOpen);
  return (
    <header className="topbar">
      <div className="topbar-group start">
        <span className="brand">
          <Logo />
          <span>Reelsmith</span>
        </span>
        <button className="btn ghost" onClick={() => openDialog('projects')} data-tip="Open, create and manage projects">
          <FolderOpen size={15} />
          <span className="hide-narrow">Projects</span>
        </button>
        <CommitInput
          className="project-name"
          label="Project name"
          value={name}
          onCommit={(v) => {
            if (v.trim()) useEditor.getState().apply('Rename project', (d) => void (d.name = v.trim()));
          }}
        />
        <button className="btn ghost icon" onClick={() => useEditor.getState().set({ historyOpen: true })} aria-label="Version history" data-tip="Version history: go back to an earlier state">
          <History size={15} />
        </button>
        <SaveStatus />
      </div>
      <div className="topbar-group middle">
        <button className="btn ghost icon" disabled={!undoLabel} onClick={() => useEditor.getState().undo()} aria-label="Undo" data-tip={undoLabel ? `Undo: ${undoLabel}` : 'Nothing to undo'} data-keys={`${MOD}Z`}>
          <Undo2 size={16} />
        </button>
        <button className="btn ghost icon" disabled={!redoLabel} onClick={() => useEditor.getState().redo()} aria-label="Redo" data-tip={redoLabel ? `Redo: ${redoLabel}` : 'Nothing to redo'} data-keys={`${SHIFT}${MOD}Z`}>
          <Redo2 size={16} />
        </button>
        <span className="divider" />
        <FormatMenu />
      </div>
      <div className="topbar-group end">
        <button className="btn search-button" onClick={() => openDialog('palette')} data-tip="Search all actions" data-keys={`${MOD}K`}>
          <Command size={13} />
          <span className="hide-narrow">Search actions</span>
          <kbd className="hide-narrow">{MOD}K</kbd>
        </button>
        <button className="btn ghost icon" onClick={() => openDialog('shortcuts')} aria-label="Keyboard shortcuts" data-tip="Keyboard shortcuts" data-keys="?">
          <Keyboard size={16} />
        </button>
        <ExportButton />
      </div>
      {history && <VersionHistory />}
    </header>
  );
}
