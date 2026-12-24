// Three-way merge of plain values: what only one side changed is taken from that side; what both changed in different
// ways is a contradiction, and `mine` decides.

export type Clash = (field: string) => void;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The same content, whatever the order of keys. A key without a value counts as missing. */
export function alike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => alike(x, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  return Object.keys(a).every((k) => alike(a[k], b[k])) && Object.keys(b).every((k) => k in a || b[k] === undefined);
}

/** These say what a thing is; the rest of its settings only makes sense together with them. */
const NAMES = ['type', 'id', 'style', 'mode'];
const isAnother = (a: Record<string, unknown>, b: Record<string, unknown>) => NAMES.some((k) => a[k] !== b[k]);

export function mergeValue(base: unknown, mine: unknown, theirs: unknown, field: string, clash: Clash): unknown {
  if (alike(mine, theirs) || alike(theirs, base)) return mine;
  if (alike(mine, base)) return theirs;
  if (isObject(mine) && isObject(theirs) && (base === undefined || isObject(base)) && !isAnother(mine, theirs)) {
    return mergeFields(base ?? {}, mine, theirs, (key) => key, (key) => clash(field || key));
  }
  clash(field);
  return mine;
}

/** Merges two objects key by key. Keys for which `known` gives null are left out, so the caller can treat them on its own. */
export function mergeFields(
  base: object, mine: object, theirs: object, known: (key: string) => string | null, clash: Clash,
): Record<string, unknown> {
  const [b, m, t] = [base, mine, theirs] as Record<string, unknown>[], out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
    if (known(key) === null) continue;
    const value = mergeValue(b[key], m[key], t[key], key, clash);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Three versions of a list whose entries have ids, in the order of `mine`. What one side removed stays only if the other one changed it. */
export function mergeList<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[], one: (b: T | undefined, m: T, t: T) => T): T[] {
  const b = new Map(base.map((x) => [x.id, x])), m = new Map(mine.map((x) => [x.id, x])), t = new Map(theirs.map((x) => [x.id, x]));
  const keep = (x: T, other: Map<string, T>) => other.has(x.id) || !b.has(x.id) || !alike(b.get(x.id), x);
  // Only one of them may have put the list into another order.
  const order = (list: readonly T[]) => list.filter((x) => b.has(x.id)).map((x) => x.id).join();
  const first = order(mine) === base.filter((x) => m.has(x.id)).map((x) => x.id).join() ? theirs : mine, second = first === mine ? theirs : mine;
  const [inFirst, inSecond] = first === mine ? [m, t] : [t, m], out = first.filter((x) => keep(x, inSecond));
  second.forEach((x, i) => {
    if (inFirst.has(x.id) || !keep(x, inFirst)) return;
    const before = second.slice(0, i).reverse().find((y) => out.some((o) => o.id === y.id));
    out.splice(before ? out.findIndex((o) => o.id === before.id) + 1 : 0, 0, x);
  });
  return out.map((x) => { const x1 = m.get(x.id), x2 = t.get(x.id); return x1 && x2 ? one(b.get(x.id), x1, x2) : x; });
}
