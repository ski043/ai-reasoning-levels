// Calendar and money helpers for the ledger. Dates are YYYY-MM-DD strings read as UTC.

const DAY = 86_400_000;

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function toTime(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export const toISO = (time: number) => new Date(time).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => toISO(toTime(iso) + n * DAY);
export const daysBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY);

/** Every night of a stay: from check-in up to, but not including, check-out. */
export function eachNight(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = toTime(from), end = toTime(to); t < end; t += DAY) out.push(toISO(t));
  return out;
}

/** The first day of the month a date falls in. */
export const monthOf = (iso: string) => `${iso.slice(0, 7)}-01`;
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return toISO(Date.UTC(y, m - 1 + n, 1));
}
/** Monday = 0 ... Sunday = 6. */
export const weekday = (iso: string) => (new Date(toTime(iso)).getUTCDay() + 6) % 7;

export const dayOfMonth = (iso: string) => Number(iso.slice(8, 10));
export const shortMonth = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3);
export const yearOf = (iso: string) => iso.slice(0, 4);

/** "Fri 8 Jan" */
export const shortDate = (iso: string) => `${WEEKDAYS[weekday(iso)].slice(0, 3)} ${dayOfMonth(iso)} ${shortMonth(iso)}`;
/** "Friday 8 January 2027" */
export const longDate = (iso: string) =>
  `${WEEKDAYS[weekday(iso)]} ${dayOfMonth(iso)} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${yearOf(iso)}`;

/** "8 – 11 January 2027", spelling out months and years only when they differ. */
export function stayLabel(from: string, to: string): string {
  const a = `${dayOfMonth(from)}`;
  const b = `${dayOfMonth(to)} ${shortMonth(to)} ${yearOf(to)}`;
  if (yearOf(from) !== yearOf(to)) return `${a} ${shortMonth(from)} ${yearOf(from)} – ${b}`;
  if (from.slice(5, 7) !== to.slice(5, 7)) return `${a} ${shortMonth(from)} – ${b}`;
  return `${a}–${b}`;
}

/** Groups nights into runs: "9–11 Jan and 14 Jan". */
export function nightList(nights: string[]): string {
  const runs: [string, string][] = [];
  for (const night of nights) {
    const last = runs[runs.length - 1];
    if (last && daysBetween(last[1], night) === 1) last[1] = night;
    else runs.push([night, night]);
  }
  const parts = runs.map(([a, b]) => {
    if (a === b) return `${dayOfMonth(a)} ${shortMonth(a)}`;
    if (a.slice(0, 7) === b.slice(0, 7)) return `${dayOfMonth(a)}–${dayOfMonth(b)} ${shortMonth(b)}`;
    return `${dayOfMonth(a)} ${shortMonth(a)} – ${dayOfMonth(b)} ${shortMonth(b)}`;
  });
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents: number) => (cents % 100 === 0 ? whole : exact).format(cents / 100);

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "9:41", or "1:02:03" for long holds. */
export function clockFace(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Refund for cancelling a confirmed booking today, exactly as the SPEC table has it. */
export function refundIfCancelled(totalPrice: number, checkIn: string, today: string): number {
  const days = daysBetween(today, checkIn);
  if (days >= 7) return totalPrice;
  if (days >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
