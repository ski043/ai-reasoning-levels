import { TITLE_PRESETS } from '../../../../shared/presets.ts';
import { addTitle } from '../../actions.ts';
import { TextPreview } from '../TextPreview.tsx';
import { draggable } from './Library.tsx';

export function TextTab() {
  return (
    <div className="panel">
      <div className="presets">
        {TITLE_PRESETS.map((p) => (
          <button key={p.id} className="preset" onClick={() => addTitle(p.id)} {...draggable('title', p.id)} data-preset={p.id} title="Add at the playhead, or drag to the timeline">
            <TextPreview preset={p.title} />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Move, resize and rotate titles right on the picture. Double-click one to type.</p>
    </div>
  );
}
