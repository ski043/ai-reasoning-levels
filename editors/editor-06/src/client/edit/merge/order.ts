// The main track of two people as one: the order of the clips and the empty stretches between them.

/** The main track of one version from left to right. Seconds. */
export interface Row { ids: string[]; gap: Map<string, number>; length: Map<string, number> }
export type Who = 'both' | 'mine' | 'theirs';
export interface Placed { id: string; /** Whose version says where it is. */ by: Who; gap: number }

const NEAR = 1e-4;
const close = (a: number, b: number) => Math.abs(a - b) < NEAR;

/** Indices of the longest rising run in a list of numbers: what stayed in order. */
function risingRun(list: number[]): Set<number> {
  const best: number[] = [], from: number[] = [], ends: number[] = [];
  list.forEach((v, i) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[ends[m]] < v) lo = m + 1; else hi = m; }
    from[i] = lo ? ends[lo - 1] : -1;
    ends[lo] = i;
  });
  for (let i = ends.at(-1) ?? -1; i >= 0; i = from[i]) best.push(i);
  return new Set(best);
}

/** Clips that were there before and are now somewhere else among the others. */
function movedIn(base: Row, row: Row): Set<string> {
  const at = new Map(base.ids.map((id, i) => [id, i])), common = row.ids.filter((id) => at.has(id));
  const still = risingRun(common.map((id) => at.get(id)!));
  return new Set(common.filter((_, i) => !still.has(i)));
}

interface Side { row: Row; moved: Set<string>; /** New or moved clips behind each clip that kept its place; '' is the beginning. */ behind: Map<string, string[]>; own: Set<string> }

/** `other`: the clips in the row of the other one. `led`: pieces that go where their clip goes. */
function sideOf(base: Row, row: Row, moved: Set<string>, still: Set<string>, other: Set<string>, led: Set<string>, alive: (id: string) => boolean): Side {
  const behind = new Map<string, string[]>([['', []]]), own = new Set<string>(), before = new Set(base.ids);
  let last = '';
  for (const id of row.ids) {
    if (still.has(id)) { last = id; behind.set(id, []); } else if (alive(id) && !led.has(id) && (!before.has(id) || moved.has(id) || !other.has(id))) { behind.get(last)!.push(id); own.add(id); }
  }
  return { row, moved, behind, own };
}

/** What a side did to the empty stretch before each of its clips, beyond what follows from clips that left. */
function gapChanges(base: Row, side: Side): Map<string, number> {
  const { row, moved } = side, here = new Set(row.ids), out = new Map<string, number>();
  let open = 0;
  const expected = new Map<string, number>();
  for (const id of base.ids) {
    open += base.gap.get(id)!;
    if (here.has(id) && !moved.has(id)) { expected.set(id, open); open = 0; }
  }
  for (const id of row.ids) out.set(id, row.gap.get(id)! - (expected.get(id) ?? 0));
  return out;
}

const without = (list: string[], other: Set<string>) => list.filter((id) => !other.has(id));

export interface Cuts {
  /** In that row, the clip is what is left of the one before it after a split, so nothing may come between them. */
  continues(row: Row, before: string, id: string): boolean;
  /** The clip of `base` that a new clip in that row was cut from. */
  origin(row: Row, id: string): string | undefined;
}

