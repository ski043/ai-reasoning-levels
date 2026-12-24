import type { AnyItem } from '@shared/types';
import { findItem } from '../../edit/ops';
import { useEditor } from '../../state/store';
import { useScope } from './shared';

/** The item of a section when it is only one: for tools that cannot work on several at once. */
export function useOnlyItem<T extends AnyItem = AnyItem>(): { id: string; item: T } | null {
  const { ids } = useScope(), id = ids.length === 1 ? ids[0] : null;
  const item = useEditor((s) => (id && s.project ? findItem(s.project, id)?.item : undefined)) as T | undefined;
  return id && item ? { id, item } : null;
}
