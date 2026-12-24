import type { KeyboardEvent } from 'react';
import { SearchField, type SearchFieldProps } from '../../ui';

/** The search of a panel. Enter and the arrow down go on to the first thing it found, where all keys of a tile work. */
export function PanelSearch(props: SearchFieldProps) {
  return <SearchField {...props} onKeyDown={toFirst} />;
}

function toFirst(e: KeyboardEvent<HTMLInputElement>): void {
  if ((e.key !== 'Enter' && e.key !== 'ArrowDown') || e.nativeEvent.isComposing) return;
  const first = e.currentTarget.closest('[data-library]')?.querySelector<HTMLElement>('[data-roving]');
  if (!first) return;
  e.preventDefault();
  first.focus();
}
