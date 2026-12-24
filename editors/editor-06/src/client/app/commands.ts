// Commands that belong to the application around the editor.
import { AppWindow, ArrowLeftToLine, ArrowRightToLine, BookOpen, Copy, Download, FileDown, FilePlus2, FileUp, HardDrive, Info, LayoutPanelLeft, MessageSquareText, PanelLeft, PanelRight, SlidersHorizontal, Undo2 } from 'lucide-react';
import { importTo } from '../edit/actions';
import { registerCommands, type NewCommand } from '../edit/commands';
import { messageOf } from '../state/api';
import { getProject, notify, useEditor } from '../state/store';
import { ACCEPT } from '../state/uploads';
import { goToMessages, hasMessages } from '../ui';
import { openDialog } from './dialog-state';
import { choosePackage, saveAsFile } from './files/packages';
import { openCopy, showProjects } from './route';
import { moveRegion, shell } from './Shell';

/** Lets people choose files and puts them into the library. */
export function chooseFiles(then: (files: File[]) => void = (files) => void importTo(files)): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = ACCEPT;
  input.onchange = () => { if (input.files?.length) then([...input.files]); };
  input.click();
}

const hasProject = () => !!getProject();
const problem = (e: unknown) => notify({ kind: 'error', text: messageOf(e) });

export const duplicateOpenProject = (): void => { const p = getProject(); if (p) openCopy(p.id).catch(problem); };

const MOUSELESS = 'keyboard without a mouse focus panel region accessibility';

const COMMANDS: NewCommand[] = [
  { id: 'export', run: () => openDialog('export') },
  { id: 'exports', title: 'Finished exports', group: 'Project', icon: Download, enabled: () => hasProject() && Object.values(useEditor.getState().exports).some((j) => j.projectId === getProject()?.id), run: () => openDialog('export', 'list') },
  { id: 'commands', run: () => openDialog('commands') },
  { id: 'shortcuts', run: () => openDialog('shortcuts') },
  { id: 'versions', title: 'Version history', run: () => openDialog('versions') },
  { id: 'project-settings', run: () => openDialog('project-settings') },
  { id: 'projects', run: showProjects },
  { id: 'new-project', title: 'New project', group: 'Project', keys: ['Alt+N'], icon: FilePlus2, run: () => openDialog('new-project') },
  { id: 'duplicate-project', title: 'Duplicate project', group: 'Project', icon: Copy, enabled: hasProject, run: duplicateOpenProject },
  { id: 'save-as-file', title: 'Save project as a file', group: 'Project', icon: FileDown, enabled: hasProject, run: () => { const p = getProject(); if (p) void saveAsFile(p.id, p.name); } },
  { id: 'open-file', title: 'Open project file', group: 'Project', icon: FileUp, run: choosePackage },
  { id: 'import', run: () => chooseFiles() },
  { id: 'paste-attributes', run: () => openDialog('paste-attributes') },
  { id: 'preferences', title: 'Preferences', group: 'Project', keys: ['Alt+comma'], icon: SlidersHorizontal, run: () => openDialog('preferences') },
  { id: 'storage', title: 'Storage', group: 'Project', icon: HardDrive, run: () => openDialog('storage') },
  { id: 'deleted', title: 'Bring back something deleted', group: 'Project', icon: Undo2, words: 'restore recover undelete trash bin lost file project', run: () => openDialog('storage') },
  { id: 'help', title: 'How Rushes works', group: 'Project', icon: BookOpen, run: () => openDialog('help') },
  { id: 'about', title: 'About Rushes', group: 'Project', icon: Info, run: () => openDialog('about') },
  { id: 'toggle-library', title: 'Library panel', titleNow: () => (shell.isLibraryOpen() ? 'Hide the library' : 'Show the library'), group: 'Project', keys: ['Alt+1'], icon: PanelLeft, checked: shell.isLibraryOpen, run: shell.toggleLibrary },
  { id: 'toggle-inspector', title: 'Inspector panel', titleNow: () => (shell.isInspectorOpen() ? 'Hide the inspector' : 'Show the inspector'), group: 'Project', keys: ['Alt+2'], icon: PanelRight, checked: shell.isInspectorOpen, run: shell.toggleInspector },
  { id: 'focus-viewer', title: 'Hide or show both side panels', group: 'Project', keys: ['Alt+3'], icon: AppWindow, run: toggleSides },
  { id: 'next-region', title: 'Next part of the editor', group: 'Project', keys: ['F6'], icon: ArrowRightToLine, words: MOUSELESS, repeat: true, everywhere: true, run: () => moveRegion(1) },
  { id: 'previous-region', title: 'Previous part of the editor', group: 'Project', keys: ['Shift+F6'], icon: ArrowLeftToLine, words: MOUSELESS, repeat: true, everywhere: true, run: () => moveRegion(-1) },
  { id: 'messages', title: 'Go to the messages', group: 'Project', keys: ['F8'], icon: MessageSquareText, words: `toast notification undo ${MOUSELESS}`, everywhere: true, enabled: hasMessages, run: goToMessages },
  { id: 'reset-layout', title: 'Reset the layout', group: 'Project', icon: LayoutPanelLeft, run: shell.resetLayout },
];

function toggleSides(): void {
  const open = shell.isLibraryOpen() || shell.isInspectorOpen();
  shell.setLibraryOpen(!open);
  shell.setInspectorOpen(!open);
}

export const installCommands = (): (() => void) => registerCommands(COMMANDS);
