import { useState } from 'react';
import { useEditor } from '../../state/store.ts';
import { TRANSITION_TYPES } from '../../../../shared/types.ts';
import type { TransitionType } from '../../../../shared/types.ts';
import { Segmented } from '../common/fields.tsx';
import { Slider, secs } from '../common/Slider.tsx';
import { applyTransition, cutsOf, setTransitions, targetCut } from '../edit.ts';
import { clock, plural } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { startDrag } from './drag.ts';
import { TRANSITION_LABELS } from './transitionPreview.ts';
import { TransitionThumb } from './TransitionThumb.tsx';
import { useHover } from './TitleThumb.tsx';

export const transitionDuration = () => loadPref('transitionDuration', 0.6);

function Card({ type, current, onPick }: { type: TransitionType; current: boolean; onPick(): void }) {
  const { hover, bind } = useHover();
  return (
    <button className={`preset-card${current ? ' on' : ''}`} draggable onDragStart={(e) => startDrag(e, { kind: 'transition', type })} onClick={onPick} {...bind}>
      <div className="preset-thumb">
        <TransitionThumb type={type} playing={hover} />
      </div>
      <span className="preset-name">{TRANSITION_LABELS[type]}</span>
    </button>
  );
}

export function TransitionsTab() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const selected = useEditor((s) => s.selectedTransition);
  // re-render when the playhead moves to another cut
  const nearest = useEditor((s) => (s.playing ? null : (targetCut()?.clip.id ?? null)));
  const [duration, setDuration] = useState(transitionDuration);
  const [scope, setScope] = useState<'one' | 'all'>('one');
  const cuts = project ? cutsOf(project) : [];
  const cut = cuts.find((c) => c.clip.id === (selected ?? nearest)) ?? (project && (selection.length || selected) ? targetCut() : null);
  const applied = cuts.filter((c) => c.clip.transition);

  return (
    <>
      <header className="panel-head">
        <h2>Transitions</h2>
      </header>
      <div className="panel-tools stack">
        <Segmented
          className="wide"
          label="Where to apply"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'one', label: 'One cut' },
            { value: 'all', label: `All cuts${cuts.length ? ` (${cuts.length})` : ''}` },
          ]}
        />
        <Slider
          label="Length"
          value={duration}
          min={0.1}
          max={2}
          step={0.05}
          def={0.6}
          onChange={(v) => {
            setDuration(v);
            savePref('transitionDuration', v);
          }}
          {...secs}
        />
        <p className="hint">
          {!cuts.length
            ? 'Put two clips next to each other on the main track to use transitions.'
            : scope === 'all'
              ? `Clicking a style applies it to ${plural(cuts.length, 'cut')}.`
              : cut
                ? `Clicking a style applies it to the cut at ${clock(cut.at)}. Select another clip to change that.`
                : 'Clicking a style applies it to the cut nearest the playhead.'}
        </p>
      </div>
      <div className="panel-scroll">
        <div className="preset-grid">
          {TRANSITION_TYPES.map((t) => (
            <Card key={t} type={t} current={scope === 'one' && cut?.clip.transition?.type === t} onPick={() => applyTransition(t, duration, scope === 'all')} />
          ))}
        </div>
        {applied.length > 0 && (
          <button className="btn wide-button" onClick={() => setTransitions(applied.map((c) => c.clip.id), null, 0)}>
            Remove all transitions ({applied.length})
          </button>
        )}
      </div>
    </>
  );
}
