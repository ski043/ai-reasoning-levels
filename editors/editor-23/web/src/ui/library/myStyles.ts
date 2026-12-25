// Title styles the user saved, shared by all projects in this browser.
import { create } from 'zustand';
import { uid } from '../../state/ops.ts';
import type { Title } from '../../../../shared/types.ts';
import { loadPref, savePref } from '../prefs.ts';

export interface SavedStyle {
  id: string;
  name: string;
  title: Partial<Title>;
}

export const useStyles = create<{ styles: SavedStyle[] }>()(() => ({ styles: loadPref('myTitles', [] as SavedStyle[]) }));

const store = (styles: SavedStyle[]) => {
  savePref('myTitles', styles);
  useStyles.setState({ styles });
};

export function saveStyle(title: Title): void {
  const { id: _id, start: _start, end: _end, keyframes: _keys, ...style } = title;
  const name = title.text.split('\n')[0].slice(0, 24) || 'My style';
  store([{ id: uid('s'), name, title: style }, ...useStyles.getState().styles].slice(0, 40));
}

export const deleteStyle = (id: string) => store(useStyles.getState().styles.filter((s) => s.id !== id));
