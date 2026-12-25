// The transition of the selected cut.
import { Trash2 } from 'lucide-react';
import * as cmd from '../../timeline/commands.ts';
import { maxTransition, setTransition } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { TRANSITION_TYPES } from '../../../../shared/types.ts';
import type { Clip, TransitionType } from '../../../../shared/types.ts';
import { Section } from '../common/fields.tsx';
import { Slider, secs } from '../common/Slider.tsx';
import { cutsOf, setTransitions } from '../edit.ts';
import { TransitionThumb } from '../library/TransitionThumb.tsx';
import { useHover } from '../library/TitleThumb.tsx';
import { TRANSITION_LABELS } from '../library/transitionPreview.ts';
import { endGesture } from './common.tsx';

function Choice({ type, on, onPick }: { type: TransitionType; on: boolean; onPick(): void }) {
  const { hover, bind } = useHover();
  return (
    <button className={`preset-card${on ? ' on' : ''}`} onClick={onPick} aria-pressed={on} {...bind}>
      <div className="preset-thumb">
        <TransitionThumb type={type} playing={hover || on} />
      </div>
      <span className="preset-name">{TRANSITION_LABELS[type]}</span>
    </button>
  );
}

export function TransitionInspector({ clip }: { clip: Clip }) {
  const project = useEditor((s) => s.project)!;
  const t = clip.transition!;
  const max = maxTransition(project, clip.id);
  const cuts = cutsOf(project);
  const set = (type: TransitionType, duration: number, merge?: string) =>
    useEditor.getState().apply('Change transition', (d) => setTransition(d, clip.id, { type, duration }), merge);
  return (
    <>
      <Section title="Length">
        <Slider
          label="Seconds"
          value={t.duration}
          min={0.1}
          max={Math.max(0.1, Math.round(max * 100) / 100)}
          step={0.05}
          def={Math.min(0.6, max)}
          onChange={(v) => set(t.type, Math.min(v, max), `transition:${clip.id}`)}
          onEnd={endGesture}
          {...secs}
        />
        <div className="btn-row">
          <button
            className="btn"
            disabled={cuts.length < 2}
            onClick={() => {
              setTransitions(cuts.map((c) => c.clip.id), t.type, t.duration);
              useEditor.getState().toast(`Applied to all ${cuts.length} cuts.`, 'success');
            }}
          >
            Apply to all cuts
          </button>
          <button className="btn" onClick={() => cmd.removeTransition(clip.id)}>
            <Trash2 size={13} /> Remove
          </button>
        </div>
      </Section>
      <Section title="Style">
        <div className="preset-grid three">
          {TRANSITION_TYPES.map((type) => (
            <Choice key={type} type={type} on={t.type === type} onPick={() => set(type, t.duration)} />
          ))}
        </div>
      </Section>
    </>
  );
}
