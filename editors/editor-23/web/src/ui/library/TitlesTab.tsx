import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Title } from '../../../../shared/types.ts';
import { useEditor } from '../../state/store.ts';
import { addTitle } from '../edit.ts';
import { startDrag } from './drag.ts';
import { deleteStyle, useStyles } from './myStyles.ts';
import { placeLowTitle } from './titlePlace.ts';
import { TITLE_CATEGORIES, TITLE_PRESETS } from './titlePresets.ts';
import type { TitleCategory } from './titlePresets.ts';
import { TitleThumb, useHover } from './TitleThumb.tsx';

function Card({ name, title, low, onDelete }: { name: string; title: Partial<Title>; low?: boolean; onDelete?: () => void }) {
  const { hover, bind } = useHover();
  // where it goes depends on the picture's format and on the caption style of this video
  const placed = (at?: number) => {
    const project = useEditor.getState().project;
    return low && project ? placeLowTitle(title, project, at) : title;
  };
  const add = () => addTitle(placed(useEditor.getState().playhead));
  return (
    <div
      className="preset-card"
      role="button"
      tabIndex={0}
      aria-label={`Add title: ${name}`}
      draggable
      onDragStart={(e) => startDrag(e, { kind: 'title', title: placed() })}
      onClick={add}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          add();
        }
      }}
      {...bind}
    >
      <div className="preset-thumb">
        <TitleThumb title={title} playing={hover} />
        <span className="round accent add">
          <Plus size={14} />
        </span>
        {onDelete && (
          <button
            className="round delete"
            aria-label={`Delete style ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>
      <span className="preset-name">{name}</span>
    </div>
  );
}

export function TitlesTab() {
  const [category, setCategory] = useState<TitleCategory | 'All'>('All');
  const mine = useStyles((s) => s.styles);
  return (
    <>
      <header className="panel-head">
        <h2>Titles</h2>
        <button className="btn primary" onClick={() => addTitle({ text: 'Your text', font: 'Inter-800', size: 0.09, shadow: { color: '#000000', blur: 0.2, x: 0, y: 0.04, opacity: 0.5 } })} data-tip="Plain title at the playhead">
          <Plus size={14} /> Text
        </button>
      </header>
      <div className="chips" role="tablist">
        {(['All', ...TITLE_CATEGORIES] as const).map((c) => (
          <button key={c} role="tab" aria-selected={category === c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="panel-scroll">
        {mine.length > 0 && category === 'All' && (
          <>
            <h3 className="caps">My styles</h3>
            <div className="preset-grid">
              {mine.map((s) => (
                <Card key={s.id} name={s.name} title={s.title} onDelete={() => deleteStyle(s.id)} />
              ))}
            </div>
          </>
        )}
        {TITLE_CATEGORIES.filter((c) => category === 'All' || c === category).map((c) => (
          <section key={c}>
            <h3 className="caps">{c}</h3>
            <div className="preset-grid">
              {TITLE_PRESETS.filter((p) => p.category === c).map((p) => (
                <Card key={p.id} name={p.name} title={p.title} low={p.low} />
              ))}
            </div>
          </section>
        ))}
        <p className="hint">Click to add at the playhead, or drag onto the timeline. Double-click a title on the picture to type.</p>
      </div>
    </>
  );
}
