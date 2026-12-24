import { Search } from 'lucide-react';
import { useCommand } from '../edit/commands';
import { useEditor } from '../state/store';
import { IconButton, Kbd, Skeleton } from '../ui';
import { Exporting } from './topbar/Exporting';
import { FormatMenu } from './topbar/FormatMenu';
import { HistoryMenu } from './topbar/HistoryMenu';
import { MainMenu } from './topbar/MainMenu';
import { Others } from './topbar/Others';
import { ProjectName } from './topbar/ProjectName';
import { SaveStatus } from './topbar/SaveStatus';
import { shell } from './Shell';
import css from './TopBar.module.css';

export function TopBar() {
  const ready = useEditor((s) => !!s.project);
  return (
    <div className={css.bar}>
      <MainMenu />
      <div className={css.project}>
        {ready ? <><ProjectName /><SaveStatus /><Others /></> : <Skeleton width={140} height={14} />}
      </div>
      <div className={css.group}><Step id="undo" /><Step id="redo" /><HistoryMenu /></div>
      <div className={css.end}>
        {ready && <FormatMenu />}
        <CommandSearch />
        <div className={css.group}><PanelToggle id="toggle-library" open={shell.useLibraryOpen()} /><PanelToggle id="toggle-inspector" open={shell.useInspectorOpen()} /></div>
        <Exporting />
      </div>
    </div>
  );
}

function Step({ id }: { id: 'undo' | 'redo' }) {
  const c = useCommand(id);
  return c.icon && <IconButton icon={c.icon} label={c.title} shortcut={c.keys} disabled={!c.enabled} onClick={c.run} />;
}

function PanelToggle({ id, open }: { id: string; open: boolean }) {
  const c = useCommand(id);
  return c.icon && <IconButton icon={c.icon} label={id === 'toggle-library' ? 'Library' : 'Inspector'} shortcut={c.keys} aria-pressed={open} className={open ? css.shown : undefined} onClick={c.run} />;
}

function CommandSearch() {
  const c = useCommand('commands');
  return (
    <button type="button" className={css.search} aria-label="Search commands" onMouseDown={(e) => e.preventDefault()} onClick={c.run}>
      <Search size={14} aria-hidden /><span className={css.searchText}>Search commands</span><Kbd keys={c.keys} />
    </button>
  );
}
