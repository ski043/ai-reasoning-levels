import { useEffect, useRef, useState } from 'react';
import { AudioLines, Blend, Captions, Check, ChevronDown, CloudOff, FolderInput, Images, Keyboard, LoaderCircle, Palette, Redo2, ScrollText, Search, Shapes, Sparkles, TriangleAlert, Type, Undo2, Upload } from 'lucide-react';
import { player } from '../engine/index.ts';
import { api } from '../lib/api.ts';
import { trackPointer } from '../lib/pointer.ts';
import { clamp, cx } from '../lib/util.ts';
import { importTo } from '../state/actions.ts';
import { keysOf, listenToKeys, run } from '../state/commands.ts';
import { dismiss, edit, openDialog, store, useEditor, useEditorShallow, type PanelId } from '../state/editor.ts';
import { isActive, loadExports, watchCover } from '../state/exporting.ts';
import { loadSaved } from '../state/saved.ts';
import { droppedFiles } from '../state/library.ts';
import { flush, goTo } from '../state/saving.ts';
import { Timeline } from '../timeline/Timeline.tsx';
import { Dialogs } from '../dialogs/Dialogs.tsx';
import { Inspector } from '../inspector/Inspector.tsx';
import { DragCard } from '../panels/drag.tsx';
import { Panel } from '../panels/Panel.tsx';
import { MenuHost, openMenu, TipHost, anchorOf } from '../ui/float.tsx';
import { Button, IconButton, Spinner } from '../ui/kit.tsx';
import { Viewer } from '../viewer/Viewer.tsx';

const RAIL: { id: PanelId; label: string; icon: React.ReactNode }[] = [
  { id: 'media', label: 'Media', icon: <Images size={18} /> },
  { id: 'audio', label: 'Audio', icon: <AudioLines size={18} /> },
  { id: 'script', label: 'Script', icon: <ScrollText size={18} /> },
  { id: 'text', label: 'Text', icon: <Type size={18} /> },
  { id: 'captions', label: 'Captions', icon: <Captions size={18} /> },
  { id: 'shapes', label: 'Shapes', icon: <Shapes size={18} /> },
  { id: 'transitions', label: 'Transitions', icon: <Blend size={18} /> },
  { id: 'effects', label: 'Effects', icon: <Sparkles size={18} /> },
  { id: 'looks', label: 'Looks', icon: <Palette size={18} /> },
];

const sizes = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem('kerf:layout') ?? '{}') as Record<string, number>; } catch { return {}; } };

export function App() {
  const { phase, panel, panelOpen, speech } = useEditorShallow((s) => ({ phase: s.phase, panel: s.panel, panelOpen: s.panelOpen, speech: s.speech }));
  const root = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState(sizes);
  useEffect(listenToKeys, []);
  useEffect(() => { void loadExports(); void loadSaved().catch(() => undefined); watchCover(); void api.status().then((x) => store.set({ speech: x.speech }), () => undefined); }, []);
  useEffect(() => { try { localStorage.setItem('kerf:layout', JSON.stringify(layout)); } catch { /* private window */ } }, [layout]);

  const resize = (key: 'left' | 'right' | 'tl', first: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const from = layout[key] ?? first;
    trackPointer(e, {
      threshold: 1, cursor: key === 'tl' ? 'ns-resize' : 'ew-resize',
      move: (m) => {
        const value = key === 'left' ? from + m.dx : key === 'right' ? from - m.dx : from - m.dy;
        setLayout((l) => ({ ...l, [key]: Math.round(key === 'tl' ? clamp(value, 170, window.innerHeight - 300) : clamp(value, 250, 520)) }));
      },
    });
  };

  if (phase === 'missing' || phase === 'error') return <Trouble phase={phase} />;
  const style = Object.fromEntries(Object.entries(layout).map(([k, v]) => [`--${k}`, `${v}px`])) as React.CSSProperties;
  return (
    <div ref={root} className="app" style={style}>
      <TopBar />
      <main className={cx('work', !panelOpen && 'folded')}>
        <nav className="rail" aria-label="Library">
          {RAIL.filter((r) => r.id !== 'script' || speech).map((r) => (
            <button key={r.id} type="button" aria-pressed={panelOpen && panel === r.id} onClick={() => store.set(panelOpen && panel === r.id ? { panelOpen: false } : { panel: r.id, panelOpen: true })}>{r.icon}{r.label}</button>
          ))}
        </nav>
        <aside className="panel" aria-label="Library">
          <Panel id={panel} />
          <div className="split left" onPointerDown={resize('left', 316)} onDoubleClick={() => setLayout((l) => ({ ...l, left: 316 }))} />
        </aside>
        <Viewer />
        <aside className="inspector" aria-label="Settings of the selection">
          <Inspector />
          <div className="split right" onPointerDown={resize('right', 304)} onDoubleClick={() => setLayout((l) => ({ ...l, right: 304 }))} />
        </aside>
      </main>
      <div className="split bottom" onPointerDown={resize('tl', 320)} onDoubleClick={() => setLayout((l) => ({ ...l, tl: 320 }))} />
      <Timeline />
      <DropZone />
      <DragCard />
      <Dialogs />
      <MenuHost />
      <TipHost />
      <Toasts />
    </div>
  );
}

function Logo() {
  return <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true"><path fill="#ffb224" d="M4 6h11.2L9.6 26H4z" /><path fill="#ece9e2" d="M18.6 6H28v20H13z" /></svg>;
}

