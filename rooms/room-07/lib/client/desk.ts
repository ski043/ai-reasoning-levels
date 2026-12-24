import type { Booking, Night, RoomInfo } from "../shared/types.ts";
import { dayOf, formatDate, parseDate } from "../shared/dates.ts";

/** An answer of the hotel that was not a yes. The message is written for guests. */
export class Refusal extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "Refusal";
  }
}

/** No answer came back, so nobody knows whether the hotel has acted. */
class Lost extends Error {}

type NewStay = { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean };

export type DeskState = {
  room: RoomInfo | null;
  /** Every night asked for so far, by date: is it free? */
  nights: Record<string, boolean>;
  /** The stays made or looked up in this browser, newest first. */
  stays: Booking[];
  /** False while the hotel cannot be reached. */
  reachable: boolean;
};

const MEMORY = "drowned-light:stays";
const AHEAD = 100;

/** Speaks with the booking API and remembers which stays belong to this guest. */
export class Desk {
  private state: DeskState = { room: null, nights: {}, stays: [], reachable: true };
  private readonly listeners = new Set<() => void>();
  private ids: string[] = [];
  /** How far the clock of the hotel is ahead of the one in this browser, in milliseconds. */
  private ahead = 0;
  /** The nights on the open page of the calendar, as day numbers. */
  private page: [number, number] = [0, 0];
  private running: Promise<void> | null = null;
  private again = false;
  /** Counts what the guest has changed. An answer that was asked for before a change is out of date after it. */
  private changes = 0;

  constructor() {
    // The page is also drawn once on the server, where no guest has left anything.
    if (typeof window === "undefined") return;
    try {
      const known: unknown = JSON.parse(localStorage.getItem(MEMORY) ?? "[]");
      if (Array.isArray(known)) this.ids = known.filter((id): id is string => typeof id === "string").slice(0, 40);
    } catch {
      // Private windows and some frames keep no memory. The guest can still use the reference.
    }
  }

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  readonly read = () => this.state;

  /** The hotel's time. Holds end by its clock, not by ours. */
  now() {
    return Date.now() + this.ahead;
  }

  today(): string {
    return formatDate(dayOf(this.now()));
  }

  private set(change: Partial<DeskState>) {
    this.state = { ...this.state, ...change };
    for (const fn of this.listeners) fn();
  }

