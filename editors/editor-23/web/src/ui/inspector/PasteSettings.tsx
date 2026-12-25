// "Paste settings": choose which of the copied settings go onto the selected clips.
import { useState } from 'react';
import { applySettings, findItem } from '../../state/ops.ts';
import type { SettingGroup } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import type { Clip } from '../../../../shared/types.ts';
import { Modal } from '../common/Modal.tsx';
import { plural } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { usePasteSettings } from './actions.ts';

interface Choice {
  id: string;
  label: string;
  hint: string;
  groups: SettingGroup[];
}

const CHOICES: Choice[] = [
  { id: 'color', label: 'Colour and look', hint: 'Look and colour adjustments', groups: ['look', 'color'] },
  { id: 'effects', label: 'Effects', hint: 'Blur, sharpen, grain and the green screen key', groups: ['effects'] },
  { id: 'sound', label: 'Sound', hint: 'Volume, mute, clean-up and equalizer', groups: ['sound'] },
  { id: 'size', label: 'Size and position', hint: 'Layout, crop, punch-in, frame and shadow', groups: ['size', 'punch'] },
  { id: 'anim', label: 'Animation', hint: 'Entrance, exit and keyframed movement', groups: ['anim', 'motion'] },
];

export function PasteSettings() {
  const targets = usePasteSettings((s) => s.targets);
  return targets ? <Dialog targets={targets} /> : null;
}

function Dialog({ targets }: { targets: string[] }) {
  const source = useEditor((s) => s.settingsClipboard);
  const picture = useEditor((s) => !!s.project && targets.some((id) => findItem(s.project!, id)?.kind !== 'audio'));
  const [chosen, setChosen] = useState<string[]>(() => loadPref('paste-settings', ['color', 'sound']));
  const close = () => usePasteSettings.setState({ targets: null });
  if (!source) return null;
  // a sound has only sound settings; sounds pasted onto take only those
  const fromSound = 'role' in source || !useEditor.getState().media[source.mediaId] || useEditor.getState().media[source.mediaId].type === 'audio';
  const usable = CHOICES.filter((c) => c.id === 'sound' || (!fromSound && picture));
  const groups = usable.filter((c) => chosen.includes(c.id)).flatMap((c) => c.groups);

  const paste = () => {
    const { apply, media, toast } = useEditor.getState();
    let changed = 0;
    apply('Paste settings', (d) => {
      changed = applySettings(d, media, source as Clip, targets, groups);
    });
    savePref('paste-settings', chosen);
    toast(changed ? `Settings pasted onto ${plural(changed, 'clip')}.` : 'Those clips already match.', changed ? 'success' : 'info');
    close();
  };

  return (
    <Modal
      title="Paste settings"
      onClose={close}
      width={400}
      footer={
        <>
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" data-autofocus disabled={!groups.length} onClick={paste}>
            Paste onto {plural(targets.length, 'clip')}
          </button>
        </>
      }
    >
      <div className="paste-list">
        {usable.map((c) => (
          <label key={c.id} className="paste-choice">
            <input
              type="checkbox"
              checked={chosen.includes(c.id)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))}
            />
            <span>
              {c.label}
              <small>{c.hint}</small>
            </span>
          </label>
        ))}
      </div>
    </Modal>
  );
}
