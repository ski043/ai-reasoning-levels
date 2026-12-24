/*
 * Which bookings belong to this browser. The page may run in a sandboxed iframe
 * where localStorage throws, so there is always an in-memory copy.
 */
import type { BookingStatus } from "./api";

export interface Entry {
  id: string;
  /** Last status the guest has seen, so we can tell them when it changes. */
  status?: BookingStatus;
}

const KEY = "room14.ledger.stays";

let memory: Entry[] = [];
let writable = true;

export function loadEntries(): Entry[] {
  if (!writable) return memory;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw !== null) {
      const data: unknown = JSON.parse(raw);
      if (Array.isArray(data)) {
        memory = data.filter((e): e is Entry => !!e && typeof (e as Entry).id === "string");
      }
    }
  } catch {
    /* blocked or corrupt: keep what we have in memory */
  }
  return memory;
}

export function saveEntries(entries: Entry[]): void {
  memory = entries;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    writable = false;
  }
}

export const STORAGE_KEY = KEY;
