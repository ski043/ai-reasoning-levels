import { Download } from 'lucide-react';
import { useCommand } from '../../edit/commands';
import { useEditor } from '../../state/store';
import { Button, ProgressRing, Tooltip } from '../../ui';
import { openDialog } from '../dialog-state';
import { exportProgress } from '../title';
import { percentText, plural } from '../words';
import css from '../TopBar.module.css';

/** The export button. While this project is being exported it shows how far that is and leads to it. */
export function Exporting() {
  const c = useCommand('export');
  const count = useEditor((s) => exportProgress(s.exports, s.project?.id)?.count ?? 0), percent = useEditor((s) => Math.floor((exportProgress(s.exports, s.project?.id)?.part ?? 0) * 100));
  if (count) {
    const text = percentText(percent / 100);
    return (
      <Tooltip label={`Exporting ${plural(count, 'video')}`} detail="Click for details">
        <Button className={css.running} aria-label={`Exporting ${plural(count, 'video')}, ${text}`} onClick={() => openDialog('export', 'list')}>
          <span className={css.group}><ProgressRing value={percent / 100} label="Export" size={16} />{text}</span>
        </Button>
      </Tooltip>
    );
  }
  return (
    <Tooltip label={c.enabled ? 'Export video' : 'There is nothing to export yet'} shortcut={c.keys}>
      <Button variant="primary" icon={Download} className={css.export} disabled={!c.enabled} onClick={c.run}>Export</Button>
    </Tooltip>
  );
}
