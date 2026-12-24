import { ArrowDownWideNarrow, ArrowUpNarrowWide, LayoutGrid, List } from 'lucide-react';
import { IconButton, Menu, Segmented } from '../../ui';
import { PanelSearch } from '../common/PanelSearch';
import { mediaLayout, mediaSort, type Filter, type SortBy } from './list';
import type { Scope } from './scope';
import css from './MediaPanel.module.css';

const KINDS = [{ value: 'all', label: 'All' }, { value: 'video', label: 'Videos' }, { value: 'image', label: 'Pictures' }, { value: 'audio', label: 'Sounds' }] as const;
const SCOPES = [{ value: 'project', label: 'This project' }, { value: 'all', label: 'All files' }] as const;
const SORTS: { value: SortBy; label: string }[] = [{ value: 'date', label: 'Date added' }, { value: 'name', label: 'Name' }, { value: 'length', label: 'Length' }, { value: 'type', label: 'Type' }, { value: 'size', label: 'File size' }];

/** `scope` null: there are no files but those of this project. */
export function Filters({ filter, onChange, scope, onScope }: { filter: Filter; onChange(f: Filter): void; scope: Scope | null; onScope(s: Scope): void }) {
  const layout = mediaLayout.use(), sort = mediaSort.use(), name = SORTS.find((s) => s.value === sort.by)!.label.toLowerCase();
  return (
    <>
      <div className={css.filters}>
        <div className={css.search}><PanelSearch value={filter.query} onChange={(query) => onChange({ ...filter, query })} placeholder="Search files" /></div>
        <Menu align="end" trigger={<IconButton icon={sort.down ? ArrowDownWideNarrow : ArrowUpNarrowWide} size="s" label="Sort and filter" detail={`Sorted by ${name}`} pressed={filter.unused || undefined} />} items={[
          { kind: 'check', label: 'Only files not used yet', checked: filter.unused, onSelect: () => onChange({ ...filter, unused: !filter.unused }) },
          'separator',
          { kind: 'radio', label: 'Sort by', value: sort.by, options: SORTS, onChange: (by) => mediaSort.set({ by: by as SortBy, down: by === 'date' || by === 'size' || by === 'length' }) },
          'separator',
          { kind: 'radio', label: 'Direction', value: sort.down ? 'down' : 'up', options: directionNames(sort.by), onChange: (d) => mediaSort.set({ by: sort.by, down: d === 'down' }) },
        ]} />
        <IconButton icon={layout === 'grid' ? List : LayoutGrid} size="s" label={layout === 'grid' ? 'Show as a list' : 'Show as pictures'} onClick={() => mediaLayout.set(layout === 'grid' ? 'list' : 'grid')} />
      </div>
      {scope && <Segmented wide size="s" label="Which files" value={scope} onChange={onScope} options={SCOPES} />}
      <Segmented wide size="s" label="Kind of files" value={filter.type} onChange={(type) => onChange({ ...filter, type })} options={KINDS} />
    </>
  );
}

function directionNames(by: SortBy) {
  const [up, down] = by === 'date' ? ['Oldest first', 'Newest first'] : by === 'length' ? ['Shortest first', 'Longest first'] : by === 'size' ? ['Smallest first', 'Largest first'] : ['A to Z', 'Z to A'];
  return by === 'name' || by === 'type' ? [{ value: 'up', label: up }, { value: 'down', label: down }] : [{ value: 'down', label: down }, { value: 'up', label: up }];
}
