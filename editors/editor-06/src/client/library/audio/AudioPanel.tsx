import { AudioLines, Import, Mic, Pause, Play, Plus, Star, StarOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SFX } from '@shared/audio';
import type { MediaItem } from '@shared/types';
import { runCommand } from '../../edit/commands';
import { Button, EmptyState, openMenu, Panel, Segmented, Skeleton, Tile } from '../../ui';
import { addSfx } from '../add';
import { noteUsed, toggleFavourite, useFavourites, useRecent } from '../common/favourites';
import { stopListening, toggleListening, useListening } from '../common/listen';
import { PanelSearch } from '../common/PanelSearch';
import { useRemembered } from '../common/remember';
import { search } from '../common/search';
import { sectionsOf, type Entry } from '../common/sections';
import { Shelves, type ShelfSection } from '../common/Shelves';
import { useVisible } from '../common/useVisible';
import { Wave } from '../common/Wave';
import { findSfx, sfxSound, type SfxSound } from '../catalogue/sfx';
import { wordsFor } from '../catalogue/words';
import { startLibraryDrag } from '../drag';
import { useMediaKeys } from '../media/keys';
import { MediaTile } from '../media/MediaTile';
import { placeFiles } from '../media/place';
import { useFileScope, type FileScope } from '../media/scope';
import { selectMedia } from '../media/state';
import css from './AudioPanel.module.css';

type View = 'effects' | 'files';
const VIEWS = [{ value: 'effects', label: 'Sound effects' }, { value: 'files', label: 'My sounds' }] as const;
const ENTRIES: Entry[] = SFX.map((s) => ({ id: s.id, name: s.name, category: s.category, words: wordsFor.sfx(s.id) }));

export function AudioPanel() {
  const [view, setView] = useRemembered<View>('audio.view', 'effects'), [query, setQuery] = useRemembered('audio.query', '');
  const starred = useFavourites('sfx'), recent = useRecent('sfx'), files = useFileScope();
  const root = useRef<HTMLDivElement>(null), sounds = view === 'files' ? fileSections(files, query) : null;
  useMediaKeys(root, sounds && (() => sounds.flatMap((s) => s.ids)));
  useEffect(() => stopListening, []);
  const tile = (e: Entry) => <SfxTile key={e.id} id={e.id} name={e.name} />;
  const sections = sounds ?? sectionsOf({ entries: ENTRIES, query, starred, recent, tile });
  return (
    <div ref={root} className={css.root}><Panel
      title="Audio"
      scroll={false}
      actions={view === 'files' && <>
        <Button size="s" variant="quiet" icon={Mic} onClick={() => runCommand('record')}>Record</Button>
        <Button size="s" icon={Import} onClick={() => runCommand('import')}>Import</Button>
      </>}
      bar={<>
        <Segmented wide label="What to show" value={view} onChange={setView} options={VIEWS} />
        <PanelSearch value={query} onChange={setQuery} placeholder={view === 'effects' ? 'Search sound effects' : 'Search my sounds'} />
      </>}
    >
      <Shelves key={view} id={`audio.${view}`} minWidth={118} query={query} noun={view === 'effects' ? 'sound effect' : 'sound'} onClearQuery={() => setQuery('')} sections={sections}>
        {sounds?.length === 0 && !query && <EmptyState icon={AudioLines} title="No sounds yet" detail="Import music or other sounds, or record your voice." />}
      </Shelves>
    </Panel></div>
  );
}

/** The sounds of this project first, then all others. */
function fileSections({ files, own, used }: FileScope, query: string): (ShelfSection & { ids: string[] })[] {
  const shown = search(files.filter((m) => m.type === 'audio').reverse(), query, (m) => ({ name: m.name.replace(/[_.-]/g, ' ') })), here = new Set(own);
  const section = (title: string, list: MediaItem[]) => (list.length ? [{ title, plain: true, ids: list.map((m) => m.id), content: list.map((m) => <FileRow key={m.id} media={m} used={used.has(m.id)} />) }] : []);
  return [...section('This project', shown.filter((m) => here.has(m))), ...section('Other sounds', shown.filter((m) => !here.has(m)))];
}
const onlyOne = (id: string) => [id], add = (id: string) => { stopListening(); placeFiles([id], 'append'); }, pick = (id: string) => selectMedia([id]);
const FileRow = ({ media, used }: { media: MediaItem; used: boolean }) => <MediaTile media={media} layout="list" used={used} onClick={pick} onAdd={add} company={onlyOne} />;

/** A click plays it, a double-click or the plus adds it at the playhead. */
function SfxTile({ id, name }: { id: string; name: string }) {
  const root = useRef<HTMLDivElement>(null), seen = useVisible(root), playing = useListening(`sfx:${id}`), starred = useFavourites('sfx').includes(id);
  const [sound, setSound] = useState<SfxSound | null>(null), [adding, setAdding] = useState(false);
  useEffect(() => {
    if (!seen) return;
    let gone = false;
    sfxSound(id).then((s) => { if (!gone) setSound(s); }, () => { /* it says so when somebody wants to hear it */ });
    return () => { gone = true; };
  }, [id, seen]);
  const listen = () => toggleListening(`sfx:${id}`, () => sfxSound(id).then((s) => s.url));
  const use = () => {
    stopListening();
    noteUsed('sfx', id);
    setAdding(true);
    void addSfx(id).finally(() => setAdding(false));
  };
  const seconds = findSfx(id)!.seconds;
  return (
    <div ref={root} data-library-id={id}>
      <Tile
        title={name} aspect={2.6} meta={`${seconds.toFixed(1)} s`} busy={adding || undefined}
        thumb={sound ? <Wave bars={sound.bars} id={`sfx:${id}`} /> : <Skeleton width="70%" height={2} />}
        mark={playing ? <Pause size={10} aria-label="Playing" /> : undefined}
        onSelect={(e) => { if (e.detail <= 1) listen(); }}
        onOpen={use}
        action={{ label: 'Add at playhead', onClick: use }}
        corner={{ label: starred ? 'Remove from favourites' : 'Add to favourites', icon: Star, pressed: starred, onClick: () => toggleFavourite('sfx', id) }}
        draggable
        onDragStart={(e) => { stopListening(); startLibraryDrag(e, { type: 'sfx', id }); }}
        onContextMenu={(e) => openMenu(e, [
          { label: 'Add at playhead', icon: Plus, onSelect: use },
          { label: playing ? 'Stop' : 'Listen', icon: playing ? Pause : Play, onSelect: listen },
          'separator',
          { label: starred ? 'Remove from favourites' : 'Add to favourites', icon: starred ? StarOff : Star, onSelect: () => toggleFavourite('sfx', id) },
        ], name)}
      />
    </div>
  );
}
