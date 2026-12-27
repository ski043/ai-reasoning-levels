// The guest's side of the booking API in SPEC.md: types, dates, a fetch client, and a small
// store that both the reservations dialog and the 3D Night Board read from. No framework here.

export type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

/** Every night from `checkIn` up to, but not including, `checkOut`. Dates are YYYY-MM-DD. */
export interface Stay {
  checkIn: string;
  checkOut: string;
}

export interface Booking extends Stay {
  id: string;
  guestName: string;
  /** US cents, like all money here. */
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export interface Night {
  date: string;
  available: boolean;
}

/** A window on the Night Board. `mine`: taken by a stay that was made in this browser. */
export interface BoardNight extends Night {
  mine: boolean;
}

/** `book` is confirmed at once, `hold` is kept for a short time, `wait` joins the waiting list if needed. */
export type BookingKind = "book" | "hold" | "wait";

export const MAX_NIGHTS = 30;
export const MAX_NAME_LENGTH = 100;
/** The Night Board has 7 x 5 windows. */
export const BOARD_NIGHTS = 35;

// ---------------------------------------------------------------- Dates

const DAY_MS = 86_400_000;

/** The first moment of a day at the hotel, in milliseconds since 1970. */
export const startOfDay = (date: string) => Date.parse(`${date}T00:00:00Z`);

export function addDays(date: string, days: number): string {
  return new Date(startOfDay(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);
}

export const countNights = (stay: Stay) => daysBetween(stay.checkIn, stay.checkOut);

export function nightsOf(stay: Stay): string[] {
  return Array.from({ length: countNights(stay) }, (_, i) => addDays(stay.checkIn, i));
}

export const covers = (stay: Stay, night: string) => stay.checkIn <= night && night < stay.checkOut;

/** 0 is Monday, 6 is Sunday. */
export const weekdayOf = (date: string) => (new Date(startOfDay(date)).getUTCDay() + 6) % 7;

/** Months are written YYYY-MM. */
export const monthOf = (date: string) => date.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + count, 1)).toISOString().slice(0, 7);
}

export function daysOfMonth(month: string): string[] {
  return nightsOf({ checkIn: `${month}-01`, checkOut: `${addMonths(month, 1)}-01` });
}

// ---------------------------------------------------------------- The server's clock

// The Date header only has whole seconds, so each answer gives a range for the difference between
// the two clocks. Successive ranges are intersected, which soon pins it down to a few milliseconds.
let clockOffset = { min: -Infinity, max: Infinity };

function learnServerClock(dateHeader: string | null, sentAt: number, receivedAt: number) {
  const serverTime = Date.parse(dateHeader ?? "");
  if (Number.isNaN(serverTime)) return;
  const seen = { min: serverTime - receivedAt, max: serverTime + 1000 - sentAt };
  const contradiction = seen.min > clockOffset.max || seen.max < clockOffset.min;
  clockOffset = contradiction
    ? seen // One of the clocks was set in the meantime.
    : { min: Math.max(seen.min, clockOffset.min), max: Math.min(seen.max, clockOffset.max) };
}

/** Milliseconds since 1970 on the server's clock. */
export function serverNow(): number {
  const known = Number.isFinite(clockOffset.min);
  return Date.now() + (known ? (clockOffset.min + clockOffset.max) / 2 : 0);
}

/** The hotel's date is the date in UTC. */
export const hotelToday = () => new Date(serverNow()).toISOString().slice(0, 10);

// ---------------------------------------------------------------- Rules the guest should know in advance

/** How much of its price a confirmed stay gives back when it is cancelled on the day `today`: all, half or nothing. */
export function refundShare({ checkIn }: Stay, today: string): 1 | 0.5 | 0 {
  const daysLeft = daysBetween(today, checkIn);
  return daysLeft >= 7 ? 1 : daysLeft >= 2 ? 0.5 : 0;
}

