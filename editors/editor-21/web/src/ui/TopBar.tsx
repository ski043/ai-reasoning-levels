import { ChevronDown, CircleHelp, Download, FolderOpen, Redo2, Search, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FORMATS } from '../../../shared/presets.ts';
import { command, hint } from '../commands.ts';
import { useEditor } from '../state/editor.ts';
import { useUi } from '../state/ui.ts';

function ProjectName() {
  const name = useEditor((s) => s.project!.name);
  const id = useEditor((s) => s.project!.id);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name, id]);
  useEffect(() => {
    document.title = `${name} · Kerf`;
  }, [name]);
  return (
    <input
      className="project-name"
      aria-label="Project name"
      value={draft}
      size={Math.max(10, draft.length + 1)}
      onChange={(e) => {
        setDraft(e.target.value);
        useEditor.getState().edit('Rename project', (p) => void (p.name = e.target.value || 'Untitled video'), 'name');
      }}
      onBlur={() => setDraft(useEditor.getState().project!.name)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

function SaveState() {
  const state = useEditor((s) => s.saveState);
  const text = { saved: 'Saved', saving: 'Saving…', unsaved: 'Saving…', offline: 'Offline, changes kept here', conflict: 'Resolving…' }[state];
  return (
    <span className={`save-state ${state}`}>
      <i />
      {text}
    </span>
  );
}

function Format() {
  const width = useEditor((s) => s.project!.width);
  const height = useEditor((s) => s.project!.height);
  const fps = useEditor((s) => s.project!.fps);
  const current = FORMATS.find((f) => f.width === width && f.height === height);
  return (
    <button
      className="ghost format"
      title="Picture size of the video"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        useUi.getState().showMenu(
          r.left,
          r.bottom + 4,
          FORMATS.map((f) => ({
            label: f.name,
            hint: `${f.width}×${f.height}`,
            checked: f.width === width && f.height === height,
            run: () => useEditor.getState().edit('Change format', (p) => void ((p.width = f.width), (p.height = f.height))),
          })),
        );
      }}
    >
      {current?.name ?? `${width}×${height}`}
      <em>{fps} fps</em>
      <ChevronDown size={14} />
    </button>
  );
}

export function TopBar() {
  const past = useEditor((s) => s.past);
  const future = useEditor((s) => s.future);
  return (
    <header className="topbar">
      <div className="topbar-side">
        <div className="brand">
          <span className="brand-mark" />
          Kerf
        </div>
        <button className="ghost" onClick={command('projects').run} title={hint('projects')}>
          <FolderOpen size={16} />
          Projects
        </button>
        <SaveState />
      </div>
      <div className="topbar-center">
        <ProjectName />
        <Format />
      </div>
      <div className="topbar-side right">
        <button className="icon" disabled={!past.length} onClick={command('undo').run} title={past.length ? `Undo: ${past[past.length - 1]!.label}` : 'Nothing to undo'} aria-label="Undo">
          <Undo2 size={17} />
        </button>
        <button className="icon" disabled={!future.length} onClick={command('redo').run} title={future.length ? `Redo: ${future[0]!.label}` : 'Nothing to redo'} aria-label="Redo">
          <Redo2 size={17} />
        </button>
        <button className="icon" onClick={command('palette').run} title={hint('palette')} aria-label="Search commands">
          <Search size={17} />
        </button>
        <button className="icon" onClick={command('help').run} title={hint('help')} aria-label="Keyboard shortcuts">
          <CircleHelp size={17} />
        </button>
        <button className="primary" onClick={command('export').run} title={hint('export')}>
          <Download size={16} />
          Export
        </button>
      </div>
    </header>
  );
}