/** `alive`: clips that are on the main track in the end. */
export function mergeRows(base: Row, mine: Row, theirs: Row, alive: (id: string) => boolean, cuts: Cuts, clash: (id: string) => void): Placed[] {
  const movedA = movedIn(base, mine), movedB = movedIn(base, theirs), inA = new Set(mine.ids), inB = new Set(theirs.ids);
  const still = new Set(base.ids.filter((id) => alive(id) && inA.has(id) && inB.has(id) && !movedA.has(id) && !movedB.has(id)));
  /** Of clips that only the other one moved: the pieces that were cut from them and still lie right behind. */
  const tailsOf = (row: Row, moved: Set<string>, there: Set<string>) => {
    const out = new Map<string, string[]>();
    row.ids.forEach((id, i) => {
      if (!there.has(id) || moved.has(id)) return;
      let end = i + 1;
      while (end < row.ids.length && cuts.continues(row, row.ids[end - 1], row.ids[end])) end++;
      if (end > i + 1) out.set(id, row.ids.slice(i + 1, end).filter(alive));
    });
    return out;
  };
  const tailA = tailsOf(mine, movedA, movedB), tailB = tailsOf(theirs, movedB, movedA), led = new Set([...tailA.values(), ...tailB.values()].flat());
  const a = sideOf(base, mine, movedA, still, inB, led, alive), b = sideOf(base, theirs, movedB, still, inA, led, alive);

  // What both put somewhere counts once: the same thing done twice, or a contradiction.
  const twice = new Set([...a.own].filter((id) => b.own.has(id)));
  for (const id of twice) if (slotOf(a, id) !== slotOf(b, id)) clash(id);
  // Clips that one side moved and the other left alone are where they were moved to.
  const order: { id: string; by: Who }[] = [];
  /** Known when one of them is a piece of a clip that the other side still has. */
  const comesBefore = (x: string, y: string): boolean | undefined => {
    const inMine = mine.ids.indexOf(cuts.origin(theirs, y) ?? y), inTheirs = theirs.ids.indexOf(cuts.origin(mine, x) ?? x);
    return inMine >= 0 ? mine.ids.indexOf(x) < inMine : inTheirs >= 0 ? inTheirs < theirs.ids.indexOf(y) : undefined;
  };
  for (const id of ['', ...base.ids.filter((x) => still.has(x))]) {
    if (id) order.push({ id, by: 'both' });
    const first = a.behind.get(id) ?? [], second = without(b.behind.get(id) ?? [], twice);
    const cut = (row: Row, list: string[]) => { let n = 0; while (n < list.length && id && cuts.continues(row, n ? list[n - 1] : id, list[n])) n++; return n; };
    const n = cut(mine, first), m = cut(theirs, second), restA = first.slice(n), restB = second.slice(m);
    const put = (list: string[], by: Who) => {
      for (const x of list) order.push({ id: x, by }, ...(tailA.get(x) ?? []).map((id) => ({ id, by: 'mine' as const })), ...(tailB.get(x) ?? []).map((id) => ({ id, by: 'theirs' as const })));
    };
    put(first.slice(0, n), 'mine'); put(second.slice(0, m), 'theirs');
    // Nobody can say which of two new clips comes first, but the same one has to come first on both computers.
    const mineFirst = !restB.length || (restA.length > 0 && restA[0] < restB[0]);
    while (restA.length && restB.length) {
      if (comesBefore(restA[0], restB[0]) ?? mineFirst) put([restA.shift()!], 'mine'); else put([restB.shift()!], 'theirs');
    }
    put(restA, 'mine'); put(restB, 'theirs');
  }

  // Empty stretches: what was there, with what each side did to them. A change at a clip that is not there belongs to the next one.
  const by = new Map(order.map((x) => [x.id, x.by]));
  const carried = (side: Side, who: Who) => {
    const change = gapChanges(base, side), out = new Map<string, number>();
    let carry = 0;
    for (const id of side.row.ids) {
      carry += change.get(id)!;
      if (by.get(id) === who || by.get(id) === 'both') { out.set(id, carry); carry = 0; }
    }
    return out;
  };
  const gapA = carried(a, 'mine'), gapB = carried(b, 'theirs');
  let open = 0;
  const before = new Map<string, number>();
  for (const id of base.ids) { open += base.gap.get(id)!; if (still.has(id)) { before.set(id, open); open = 0; } }
  return order.map(({ id, by: who }) => {
    const x = gapA.get(id) ?? 0, y = gapB.get(id) ?? 0, was = before.get(id) ?? 0;
    if (close(x, 0) || close(y, 0)) return { id, by: who, gap: Math.max(0, was + x + y) };
    if (close(x, y) && sameAround(mine, theirs, id)) return { id, by: who, gap: Math.max(0, was + x) };
    if (sameAround(base, mine, id) && sameAround(base, theirs, id)) { clash(id); return { id, by: who, gap: Math.max(0, was + x) }; }
    return { id, by: who, gap: Math.max(0, was + x + y) };
  });
}

const slotOf = (side: Side, id: string) => [...side.behind].find(([, list]) => list.includes(id))?.[0];

/** The clip and the one before it are the same in both rows, and as long. */
function sameAround(a: Row, b: Row, id: string): boolean {
  const before = (r: Row) => r.ids[r.ids.indexOf(id) - 1], x = before(a);
  return x === before(b) && close(a.length.get(id)!, b.length.get(id)!) && (!x || close(a.length.get(x)!, b.length.get(x)!));
}
