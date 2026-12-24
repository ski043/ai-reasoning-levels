// A grid of tiles that show what a choice does to this very item. A few at first, all of them on request.
import { Ban, ChevronDown, ChevronUp } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Button, stored, Tile, TileGrid } from '../../ui';
import { Still, type Scene } from '../stills/Still';
import css from './LiveTiles.module.css';

export interface Choice { id: string; name: string; category?: string; scene: Scene | null }

interface LiveTilesProps {
  /** Remembers under this name whether all are shown. */
  id: string;
  label: string;
  /** Words for the button: "looks". */
  many: string;
  choices: readonly Choice[];
  /** null: several values. '': none. */
  value: string | null;
  /** '' for none. */
  onPick(id: string): void;
  /** Name of the tile that removes it. Missing: something is always chosen. */
  none?: string;
  aspect?: number;
  few?: number;
  footer?: ReactNode;
}

export function LiveTiles({ id, label, many, choices, value, onPick, none, aspect = 16 / 9, few = 6 }: LiveTilesProps) {
  const memory = stored(`inspector.all.${id}`, false), all = memory.use();
  const room = few - (none === undefined ? 0 : 1), foldable = choices.length > room;
  const groups = useMemo(() => {
    if (all || !foldable) return [...new Set(choices.map((c) => c.category ?? ''))].map((name) => ({ name, list: choices.filter((c) => (c.category ?? '') === name) }));
    const first = choices.slice(0, room), chosen = choices.find((c) => c.id === value);
    return [{ name: '', list: chosen && !first.includes(chosen) ? [...first.slice(0, -1), chosen] : first }];
  }, [all, foldable, choices, value, room]);

  const tile = (c: Choice) => (
    <div key={c.id} data-live>
      <Tile wrap title={c.name} aspect={aspect} selected={c.id === value} thumb={<Still scene={c.scene} />} onSelect={() => onPick(c.id)} />
    </div>
  );
  const nothing = none !== undefined && <Tile title={none} aspect={aspect} selected={value === ''} icon={Ban} onSelect={() => onPick('')} />;
  return (
    <div className={css.tiles}>
      {groups.map((g, i) => (
        <div key={g.name}>
          {g.name && <h4 className={css.group}>{g.name}</h4>}
          <TileGrid label={g.name ? `${label}: ${g.name}` : label} minWidth={78}>{i === 0 && nothing}{g.list.map(tile)}</TileGrid>
        </div>
      ))}
      {foldable && (
        <Button size="s" variant="quiet" icon={all ? ChevronUp : ChevronDown} className={css.more} onClick={() => memory.set(!all)}>
          {all ? 'Show fewer' : `Show all ${choices.length} ${many}`}
        </Button>
      )}
    </div>
  );
}
