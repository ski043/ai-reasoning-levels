import { useEffect, useState } from 'react';
import { CheckCircle2, CloudOff, Download, FolderOpen, Keyboard, Loader2, Redo2, Undo2, AlertTriangle } from 'lucide-react';
import { edit, commit, redo, toggleDialog, undo, useEditor } from '../store/editor.ts';
import { IconButton } from './controls.tsx';

export const FORMATS = [
  { id: '1920x1080', label: '16:9 · 1080p (YouTube)' },
  { id: '3840x2160', label: '16:9 · 4K' },
  { id: '1280x720', label: '16:9 · 720p' },
  { id: '1080x1920', label: '9:16 · Shorts' },
  { id: '1080x1080', label: '1:1 · Square' },
  { id: '1080x1350', label: '4:5 · Feed' },
  { id: '1440x1080', label: '4:3 · Classic' },
  { id: '2560x1080', label: '21:9 · Cinema' },
];
export const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

export function setFormat(value: string): void {
  const [width, height] = value.split('x').map(Number);
  edit((p) => ({ ...p, width: width!, height: height! }));
  commit();
}

function NameField({ name }: { name: string }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const done = () => {
    const next = text.trim() || 'Untitled video';
    setText(next);
    if (next !== name) { edit((p) => ({ ...p, name: next })); commit(); }
  };
  return (
    <input className="project-name" aria-label="Project name" value={text} maxLength={200}
      onChange={(e) => setText(e.target.value)} onBlur={done}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(name); e.currentTarget.blur(); } }} />
  );
}

export function TopBar() {
  const s = useEditor((s) => ({
    name: s.project?.name ?? '', width: s.project?.width ?? 1920, height: s.project?.height ?? 1080, fps: s.project?.fps ?? 30,
    saveState: s.saveState, saveMessage: s.saveMessage, canUndo: s.canUndo, canRedo: s.canRedo,
  }));
  const size = `${s.width}x${s.height}`;
  const save = {
    saved: { icon: <CheckCircle2 size={14} />, text: 'Saved' },
    saving: { icon: <Loader2 size={14} className="spin" />, text: 'Saving…' },
    unsaved: { icon: <Loader2 size={14} className="spin" />, text: 'Saving…' },
    offline: { icon: <CloudOff size={14} />, text: 'Offline — kept in browser' },
    conflict: { icon: <AlertTriangle size={14} />, text: 'Changed elsewhere' },
    error: { icon: <AlertTriangle size={14} />, text: 'Not saved' },
  }[s.saveState];
  return (
    <header className="topbar">
      <div className="brand">
        <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#ff6a3d" /><path d="M9 7v18M23 7L11 16l12 9" stroke="#140c0a" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <strong>Kerf</strong>
      </div>
      <button type="button" className="ghost" onClick={() => toggleDialog('projects')} data-testid="open-projects"><FolderOpen size={15} /> Projects</button>
      <NameField name={s.name} />
      <span className={`save-state ${s.saveState}`} title={s.saveMessage ?? ''} data-testid="save-state">{save.icon} {save.text}</span>
      <div className="spacer" />
      <IconButton title="Undo (⌘Z)" onClick={undo} disabled={!s.canUndo} testId="undo"><Undo2 size={17} /></IconButton>
      <IconButton title="Redo (⇧⌘Z)" onClick={redo} disabled={!s.canRedo} testId="redo"><Redo2 size={17} /></IconButton>
      <select className="format" aria-label="Video format" value={size} onChange={(e) => setFormat(e.target.value)}>
        {!FORMATS.some((f) => f.id === size) && <option value={size}>{s.width} × {s.height}</option>}
        {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select>
      <select className="format rate" aria-label="Frame rate" value={String(s.fps)} onChange={(e) => { edit((p) => ({ ...p, fps: Number(e.target.value) })); commit(); }}>
        {!RATES.includes(s.fps) && <option value={String(s.fps)}>{s.fps} fps</option>}
        {RATES.map((r) => <option key={r} value={String(r)}>{r} fps</option>)}
      </select>
      <IconButton title="Keyboard shortcuts (?)" onClick={() => toggleDialog('shortcuts')}><Keyboard size={17} /></IconButton>
      <button type="button" className="primary" onClick={() => toggleDialog('export')} data-testid="export-button"><Download size={15} /> Export</button>
    </header>
  );
}
