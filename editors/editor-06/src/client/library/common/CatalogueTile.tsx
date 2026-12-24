import { Plus, Star, StarOff } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { openMenu, Tile, type MenuEntry } from '../../ui';
import { startLibraryDrag, type LibraryDrag } from '../drag';
import { LiveCanvas, type TileScene } from '../live/LiveCanvas';
import { noteUsed, toggleFavourite, useFavourites, type Shelf } from './favourites';

export interface CatalogueTileProps {
  shelf: Shelf;
  id: string;
  name: string;
  scene: TileScene;
  drag: LibraryDrag;
  /** What a click does: "Add at the playhead". */
  verb: string;
  onUse(id: string, alt: boolean): void;
  /** In use on the selected item. */
  selected?: boolean;
  /** More for the context menu. */
  menu?(id: string): MenuEntry[];
  /** Replaces the name, for renaming in place. */
  editor?: ReactNode;
}

/** A title style, effect or transition: moves under the pointer, a click uses it, and it can be dragged to a place. */
export const CatalogueTile = memo(function CatalogueTile({ shelf, id, name, scene, drag, verb, onUse, selected, menu, editor }: CatalogueTileProps) {
  const starred = useFavourites(shelf).includes(id);
  const use = (alt: boolean) => { noteUsed(shelf, id); onUse(id, alt); };
  const star = { label: starred ? 'Remove from favourites' : 'Add to favourites', icon: Star, pressed: starred, onClick: () => toggleFavourite(shelf, id) };
  return (
    <div data-live data-library-id={id}>
      <Tile
        title={name}
        wrap
        thumb={<LiveCanvas scene={scene} />}
        selected={selected}
        corner={star}
        editor={editor || undefined}
        // The second click of a double-click must not add a second one.
        onSelect={(e) => { if (e.detail <= 1) use(e.altKey); }}
        draggable
        onDragStart={(e) => startLibraryDrag(e, drag)}
        onDragEnd={(e) => { if (e.dataTransfer.dropEffect !== 'none') noteUsed(shelf, id); }}
        onContextMenu={(e) => openMenu(e, [
          { label: verb, icon: Plus, onSelect: () => use(false) },
          ...(menu?.(id) ?? []),
          'separator',
          { label: star.label, icon: starred ? StarOff : Star, onSelect: star.onClick },
        ], name)}
      />
    </div>
  );
});