/** What cancelling a booking on the day `today` gives back, in cents. */
export function refundIfCancelled(booking: Booking, today: string): number {
  return booking.status === "confirmed" ? Math.floor(booking.totalPrice * refundShare(booking, today)) : 0;
}

export const takesUpNights = (booking: Booking) => booking.status === "held" || booking.status === "confirmed";

/** Cancelled and expired bookings never change again. */
export const isClosed = (booking: Booking) => booking.status === "cancelled" || booking.status === "expired";

/** As the hotel counts it: in code points, without the spaces at either end. */
export const nameLength = (name: string) => [...name.trim()].length;

/**
 * Those of the guest's own waiting stays that become bookings once the nights of `given` are free. `mine` is sorted
 * newest first, and the list is served from the oldest. Guests who have waited longer still come before all of them.
 */
export function bookedByFreeing(given: Stay, mine: Booking[], today: string, isFree: (night: string) => boolean): Booking[] {
  const promised = new Set<string>();
  return mine
    .filter((booking) => booking.status === "waiting" && booking.checkIn >= today)
    .reverse()
    .filter((booking) => {
      const nights = nightsOf(booking);
      const fits = nights.some((night) => covers(given, night)) && nights.every((night) => isFree(night) && !promised.has(night));
      if (fits) for (const night of nights) promised.add(night);
      return fits;
    });
}

// ---------------------------------------------------------------- Requests

/** `message` is meant for the guest. `status` is 0 when no answer arrived at all. */
export class ApiError extends Error {
  readonly status: number;
  /** The hotel itself said no. After any other failure, nobody knows what has become of the request. */
  readonly refused: boolean;

  constructor(message: string, status: number, refused = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.refused = refused;
  }

  get unreachable() {
    return this.status === 0;
  }
}

const REQUEST_TIMEOUT_MS = 12_000;

type Check<T> = (answer: unknown) => answer is T;

