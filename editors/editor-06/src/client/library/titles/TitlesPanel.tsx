import { BookmarkPlus, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { TITLE_PRESETS } from '@shared/render';
import type { Title } from '@shared/types';
import { isSticker } from '../../edit/ops';
import { usePrimaryItem } from '../../state/hooks';
import { getProject, getSelectedItems } from '../../state/store';
import { Button, IconButton, Panel, Popover, Segmented, TextField, toast, type MenuEntry } from '../../ui';
import { restyleTitles } from '../add';
import { CatalogueTile } from '../common/CatalogueTile';
import { useFavourites, useRecent } from '../common/favourites';
import { PanelSearch } from '../common/PanelSearch';
import { useRemembered } from '../common/remember';
import { sectionsOf, type Entry } from '../common/sections';
import { Shelves } from '../common/Shelves';
import { findTitleStyle, ownStyles, saveOwnStyle, type OwnStyle } from '../catalogue/title-styles';
import { wordsFor } from '../catalogue/words';
import type { LibraryDrag } from '../drag';
import type { TileScene } from '../live/LiveCanvas';
import { titleScene } from '../live/scenes';
import { writeInStyle } from './write';
import css from './TitlesPanel.module.css';

interface StyleEntry extends Entry { scene: TileScene; drag: LibraryDrag }
const OWN = 'My styles';
const entry = (id: string, name: string, category: string, scene: TileScene): StyleEntry => ({ id, name, category, scene, drag: { type: 'title', preset: id }, words: `title text ${wordsFor.titles(category)}` });
const BUILT_IN = TITLE_PRESETS.map((p) => entry(p.id, p.name, p.category, titleScene(p.id, p)));
const ownEntry = (s: OwnStyle) => entry(`own:${s.id}`, s.name, OWN, titleScene(`own:${s.id}`, s));

type Mode = 'add' | 'restyle';
/** Always there, so the tiles stay where they are when a title gets selected. */
const modes = (some: boolean) => [{ value: 'add', label: 'Add new title' }, { value: 'restyle', label: 'Change selected', disabled: !some }] as const;

export function TitlesPanel() {
  const [query, setQuery] = useRemembered('titles.query', ''), [mode, setMode] = useRemembered<Mode>('titles.mode', 'add');
  const own = ownStyles.use(), starred = useFavourites('title'), recent = useRecent('title');
  const primary = usePrimaryItem(), selected = primary?.kind === 'title' && !isSticker(primary.item as Title) ? (primary.item as Title) : null;
  const [naming, setNaming] = useState<string | null>(null);
  const restyles = !!selected && mode === 'restyle';

  const use = (id: string, alt: boolean) => {
    const style = findTitleStyle(id);
    // Alt does the other thing.
    if (style && selected && restyles !== alt) restyleTitles(getSelectedItems().filter((x) => x.kind === 'title' && !isSticker(x.item as Title)).map((x) => x.id), style);
    else writeInStyle(id);
  };
  const ownMenu = (id: string): MenuEntry[] => [
    { label: 'Rename', icon: Pencil, onSelect: () => setNaming(id) },
    { label: 'Delete style', icon: Trash2, danger: true, onSelect: () => removeOwn(id) },
  ];
  const tile = (e: StyleEntry) => (
    <CatalogueTile
      key={e.id} shelf="title" {...e} verb={restyles ? 'Apply to selected title' : 'Add at playhead'} onUse={use} menu={e.category === OWN ? ownMenu : undefined}
      editor={naming === e.id && <TextField label="Name of the style" autoFocus selectOnFocus maxLength={60} value={e.name} onCommit={(name) => renameOwn(e.id, name)} onBlur={() => setNaming(null)} />}
    />
  );
  return (
    <Panel
      title="Titles"
      scroll={false}
      actions={<SaveStyle title={selected} />}
      bar={<>
        <PanelSearch value={query} onChange={setQuery} placeholder="Search title styles" />
        <Segmented wide size="s" label="A click on a style" value={selected ? mode : 'add'} onChange={setMode} options={modes(!!selected)} />
      </>}
    >
      <Shelves id="titles" minWidth={118} query={query} noun="title style" onClearQuery={() => setQuery('')} sections={sectionsOf({ entries: [...own.map(ownEntry), ...BUILT_IN], query, starred, recent, tile })} />
    </Panel>
  );
}

function renameOwn(id: string, name: string): void {
  if (name.trim()) ownStyles.set((list) => list.map((s) => (`own:${s.id}` === id ? { ...s, name: name.trim() } : s)));
}

function removeOwn(id: string): void {
  const before = ownStyles.get(), gone = before.find((s) => `own:${s.id}` === id);
  if (!gone) return;
  ownStyles.set(before.filter((s) => s !== gone));
  toast({ id: `style-${gone.id}`, title: `Deleted style ${gone.name}`, action: { label: 'Undo', onClick: () => ownStyles.set((now) => (now.some((s) => s.id === gone.id) ? now : [gone, ...now])) } });
}

/** Keeps the look of the selected title for other titles and other projects. */
function SaveStyle({ title }: { title: Title | null }) {
  const [open, setOpen] = useState(false), [name, setName] = useState('');
  const first = title?.text.split('\n')[0].slice(0, 28) ?? '';
  const save = () => {
    const project = getProject();
    if (!title || !project) return;
    const own = saveOwnStyle(title, project, name.trim() || first);
    setOpen(false);
    toast({ title: `Saved as ${own.name}`, detail: 'You find it under My styles, in every project in this browser.', tone: 'success' });
  };
  return (
    <Popover
      title="Save style" heading open={open} align="end" focus="first"
      onOpenChange={(next) => { setOpen(next && !!title); setName(first); }}
      trigger={<IconButton icon={BookmarkPlus} label="Save selected title as style" detail={title ? undefined : 'Select a title on the timeline first'} disabled={!title} />}
    >
      <form className={css.form} onSubmit={(e) => { e.preventDefault(); save(); }}>
        <TextField label="Name" size="m" selectOnFocus maxLength={60} value={name} onChange={setName} placeholder="Name of the style" />
        <p className={css.note}>Font, colours, place and animation are kept.</p>
        <Button type="submit" variant="primary" wide>Save style</Button>
      </form>
    </Popover>
  );
}
