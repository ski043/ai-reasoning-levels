// How clicks on the calendar become a stay.
import { daysBetween } from './format';

export const MAX_NIGHTS = 30;

export interface Selection {
  checkIn: string | null;
  checkOut: string | null;
  /** What the next click sets: a fresh stay, only the arrival, or the departure. */
  stage: 'start' | 'arrive' | 'depart';
}

export const EMPTY: Selection = { checkIn: null, checkOut: null, stage: 'start' };

export function pick(selection: Selection, date: string): { selection: Selection; note: string | null } {
  const { checkIn, checkOut, stage } = selection;
  const startAt = (from: string, note: string | null = null) => ({
    selection: { checkIn: from, checkOut: null, stage: 'depart' as const },
    note,
  });

  if (stage === 'arrive' && checkOut && date < checkOut && daysBetween(date, checkOut) <= MAX_NIGHTS) {
    return { selection: { checkIn: date, checkOut, stage: 'start' }, note: null };
  }
  if (stage !== 'depart' || !checkIn) return startAt(date);
  if (date === checkIn) return { selection: EMPTY, note: null };
  if (date < checkIn) return startAt(date);
  if (daysBetween(checkIn, date) > MAX_NIGHTS) {
    return startAt(date, `A stay is at most ${MAX_NIGHTS} nights, so that is now your arrival.`);
  }
  return { selection: { checkIn, checkOut: date, stage: 'start' }, note: null };
}