/** Whatever does not pass `isAnswer` comes from somebody else, for example from a proxy in front of the hotel. */
async function request<T>(isAnswer: Check<T>, path: string, method = "GET", body?: unknown): Promise<T> {
  const sentAt = Date.now();
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(path, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    learnServerClock(response.headers.get("Date"), sentAt, Date.now());
    answer = await response.json().catch(() => null);
  } catch {
    throw new ApiError("The front desk is not answering. Please check your connection and try again in a moment.", 0);
  }
  if (response.ok && isAnswer(answer)) return answer;
  const explanation = isObject(answer) && !response.ok ? answer.error : undefined;
  if (typeof explanation === "string") throw new ApiError(explanation, response.status, response.status < 500);
  throw new ApiError("Something went wrong at the front desk. Please try again in a moment.", response.status);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isDate = (value: unknown) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(startOfDay(value));

const STATUSES: unknown[] = ["held", "confirmed", "waiting", "cancelled", "expired"] satisfies BookingStatus[];

const isBooking = (answer: unknown): answer is Booking =>
  isObject(answer) &&
  typeof answer.id === "string" &&
  typeof answer.guestName === "string" &&
  isDate(answer.checkIn) &&
  isDate(answer.checkOut) &&
  typeof answer.totalPrice === "number" &&
  STATUSES.includes(answer.status) &&
  (answer.holdExpiresAt === null || typeof answer.holdExpiresAt === "string") &&
  typeof answer.refundAmount === "number";

const isRoom = (answer: unknown): answer is RoomInfo =>
  isObject(answer) && typeof answer.name === "string" && typeof answer.pricePerNight === "number";

const isNight = (value: unknown): value is Night =>
  isObject(value) && isDate(value.date) && typeof value.available === "boolean";

const isNightList = (answer: unknown): answer is { nights: Night[] } =>
  isObject(answer) && Array.isArray(answer.nights) && answer.nights.every(isNight);

const isBookingList = (answer: unknown): answer is { bookings: Booking[] } =>
  isObject(answer) && Array.isArray(answer.bookings) && answer.bookings.every(isBooking);

async function requestBooking(id: string, action = "", method = "GET", body?: unknown): Promise<Booking> {
  // Browsers take these for folders, so the request would end up at another address.
  if (id === "." || id === "..") throw new ApiError("We cannot find this booking. Please check the booking number.", 404, true);
  const isThisOne = (answer: unknown): answer is Booking => isBooking(answer) && answer.id === id;
  return request(isThisOne, `/api/bookings/${encodeURIComponent(id)}${action}`, method, body);
}

export const api = {
  room: () => request(isRoom, "/api/room"),
  nights: (from: string, to: string) =>
    request(isNightList, `/api/availability?from=${from}&to=${to}`).then((answer) => answer.nights),
  /** Every booking of every guest, in the order in which they were made. */
  allBookings: () => request(isBookingList, "/api/bookings").then((answer) => answer.bookings),
  booking: (id: string) => requestBooking(id),
  create: (guestName: string, stay: Stay, kind: BookingKind) =>
    request(isBooking, "/api/bookings", "POST", {
      guestName,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      hold: kind === "hold",
      waitlist: kind === "wait",
    }),
  confirm: (id: string) => requestBooking(id, "/confirm", "POST"),
  move: (id: string, stay: Stay) => requestBooking(id, "", "PATCH", { checkIn: stay.checkIn, checkOut: stay.checkOut }),
  cancel: (id: string) => requestBooking(id, "", "DELETE"),
};

// ---------------------------------------------------------------- What this browser remembers

/** A list in localStorage, shared by all tabs. Where storage is blocked, as in a sandboxed iframe, it lasts as long as the page. */
class StoredList<T> {
  /** False if the browser refuses to remember anything. */
  isRemembered = true;
  private readonly key: string;
  private readonly isEntry: Check<T>;
  private entries: T[] = [];

  constructor(key: string, isEntry: Check<T>) {
    this.key = key;
    this.isEntry = isEntry;
  }

  read(): T[] {
    if (typeof window === "undefined" || !this.isRemembered) return this.entries;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(this.key) ?? "null");
      if (Array.isArray(stored)) this.entries = stored.filter(this.isEntry);
    } catch {
      // Blocked or unreadable. Then what this page knows has to do.
    }
    return this.entries;
  }

  /** Starts from what is stored at this moment, so that nothing another tab has added gets lost. */
  change(update: (entries: T[]) => T[]) {
    this.entries = update(this.read());
    try {
      localStorage.setItem(this.key, JSON.stringify(this.entries));
      this.isRemembered = true;
    } catch {
      this.isRemembered = false;
    }
  }
}

const STAYS_KEY = "mitzihorn-stays";
const ATTEMPTS_KEY = "mitzihorn-attempts";
const ENDINGS_KEY = "mitzihorn-endings";
const SEEN_KEY = "mitzihorn-seen";

interface PastStatus {
  id: string;
  was: BookingStatus;
}

const isPastStatus = (entry: unknown): entry is PastStatus =>
  isObject(entry) && typeof entry.id === "string" && STATUSES.includes(entry.was);

/** A new booking on its way to the hotel. It is kept until there is an answer, because the answer can get lost. */
interface Attempt extends Stay {
  guestName: string;
  /** How many bookings the hotel had before. The list is in the order of creation, so ours must come after them. */
  bookingsBefore: number;
  sentAt: number;
  /** No answer came, or none that says what happened. */
  isLost: boolean;
}

const isAttempt = (entry: unknown): entry is Attempt =>
  isObject(entry) &&
  typeof entry.guestName === "string" &&
  isDate(entry.checkIn) &&
  isDate(entry.checkOut) &&
  typeof entry.bookingsBefore === "number" &&
  typeof entry.sentAt === "number";

/** After this time without a trace, a lost booking has never reached the hotel. */
const ATTEMPT_LIFETIME_MS = 15 * 60_000;