  private async ask<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    let response: Response | undefined;
    let answer: (T & { error?: string }) | undefined;
    const sent = Date.now();
    try {
      response = await fetch(path, { method, cache: "no-store", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
      answer = await response.json();
    } catch {
      // No answer, or none that anybody could read.
    }
    if (!response || !answer) {
      this.set({ reachable: false });
      throw new Lost("The hotel does not answer.");
    }
    const date = Date.parse(response.headers.get("date") ?? "");
    // The header only counts whole seconds. Correct for clocks that are really wrong.
    if (!Number.isNaN(date)) {
      const off = date + 500 - (sent + Date.now()) / 2;
      this.ahead = Math.abs(off) > 2000 ? off : 0;
    }
    if (!this.state.reachable) this.set({ reachable: true });
    if (!response.ok) throw new Refusal(answer.error ?? "Something went wrong on our side. Please try again.", response.status);
    return answer;
  }

  /** Tells which nights are being looked at, and fetches them. */
  show(from: string, to: string): Promise<void> {
    this.page = [parseDate(from) ?? 0, parseDate(to) ?? 0];
    return this.refresh();
  }

  /** Brings nights and stays up to date. Calls that overlap are answered together. */
  refresh(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.load()
      .catch(() => {})
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          void this.refresh();
        }
      });
    return this.running;
  }

  private async load() {
    const before = this.changes;
    const today = dayOf(this.now());
    const nights = (from: number, to: number) => this.ask<{ nights: Night[] }>(`/api/availability?from=${formatDate(from)}&to=${formatDate(to)}`).then((r) => r.nights);
    const room = this.state.room ?? (await this.ask<RoomInfo>("/api/room"));
    const soon = today + AHEAD;
    const [start, end] = [Math.max(soon, this.page[0]), this.page[1]];
    const [near, far, stays] = await Promise.all([
      nights(today, soon),
      end > start ? nights(start, end) : [],
      Promise.all(this.ids.map((id) => this.ask<Booking>(`/api/bookings/${encodeURIComponent(id)}`).catch((e: unknown) => {
        if (e instanceof Refusal && e.status === 404) return null;
        throw e;
      }))),
    ]);
    // The stays of the guest have changed in the meantime. They are asked for once more.
    if (before !== this.changes) return;
    const gone = this.ids.filter((_, i) => stays[i] === null);
    if (gone.length) this.keep(this.ids.filter((id) => !gone.includes(id)));
    this.set({ room, nights: { ...this.state.nights, ...Object.fromEntries([...near, ...far].map((n) => [n.date, n.available])) }, stays: stays.filter((s) => s !== null) });
  }

  private keep(ids: string[]) {
    this.ids = ids;
    try {
      localStorage.setItem(MEMORY, JSON.stringify(ids));
    } catch {
      // See above.
    }
  }

  private async took(booking: Booking): Promise<Booking> {
    this.changes++;
    if (!this.ids.includes(booking.id)) this.keep([booking.id, ...this.ids].slice(0, 40));
    const others = this.state.stays.filter((s) => s.id !== booking.id);
    const at = this.state.stays.findIndex((s) => s.id === booking.id);
    this.set({ stays: at < 0 ? [booking, ...others] : this.state.stays.map((s) => (s.id === booking.id ? booking : s)) });
    await this.refresh();
    return booking;
  }

  /** Keeps asking until the hotel has answered. To ask for the same change twice does no harm. */
  private async insist(ask: () => Promise<Booking>): Promise<Booking> {
    for (let pause = 1000; ; pause = Math.min(pause * 1.5, 5000)) {
      try {
        return await this.took(await ask());
      } catch (e) {
        if (!(e instanceof Lost)) {
          // Somebody else may have been quicker: show the nights as they are now.
          void this.refresh();
          throw e;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }

  book(stay: NewStay) {
    let asked = false;
    return this.insist(async () => {
      // Only a new stay must not be asked for twice: the hotel may have written it down, and just its answer got lost.
      const written = asked ? await this.lookFor(stay) : undefined;
      asked = true;
      return written ?? this.ask<Booking>("/api/bookings", "POST", stay);
    });
  }
  private async lookFor({ guestName, checkIn, checkOut }: NewStay): Promise<Booking | undefined> {
    const { bookings } = await this.ask<{ bookings: Booking[] }>("/api/bookings");
    return bookings.findLast((b) => b.guestName === guestName && b.checkIn === checkIn && b.checkOut === checkOut && !this.ids.includes(b.id) && ["held", "confirmed", "waiting"].includes(b.status));
  }
  confirm(id: string) {
    return this.insist(() => this.ask<Booking>(`/api/bookings/${encodeURIComponent(id)}/confirm`, "POST"));
  }
  move(id: string, checkIn: string, checkOut: string) {
    return this.insist(() => this.ask<Booking>(`/api/bookings/${encodeURIComponent(id)}`, "PATCH", { checkIn, checkOut }));
  }
  cancel(id: string) {
    return this.insist(() => this.ask<Booking>(`/api/bookings/${encodeURIComponent(id)}`, "DELETE"));
  }
  /** Finds a stay by its reference, for guests who booked elsewhere. */
  find(id: string) {
    return this.insist(() => this.ask<Booking>(`/api/bookings/${encodeURIComponent(id.trim())}`));
  }
  /** Takes a finished stay off the guest's own list. The hotel keeps it. */
  forget(id: string) {
    this.changes++;
    this.keep(this.ids.filter((k) => k !== id));
    this.set({ stays: this.state.stays.filter((s) => s.id !== id) });
  }
}
