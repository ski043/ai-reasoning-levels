import { create } from 'zustand';
import type { Project } from '@shared/types';
import { shapeFor, type CaptionShape } from '../../speech/compose';
import { useEditor } from '../../state/store';
import { stored } from '../../ui';
import { refitCaptions } from './fit';

/** How long the lines of new captions are. Tall videos need shorter ones, so each format remembers its own. */
const shapes = stored<{ wide?: CaptionShape; tall?: CaptionShape }>('speech.lines', {});
type Frame = Pick<Project, 'width' | 'height'>;
const formatOf = (p: Frame) => (p.height > p.width ? 'tall' : 'wide');
export const setShape = (p: Frame, patch: Partial<CaptionShape>): void => shapes.set((all) => ({ ...all, [formatOf(p)]: { ...shapeFor(p), ...all[formatOf(p)], ...patch } }));
export const useShape = (p: Frame): CaptionShape => shapes.use()[formatOf(p)] ?? shapeFor(p);

/** The captions that are selected. They stay it, also when they are joined with others. */
export const selectedIds = (): ReadonlySet<string> => new Set(useEditor.getState().selection.ids);
/** For changes of titles anywhere in the editor: captions among them get new lines where they need them, and keep their place. `styled`: a ready-made style was chosen. */
export const captionsFitted = (p: Project, was: Project, styled = false): Project => refitCaptions(p, was, selectedIds(), styled);

export type CaptionDialog = 'speech' | 'script' | 'again' | 'shift' | null;
interface CaptionState { dialog: CaptionDialog; /** Writing while the video plays. */ along: boolean; /** Caption whose text wants the cursor, and where. */ focus: { id: string; at: number } | null }
export const useCaptionState = create<CaptionState>()(() => ({ dialog: null, along: false, focus: null }));
export const openCaptionDialog = (dialog: CaptionDialog): void => useCaptionState.setState({ dialog });
export const typeAlong = (along: boolean): void => useCaptionState.setState({ along });
export const focusCaption = (id: string, at = 0): void => useCaptionState.setState({ focus: { id, at } });
