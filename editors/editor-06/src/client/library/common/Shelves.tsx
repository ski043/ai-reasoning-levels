import { SearchX } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Button, EmptyState, TileGrid } from '../../ui';
import { useScrollMemory } from './remember';
import css from './Shelves.module.css';

export interface ShelfSection { title: string; /** At the end of the heading line. */ end?: ReactNode; content: ReactNode[]; /** Instead of a grid of tiles. */ plain?: boolean }

export interface ShelvesProps {
  /** Remembers the scroll position under this name. */
  id: string;
  sections: ShelfSection[];
  /** Least width of a tile. */
  minWidth?: number;
  query: string;
  /** What is searched, for the message when nothing fits: "title style". */
  noun: string;
  onClearQuery(): void;
  /** Scrolls along above the first heading. */
  children?: ReactNode;
}

/** Tiles under headings, or what the search found. */
export function Shelves({ id, sections, minWidth = 84, query, noun, onClearQuery, children }: ShelvesProps) {
  const box = useRef<HTMLDivElement>(null);
  useScrollMemory(box, id);
  useSteadyPress(box);
  const filled = sections.filter((s) => s.content.length || s.end);
  return (
    <div ref={box} className={css.box}>
      {children}
      {filled.map((s) => (
        <section key={s.title} className={css.section} aria-label={s.title}>
          <header className={css.head}><h3 className={css.title}>{s.title}</h3>{s.end}</header>
          {s.plain ? <div className={css.plain}>{s.content}</div> : s.content.length > 0 && <TileGrid label={s.title} minWidth={minWidth} className={css.grid}>{s.content}</TileGrid>}
        </section>
      ))}
      {!filled.length && query && <NothingFound query={query} noun={noun} onClear={onClearQuery} />}
    </div>
  );
}

/** What was pressed stays under the pointer, also when that puts something new above it, such as the first favourite. */
function useSteadyPress(box: RefObject<HTMLElement | null>): void {
  const pressed = useRef<{ el: Element; top: number } | null>(null);
  useEffect(() => {
    const el = box.current, off = new AbortController();
    el?.addEventListener('pointerdown', (e) => { const tile = (e.target as Element).closest('[data-library-id]'); pressed.current = tile && { el: tile, top: tile.getBoundingClientRect().top }; }, { signal: off.signal, capture: true });
    el?.addEventListener('scroll', () => { pressed.current = null; }, { signal: off.signal, passive: true });
    return () => off.abort();
  }, [box]);
  useLayoutEffect(() => {
    const at = pressed.current;
    if (at?.el.isConnected && box.current) box.current.scrollTop += at.el.getBoundingClientRect().top - at.top;
  });
}

export function NothingFound({ query, noun, onClear }: { query: string; noun: string; onClear(): void }) {
  return <EmptyState icon={SearchX} title={`No ${noun} matches “${query.trim()}”`} action={<Button size="s" onClick={onClear}>Clear search</Button>} />;
}
