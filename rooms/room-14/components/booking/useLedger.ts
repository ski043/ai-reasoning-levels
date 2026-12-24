/*
 * Everything the ledger knows and does. It lives as long as <Ledger> is mounted,
 * so the guest's choices survive closing and reopening the book.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiError, serverNow, uncertain, type Booking, type Dates, type NewBooking, type Room } from "./api";
import { addMonths, daysBetween, formatRange, money, monthOf, todayUTC } from "./dates";
import { loadEntries, saveEntries, STORAGE_KEY, type Entry } from "./storage";

export type Sound = "tick" | "page" | "success" | "error";
export type Tab = "reserve" | "stays";
export type Selection = { checkIn: string | null; checkOut: string | null };
export type Note = { tone: "error" | "ok"; text: string };
export type News = { key: number; tone: "good" | "bad"; text: string };
export type CreateKind = "book" | "hold" | "wait";

export const NO_DATES: Selection = { checkIn: null, checkOut: null };
export const MAX_NIGHTS = 30;
const POLL_MS = 5000;

const message = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong at the front desk. Please try again.";

/* A change that got no clear answer may still have happened: never just say "try again". */
const unsure = (error: unknown) => {
  if (!uncertain(error)) return message(error);
  const what =
    (error as ApiError).status === 0 ? "The front desk didn’t answer." : message(error).replace(/ Please try again\.$/, "");
  return `${what} Your request may still have gone through, so check the calendar and Your stays before you try again.`;
};

/* When an answer is lost, ask the desk what really happened before worrying the guest. */
async function settle(send: () => Promise<Booking>, look: () => Promise<Booking | undefined>): Promise<Booking> {
  try {
    return await send();
  } catch (error) {
    if (!uncertain(error)) throw error;
    const done = await look().catch(() => undefined);
    if (done) return done;
    throw error;
  }
}

const reread = (id: string, done: (booking: Booking) => boolean) => () =>
  api.get(id).then((booking) => (done(booking) ? booking : undefined));

