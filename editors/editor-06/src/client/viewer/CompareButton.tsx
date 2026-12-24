import { Contrast } from 'lucide-react';
import { useCommand } from '../edit/commands';
import { IconButton } from '../ui';
import { compareWhileHeld, useComparing } from './plain';

/** Works as long as it is held, with the mouse as well as with the keyboard. */
export function CompareButton() {
  const c = useCommand('compare'), on = useComparing((s) => s.on);
  return (
    <IconButton
      icon={Contrast} label="Compare" detail="Hold to see the picture without its colours and effects" shortcut={c.keys} pressed={on} disabled={!c.enabled && !on}
      onPointerDown={(e) => { if (e.button === 0) compareWhileHeld(); }}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); compareWhileHeld(); } }}
    />
  );
}
