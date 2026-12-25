// Which bookings belong to this browser. localStorage can be missing or throw
// (a sandboxed iframe, private browsing, a full quota), in which case the list
// simply lives in memory for as long as the page does.

export type StayRef = {
  id: string;
  /** Booked here, as opposed to looked up by reference. */
  mine: boolean;
};

const KEY = "room53.stays.v1";

let memory: StayRef[] = [];
let storageBroken = false;

function sanitise(value: unknown): StayRef[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: StayRef[] = [];
  for (const item of value) {
    const id = (item as Partial<StayRef> | null)?.id;
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, mine: (item as StayRef).mine === true });
  }
  return list;
}

export function readStays(): StayRef[] {
  if (!storageBroken) {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch {
      storageBroken = true;
      return memory;
    }
    try {
      memory = raw ? sanitise(JSON.parse(raw)) : [];
    } catch {
      memory = [];
    }
  }
  return memory;
}

function writeStays(list: StayRef[]): void {
  memory = list;
  if (storageBroken) return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    storageBroken = true;
  }
}

export function addStay(stay: StayRef): void {
  const list = readStays();
  const existing = list.find((s) => s.id === stay.id);
  writeStays(
    existing
      ? list.map((s) => (s === existing ? { id: s.id, mine: s.mine || stay.mine } : s))
      : [...list, stay],
  );
}

export function removeStay(id: string): void {
  writeStays(readStays().filter((s) => s.id !== id));
}
