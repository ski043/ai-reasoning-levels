import { AudioLines, CircleExclamationPoint, Ellipsis, Pencil, Plus, Replace, Trash2 } from 'lucide-react';
import { useRef, type MouseEvent } from 'react';
import { NAMES, plural } from '../../app/words';
import { useEditor } from '../../state/store';
import { formatDuration, openMenu, TextField, Tile, type MenuEntry } from '../../ui';
import { addTemplate } from '../add';
import { isSound, isUsable, missingFiles, templateLength, type Template } from '../catalogue/templates';
import { startLibraryDrag } from '../drag';
import { LiveCanvas } from '../live/LiveCanvas';
import { templateScene } from '../live/scenes';
import { deleteTemplate, nameTemplate, renameTemplate, replaceContent, useNaming } from './actions';
import css from './TemplatesPanel.module.css';

const KINDS = [['clip', 'clip', 'clips'], ['overlay', NAMES.upper, NAMES.uppers], ['title', 'title', 'titles'], ['audio', 'sound', 'sounds']] as const;
/** "2 clips, 1 title". */
const contents = (t: Template): string => KINDS.map(([kind, one, many]) => { const n = t.board.items.filter((x) => x.kind === kind).length; return n ? plural(n, one, many) : ''; }).filter(Boolean).join(', ');

/** A click adds it, as everywhere in the library; everything else is in its menu. */
export function TemplateTile({ template: t }: { template: Template }) {
  const root = useRef<HTMLDivElement>(null), media = useEditor((s) => s.media), naming = useNaming((s) => s.id === t.id), some = useEditor((s) => s.selection.ids.length > 0);
  const has = (id: string) => media[id], missing = missingFiles(t, has), usable = isUsable(t, has);
  const menu: MenuEntry[] = [
    usable && { label: 'Add at playhead', icon: Plus, onSelect: () => { addTemplate(t.id); } },
    { label: 'Rename', icon: Pencil, onSelect: () => nameTemplate(t.id) },
    { label: 'Replace with the selected items', icon: Replace, disabled: !some, onSelect: () => replaceContent(t) },
    'separator',
    { label: 'Delete template', icon: Trash2, danger: true, onSelect: () => deleteTemplate(t.id) },
  ];
  const open = (at: Pick<MouseEvent, 'clientX' | 'clientY'> & { preventDefault?(): void }) => openMenu(at, menu, t.name);
  const lost = missing.length === 1 ? 'A file is missing' : `${missing.length} files are missing`;
  return (
    <div ref={root} data-live data-library-id={t.id} className={usable ? undefined : css.gone}>
      <Tile
        title={t.name}
        icon={usable ? AudioLines : CircleExclamationPoint}
        thumb={usable && !isSound(t) ? <LiveCanvas scene={templateScene(t, has)} /> : undefined}
        detail={missing.length ? lost : `${formatDuration(templateLength(t))}, ${contents(t)}`}
        mark={missing.length && usable ? <CircleExclamationPoint size={12} className={css.warn} aria-hidden /> : undefined}
        corner={{ label: 'More', icon: Ellipsis, onClick: () => { const r = root.current!.getBoundingClientRect(); open({ clientX: r.left + 4, clientY: r.top + 30 }); } }}
        // The second click of a double-click must not add a second one.
        onSelect={(e) => { if (e.detail <= 1) addTemplate(t.id); }}
        draggable={!naming && usable}
        onDragStart={(e) => startLibraryDrag(e, { type: 'template', id: t.id })}
        onContextMenu={open}
        editor={naming ? <TextField label="Name of the template" autoFocus selectOnFocus maxLength={60} value={t.name} onCommit={(name) => renameTemplate(t.id, name)} onBlur={() => nameTemplate(null)} /> : undefined}
      />
    </div>
  );
}
