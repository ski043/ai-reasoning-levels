import type { TransitionType } from '../../../../shared/model.ts';
import { applyToAllCuts, applyTransition } from '../../actions.ts';
import { draggable } from './Library.tsx';

export const TRANSITIONS: { type: TransitionType; name: string }[] = [
  { type: 'dissolve', name: 'Cross dissolve' },
  { type: 'dip-black', name: 'Dip to black' },
  { type: 'dip-white', name: 'Dip to white' },
  { type: 'flash', name: 'Flash' },
  { type: 'wipe-left', name: 'Wipe left' },
  { type: 'wipe-right', name: 'Wipe right' },
  { type: 'wipe-up', name: 'Wipe up' },
  { type: 'wipe-down', name: 'Wipe down' },
  { type: 'slide-left', name: 'Push left' },
  { type: 'slide-right', name: 'Push right' },
  { type: 'slide-up', name: 'Push up' },
  { type: 'slide-down', name: 'Push down' },
  { type: 'zoom-in', name: 'Zoom in' },
  { type: 'zoom-out', name: 'Zoom out' },
  { type: 'circle', name: 'Iris' },
  { type: 'blur', name: 'Blur' },
  { type: 'spin', name: 'Spin' },
  { type: 'glitch', name: 'Glitch' },
];

export function TransitionsTab() {
  return (
    <div className="panel">
      <div className="tiles">
        {TRANSITIONS.map((t) => (
          <button key={t.type} className="tile transition-tile" onClick={() => applyTransition(t.type)} {...draggable('transition', t.type)} data-transition={t.type}>
            <span className={`demo ${t.type}`}>
              <i />
              <i />
            </span>
            <span>{t.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Click to put it on the cut nearest the playhead, or drag it onto a cut.</p>
      <div className="row">
        <button className="wide" onClick={() => applyToAllCuts('dissolve')}>
          Dissolve on every cut
        </button>
        <button className="wide" onClick={() => applyToAllCuts(null)}>
          Remove all
        </button>
      </div>
    </div>
  );
}
