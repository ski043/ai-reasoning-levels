import { Users } from 'lucide-react';
import { Button, Popover } from '../../ui';
import { usePresence } from '../presence';
import { plural } from '../words';
import css from '../TopBar.module.css';
import own from './SaveStatus.module.css';

/** Says quietly that the project is open somewhere else too. */
export function Others() {
  const others = usePresence((s) => s.others);
  if (!others) return null;
  const where = `Also open in ${plural(others, 'other window')}`;
  return (
    <Popover title="Open somewhere else" width={280} trigger={<Button variant="quiet" size="s" icon={Users} className={css.others} aria-label={where} title={where}>{others}</Button>}>
      <p className={own.details}>{where}. What is changed there appears here by itself. If both change the same thing at the same moment, Rushes asks what to keep.</p>
    </Popover>
  );
}