/** The page that sent it may have been closed or loaded again before the answer came. */
const isDue = (attempt: Attempt) => attempt.isLost || Date.now() - attempt.sentAt > REQUEST_TIMEOUT_MS;

// ---------------------------------------------------------------- The store

interface DateRange {
  from: string;
  to: string;
}

/** Joins ranges that overlap or touch, so that no night is asked for twice. */
function mergeRanges(ranges: DateRange[]): DateRange[] {
  const merged: DateRange[] = [];
  for (const range of [...ranges].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    const last = merged.at(-1);
    if (last && range.from <= last.to) last.to = range.to > last.to ? range.to : last.to;
    else merged.push({ ...range });
  }
  return merged;
}

class BookingStore {
  private listeners = new Set<() => void>();
  private version = 0;

  private room: RoomInfo | null = null;
  private availability = new Map<string, boolean>();
  private watchedRanges: DateRange[] = [];

  private storedIds = new StoredList(STAYS_KEY, (entry): entry is string => typeof entry === "string");
  private ids: string[] | null = null;
  private bookings = new Map<string, Booking>();
  /** Stays of this browser that the hotel could not find when it was last asked. */
  private missing = new Set<string>();
  private connectionError: ApiError | null = null;

  /** Rises with every change made by the guest, so that older answers can be recognised and dropped. */
  private epoch = 0;
  private loading: { epoch: number; done: Promise<void> } | null = null;

  private pollers = new Set<{ intervalMs: number }>();
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  private attempts = new StoredList(ATTEMPTS_KEY, isAttempt);
  /** What a stay was when the guest cancelled it. The hotel does not tell later, but only a booking had cost anything. */
  private endings = new StoredList(ENDINGS_KEY, isPastStatus);
  /** What each stay was when this browser last showed it. It may change while nobody has the page open. */
  private seen = new StoredList(SEEN_KEY, isPastStatus);
  private lateArrivals: Booking[] = [];

  private boardCache: { key: string; nights: BoardNight[] } | null = null;
  private mineCache: { version: number; bookings: Booking[] } | null = null;

  // ---- Reading

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Changes whenever anything in the store changes. */
  getVersion = (): number => this.version;

  getRoom = (): RoomInfo | null => this.room;

  /** undefined: not known yet. */
  isAvailable = (night: string): boolean | undefined => this.availability.get(night);

  /** The next 35 nights from today. Unknown nights count as taken until the server has answered. */
  getNights = (): BoardNight[] => {
    const today = hotelToday();
    const key = `${this.version} ${today}`;
    if (this.boardCache?.key !== key) {
      const mine = this.getMine().filter(takesUpNights);
      const nights = nightsOf({ checkIn: today, checkOut: addDays(today, BOARD_NIGHTS) }).map((date) => ({
        date,
        available: this.availability.get(date) ?? false,
        mine: mine.some((booking) => covers(booking, date)),
      }));
      this.boardCache = { key, nights };
    }
    return this.boardCache.nights;
  };

  /** Every booking of this browser, newest first. */
  getMine = (): Booking[] => {
    if (this.mineCache?.version !== this.version) {
      const bookings = this.getIds().map((id) => this.bookings.get(id)).filter((booking) => booking !== undefined);
      this.mineCache = { version: this.version, bookings: bookings.reverse() };
    }
    return this.mineCache.bookings;
  };

  /** The hotel cannot find this stay at the moment. What getMine() says about it is what was known before. */
  isMissing = (id: string): boolean => this.missing.has(id);

  /** Remembered booking numbers that the hotel cannot find and about which nothing else is known. */
  getMissingNumbers = (): string[] => this.getIds().filter((id) => this.missing.has(id) && !this.bookings.has(id));

  /** What a cancelled stay was before, if it was cancelled in this browser. */
  statusBeforeCancelling = (id: string): BookingStatus | undefined => this.endings.read().find((ending) => ending.id === id)?.was;

