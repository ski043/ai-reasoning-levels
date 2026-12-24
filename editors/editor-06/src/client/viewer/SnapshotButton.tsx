import { Camera, Copy, ImagePlus } from 'lucide-react';
import { useCommand } from '../edit/commands';
import { IconButton, Menu, Spinner, type MenuEntry } from '../ui';
import { canCopyFrame, copyFrame, downloadFrame, frameToLibrary, useSnapshot } from './snapshot';
import { commandItem } from './menu';
import css from './Transport.module.css';

export const snapshotItems = (): MenuEntry[] => {
  const save = commandItem('snapshot'), disabled = save?.disabled;
  return [
    save && { ...save, label: 'Save picture for the thumbnail', onSelect: () => void downloadFrame() },
    { label: 'Add picture to the library', icon: ImagePlus, disabled, onSelect: () => void frameToLibrary() },
    canCopyFrame() && { label: 'Copy picture', icon: Copy, disabled, onSelect: () => void copyFrame() },
  ];
};

export function SnapshotButton() {
  const busy = useSnapshot((s) => s.busy), c = useCommand('snapshot');
  if (busy) return <span className={css.busy} role="status" aria-label="Making the picture"><Spinner size={14} /></span>;
  return <Menu align="end" side="top" trigger={<IconButton icon={Camera} label="Take this picture" disabled={!c.enabled} />} items={snapshotItems} />;
}
