import { useEffect, useRef, useState } from "react";
import {
  addDays,
  addMonths,
  bookedByFreeing,
  bookingStore,
  countNights,
  covers,
  daysBetween,
  MAX_NAME_LENGTH,
  MAX_NIGHTS,
  monthOf,
  nameLength,
  nightsOf,
  serverNow,
  takesUpNights,
  ApiError,
  type Booking,
  type BookingKind,
  type BookingStatus,
  type Stay,
} from "@/lib/client/bookings";
import { useAnnouncement, useBookingStore, useHotelToday } from "./hooks";
import { arrivedAfterAll, bookingNews, cutNote, describeStay, earlierArrivedAfterAll, RECEPTION_CALLS, stayDates } from "./wording";

export interface DeskEvent {
  type: "confirmed" | "held" | "waiting" | "moved" | "cancelled" | "expiring" | "expired" | "error" | "select";
  booking?: Booking;
  /** What the guest should hear about it who is not at the desk. Missing if the guest has caused it. */
  news?: string;
}

/**
 * What lies on the desk: a card to fill in, the card of a stay, or a stay that is being moved. `isFilledIn`: its new
 * nights have been chosen before, so all that is left is to agree.
 */
export type Card =
  | { kind: "new" }
  | { kind: "receipt"; bookingId: string }
  | { kind: "move"; bookingId: string; isFilledIn: boolean };

/** `start` is set while the guest has chosen a first night and may still stretch the stay with a second one. */
export interface Choice {
  stay: Stay | null;
  start: string | null;
  /** The end that had to give way because the guest wanted more nights than one stay can have. */
  cut?: "arrival" | "departure";
}

/** `place` says where the note belongs: a part of the card, the search field, or the id of a booking. */
export interface Note {
  place: "card" | "name" | "nights" | "find" | (string & {});
  tone: "good" | "bad";
  text: string;
}

const NO_CHOICE: Choice = { stay: null, start: null };

const isSameStay = (a: Stay | null, b: Stay) => a?.checkIn === b.checkIn && a.checkOut === b.checkOut;

/** All nights between two chosen windows, both included, in whichever order they were chosen. */
export function stayBetween(start: string, end: string): Stay {
  const length = Math.min(Math.abs(daysBetween(start, end)) + 1, MAX_NIGHTS);
  const checkIn = end >= start ? start : addDays(start, 1 - length);
  return { checkIn, checkOut: addDays(checkIn, length) };
}