  getSeen = (): Map<string, BookingStatus> => new Map(this.seen.read().map(({ id, was }) => [id, was]));

  /** The hold of this browser that runs out first. */
  getNextHold = (): Booking | undefined => {
    const holds = this.getMine().filter((booking) => booking.holdExpiresAt && !this.missing.has(booking.id));
    return holds.sort((a, b) => Date.parse(a.holdExpiresAt!) - Date.parse(b.holdExpiresAt!))[0];
  };

  /** True while there are stays of this browser that the server has not told us about yet. */
  isLookingForMine = (): boolean => this.getMine().length + this.getMissingNumbers().length < this.getIds().length;

  /** Bookings that turned out to have arrived although the hotel's answer got lost. The list only ever grows. */
  getLateArrivals = (): readonly Booking[] => this.lateArrivals;

  /** Why the last refresh failed, or null while all is well. */
  getConnectionError = (): ApiError | null => this.connectionError;

  /** False if the browser will forget the stays when the page is closed. */
  get remembersStays() {
    return this.storedIds.isRemembered;
  }

  // ---- Keeping up to date

  /** Nights that are loaded with every refresh, besides those of the Night Board. */
  watch(ranges: DateRange[]) {
    this.watchedRanges = ranges;
    if (ranges.some(({ from, to }) => nightsOf({ checkIn: from, checkOut: to }).some((night) => !this.availability.has(night)))) {
      this.epoch++; // An answer that is already on its way does not contain the new nights.
      void this.refresh();
    }
  }

  /** Never rejects; see getConnectionError(). */
  refresh = (): Promise<void> => {
    if (this.loading?.epoch !== this.epoch) {
      const load = { epoch: this.epoch, done: this.load(this.epoch) };
      this.loading = load;
      void load.done.then(() => {
        if (this.loading === load) this.loading = null;
      });
    }
    return this.loading!.done;
  };

  /** Refreshes now and then every `intervalMs` while the tab is visible. The shortest interval wins. */
  start(intervalMs: number): () => void {
    const poller = { intervalMs };
    if (this.pollers.size === 0) {
      document.addEventListener("visibilitychange", this.refreshAndReschedule);
      window.addEventListener("storage", this.handleStorage);
    }
    this.pollers.add(poller);
    this.refreshAndReschedule();
    return () => {
      this.pollers.delete(poller);
      if (this.pollers.size === 0) this.stop();
    };
  }

  /** Stops every poller. */
  stop() {
    this.pollers.clear();
    clearTimeout(this.pollTimer);
    document.removeEventListener("visibilitychange", this.refreshAndReschedule);
    window.removeEventListener("storage", this.handleStorage);
  }

  // ---- Changing something. All of these reject with an ApiError.

  /**
   * Resolves with null if an earlier booking whose answer got lost has turned up. Then nothing new is booked,
   * because the guest has to know about that one first; see getLateArrivals().
   */
  async create(guestName: string, stay: Stay, kind: BookingKind): Promise<Booking | null> {
    const bookings = await api.allBookings();
    if (this.findLost(bookings)) {
      this.epoch++;
      this.changed();
      void this.refresh();
      return null;
    }

    const attempt: Attempt = {
      guestName,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      bookingsBefore: bookings.length,
      sentAt: Date.now(),
      isLost: false,
    };
    const foundBefore = this.lateArrivals.length;
    this.attempts.change((attempts) => [...attempts, attempt]);
    try {
      const booking = await api.create(guestName, stay, kind);
      this.dropAttempt(attempt);
      return this.keep(booking);
    } catch (reason) {
      const error = reason as ApiError;
      this.dropAttempt(attempt);
      if (!error.refused) this.attempts.change((attempts) => [...attempts, { ...attempt, isLost: true }]);
      await this.catchUp(error);
      // Either this very booking has been found, or an earlier one that had taken its nights.
      if (this.lateArrivals.length > foundBefore) return null;
      if (error.refused) throw error;
      throw new ApiError("No answer. If your booking arrived, it will show up here. If not, try again.", error.status);
    }
  }