export function useLedger(open: boolean, onSound?: (sound: Sound) => void) {
  const [room, setRoom] = useState<Room | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [today, setToday] = useState(() => todayUTC(serverNow()));
  const [month, setMonth] = useState(() => monthOf(todayUTC(serverNow())));
  const [avail, setAvail] = useState<Record<string, boolean>>({});
  const [entries, setEntries] = useState<Entry[]>([]);
  /** null = the hotel has no booking with this reference any more. */
  const [books, setBooks] = useState<Record<string, Booking | null>>({});
  const [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, Note | undefined>>({});
  const [news, setNews] = useState<News[]>([]);
  const [tab, setTab] = useState<Tab>("reserve");
  const [name, setName] = useState("");
  const [newSel, setNewSel] = useState<Selection>(NO_DATES);
  const [changeSel, setChangeSel] = useState<Selection>(NO_DATES);
  const [changing, setChanging] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  /** Counts the times the guest is sent to the calendar to start something. */
  const [sentBack, setSentBack] = useState(0);
  /** The stay to point out; `n` lets the same one be pointed out again. */
  const [highlight, setHighlight] = useState<{ id: string; n: number } | null>(null);

  const selection = changing ? changeSel : newSel;

  const soundRef = useRef(onSound);
  const openRef = useRef(open);
  const viewRef = useRef({ month, selection });
  const entriesRef = useRef<Entry[]>([]);
  const busyRef = useRef<string | null>(null);
  const roomRef = useRef<Room | null>(null);
  const newsKey = useRef(0);
  /* Guards against answers that were overtaken: `generation` moves with every change we make. */
  const generation = useRef(0);
  const sent = useRef(0);
  const applied = useRef(0);
  /* Until the guest turns a page, the calendar follows the hotel's month. */
  const browsed = useRef(false);

  useLayoutEffect(() => {
    soundRef.current = onSound;
    openRef.current = open;
    viewRef.current = { month, selection };
    roomRef.current = room;
  });

  const sound = useCallback((s: Sound) => soundRef.current?.(s), []);
  const pointOut = (id: string) => setHighlight((last) => ({ id, n: (last?.n ?? 0) + 1 }));

  const note = useCallback((slot: string, value?: Note) => {
    setNotes((all) => (all[slot] === value ? all : { ...all, [slot]: value }));
  }, []);

  const commit = useCallback((next: Entry[]) => {
    entriesRef.current = next;
    setEntries(next);
    saveEntries(next);
  }, []);

  const turnTo = (next: string) => {
    browsed.current = true;
    setMonth(next);
  };

  /** Take in fresh bookings and tell the guest about anything that happened to theirs. */
  const absorb = useCallback(
    (list: Booking[], missing: string[] = []) => {
      const byId = new Map(list.map((b) => [b.id, b]));
      const happened: News[] = [];
      const altered: string[] = [];
      const next = entriesRef.current.map((entry) => {
        const booking = byId.get(entry.id);
        if (!booking || booking.status === entry.status) return entry;
        altered.push(entry.id);
        const when = formatRange(booking.checkIn, booking.checkOut);
        if (entry.status === "waiting" && booking.status === "confirmed") {
          happened.push({
            key: ++newsKey.current,
            tone: "good",
            text: `The room came free. Your waiting-list stay, ${when}, is now confirmed.`,
          });
        } else if (entry.status === "held" && booking.status === "expired") {
          happened.push({
            key: ++newsKey.current,
            tone: "bad",
            text: `Your hold for ${when} ran out, so those nights were released.`,
          });
        }
        return { ...entry, status: booking.status };
      });
      if (altered.length) {
        commit(next);
        /* A complaint about a stay is stale once the stay has changed. */
        setNotes((all) => {
          const kept = { ...all };
          for (const id of altered) if (kept[id]?.tone === "error") delete kept[id];
          return kept;
        });
      }
      setBooks((all) => {
        const merged = { ...all };
        for (const id of missing) merged[id] = null;
        for (const entry of next) {
          const booking = byId.get(entry.id);
          if (booking) merged[entry.id] = booking;
        }
        return merged;
      });
      if (happened.length) {
        setNews((all) => [...happened, ...all].slice(0, 3));
        sound(happened.some((n) => n.tone === "good") ? "success" : "error");
      }
    },
    [commit, sound],
  );

  const remember = useCallback(
    (booking: Booking) => {
      const known = entriesRef.current.some((e) => e.id === booking.id);
      if (!known) commit([...entriesRef.current, { id: booking.id, status: booking.status }]);
      absorb([booking]);
      return known;
    },
    [absorb, commit],
  );

  const refresh = useCallback(async () => {
    const seq = ++sent.current;
    const gen = generation.current;
    const { month: shown, selection: sel } = viewRef.current;
    const now = todayUTC(serverNow());
    setToday(now);

    const ranges: [string, string][] = [[shown, addMonths(shown, 1)]];
    if (sel.checkIn && sel.checkOut) ranges.push([sel.checkIn, sel.checkOut]);
    const ids = entriesRef.current.map((e) => e.id);

    const [roomResult, listResult, ...nightResults] = await Promise.allSettled([
      roomRef.current ? Promise.resolve(roomRef.current) : api.room(),
      ids.length ? api.list() : Promise.resolve<Booking[]>([]),
      ...ranges.map(([from, to]) => api.availability(from, to)),
    ] as const);

    /* The answers carried the hotel's clock: a wrong guest clock is corrected at once. */
    setToday(todayUTC(serverNow()));
    if (gen !== generation.current || seq < applied.current) return;
    applied.current = seq;

    let failure: string | null = null;
    if (roomResult.status === "fulfilled") {
      setRoom(roomResult.value as Room);
      setRoomError(null);
    } else {
      setRoomError(message(roomResult.reason));
      failure = message(roomResult.reason);
    }

    if (listResult.status === "fulfilled") {
      const list = listResult.value as Booking[];
      const found = new Set(list.map((b) => b.id));
      absorb(list, ids.filter((id) => !found.has(id)));
    } else {
      failure = message(listResult.reason);
    }

    const fresh: Record<string, boolean> = {};
    for (const result of nightResults) {
      if (result.status === "fulfilled") {
        for (const night of result.value as { date: string; available: boolean }[]) fresh[night.date] = night.available;
      } else {
        failure = message(result.reason);
      }
    }
    setAvail((all) => ({ ...all, ...fresh }));
    setTrouble(failure);
  }, [absorb]);

  /* Load this browser's stays once, and follow changes made in other tabs. */
  useEffect(() => {
    const load = () => {
      entriesRef.current = [...loadEntries()];
      setEntries(entriesRef.current);
    };
    load();
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) load();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /* Read again whenever the guest looks somewhere else, and every few seconds while open. */
  useEffect(() => {
    if (open) void refresh();
  }, [open, month, selection.checkIn, selection.checkOut, refresh]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    const wake = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [open, refresh]);

  /* And once more the moment a hold runs out. */
  useEffect(() => {
    if (!open) return;
    const ends = entries
      .map((e) => books[e.id])
      .filter((b): b is Booking => b?.status === "held" && !!b.holdExpiresAt)
      .map((b) => Date.parse(b.holdExpiresAt as string));
    if (!ends.length) return;
    const left = Math.min(...ends) - serverNow();
    /* Far-off holds are the poll's business (and very long ones overflow setTimeout). */
    if (left > 60_000) return;
    const timer = setTimeout(() => void refresh(), left > 0 ? left + 120 : 1000);
    return () => clearTimeout(timer);
  }, [open, entries, books, refresh]);

  /* A new day at the hotel can also be a new month. */
  useEffect(() => {
    const current = monthOf(today);
    setMonth((shown) => (shown < current || !browsed.current ? current : shown));
  }, [today]);

  /* A day that has slipped into the past cannot stay selected. */
  useEffect(() => {
    const gone = (sel: Selection) => !!sel.checkIn && sel.checkIn < today;
    if (gone(newSel)) setNewSel(NO_DATES);
    if (gone(changeSel)) setChangeSel(NO_DATES);
    if (gone(changing ? changeSel : newSel)) {
      note("form", { tone: "error", text: "A new day has begun at the hotel (it keeps UTC time), so please choose your dates again." });
    }
  }, [today, newSel, changeSel, changing, note]);

  /* What was said while the book was open is old news when it is opened again. */
  useEffect(() => {
    if (!open) setNotes({});
  }, [open]);

  /* If the stay being moved is no longer confirmed, stop moving it. */
  useEffect(() => {
    if (!changing) return;
    const booking = books[changing];
    if (booking === null || (booking && booking.status !== "confirmed")) {
      setChanging(null);
      setChangeSel(NO_DATES);
      note("form", { tone: "error", text: "That stay can no longer be moved: it is not confirmed any more." });
    }
  }, [changing, books, note]);

  const pickDate = useCallback(
    (date: string) => {
      const set = changing ? setChangeSel : setNewSel;
      const { checkIn, checkOut } = viewRef.current.selection;
      note("form");
      let next: Selection;
      if (!checkIn || checkOut || date < checkIn) {
        next = { checkIn: date, checkOut: null };
      } else if (date === checkIn) {
        return;
      } else if (daysBetween(checkIn, date) > MAX_NIGHTS) {
        next = { checkIn: date, checkOut: null };
        note("form", {
          tone: "error",
          text: `A stay is at most ${MAX_NIGHTS} nights, so we have started again from your new day.`,
        });
      } else {
        next = { checkIn, checkOut: date };
      }
      viewRef.current = { ...viewRef.current, selection: next };
      set(next);
      /* The last slip has been read; a live hold stays on the desk regardless. */
      setReceipt(null);
      sound("tick");
    },
    [changing, note, sound],
  );

  const clearDates = () => {
    (changing ? setChangeSel : setNewSel)(NO_DATES);
    note("form");
    sound("tick");
  };

  const showMonth = (next: string) => {
    turnTo(next);
    sound("page");
  };

  const showTab = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    setHighlight(null);
    sound("page");
  };

  const showStay = (id: string) => {
    showTab("stays");
    pointOut(id);
  };

  /** One request that changes something at a time: no double bookings. */
  const run = async (key: string, slot: string, work: () => Promise<void>, explain = message) => {
    if (busyRef.current) return;
    busyRef.current = key;
    setBusy(key);
    note(slot);
    generation.current++;
    try {
      await work();
    } catch (error) {
      note(slot, { tone: "error", text: explain(error) });
      sound("error");
    } finally {
      generation.current++;
      busyRef.current = null;
      setBusy(null);
      if (openRef.current) void refresh();
    }
  };

  const create = (kind: CreateKind) => {
    const guestName = name.trim();
    const { checkIn, checkOut } = newSel;
    if (!checkIn || !checkOut) return;
    if (!guestName) {
      note("form", { tone: "error", text: "Please sign the register with your name first." });
      sound("error");
      return;
    }
    const request: NewBooking = {
      guestName,
      checkIn,
      checkOut,
      ...(kind === "hold" ? { hold: true } : {}),
      ...(kind === "wait" ? { waitlist: true } : {}),
    };
    const expected = kind === "hold" ? ["held"] : kind === "wait" ? ["waiting", "confirmed"] : ["confirmed"];
    /* The newest booking that is just what we asked for, and not one we already had. */
    const findLost = async () =>
      (await api.list())
        .reverse()
        .find(
          (b) =>
            b.guestName === guestName &&
            b.checkIn === checkIn &&
            b.checkOut === checkOut &&
            expected.includes(b.status) &&
            !entriesRef.current.some((e) => e.id === b.id),
        );
    void run(
      kind,
      "form",
      async () => {
        const booking = await settle(() => api.create(request), findLost);
        remember(booking);
        setReceipt(booking.id);
        /* Clear what was booked, but not dates chosen while the desk was writing. */
        setNewSel((now) => (now.checkIn === checkIn && now.checkOut === checkOut ? NO_DATES : now));
        sound("success");
      },
      unsure,
    );
  };

  const confirm = (id: string) =>
    void run(
      `confirm:${id}`,
      id,
      async () => {
        remember(await settle(() => api.confirm(id), reread(id, (b) => b.status === "confirmed")));
        setReceipt(id);
        sound("success");
      },
      unsure,
    );

  const cancel = (id: string, done: () => void) =>
    void run(`cancel:${id}`, id, async () => {
      const wasWaiting = books[id]?.status === "waiting";
      const booking = await settle(() => api.cancel(id), reread(id, (b) => b.status === "cancelled"));
      /* The guest called it off themselves: no need to announce that it cannot be moved. */
      if (changing === id) {
        setChanging(null);
        setChangeSel(NO_DATES);
      }
      setReceipt((r) => (r === id ? null : r));
      remember(booking);
      done();
      /* The entry moves down to the closed ones: follow it, so the refund is seen. */
      pointOut(id);
      note(id, {
        tone: "ok",
        text:
          booking.refundAmount > 0
            ? `Cancelled. ${money(booking.refundAmount)} will be refunded.`
            : wasWaiting
              ? "You have left the waiting list."
              : "Cancelled.",
      });
      sound("success");
    }, unsure);

  const startChange = (booking: Booking) => {
    setChanging(booking.id);
    setChangeSel(NO_DATES);
    note("form");
    note(booking.id);
    turnTo(monthOf(booking.checkIn > today ? booking.checkIn : today));
    setTab("reserve");
    setSentBack((n) => n + 1);
    sound("page");
  };

  const endChange = () => {
    setChanging(null);
    setChangeSel(NO_DATES);
    note("form");
    setTab("stays");
    sound("page");
  };

  const saveChange = () => {
    const { checkIn, checkOut } = changeSel;
    const id = changing;
    if (!id || !checkIn || !checkOut) return;
    void run(
      "change",
      "form",
      async () => {
        const booking = await settle(
          () => api.change(id, { checkIn, checkOut } satisfies Dates),
          reread(id, (b) => b.status === "confirmed" && b.checkIn === checkIn && b.checkOut === checkOut),
        );
        remember(booking);
        setChanging(null);
        setChangeSel(NO_DATES);
        pointOut(id);
        setTab("stays");
        note(id, {
          tone: "ok",
          text: `Moved to ${formatRange(booking.checkIn, booking.checkOut)}. The new total is ${money(booking.totalPrice)}.`,
        });
        sound("success");
      },
      unsure,
    );
  };

  const lookup = (reference: string, done: () => void) => {
    const id = reference.trim();
    /* "." and ".." would be read as parts of the address, not as a reference. */
    if (id === "." || id === "..") {
      note("lookup", { tone: "error", text: "We could not find a booking with that reference." });
      sound("error");
      return;
    }
    if (!id) {
      note("lookup", { tone: "error", text: "Write the booking reference first." });
      sound("error");
      return;
    }
    void run("lookup", "lookup", async () => {
      /* References copied by hand often arrive in lower case. */
      const booking = await api.get(id).catch((error: unknown) => {
        const upper = id.toUpperCase();
        if (upper === id || !(error instanceof ApiError) || error.status !== 404) throw error;
        return api.get(upper);
      });
      const known = remember(booking);
      pointOut(booking.id);
      note("lookup", { tone: "ok", text: known ? "That stay is already on your page, marked above." : "Found it and added it to your stays." });
      done();
      sound("success");
    });
  };

  const forget = (id: string) => {
    commit(entriesRef.current.filter((e) => e.id !== id));
    setReceipt((r) => (r === id ? null : r));
    sound("tick");
  };

  const bookAgain = (booking: Booking) => {
    setChanging(null);
    setReceipt(null);
    note("form");
    setName((n) => n || booking.guestName);
    setNewSel(booking.checkIn >= today ? { checkIn: booking.checkIn, checkOut: booking.checkOut } : NO_DATES);
    turnTo(monthOf(booking.checkIn >= today ? booking.checkIn : today));
    setTab("reserve");
    setSentBack((n) => n + 1);
    sound("page");
  };

  return {
    room, roomError, today, month, avail, entries, books, trouble, busy, notes, news, tab, name,
    selection, changing, receipt, highlight, sentBack,
    pickDate, clearDates, showMonth, showTab, showStay, create, confirm, cancel, startChange, endChange,
    saveChange, lookup, forget, bookAgain, refresh,
    dismissNews: (key: number) => setNews((all) => all.filter((n) => n.key !== key)),
    dismissReceipt: () => setReceipt(null),
    clearNote: (slot: string) => note(slot),
    setName: (value: string) => {
      setName(value);
      note("form");
    },
  };
}

export type LedgerState = ReturnType<typeof useLedger>;
