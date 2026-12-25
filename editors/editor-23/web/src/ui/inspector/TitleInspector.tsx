// Text, style, position, timing and animation of titles.
import { AlignCenterHorizontal, AlignCenterVertical, BookmarkPlus, PanelBottom } from 'lucide-react';
import type { Found } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import type { Title } from '../../../../shared/types.ts';
import { Section } from '../common/fields.tsx';
import { Slider, degrees, percent } from '../common/Slider.tsx';
import { removeKeys } from '../props.ts';
import { saveStyle } from '../library/myStyles.ts';
import { openTab } from '../uiStore.ts';
import { AnimSection } from './Anim.tsx';
import { TextLooks } from './TextStyle.tsx';
import type { Styled } from './TextStyle.tsx';
import { Timing } from './Timing.tsx';
import { PropSlider, editEach, editItems, endGesture, idsOf, shared } from './common.tsx';

export function TitleInspector({ items }: { items: Found[] }) {
  const project = useEditor((s) => s.project)!;
  const ids = idsOf(items);
  const titles = items.map((f) => f.item as Title);
  const one = titles.length === 1 ? titles[0] : null;
  const width = shared(titles, (t) => t.maxWidth ?? 0.94);
  const set = (recipe: (s: Styled) => void, merge?: string) => editItems<Title>('Text style', ids, recipe as (t: Title) => void, merge && `${merge}:${ids.join()}`);
  const place = (label: string, x: number | null, y: number | null) =>
    editEach(label, ids, (f) => {
      const t = f.item as Title;
      if (x !== null) {
        removeKeys(f, 'x');
        t.x = x;
      }
      if (y !== null) {
        removeKeys(f, 'y');
        t.y = y;
      }
    });

  return (
    <>
      {one ? (
        <div className="insp-text">
          <textarea
            className="input"
            aria-label="Title text"
            rows={Math.min(6, Math.max(2, one.text.split('\n').length))}
            value={one.text}
            placeholder="Type your title…"
            onChange={(e) => editItems<Title>('Edit text', ids, (t) => void (t.text = e.target.value), `text:${one.id}`)}
            onBlur={endGesture}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') e.currentTarget.blur();
            }}
          />
          <p className="hint">You can also double-click the title on the picture.</p>
        </div>
      ) : (
        <p className="hint pad">Changes apply to all {titles.length} titles.</p>
      )}

      <TextLooks values={titles} set={set} height={project.height} defaultSize={0.08} align />

      <Section title="Position">
        <PropSlider items={items} prop="x" label="Position X" min={-0.1} max={1.1} typedMin={-1} typedMax={2} step={0.002} def={0.5} origin={0.5} {...percent} />
        <PropSlider items={items} prop="y" label="Position Y" min={-0.1} max={1.1} typedMin={-1} typedMax={2} step={0.002} def={0.5} origin={0.5} {...percent} />
        <PropSlider items={items} prop="rotation" label="Rotation" min={-180} max={180} typedMin={-3600} typedMax={3600} step={0.5} def={0} origin={0} {...degrees} />
        <PropSlider items={items} prop="opacity" label="Opacity" min={0} max={1} def={1} {...percent} />
        <Slider
          label="Wrap width"
          value={width.value}
          mixed={width.mixed}
          min={0.15}
          max={1}
          step={0.01}
          def={0.94}
          onChange={(v) => editItems<Title>('Wrap width', ids, (t) => void (t.maxWidth = v), `wrap:${ids.join()}`)}
          onEnd={endGesture}
          {...percent}
        />
        <div className="btn-row">
          <button className="btn icon" aria-label="Centre horizontally" data-tip="Centre horizontally" onClick={() => place('Centre title', 0.5, null)}>
            <AlignCenterVertical size={14} />
          </button>
          <button className="btn icon" aria-label="Centre vertically" data-tip="Centre vertically" onClick={() => place('Centre title', null, 0.5)}>
            <AlignCenterHorizontal size={14} />
          </button>
          <button className="btn" data-tip="Move to the lower third" onClick={() => place('Lower third', null, 0.8)}>
            <PanelBottom size={13} /> Lower third
          </button>
        </div>
      </Section>

      <Timing items={items} />
      <AnimSection items={items} text />

      {one && (
        <div className="insp-footer">
          <button
            className="btn wide-button"
            onClick={() => {
              saveStyle(one);
              openTab('titles');
              useEditor.getState().toast('Saved under “Mine” in the Titles tab.', 'success');
            }}
          >
            <BookmarkPlus size={13} /> Save as my style
          </button>
        </div>
      )}
    </>
  );
}
