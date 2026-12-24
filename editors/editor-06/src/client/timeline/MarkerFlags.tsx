import { useSyncExternalStore } from 'react';
import type { Marker, Project } from '@shared/types';
import { updateMarker } from '../edit/ops';
import { commit, useEditor } from '../state/store';
import { cx, formatDuration, TextField } from '../ui';
import { useSpan } from './view';
import css from './Ruler.module.css';

/** The marker whose name is being typed. */
let renaming: string | null = null;
const listeners = new Set<() => void>();
export function renameMarker(id: string | null): void { renaming = id; listeners.forEach((f) => f()); }
const useRenaming = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => renaming);

const markerTitle = (m: Marker): string => m.name || (m.chapter ? 'Chapter' : 'Marker');

export function MarkerFlags({ project: p }: { project: Project }) {
  const span = useSpan(), chosen = useEditor((s) => s.selection.marker), editing = useRenaming(), list = p.markers ?? [];
  return list.map((m, i) => {
    const next = list[i + 1]?.t ?? Infinity;
    if (m.id !== editing && (m.t > span.to || Math.min(next, m.t + 60) < span.from)) return null;
    return (
      <div
        key={m.id}
        role="button"
        tabIndex={-1}
        aria-pressed={chosen === m.id}
        aria-label={`${m.chapter ? 'Chapter' : 'Marker'}${m.name ? ` ${m.name}` : ''}, ${formatDuration(m.t)}`}
        title={editing === m.id ? undefined : markerTitle(m)}
        data-marker={m.id}
        className={cx(css.marker, m.chapter && css.chapter, chosen === m.id && css.chosen)}
        style={{ left: `calc(var(--pps) * ${m.t}px)`, '--mark': m.color ?? 'var(--ink-2)', maxWidth: Number.isFinite(next) ? `max(9px, calc(var(--pps) * ${next - m.t}px - 2px))` : undefined } as React.CSSProperties}
      >
        <i className={css.flag} />
        {editing === m.id
          ? <Name marker={m} />
          : <span className={css.markerName}>{m.name}</span>}
      </div>
    );
  });
}

function Name({ marker: m }: { marker: Marker }) {
  return (
    <span className={css.rename} onPointerDown={(e) => e.stopPropagation()} onBlur={() => renameMarker(null)}>
      <TextField autoFocus selectOnFocus value={m.name} label="Name of the marker" placeholder={m.chapter ? 'Chapter name' : 'Name'} onCommit={(name) => commit('Rename marker', (p) => updateMarker(p, m.id, { name: name.trim() }))} />
    </span>
  );
}
