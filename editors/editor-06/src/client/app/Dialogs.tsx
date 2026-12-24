import type { ComponentType } from 'react';
import { closeDialog, useDialogs, type DialogId, type DialogPartProps } from './dialog-state';
import { ExportDialog } from './export/ExportDialog';
import { About } from './help/About';
import { Help } from './help/Help';
import { Palette } from './palette/Palette';
import { PasteAttributes } from './paste/PasteAttributes';
import { NewProject } from './projects/NewProject';
import { Preferences } from './settings/Preferences';
import { ProjectSettings } from './settings/ProjectSettings';
import { Shortcuts } from './shortcuts/Shortcuts';
import { Storage } from './storage/Storage';
import { Versions } from './versions/Versions';

const PARTS: Record<DialogId, ComponentType<DialogPartProps>> = {
  export: ExportDialog, commands: Palette, shortcuts: Shortcuts, versions: Versions, 'project-settings': ProjectSettings,
  preferences: Preferences, storage: Storage, 'paste-attributes': PasteAttributes, help: Help, about: About, 'new-project': NewProject,
};

export function Dialogs() {
  const { id, open, turn } = useDialogs();
  if (!id) return null;
  const Part = PARTS[id];
  return <Part key={turn} open={open} onClose={closeDialog} />;
}
