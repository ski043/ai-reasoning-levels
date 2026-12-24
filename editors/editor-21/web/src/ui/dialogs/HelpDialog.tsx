import { COMMANDS, keyLabel } from '../../commands.ts';
import { Modal } from '../Dialogs.tsx';

export function HelpDialog() {
  const groups = ['Playback', 'Editing', 'Timeline', 'Project'] as const;
  return (
    <Modal title="Keyboard shortcuts" wide>
      <div className="modal-body shortcuts">
        {groups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            {COMMANDS.filter((c) => c.group === group).map((c) => (
              <div key={c.id}>
                <span>{c.label}</span>
                <span>
                  {c.keys
                    .filter((k) => k !== 'shift+?' && k !== 'shift+delete' && k !== 'mod+=' && k !== 'mod+-')
                    .map((k) => (
                      <kbd key={k}>{keyLabel(k)}</kbd>
                    ))}
                </span>
              </div>
            ))}
          </section>
        ))}
        <section>
          <h3>Mouse</h3>
          {[
            ['Zoom the timeline', 'Ctrl or ⌘ + wheel, or pinch'],
            ['Scroll the timeline sideways', 'Wheel or two fingers'],
            ['Select several', '⇧ or ⌘ + click, or drag a box'],
            ['Trim', 'Drag either end of a clip'],
            ['Slip (keep place, change content)', '⌥ + drag a clip'],
            ['Move off the main track', 'Drag a clip upward'],
            ['Type on the picture', 'Double-click a title'],
          ].map(([what, how]) => (
            <div key={what}>
              <span>{what}</span>
              <span>{how}</span>
            </div>
          ))}
        </section>
      </div>
    </Modal>
  );
}