  confirm = (id: string) => this.change(api.confirm(id));

  move = (id: string, stay: Stay) => this.change(api.move(id, stay));

  /**
   * Takes the booking as the guest saw it. If it has changed since, a waiting stay may just have been
   * confirmed, or the stay was moved closer, so cancelling could cost money: then it is only brought up to date and
   * returned as it is.
   */
  async cancel(seen: Booking): Promise<Booking> {
    const current = await api.booking(seen.id);
    const isAsSeen = current.status === seen.status && current.checkIn === seen.checkIn && current.checkOut === seen.checkOut;
    if (!isAsSeen) return this.keep(current);
    this.changeEndings(seen.id, seen.status); // before the request, because its answer can get lost
    return this.change(api.cancel(seen.id));
  }

  /** Adds a stay from another device to this browser's list. */
  find = async (id: string) => this.keep(await api.booking(id));

  keepSeen(statuses: Map<string, BookingStatus>) {
    const ids = this.getIds();
    this.seen.change(() => [...statuses].filter(([id]) => ids.includes(id)).map(([id, was]) => ({ id, was })));
  }

  /** Takes a stay off this browser's list. The booking itself does not change. */
  forget(id: string) {
    this.bookings.delete(id);
    this.missing.delete(id);
    this.changeIds((ids) => ids.filter((known) => known !== id));
    this.changeEndings(id);
    this.changed();
  }

  // ---- Inside

  private getIds(): string[] {
    this.ids ??= this.storedIds.read();
    return this.ids;
  }

  private changeIds(update: (ids: string[]) => string[]) {
    this.storedIds.change(update);
    this.ids = this.storedIds.read();
  }

  private changeEndings(id: string, was?: BookingStatus) {
    this.endings.change((endings) => [...endings.filter((ending) => ending.id !== id), ...(was ? [{ id, was }] : [])]);
  }

  /** Another tab may have made or forgotten a stay. */
  private syncIds() {
    const stored = this.storedIds.read();
    if (String(stored) === String(this.getIds())) return;
    this.ids = stored;
    this.changed();
  }

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** Takes over the changed booking. If the hotel refuses, everything is up to date before the error is passed on. */
  private async change(answer: Promise<Booking>): Promise<Booking> {
    try {
      return this.keep(await answer);
    } catch (error) {
      await this.catchUp(error as ApiError);
      throw error;
    }
  }

  private async catchUp(error: ApiError) {
    this.epoch++;
    const update = this.refresh();
    if (!error.unreachable) await update;
  }

  private keep(booking: Booking): Booking {
    this.epoch++;
    this.remember(booking);
    if (takesUpNights(booking)) for (const night of nightsOf(booking)) this.availability.set(night, false);
    this.changed();
    void this.refresh();
    return booking;
  }

  private remember(booking: Booking) {
    this.bookings.set(booking.id, booking);
    this.missing.delete(booking.id);
    this.changeIds((ids) => (ids.includes(booking.id) ? ids : [...ids, booking.id]));
  }

  private dropAttempt({ sentAt }: Attempt) {
    this.attempts.change((attempts) => attempts.filter((attempt) => attempt.sentAt !== sentAt));
  }

  /** Looks through all bookings of the hotel for those whose answer got lost. True if one has turned up. */
  private findLost(bookings: Booking[]): boolean {
    const foundBefore = this.lateArrivals.length;
    for (const attempt of this.attempts.read().filter(isDue)) {
      const known = this.storedIds.read();
      const match = bookings
        .slice(attempt.bookingsBefore)
        .find(
          (booking) =>
            !known.includes(booking.id) &&
            booking.guestName === attempt.guestName &&
            booking.checkIn === attempt.checkIn &&
            booking.checkOut === attempt.checkOut,
        );
      if (!match && Date.now() - attempt.sentAt < ATTEMPT_LIFETIME_MS) continue;
      this.dropAttempt(attempt);
      if (!match || isClosed(match)) continue; // A hold that has run out since then is no news.
      this.remember(match);
      this.lateArrivals.push(match);
    }
    return this.lateArrivals.length > foundBefore;
  }

