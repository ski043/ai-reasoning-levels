import { CloudOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEditor } from '../state/store';
import { Button, IconButton } from '../ui';
import { openDialog } from './dialog-state';
import { troubleOf } from './words';
import css from './OfflineBanner.module.css';

/** A server that is started again is back before anybody has to know. */
const PATIENCE = 4000;

export function OfflineBanner() {
  const away = useEditor((s) => (!s.connected || s.save.state === 'offline') && s.status !== 'error'), editing = useEditor((s) => !!s.project);
  const trouble = useEditor((s) => (s.connected ? troubleOf(s.save) : null));
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!away) { setShown(false); return; }
    const t = setTimeout(() => setShown(true), PATIENCE);
    return () => clearTimeout(t);
  }, [away]);
  if (!shown) return null;
  return (
    <div className={css.banner} role="status" data-messages>
      <CloudOff className={css.icon} aria-hidden />
      {trouble
        ? <p><strong>Your changes cannot be saved on the server.</strong> {trouble} They are kept on this computer until then.</p>
        : <p><strong>The server does not answer.</strong> {editing ? 'You can go on: your changes are kept on this computer and saved when it is back.' : 'Rushes keeps trying.'}</p>}
      {trouble && <Button size="s" onClick={() => openDialog('storage')}>See what takes the room</Button>}
      <IconButton icon={X} size="s" label="Dismiss" onClick={() => setShown(false)} />
    </div>
  );
}
