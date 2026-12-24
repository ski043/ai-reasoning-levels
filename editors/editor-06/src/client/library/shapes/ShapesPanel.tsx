import { useMemo } from 'react';
import { Panel, refuseMouseFocus, Segmented, TileGrid } from '../../ui';
import { addLayer, addShape, addTitle } from '../add';
import { CatalogueTile } from '../common/CatalogueTile';
import { noteUsed, useFavourites, useRecent } from '../common/favourites';
import { PanelSearch } from '../common/PanelSearch';
import { useRemembered } from '../common/remember';
import { search } from '../common/search';
import { sectionsOf, type Entry } from '../common/sections';
import { Shelves, type ShelfSection } from '../common/Shelves';
import { ALL_EMOJI, EMOJI_GROUPS, type Emoji } from '../catalogue/emoji';
import { LAYERS, SHAPE_CHOICES, type LayerChoice } from '../catalogue/layers';
import { EMOJI } from '../catalogue/title-styles';
import { startLibraryDrag } from '../drag';
import { LiveCanvas } from '../live/LiveCanvas';
import { layerScene, shapeScene } from '../live/scenes';
import { useCurrentShot } from '../live/stage';
import css from './ShapesPanel.module.css';

type View = 'shapes' | 'layers' | 'stickers';
const VIEWS = [{ value: 'shapes', label: 'Shapes' }, { value: 'layers', label: 'Areas' }, { value: 'stickers', label: 'Stickers' }] as const;
const SHAPE_ENTRIES: Entry[] = SHAPE_CHOICES.map((s) => ({ id: s.id, name: s.name, category: s.category, words: `shape ${s.words ?? ''}` }));
const SHAPE_SCENES = new Map(SHAPE_CHOICES.map((s) => [s.id, shapeScene(s)]));
const RECENT_EMOJI = 16;

const shapeTile = (e: Entry) => (
  <CatalogueTile key={e.id} shelf="shape" id={e.id} name={e.name} scene={SHAPE_SCENES.get(e.id)!} drag={{ type: 'shape', shape: e.id }} verb="Add at playhead" onUse={(id) => addShape(id)} />
);

export function ShapesPanel() {
  const [view, setView] = useRemembered<View>('shapes.view', 'shapes'), [query, setQuery] = useRemembered('shapes.query', '');
  const starred = useFavourites('shape'), recent = useRecent('shape');
  const sections: ShelfSection[] = query.trim() ? found(query)
    : view === 'layers' ? [{ title: 'Areas', plain: true, content: LAYERS.map((l) => <LayerRow key={l.id} layer={l} />) }]
    : view === 'stickers' ? []
    : sectionsOf({ entries: SHAPE_ENTRIES, query: '', starred, recent, tile: shapeTile });
  return (
    <Panel
      title="Shapes"
      scroll={false}
      bar={<>
        <Segmented wide label="What to show" value={query.trim() ? null : view} onChange={(v) => { setQuery(''); setView(v); }} options={VIEWS} />
        <PanelSearch value={query} onChange={setQuery} placeholder="Search shapes and stickers" />
      </>}
    >
      <Shelves key={query.trim() ? 'found' : view} id={`shapes.${view}`} query={query} noun="shape or sticker" onClearQuery={() => setQuery('')} sections={sections}>
        {!query.trim() && view === 'stickers' && <Stickers />}
      </Shelves>
    </Panel>
  );
}

function found(query: string): ShelfSection[] {
  const shapes = search(SHAPE_ENTRIES, query, (e) => ({ name: e.name, words: `${e.category} ${e.words}` }));
  const layers = search(LAYERS, query, (l) => ({ name: l.name, words: l.words }));
  const emoji = search(ALL_EMOJI, query, (e) => e);
  return [
    { title: 'Shapes', content: shapes.map(shapeTile) },
    { title: 'Areas', plain: true, content: layers.map((l) => <LayerRow key={l.id} layer={l} />) },
    { title: 'Stickers', plain: true, content: emoji.length ? [<EmojiGrid key="found" label="Stickers" items={emoji} />] : [] },
  ];
}

function LayerRow({ layer }: { layer: LayerChoice }) {
  const shot = useCurrentShot(), scene = useMemo(() => layerScene(layer.id, shot), [layer.id, shot]);
  return (
    <button
      type="button" className={css.layer} data-live data-library-id={layer.id} draggable onFocus={refuseMouseFocus}
      onDragStart={(e) => startLibraryDrag(e, { type: 'layer', id: layer.id })}
      onClick={(e) => { if (e.detail <= 1) addLayer(layer.id); }}
    >
      <span className={css.picture}><LiveCanvas scene={scene} /></span>
      <span className={css.words}><span className={css.name}>{layer.name}</span><span className={css.detail}>{layer.detail}</span></span>
    </button>
  );
}

function Stickers() {
  const recent = useRecent('emoji'), used = recent.map((c) => ALL_EMOJI.find((e) => e.char === c)).filter((e) => e !== undefined);
  const groups = used.length ? [{ title: 'Used last', items: used }, ...EMOJI_GROUPS] : EMOJI_GROUPS;
  return groups.map((g) => (
    <section key={g.title} className={css.group} aria-label={g.title}>
      <h3 className={css.title}>{g.title}</h3>
      <EmojiGrid label={g.title} items={g.items} />
    </section>
  ));
}

function EmojiGrid({ label, items }: { label: string; items: Emoji[] }) {
  return <TileGrid label={label} minWidth={32} gap={2}>{items.map((e) => <Sticker key={e.char} emoji={e} />)}</TileGrid>;
}

/** Bigger or smaller afterwards like every title: a sticker is a title with one character. */
function Sticker({ emoji }: { emoji: Emoji }) {
  const preset = `${EMOJI}${emoji.char}`, use = () => { noteUsed('emoji', emoji.char, RECENT_EMOJI); addTitle(preset); };
  return (
    <button
      type="button" className={css.sticker} data-roving="" tabIndex={-1} title={emoji.name} aria-label={emoji.name} draggable onFocus={refuseMouseFocus}
      onDragStart={(e) => startLibraryDrag(e, { type: 'title', preset })}
      onClick={(e) => { if (e.detail <= 1) use(); }}
    >{emoji.char}</button>
  );
}