function TopBar() {
  const s = useEditorShallow((x) => ({ name: x.doc.name, past: x.past.at(-1)?.label, future: x.future[0]?.label }));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const name = draft?.trim();
    setDraft(null);
    if (name && name !== s.name) edit('Rename project', (p) => ({ ...p, name }));
  };
  return (
    <header className="topbar">
      <div className="brand"><Logo />Kerf</div>
      <div className="projectname">
        <input aria-label="Name of the project" size={Math.max(3, (draft ?? s.name).length)} value={draft ?? s.name} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); } }} />
        <IconButton small label="Project menu" onClick={(e) => openMenu(anchorOf(e.currentTarget), [
          { label: 'New project', run: () => void goTo(null) },
          { label: 'All projects…', keys: keysOf('projects'), run: () => run('projects') },
          '-',
          { label: 'Project settings…', keys: keysOf('settings'), run: () => run('settings') },
          { label: 'Earlier versions…', off: !store.get().stored, run: () => run('history') },
          { label: 'Save now', keys: keysOf('save'), run: () => run('save') },
        ])}><ChevronDown size={14} /></IconButton>
      </div>
      <SaveState />
      <span className="grow" />
      <IconButton label={s.past ? `Undo: ${s.past}` : 'Undo'} keys={keysOf('undo')} disabled={!s.past} onClick={() => run('undo')}><Undo2 size={16} /></IconButton>
      <IconButton label={s.future ? `Redo: ${s.future}` : 'Redo'} keys={keysOf('redo')} disabled={!s.future} onClick={() => run('redo')}><Redo2 size={16} /></IconButton>
      <span className="rule" />
      <button type="button" className="find" onClick={() => run('commands')}><Search size={14} />Find a command<kbd>{keysOf('commands')}</kbd></button>
      <IconButton label="Keyboard shortcuts" keys={keysOf('shortcuts')} onClick={() => run('shortcuts')}><Keyboard size={16} /></IconButton>
      <span className="rule" />
      <ExportButton />
    </header>
  );
}

function SaveState() {
  const { save, error } = useEditorShallow((s) => ({ save: s.save, error: s.saveError }));
  const [text, icon] = ({
    new: ['', null], saved: ['Saved', <Check size={13} key="i" />], dirty: ['Saving…', <LoaderCircle size={13} key="i" />], saving: ['Saving…', <LoaderCircle size={13} key="i" />],
    offline: ['Server not reachable. Kept in this browser.', <CloudOff size={13} key="i" />], conflict: ['Changed in another window', <TriangleAlert size={13} key="i" />], error: ['Not saved', <TriangleAlert size={13} key="i" />],
  } as const)[save];
  if (!text) return null;
  const bad = save === 'offline' || save === 'conflict' || save === 'error';
  return <button type="button" className={cx('savestate', bad && 'bad')} data-tip={bad ? error || undefined : 'Everything is saved by itself'} aria-live="polite" onClick={() => void flush()}>{icon}{text}</button>;
}

function ExportButton() {
  const running = useEditorShallow((s) => s.exports.filter(isActive));
  const part = running.length ? running.reduce((sum, e) => sum + e.progress, 0) / running.length : 0;
  return (
    <span className="exportpill">
      {running.length > 0 && (
        <Button kind="plain" onClick={() => openDialog({ kind: 'export' })} aria-label="Running exports">
          <svg className="ring" viewBox="0 0 16 16" fill="none" strokeWidth="2.6" aria-hidden="true"><circle cx="8" cy="8" r="6.2" stroke="var(--bg-5)" /><circle cx="8" cy="8" r="6.2" stroke="var(--accent)" pathLength="100" strokeDasharray={`${part * 100} 100`} /></svg>
          {Math.floor(part * 100)} %
        </Button>
      )}
      <Button kind="main" data-tip="Make the finished video" data-keys={keysOf('export')} onClick={() => run('export')}><Upload size={14} />Export</Button>
    </span>
  );
}

function Toasts() {
  const toasts = useEditor((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cx('toast', t.kind)}>
          <i className="dot" />
          <span>{t.text}</span>
          {t.action && <button type="button" className="act" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
          <button type="button" aria-label="Close" onClick={() => dismiss(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}

/** Files can be dropped anywhere. Only the timeline has a closer idea of where they belong. */
function DropZone() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const onTimeline = (e: DragEvent) => !!(e.target as Element).closest?.('.tl-scroll');
    const enter = (e: DragEvent) => { if (files(e)) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const move = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(!onTimeline(e)); } };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      if (onTimeline(e)) return;
      store.set({ panel: 'media', panelOpen: true });
      void droppedFiles(e.dataTransfer!).then((list) => importTo(list, 'library'));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', move);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', move); window.removeEventListener('drop', drop); };
  }, []);
  return over ? <div className="dropall"><div><FolderInput size={34} />Drop to import</div></div> : null;
}

function Trouble({ phase }: { phase: string }) {
  const problem = useEditor((s) => s.problem);
  useEffect(() => { player.pause(); }, []);
  return (
    <div className="fullpage">
      <div>
        <Logo />
        <h1>{phase === 'missing' ? 'This project does not exist' : 'The editor could not start'}</h1>
        <p>{phase === 'missing' ? 'It may have been deleted, or the address is not complete.' : problem}</p>
        <div style={{ display: 'flex', gap: 8 }}>
          {phase === 'error' && <Button kind="main" onClick={() => window.location.reload()}>Try again</Button>}
          <Button kind={phase === 'missing' ? 'main' : undefined} onClick={() => void goTo(null)}>New project</Button>
          <Button onClick={() => { void goTo(null).then(() => openDialog({ kind: 'projects' })); }}>Show all projects</Button>
        </div>
      </div>
    </div>
  );
}

export function Loading() {
  return <div className="fullpage"><Spinner /></div>;
}
