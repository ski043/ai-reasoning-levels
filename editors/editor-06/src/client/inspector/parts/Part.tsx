// Sections of the inspector that know what they contain, so that each can be reset or switched off as a whole.
import { useRef, type ReactNode } from 'react';
import type { AnimProp } from '@shared/types';
import { findItem, setProps, type ItemPatch } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { Section } from '../../ui';
import { isAnimatedChanged, resetAnimated } from '../model/animated';
import { applyLens, steady, useLensGroup, useScope, type Lens } from '../model/shared';

interface PartProps { id: string; title: string; defaultOpen?: boolean; hint?: ReactNode; action?: ReactNode; children: ReactNode }
const NO_PROPS: readonly AnimProp[] = [], NO_LENSES: readonly Lens<unknown>[] = [];

/** `lenses` and `props`: the values in it. */
export function Part({ lenses = NO_LENSES, props = NO_PROPS, ...rest }: PartProps & { lenses?: readonly Lens<unknown>[]; props?: readonly AnimProp[] }) {
  const { ids, style } = useScope(), what = rest.title.toLowerCase();
  const fixed = useLensGroup(lenses, what);
  const animated = useEditor((s) => props.some((prop) => ids.some((id) => { const p = steady(s), x = p && findItem(p, id); return !!x && isAnimatedChanged(x.item, prop); })));
  const reset = () => {
    commit(`Reset ${what}`, (p) => (lenses).reduce((q, l) => setProps(q, style, (item) => l.set(item, l.initial)), resetAnimated(p, style, props)));
  };
  return <Section {...rest} id={`inspector.${rest.id}`} changed={fixed.changed || animated} onReset={reset} />;
}

/** A property that is there or not, such as a shadow: the switch adds `initial` or what it was before. */
export function OptionalPart<T extends object>({ property, initial, isOn = (v) => v !== undefined, ...rest }: PartProps & { property: keyof ItemPatch; initial: T; isOn?(v: T | undefined): boolean }) {
  const { ids, style } = useScope(), what = rest.title.toLowerCase();
  const read = (id: string) => { const p = useEditor.getState().project, x = p && findItem(p, id); return (x?.item as unknown as Record<string, T | undefined> | undefined)?.[property]; };
  const on = useEditor((s) => ids.some((id) => { const p = steady(s), x = p && findItem(p, id); return !!x && isOn((x.item as unknown as Record<string, T | undefined>)[property]); }));
  /** Settings of what was switched off, to come back to. */
  const before = useRef(new Map<string, T>());
  const change = (next: boolean) => {
    if (!next) for (const id of style) { const v = read(id); if (v) before.current.set(id, v); }
    commit(next ? `Turn on ${what}` : `Turn off ${what}`, (p) => setProps(p, style, (item) => ({ [property]: next ? before.current.get(item.id) ?? initial : undefined })));
  };
  const changed = useEditor((s) => JSON.stringify(ids.map((id) => { const x = s.project && findItem(s.project, id); return (x?.item as unknown as Record<string, unknown> | undefined)?.[property]; })) !== JSON.stringify(ids.map(() => initial)));
  return (
    <Section {...rest} id={`inspector.${rest.id}`} enabled={on} onEnabledChange={change} changed={changed}
      onReset={() => { commit(`Reset ${what}`, (p) => setProps(p, style, { [property]: initial })); }} />
  );
}
