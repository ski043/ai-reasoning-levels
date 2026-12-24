import { Import, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import type { MediaItem } from '@shared/types';
import { importTo } from '../../edit/actions';
import { useCommand } from '../../edit/commands';
import { isEmptyProject } from '../../edit/ops';
import { SaidInFiles, useSaid } from '../../speech/SaidInFiles';
import { getMedia, useEditor, type Upload } from '../../state/store';
import { filesFromPaste } from '../../state/uploads';
import { Button, EmptyState, formatDuration, IconButton, isTextEntry, Panel, VirtualGrid, type VirtualHandle } from '../../ui';
import { useRemembered, useScrollMemory } from '../common/remember';
import { NothingFound } from '../common/Shelves';
import { Filters } from './Filters';
import { useMediaKeys } from './keys';
import { arrange, inOrder, mediaLayout, mediaSort, NO_FILTER, type Filter } from './list';
import { MediaTile } from './MediaTile';
import { placeFiles } from './place';
import { useLacksRoom } from './room';
import { useFileScope } from './scope';
import { askToDelete, clickMedia, openPreview, useMediaState } from './state';
import { UploadTile } from './UploadTile';
import css from './MediaPanel.module.css';

type Entry = { id: string; media: MediaItem; upload?: undefined } | { id: string; upload: Upload; media?: undefined };
/** Two tiles beside each other in the narrowest useful panel; big enough to see something while skimming. */
const TILE = 118, WORDS = 36, ROW = 40;
const isUnderWay = (u: Upload) => u.status !== 'done' && u.status !== 'failed';

/** The files as they are shown and as they were imported, for whoever puts several of them on the timeline. */
const latest: { shown: readonly MediaItem[]; imported: readonly MediaItem[] } = { shown: [], imported: [] };
export const inPlaceOrder = (ids: readonly string[]): string[] => inOrder(ids, latest.shown, latest.imported.map((m) => m.id));
/** The files that come along with one: all selected ones if it is one of them. */
const company = (id: string): string[] => { const { selected } = useMediaState.getState(); return selected.includes(id) ? inPlaceOrder(selected.filter((x) => getMedia(x))) : [id]; };
const onAdd = (id: string): void => { placeFiles(company(id), 'append'); };
const onClick = (id: string, keys: Parameters<typeof clickMedia>[2]): void => clickMedia(id, latest.shown.map((m) => m.id), keys);

export function MediaPanel() {
  const { files, own, used, scope, choose } = useFileScope(), uploads = useEditor((s) => s.uploads);
  const layout = mediaLayout.use(), sort = mediaSort.use(), [filter, setFilter] = useRemembered<Filter>('media.filter', NO_FILTER);
  const pool = scope === 'project' ? own : files;
  const shown = useMemo(() => arrange(pool, filter, sort, used), [pool, filter, sort, used]);
  const said = useSaid(useMemo(() => arrange(pool, { ...filter, query: '' }, sort, used), [pool, filter, sort, used]), filter.query);
  const entries = useMemo<Entry[]>(() => [...uploads.filter(isUnderWay).map((upload) => ({ id: `upload:${upload.id}`, upload })), ...shown.map((media) => ({ id: media.id, media }))], [uploads, shown]);
  latest.shown = shown;
  latest.imported = files;

  const lacksRoom = useLacksRoom(files), root = useRef<HTMLDivElement>(null), grid = useRef<VirtualHandle>(null);
  useScrollMemory(root, `media.${layout}`);
  useMediaKeys(root, () => shown.map((m) => m.id));
  useReveal(grid, entries, (id) => { setFilter(NO_FILTER); if (!own.some((m) => m.id === id)) choose('all'); });

  const clear = () => setFilter({ ...filter, query: '' }), more = scope === 'project' && files.length > own.length;
  /** The viewer asks for the first files then, with a button that nobody can miss. */
  const isNew = useEditor((s) => !!s.project && isEmptyProject(s.project)) && !own.length;
  const empty = !files.length ? <NoFiles />
    : filter.query.trim() ? (more
      ? <EmptyState title={`No file of this project matches “${filter.query.trim()}”`} action={<Button size="s" onClick={() => choose('all')}>Search all files</Button>} />
      : <NothingFound query={filter.query} noun="file" onClear={clear} />)
    : !pool.length ? <NoFiles others={() => choose('all')} />
    : <EmptyState title={filter.unused ? 'Every file is used already' : 'No files of this kind yet'} action={<Button size="s" onClick={() => setFilter(NO_FILTER)}>Show all kinds</Button>} />;
  return (
    <div ref={root} className={css.root} onPaste={(e) => {
      const pasted = filesFromPaste(e.clipboardData);
      if (!pasted.length || isTextEntry(e.target as Element)) return;
      e.preventDefault();
      void importTo(pasted);
    }}>
      <Panel
        title="Media"
        scroll={false}
        actions={!isNew && <ImportButton />}
        bar={files.length > 0 && <Filters filter={filter} onChange={setFilter} scope={files.length > own.length ? scope : null} onScope={choose} />}
      >
        <div className={css.body}>
          {(entries.length > 0 || !said.length) && <VirtualGrid
            key={layout} ref={grid} label="Files" className={css.grid}
            items={entries} keyOf={(x) => x.id} empty={empty}
            minWidth={layout === 'grid' ? TILE : undefined} gap={layout === 'grid' ? 8 : 0} padding={layout === 'grid' ? 12 : 8}
            itemHeight={layout === 'grid' ? gridHeight : ROW}
            render={(x) => (x.upload ? <UploadTile upload={x.upload} layout={layout} /> : <MediaTile media={x.media} layout={layout} used={used.has(x.media.id)} lacksRoom={lacksRoom} onAdd={onAdd} onClick={onClick} company={company} />)}
          />}
          {said.length > 0 && <SaidInFiles said={said} alone={!entries.length} onOpen={openPreview} />}
          {pool.length > 0 && <Footer shown={shown.length} total={pool.length} unused={filter.unused} onAll={() => setFilter({ ...filter, unused: false })} />}
        </div>
      </Panel>
    </div>
  );
}
const gridHeight = (width: number) => Math.round((width * 9) / 16) + WORDS;

function ImportButton() {
  const command = useCommand('import');
  return <Button size="s" icon={Import} title={command.shortcut ? `Import files (${command.shortcut})` : 'Import files'} disabled={!command.enabled} onClick={command.run}>Import</Button>;
}

/** `others`: shows the files of other projects, where there are some. */
function NoFiles({ others }: { others?(): void }) {
  return (
    <EmptyState
      icon={Import} title="Or drop files here" detail="Videos, sounds and pictures, also whole folders. You can paste them too."
      action={others && <Button onClick={others}>Show all files</Button>}
    />
  );
}

const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

function Footer({ shown, total, unused, onAll }: { shown: number; total: number; unused: boolean; onAll(): void }) {
  const selected = useMediaState((s) => s.selected), parts = useMediaState((s) => s.parts), media = useEditor((s) => s.media);
  const chosen = selected.map((id) => media[id]).filter((m) => m !== undefined), length = chosen.reduce((n, m) => n + (parts[m.id] ? parts[m.id]!.out - parts[m.id]!.in : m.duration ?? 0), 0);
  const text = chosen.length ? `${chosen.length} selected${length ? `, ${formatDuration(length)}` : ''}` : unused ? `${count(shown)} not used yet` : shown === total ? count(total) : `${shown} of ${count(total)}`;
  return (
    <footer className={css.footer}>
      <span className={css.count} role="status">{text}</span>
      {chosen.length > 0 ? <>
        <IconButton icon={Trash2} size="s" label={chosen.length === 1 ? 'Delete file' : 'Delete files'} shortcut="Backspace" onClick={() => void askToDelete(chosen.map((m) => m.id))} />
        <Button size="s" icon={Plus} onClick={() => onAdd(chosen[0].id)}>Add to timeline</Button>
      </> : unused && <Button size="s" variant="quiet" onClick={onAll}>Show used ones too</Button>}
    </footer>
  );
}

/** Scrolls to a file somebody asked for. A filter that hides it is taken away first. */
function useReveal(grid: RefObject<VirtualHandle | null>, entries: readonly Entry[], show: (id: string) => void): void {
  const reveal = useMediaState((s) => s.reveal), done = useRef(0);
  useEffect(() => {
    if (!reveal || done.current === reveal.turn) return;
    const at = entries.findIndex((x) => x.id === reveal.id);
    if (at < 0) { if (getMedia(reveal.id)) show(reveal.id); return; }
    done.current = reveal.turn;
    // The grid knows its size only after it was measured.
    requestAnimationFrame(() => grid.current?.scrollToIndex(at));
  }, [reveal, entries]);
}
