import type { ReactNode } from 'react';
import { clamp, ResizablePanels, stored } from '../ui';
import { interfaceScale } from './settings/scale';
import css from './Shell.module.css';

export interface ShellProps {
  topBar: ReactNode;
  /** The tool rail, 56 px wide. Stays when the library is folded away. */
  rail: ReactNode;
  library: ReactNode;
  viewer: ReactNode;
  inspector: ReactNode;
  timeline: ReactNode;
}

const libraryOpen = stored('shell.library', true);
const inspectorOpen = stored('shell.inspector', true);

/** Which side panels are open. For commands, menus and the rail; `use…` are React hooks. */
export const shell = {
  isLibraryOpen: libraryOpen.get,
  setLibraryOpen: (open: boolean) => libraryOpen.set(open),
  toggleLibrary: () => libraryOpen.set((open) => !open),
  useLibraryOpen: libraryOpen.use,
  isInspectorOpen: inspectorOpen.get,
  setInspectorOpen: (open: boolean) => inspectorOpen.set(open),
  toggleInspector: () => inspectorOpen.set((open) => !open),
  useInspectorOpen: inspectorOpen.use,
  /** Back to the layout of the first start. */
  resetLayout() {
    libraryOpen.set(true);
    inspectorOpen.set(true);
    stored<Record<string, number | null>>('panels.shell.sides', {}).set({});
    stored<Record<string, number | null>>('panels.shell.rows', {}).set({});
  },
};

/** A little wider on large screens, where the viewer has room to spare, and with larger text, so that the same words fit. */
const sideWidth = (scale: number) => (total: number) => Math.round(clamp(total * 0.14, 300, 380) * scale);

/** The frame of the editor. Every part keeps its content; the sizes between them can be changed and are remembered. */
export function Shell({ topBar, rail, library, viewer, inspector, timeline }: ShellProps) {
  const scale = interfaceScale.use(), side = sideWidth(scale), px = (n: number) => Math.round(n * scale);
  const upper = (
    <div className={css.upper}>
      <nav className={css.rail} aria-label="Tools" data-region tabIndex={-1}>{rail}</nav>
      <ResizablePanels
        id="shell.sides"
        direction="row"
        panels={[
          {
            id: 'library', label: 'Library', start: side, min: px(240), max: px(640),
            collapsed: !libraryOpen.use(), onCollapsedChange: (c) => libraryOpen.set(!c),
            content: <section className={css.side} aria-label="Library" data-region tabIndex={-1}>{library}</section>,
          },
          { id: 'viewer', label: 'Viewer', min: 360, content: <section className={css.viewer} aria-label="Viewer" data-region tabIndex={-1}>{viewer}</section> },
          {
            id: 'inspector', label: 'Inspector', start: side, min: px(280), max: px(560),
            collapsed: !inspectorOpen.use(), onCollapsedChange: (c) => inspectorOpen.set(!c),
            content: <section className={css.side} aria-label="Inspector" data-region tabIndex={-1}>{inspector}</section>,
          },
        ]}
      />
    </div>
  );
  return (
    <div className={css.shell}>
      <header className={css.top} aria-label="Project" data-region tabIndex={-1}>{topBar}</header>
      <div className={css.work}>
        <ResizablePanels
          id="shell.rows"
          direction="column"
          panels={[
            { id: 'upper', label: 'Viewer', min: 220, content: upper },
            {
              id: 'timeline', label: 'Timeline', start: (total) => Math.round(total * 0.4), share: true, min: 140,
              content: <section className={css.timeline} aria-label="Timeline" data-region tabIndex={-1}>{timeline}</section>,
            },
          ]}
        />
      </div>
    </div>
  );
}

const CONTROL = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), textarea, [tabindex="0"]';
/** Puts the focus into the next part of the editor, or the one before: the quick way around without a mouse. */
export function moveRegion(by: 1 | -1): void {
  const regions = [...document.querySelectorAll<HTMLElement>('[data-region]')], at = regions.findIndex((r) => r.contains(document.activeElement));
  const next = regions[at < 0 ? (by > 0 ? 0 : regions.length - 1) : (at + by + regions.length) % regions.length];
  (next?.querySelector<HTMLElement>(CONTROL) ?? next)?.focus();
}