/** Everything the reservations dialog knows and can do. It outlives the dialog, so that drafts are kept. */
export function useFrontDesk(open: boolean, onEvent?: (event: DeskEvent) => void) {
  const store = useBookingStore();
  const today = useHotelToday();
  const mine = store.getMine();

  const [guestName, setGuestName] = useState("");
  const [draft, setDraft] = useState(NO_CHOICE);
  const [move, setMove] = useState(NO_CHOICE);
  const [card, setCard] = useState<Card>({ kind: "new" });
  const [shownMonth, setShownMonth] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [announcement, announce] = useAnnouncement();
  const [busy, setBusy] = useState<string | null>(null);
  const busyNow = useRef(false);
  /** A change of dates that got no answer. It may have reached the hotel all the same. */
  const [lostMove, setLostMove] = useState<{ bookingId: string; stay: Stay; isLookedUp: boolean } | null>(null);

  const cardBooking = card.kind === "new" ? undefined : mine.find((booking) => booking.id === card.bookingId);
  const canBeMoved = cardBooking !== undefined && takesUpNights(cardBooking) && !store.isMissing(cardBooking.id);
  const moving = card.kind === "move" && canBeMoved ? cardBooking : undefined;
  // While the card of another stay lies on the desk, a draft waits underneath it.
  const { stay, start, cut } = moving ? move : cardBooking ? NO_CHOICE : draft;
  const setChoice = moving ? setMove : setDraft;

  const thisMonth = monthOf(today);
  const month = shownMonth && shownMonth > thisMonth ? shownMonth : thisMonth;

  /** Chosen nights that somebody has taken. A stay that is moved may overlap its own old nights. */
  const takenNights = stay
    ? nightsOf(stay).filter((night) => store.isAvailable(night) === false && !(moving && covers(moving, night)))
    : [];

  // Who has taken them: the guest's own stays, somebody else, or both.
  const ownInTheWay = mine.filter((booking) => takesUpNights(booking) && takenNights.some((night) => covers(booking, night)));
  const ownNights = takenNights.filter((night) => ownInTheWay.some((booking) => covers(booking, night)));

  const newsOf = (booking: Booking) => bookingNews(booking, today, store.statusBeforeCancelling(booking.id));
  const emit = (type: DeskEvent["type"], booking?: Booking, news?: string) => onEvent?.({ type, booking, news });
  const say = (place: Note["place"], tone: Note["tone"], text: string) => {
    setNote({ place, tone, text });
    announce(text);
  };

  // The visible months, the chosen nights and those the guest is waiting for are kept up to date.
  const firstNight = `${month}-01` > today ? `${month}-01` : today;
  const afterVisible = `${addMonths(month, 2)}-01`;
  const waitingFor = mine
    .filter((booking) => booking.status === "waiting" && booking.checkIn >= today)
    .map(({ checkIn, checkOut }) => `${checkIn} ${checkOut}`)
    .join();
  useEffect(() => {
    if (!open) return;
    const ranges = [{ from: firstNight, to: afterVisible }];
    if (stay) ranges.push({ from: stay.checkIn, to: stay.checkOut });
    for (const dates of waitingFor ? waitingFor.split(",") : []) {
      const [from, to] = dates.split(" ");
      ranges.push({ from, to });
    }
    bookingStore.watch(ranges);
    return () => bookingStore.watch([]);
  }, [open, firstNight, afterVisible, stay, waitingFor]);

  // While a hold is running, the room counts down with it. Another window may have confirmed it or let it go.
  const isHolding = store.getNextHold() !== undefined;
  useEffect(() => (open || isHolding ? bookingStore.start(4000) : undefined), [open, isHolding]);

  // Holds that run out and waiting stays that get their nights change without the guest doing anything, perhaps
  // while nobody has the page open.
  const lastSeen = useRef<Map<string, BookingStatus> | null>(null);
  useEffect(() => {
    const seen = (lastSeen.current ??= store.getSeen());
    const turned = (from: BookingStatus, to: BookingStatus) =>
      mine.filter((booking) => seen.get(booking.id) === from && booking.status === to && booking.checkOut > today);
    const ranOut = turned("held", "expired");
    const cameFree = turned("waiting", "confirmed");
    const news = RECEPTION_CALLS.changed(ranOut, cameFree);
    for (const booking of ranOut) {
      say(booking.id, "bad", "The hold has run out. If you still want the nights, choose them once more.");
      emit("expired", booking, news);
    }
    // There is only one note at a time, and these are the better news.
    for (const booking of cameFree) {
      say(booking.id, "good", `The nights came free and the room is yours: ${stayDates(booking)}.`);
      emit("confirmed", booking, news);
    }
    for (const booking of mine) {
      const before = seen.get(booking.id);
      if (ranOut.includes(booking) || cameFree.includes(booking)) continue;
      if (before && before !== booking.status && note?.tone === "bad" && (note.place === booking.id || moving?.id === booking.id)) {
        // The answer to the last request got lost, but the request itself did not.
        setNote(null);
        announce(newsOf(booking));
      }
    }
    if (mine.some((booking) => seen.get(booking.id) !== booking.status)) {
      for (const booking of mine) seen.set(booking.id, booking.status);
      store.keepSeen(seen);
    }
  });

  // Away from the desk nobody sees the clock of a hold, so the guest is told once when it gets tight.
  const warned = useRef(new Set<string>());
  useEffect(() => {
    if (open) return;
    const timers = mine.map((booking) => {
      if (!booking.holdExpiresAt || store.isMissing(booking.id) || warned.current.has(booking.id)) return;
      const left = Date.parse(booking.holdExpiresAt) - serverNow();
      if (left < 4000 || left > 2 ** 31) return;
      return setTimeout(() => {
        warned.current.add(booking.id);
        emit("expiring", booking, RECEPTION_CALLS.holdEnds(booking));
      }, Math.max(left - 59_500, 2000));
    });
    return () => timers.forEach(clearTimeout);
  });

  // A booking whose answer got lost has turned up at the hotel after all.
  const lateArrivals = store.getLateArrivals();
  const lateArrivalsSeen = useRef(lateArrivals.length);
  useEffect(() => {
    for (const booking of lateArrivals.slice(lateArrivalsSeen.current)) {
      const isOtherStay = stay !== null && (stay.checkIn !== booking.checkIn || stay.checkOut !== booking.checkOut);
      if (moving || (card.kind === "new" && isOtherStay)) {
        say("card", "good", earlierArrivedAfterAll(booking, moving !== undefined));
      } else {
        if (card.kind === "new") {
          setDraft(NO_CHOICE);
          setCard({ kind: "receipt", bookingId: booking.id });
        }
        say(booking.id, "good", arrivedAfterAll(newsOf(booking)));
      }
      emit(booking.status as DeskEvent["type"], booking, RECEPTION_CALLS.arrivedAfterAll(booking));
    }
    lateArrivalsSeen.current = lateArrivals.length;
  });

  // The same for a change of dates. If it has not arrived, the note about the missing answer must not stay for ever.
  useEffect(() => {
    if (!lostMove) return;
    const booking = mine.find(({ id }) => id === lostMove.bookingId);
    const isStillAtIt = moving?.id === lostMove.bookingId;
    if (booking?.status === "confirmed" && isSameStay(lostMove.stay, booking)) {
      const words = arrivedAfterAll(`Your stay has been moved to ${stayDates(booking)}.`);
      setLostMove(null);
      if (isStillAtIt) finishMove(booking, words);
      else say(booking.id, "good", words);
      emit("moved", booking, RECEPTION_CALLS.arrivedAfterAll(booking));
    } else if (lostMove.isLookedUp && !store.getConnectionError()) {
      setLostMove(null);
      if (isStillAtIt && note?.place === "card") {
        say("card", "bad", "The change did not go through, so your stay still has its old dates. Please try once more.");
      }
    }
  });

  function finishMove(moved: Booking, words: string) {
    setMove(NO_CHOICE);
    if (isSameStay(draft.stay, moved)) setDraft(NO_CHOICE); // The change may have begun on a new card.
    setCard({ kind: "receipt", bookingId: moved.id });
    say(moved.id, "good", words);
  }

  /** Runs one request at a time and puts the hotel's answer where the guest is looking. */
  async function run(name: string, place: Note["place"], action: () => Promise<void>) {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(name);
    setNote(null);
    setLostMove(null);
    try {
      await action();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      say(place, "bad", error.message);
      emit("error");
    } finally {
      busyNow.current = false;
      setBusy(null);
    }
  }

  function choose(next: Choice) {
    if (!moving && card.kind !== "new") setCard({ kind: "new" });
    setNote(null);
    setChoice(next);
    if (next.stay) {
      const more = next.cut ? cutNote(next.stay, next.cut) : next.start ? "Choose another night to stay longer." : "";
      announce(`${describeStay(next.stay)}. ${more}`.trim());
    }
    emit("select");
  }

  /** Puts the card of a stay on the desk and opens the calendar where it is. */
  function show(booking: Booking) {
    setCard({ kind: "receipt", bookingId: booking.id });
    setShownMonth(monthOf(booking.checkIn));
    setNote(null);
  }

  return {
    store,
    today,
    mine,
    guestName,
    card,
    cardBooking,
    moving,
    stay,
    start,
    cut,
    takenNights,
    ownNights,
    ownInTheWay,
    month,
    note,
    announcement,
    busy,

    setGuestName(name: string) {
      setGuestName(name);
      if (note?.place === "name") setNote(null);
    },

    newsOf,
    show,

    /** Own waiting stays that become bookings if this one gives its nights back, or moves to `newStay`. */
    nextInLine: (booking: Booking, newStay?: Stay) =>
      bookedByFreeing(booking, mine, today, (night) =>
        newStay && covers(newStay, night) ? false : covers(booking, night) || store.isAvailable(night) !== false,
      ),

    turnPage: (months: number) => setShownMonth(addMonths(month, months)),

    chooseNight(night: string) {
      if (start && start !== night) {
        const isTooLong = Math.abs(daysBetween(start, night)) >= MAX_NIGHTS;
        const cut = isTooLong ? (night > start ? "departure" : "arrival") : undefined;
        choose({ stay: stayBetween(start, night), start: null, cut });
      } else if (start) choose({ stay, start: null });
      else choose({ stay: stayBetween(night, night), start: night });
    },

    changeLength(by: number) {
      if (!stay) return;
      const length = Math.min(Math.max(countNights(stay) + by, 1), MAX_NIGHTS);
      choose({ stay: { checkIn: stay.checkIn, checkOut: addDays(stay.checkIn, length) }, start: null });
    },

    clearChoice: () => choose(NO_CHOICE),

    newCard() {
      setCard({ kind: "new" });
      setNote(null);
    },

    /** Fills in a new card with the guest and the nights of a stay that has been cancelled or has run out. */
    chooseAgain(booking: Booking) {
      setGuestName(booking.guestName);
      setShownMonth(monthOf(booking.checkIn));
      choose({ stay: { checkIn: booking.checkIn, checkOut: booking.checkOut }, start: null });
    },

    submit(kind: BookingKind) {
      const name = guestName.trim();
      if (!stay) return say("nights", "bad", "Please choose at least one night in the hotel front first.");
      if (!name) return say("name", "bad", "Please write your name on the line.");
      if (nameLength(name) > MAX_NAME_LENGTH) {
        return say("name", "bad", `The line has room for ${MAX_NAME_LENGTH} characters. Please shorten the name a little.`);
      }
      void run(kind, "card", async () => {
        const booking = await bookingStore.create(name, stay, kind);
        if (!booking) return; // An earlier one has turned up, see above.
        setDraft(NO_CHOICE);
        setCard({ kind: "receipt", bookingId: booking.id });
        if (kind === "wait" && booking.status === "confirmed") {
          say(booking.id, "good", "The nights came free this very moment, so there was nothing to wait for. You are booked.");
        } else announce(newsOf(booking));
        emit(booking.status as DeskEvent["type"], booking);
      });
    },

    confirm: (booking: Booking) =>
      run(`confirm ${booking.id}`, booking.id, async () => {
        const confirmed = await bookingStore.confirm(booking.id);
        announce(`Booked. ${newsOf(confirmed)}`);
        emit("confirmed", confirmed);
      }),

    cancel: (booking: Booking) =>
      run(`cancel ${booking.id}`, booking.id, async () => {
        const result = await bookingStore.cancel(booking);
        if (result.status !== "cancelled") {
          say(booking.id, "bad", "This stay has changed since you last looked, so nothing was cancelled. Please look again.");
          return;
        }
        announce(`Cancelled. ${newsOf(result)}`);
        emit("cancelled", result);
      }),

    /** Begins with the present dates, so that a night more or less is one click, or with nights chosen before. */
    startMoving(booking: Booking, newStay?: Stay) {
      // A stay that has begun can only be moved to nights from today on.
      const checkIn = booking.checkIn > today ? booking.checkIn : today;
      setMove({ stay: newStay ?? { checkIn, checkOut: booking.checkOut }, start: null });
      setCard({ kind: "move", bookingId: booking.id, isFilledIn: newStay !== undefined });
      if (!newStay) setShownMonth(monthOf(checkIn));
      setNote(null);
      announce(`Moving the stay ${stayDates(booking)}. ${newStay ? `New dates: ${stayDates(newStay)}.` : "Choose the new nights."}`);
    },

    stopMoving() {
      setCard({ kind: "new" });
      setNote(null);
    },

    finishMoving(booking: Booking) {
      if (!stay) return say("nights", "bad", "Please choose the new nights in the hotel front first.");
      void run("move", "card", async () => {
        const wasHeld = booking.status === "held";
        if (wasHeld) await bookingStore.confirm(booking.id); // The hotel only moves what is confirmed.
        try {
          const moved = await bookingStore.move(booking.id, stay);
          finishMove(moved, `${wasHeld ? "You are booked, and your" : "Your"} stay has been moved to ${stayDates(moved)}.`);
          emit("moved", moved);
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          if (!error.refused) {
            const lost = { bookingId: booking.id, stay, isLookedUp: false };
            setLostMove(lost);
            void bookingStore.refresh().then(() => setLostMove((current) => current === lost ? { ...lost, isLookedUp: true } : current));
          }
          const before = wasHeld ? "Your hold is now a booking with its old dates, but they could not be changed. " : "";
          throw new ApiError(before + error.message, error.status, error.refused);
        }
      });
    },

    async find(id: string): Promise<boolean> {
      let found = false;
      if (!id) say("find", "bad", "Please type or paste the booking number first.");
      else {
        await run("find", "find", async () => {
          const booking = await bookingStore.find(id);
          found = true;
          show(booking);
          say(booking.id, "good", `Found, and kept under Your stays from now on. ${newsOf(booking)}`);
        });
      }
      return found;
    },

    forget(id: string) {
      bookingStore.forget(id);
      if (cardBooking?.id === id) setCard({ kind: "new" });
      announce("Removed from your list.");
    },
  };
}

export type FrontDesk = ReturnType<typeof useFrontDesk>;