  private async load(epoch: number) {
    this.syncIds();
    const today = hotelToday();
    const ranges = mergeRanges([{ from: today, to: addDays(today, BOARD_NIGHTS) }, ...this.watchedRanges]);
    const openIds = this.getIds().filter((id) => {
      const booking = this.bookings.get(id);
      return !booking || !isClosed(booking);
    });
    const hasLostOne = this.attempts.read().some(isDue);

    let failure: ApiError | null = null;
    const orNothing = <T>(answer: Promise<T>) =>
      answer.catch((error: ApiError) => {
        failure = error;
        return null;
      });
    const notFound: string[] = [];
    const [room, nights, bookings, everyBooking] = await Promise.all([
      orNothing(this.room ? Promise.resolve(this.room) : api.room()),
      Promise.all(ranges.map(({ from, to }) => orNothing(api.nights(from, to)))),
      Promise.all(
        openIds.map((id) =>
          orNothing(
            api.booking(id).catch((error: ApiError) => {
              if (!error.refused || error.status !== 404) throw error;
              notFound.push(id);
              return null;
            }),
          ),
        ),
      ),
      hasLostOne ? orNothing(api.allBookings()) : null,
    ]);
    if (epoch !== this.epoch) return; // The guest changed something meanwhile; a newer load is under way.

    const before = this.fingerprint();
    this.room = room;
    this.connectionError = failure;
    for (const night of nights.flat()) if (night) this.availability.set(night.date, night.available);
    for (const booking of bookings) {
      if (!booking) continue;
      this.bookings.set(booking.id, booking);
      this.missing.delete(booking.id);
    }
    // They stay on the list: the hotel may only be running without its data for a moment.
    for (const id of notFound) this.missing.add(id);
    if (everyBooking) this.findLost(everyBooking);
    if (this.fingerprint() !== before) this.changed();
    this.scheduleHoldCheck();
  }

  /** Lets a refresh that brought nothing new pass without waking the listeners. */
  private fingerprint(): string {
    const { room, ids, connectionError, availability, bookings, missing } = this;
    return JSON.stringify([room, ids, connectionError?.message, [...availability], [...bookings.values()], [...missing]]);
  }

  /** Looks again at the very moment the next hold runs out. */
  private scheduleHoldCheck() {
    clearTimeout(this.holdTimer);
    const ends = this.getMine().flatMap(({ id, holdExpiresAt }) =>
      holdExpiresAt && !this.missing.has(id) ? [Date.parse(holdExpiresAt)] : [],
    );
    if (ends.length === 0) return;
    const wait = Math.min(...ends) - serverNow() + 150;
    // While the hotel does not answer, a hold that must be over has to wait for the next regular refresh.
    if (wait < 400 && this.connectionError) return;
    if (wait < 2 ** 31) this.holdTimer = setTimeout(this.refresh, Math.max(wait, 400));
  }

  private refreshAndReschedule = () => {
    clearTimeout(this.pollTimer);
    if (this.pollers.size === 0 || document.hidden) return;
    const interval = Math.min(...Array.from(this.pollers, (poller) => poller.intervalMs));
    void this.refresh();
    this.pollTimer = setTimeout(this.refreshAndReschedule, interval);
  };

  /** Another tab of this browser has made or forgotten a stay. */
  private handleStorage = ({ key }: StorageEvent) => {
    if (key !== STAYS_KEY) return;
    this.epoch++;
    void this.refresh();
  };
}

export const bookingStore = new BookingStore();
