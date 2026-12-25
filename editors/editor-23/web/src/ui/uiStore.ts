// View state of the shell: which panels and dialogs are open and how big they are.
import { create } from 'zustand';
import { loadPref, savePref } from './prefs.ts';

export type LibraryTab = 'media' | 'titles' | 'elements' | 'transitions' | 'looks' | 'audio' | 'captions';
export type Dialog = 'projects' | 'export' | 'shortcuts' | 'palette' | 'record' | null;
export type RecordMode = 'voice' | 'screen' | 'camera' | 'both';

export interface UiState {
  tab: LibraryTab;
  dialog: Dialog;
  recordMode: RecordMode;
  libraryWidth: number;
  inspectorWidth: number;
  timelineHeight: number;
  /** preview height in pixels, or 'auto' to follow the size on screen */
  quality: number | 'auto';
  volume: number;
  muted: boolean;
  safeAreas: boolean;
  /** title whose text is being typed directly on the picture */
  textEditing: string | null;
  /** set while the eyedropper waits for a click on the picture */
  pick: { itemId: string; done(color: string): void } | null;
  inspectorTab: string;
  /** media item shown in the source viewer */
  viewing: string | null;
  fontsReady: boolean;
  bootError: string | null;
  set(patch: Partial<UiState>): void;
}

const PERSISTED = [
  'tab', 'libraryWidth', 'inspectorWidth', 'timelineHeight', 'quality', 'volume', 'muted', 'safeAreas', 'inspectorTab',
] as const;

const initialTimeline = () => Math.round(Math.min(340, Math.max(230, (globalThis.innerHeight || 800) * 0.34)));
// the side panels grow a little on large screens; the preview still gets most of the room
export const initialLibrary = () => Math.round(Math.min(440, Math.max(344, (globalThis.innerWidth || 1440) * 0.17)));
export const initialInspector = () => Math.round(Math.min(360, Math.max(292, (globalThis.innerWidth || 1440) * 0.135)));

export const useUi = create<UiState>()((set) => ({
  tab: loadPref('tab', 'media' as LibraryTab),
  dialog: null,
  recordMode: 'voice',
  libraryWidth: loadPref('libraryWidth', initialLibrary()),
  inspectorWidth: loadPref('inspectorWidth', initialInspector()),
  timelineHeight: loadPref('timelineHeight', initialTimeline()),
  quality: loadPref('quality', 'auto' as number | 'auto'),
  volume: loadPref('volume', 1),
  muted: loadPref('muted', false),
  safeAreas: loadPref('safeAreas', false),
  textEditing: null,
  pick: null,
  inspectorTab: loadPref('inspectorTab', 'video'),
  viewing: null,
  fontsReady: false,
  bootError: null,
  set(patch) {
    set(patch);
    for (const key of PERSISTED) if (key in patch) savePref(key, patch[key]);
  },
}));

export const openDialog = (dialog: Dialog) => useUi.getState().set({ dialog });
export const closeDialog = () => useUi.getState().set({ dialog: null });
export const openTab = (tab: LibraryTab) => useUi.getState().set({ tab });
export const openRecorder = (recordMode: RecordMode) => useUi.getState().set({ dialog: 'record', recordMode });
