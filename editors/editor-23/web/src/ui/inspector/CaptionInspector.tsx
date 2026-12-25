// One caption's words and timing, and the style all captions share.
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { dismissCaptions } from '../../state/ops.ts';
import type { Found } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { DEFAULT_CAPTION_STYLE } from '../../../../shared/plan.ts';
import type { Caption, CaptionStyle } from '../../../../shared/types.ts';
import { ColorField } from '../common/ColorField.tsx';
import { Field, Section, Segmented } from '../common/fields.tsx';
import { Slider, percent } from '../common/Slider.tsx';
import { retype } from '../library/captions.ts';
import { openTab } from '../uiStore.ts';
import { TextLooks } from './TextStyle.tsx';
import type { Styled } from './TextStyle.tsx';
import { Timing } from './Timing.tsx';
import { editItems, endGesture, idsOf } from './common.tsx';

function Words({ caption }: { caption: Caption }) {
  const [text, setText] = useState(caption.text);
  useEffect(() => setText(caption.text), [caption.id, caption.text]);
  return (
    <div className="insp-text">
      <textarea
        className="input"
        aria-label="Caption text"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const next = text.trim();
          if (next && next !== caption.text) editItems<Caption>('Edit caption', [caption.id], (c) => retype(c, next));
          else setText(caption.text);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

export function CaptionStyleSections() {
  const project = useEditor((s) => s.project)!;
  const style: CaptionStyle = { ...DEFAULT_CAPTION_STYLE, ...project.captionStyle };
  const change = (recipe: (s: CaptionStyle) => void, merge?: string) =>
    useEditor.getState().apply(
      'Caption style',
      (d) => {
        const next: CaptionStyle = { ...DEFAULT_CAPTION_STYLE, ...d.captionStyle };
        recipe(next);
        d.captionStyle = next;
      },
      merge && `capstyle:${merge}`,
    );
  return (
    <>
      <Section title="All captions" modified={!!project.captionStyle} onReset={() => useEditor.getState().apply('Reset caption style', (d) => void delete d.captionStyle)}>
        <Field label="Appear">
          <Segmented
            className="wide"
            label="How words appear"
            value={style.mode ?? 'highlight'}
            onChange={(mode) => change((s) => void (s.mode = mode))}
            options={[
              { value: 'block', label: 'Line', tip: 'The whole line at once' },
              { value: 'highlight', label: 'Karaoke', tip: 'The spoken word lights up' },
              { value: 'word', label: 'Word', tip: 'One big word at a time' },
              { value: 'build', label: 'Build', tip: 'Words appear as they are spoken' },
            ]}
          />
        </Field>
        {style.mode === 'highlight' && (
          <ColorField label="Spoken word" value={style.highlight ?? '#ffd83d'} onChange={(v) => change((s) => void (s.highlight = v), 'highlight')} onEnd={endGesture} />
        )}
        <Slider label="Height" value={style.y ?? 0.82} min={0.05} max={0.95} step={0.005} def={0.82} onChange={(v) => change((s) => void (s.y = v), 'y')} onEnd={endGesture} {...percent} />
        <button className="btn wide-button" onClick={() => openTab('captions')}>
          Style presets and all captions
        </button>
      </Section>
      <TextLooks
        values={[style as Styled]}
        set={(recipe, merge) => change(recipe as (s: CaptionStyle) => void, merge)}
        height={project.height}
        defaultSize={0.055}
      />
    </>
  );
}

export function CaptionInspector({ items }: { items: Found[] }) {
  const one = items.length === 1 ? (items[0].item as Caption) : null;
  const ids = idsOf(items);
  return (
    <>
      {one ? <Words caption={one} /> : <p className="hint pad">{items.length} captions selected. The style below applies to all captions.</p>}
      <Timing items={items} />
      <CaptionStyleSections />
      <div className="insp-footer">
        <button
          className="btn wide-button"
          onClick={() => {
            useEditor.getState().apply('Delete captions', (d) => {
              dismissCaptions(d, ids);
              d.captions = d.captions?.filter((c) => !ids.includes(c.id));
            });
            useEditor.getState().select([]);
          }}
        >
          <Trash2 size={13} /> Delete {one ? 'this caption' : 'these captions'}
        </button>
      </div>
    </>
  );
}
