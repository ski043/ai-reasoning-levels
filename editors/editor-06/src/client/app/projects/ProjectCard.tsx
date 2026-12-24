import { Copy, Ellipsis, ExternalLink, FileDown, Film, FolderOpen, PencilLine, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { urls, type ProjectSummary } from '../../state/api';
import { useEditor } from '../../state/store';
import { formatDuration, IconButton, Menu, openMenu, TextField, type MenuEntry } from '../../ui';
import { tellingTime, useFrame } from '../frames';
import { addressOf } from '../route';
import { exportProgress } from '../title';
import { aspectName, percentText, sizeText, timeAgo } from '../words';
import { describe, renameProject } from './overview';
import css from './Projects.module.css';

export interface ProjectCardProps {
  project: ProjectSummary;
  isOpen: boolean;
  renaming: boolean;
  onOpen(): void;
  onRename(on: boolean): void;
  onDuplicate(): void;
  onSave(): void;
  onDelete(): void;
}

export function ProjectCard({ project: p, isOpen, renaming, onOpen, onRename, onDuplicate, onSave, onDelete }: ProjectCardProps) {
  const name = p.name || 'Untitled', href = addressOf({ view: 'project', id: p.id });
  const card = useRef<HTMLDivElement>(null);
  const items = (): MenuEntry[] => [
    { label: 'Open', icon: FolderOpen, onSelect: onOpen },
    { label: 'Open in a new tab', icon: ExternalLink, onSelect: () => { window.open(href, '_blank'); } },
    'separator',
    { label: 'Rename', icon: PencilLine, shortcut: 'F2', onSelect: () => onRename(true) },
    { label: 'Duplicate', icon: Copy, onSelect: onDuplicate },
    { label: 'Save as a file', icon: FileDown, onSelect: onSave },
    'separator',
    { label: 'Delete', icon: Trash2, danger: true, shortcut: 'Backspace', onSelect: onDelete },
  ];
  const onClick = (e: MouseEvent) => {
    // Command-click and the like do what they do for every link.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onOpen();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'F2') { e.preventDefault(); onRename(true); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onDelete(); }
  };
  const done = () => { onRename(false); card.current?.querySelector('a')?.focus(); };
  const exporting = useEditor((s) => { const now = exportProgress(s.exports, p.id); return now && percentText(now.part); });
  const state = exporting !== null ? `exporting, ${exporting}` : isOpen ? 'open now' : timeAgo(p.updatedAt);
  const facts = `${aspectName(p.width, p.height)}, ${sizeText(p.width, p.height)}`;
  return (
    <div ref={card} className={css.card} role="listitem" data-project={p.id} onContextMenu={(e) => openMenu(e, items(), name)}>
      <a href={href} className={css.open} data-roving="" tabIndex={-1} draggable={false} aria-label={`${name}, ${formatDuration(p.duration)}, ${facts}, changed ${timeAgo(p.updatedAt)}`} onClick={onClick} onKeyDown={onKeyDown}>
        <Picture project={p} />
      </a>
      <div className={css.words}>
        <div className={css.line}>
          {renaming
            ? <TextField autoFocus selectOnFocus label="Name of the project" value={p.name} onCommit={(v) => void renameProject(p.id, v)} onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Enter') setTimeout(done); }} onBlur={() => onRename(false)} />
            : <span className={css.name} title={name} onDoubleClick={() => onRename(true)}>{name}</span>}
          {!renaming && <Menu items={items} align="end" trigger={<IconButton icon={Ellipsis} size="s" label={`Actions for ${name}`} className={css.more} />} />}
        </div>
        <span className={css.facts} title={facts}>{aspectName(p.width, p.height)}, {describe(p).toLowerCase()}, {state}</span>
      </div>
    </div>
  );
}

/** First the poster of the first clip, which is there at once, then a finished frame of the video. */
export function Picture({ project: p }: { project: ProjectSummary }) {
  const box = useRef<HTMLSpanElement>(null), [seen, setSeen] = useState(false), [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); watch.disconnect(); } }, { rootMargin: '200px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const frame = useFrame(seen && p.duration > 0 ? urls.frame(p.id, tellingTime(p.duration), 360, p.version) : null);
  const src = frame.src ?? (p.posterMediaId && !broken ? urls.poster(p.posterMediaId) : null);
  const shape = p.width >= p.height ? { width: '46%', aspectRatio: `${p.width} / ${p.height}` } : { height: '64%', aspectRatio: `${p.width} / ${p.height}` };
  return (
    <span ref={box} className={css.picture}>
      {src && seen ? <img src={src} alt="" decoding="async" draggable={false} onError={() => setBroken(true)} /> : <span className={css.blank} style={shape}>{p.duration > 0 && <Film size={16} aria-hidden />}</span>}
      {p.duration > 0 && <span className={css.length}>{formatDuration(p.duration)}</span>}
    </span>
  );
}
