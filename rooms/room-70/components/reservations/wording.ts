// How dates, money and rules are put into words. All dates are YYYY-MM-DD strings in UTC.

import {
  addDays,
  countNights,
  covers,
  daysBetween,
  MAX_NIGHTS,
  refundIfCancelled,
  refundShare,
  serverNow,
  startOfDay,
  weekdayOf,
  type Booking,
  type BookingStatus,
  type Stay,
} from "../../lib/client/bookings.ts"; // Written like this, Node can load it for the tests.

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const STATUS_WORDS: Record<BookingStatus, string> = {
  confirmed: "Booked",
  held: "Held",
  waiting: "Waiting",
  cancelled: "Cancelled",
  expired: "Expired",
};

export const SHORT_WEEKDAYS = WEEKDAYS.map((name) => name.slice(0, 3));

const monthName = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1];
const dayOfMonth = (date: string) => Number(date.slice(8, 10));
const year = (date: string) => date.slice(0, 4);

/** "January 2027", from "2027-01" or any date in it. */
export const monthTitle = (month: string) => `${monthName(month)} ${year(month)}`;

/** "1 January" */
export const dayAndMonth = (date: string) => `${dayOfMonth(date)} ${monthName(date)}`;

/** "Friday 1 January" */
export const weekdayAndDay = (date: string) => `${WEEKDAYS[weekdayOf(date)]} ${dayAndMonth(date)}`;

/** "Fri 1 Jan 2027" */
export const shortDay = (date: string) =>
  `${SHORT_WEEKDAYS[weekdayOf(date)]} ${dayOfMonth(date)} ${monthName(date).slice(0, 3)} ${year(date)}`;

/** "Friday 1 January 2027" */
export const fullDate = (date: string) => `${weekdayAndDay(date)} ${year(date)}`;

/**
 * "Fri 1 to Mon 4 January 2027". Month and year are only repeated where they differ. `isTight` shortens the months of
 * a stay that needs two of them.
 */
export function stayDates({ checkIn, checkOut }: Stay, isTight = false): string {
  if (isTight && monthName(checkIn) !== monthName(checkOut)) {
    const start = shortDay(checkIn);
    return `${year(checkIn) === year(checkOut) ? start.slice(0, -5) : start} to ${shortDay(checkOut)}`;
  }
  const short = (date: string) => `${SHORT_WEEKDAYS[weekdayOf(date)]} ${dayOfMonth(date)}`;
  const sameYear = year(checkIn) === year(checkOut);
  const sameMonth = sameYear && monthName(checkIn) === monthName(checkOut);
  const start = short(checkIn) + (sameMonth ? "" : ` ${monthName(checkIn)}`) + (sameYear ? "" : ` ${year(checkIn)}`);
  return `${start} to ${short(checkOut)} ${monthTitle(checkOut)}`;
}

export const nightCount = (count: number) => (count === 1 ? "1 night" : `${count} nights`);

/** US cents as "$1,260" or "$630.50". */
export function money(cents: number): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

const pad = (value: number) => String(value).padStart(2, "0");

/** "09:41", or "1:09:41" for very patient hotels. */
export function clock(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutesAndSeconds = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return seconds < 3600 ? minutesAndSeconds : `${Math.floor(seconds / 3600)}:${minutesAndSeconds}`;
}

const UNITS = [[86_400, "day"], [3600, "hour"], [60, "minute"]] as const;

/** How long a hold lasts: "10 minutes", "20 seconds", "about 12 minutes". */
export function holdLength(seconds: number): string {
  if (seconds < 1) return "no time at all"; // The hotel may be set up like that.
  const [size, unit] = UNITS.find(([length]) => seconds === length || seconds >= 2 * length) ?? [1, "second"];
  const count = Math.floor(seconds / size);
  return `${seconds % size ? "about " : ""}${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** "2 January", "2 and 3 January", "2 January and 5 February", "4 of these nights" */
export function listNights(nights: string[]): string {
  if (nights.length > 3) return `${nights.length} of these nights`;
  const words = nights.map((night, i) =>
    nights[i + 1] && monthName(nights[i + 1]) === monthName(night) ? String(dayOfMonth(night)) : dayAndMonth(night),
  );
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** The guest's own date at a certain moment. */
const localDate = (moment: Date) => `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;

/** When a day ends at the hotel, on the guest's own clock: "19:00 on 28 December". */
function endOfHotelDay(date: string): string {
  const end = new Date(startOfDay(addDays(date, 1)));
  const time = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
  const words = time === "00:00" ? `the end of ${dayAndMonth(date)}` : `${time} on ${dayAndMonth(localDate(end))}`;
  return words.replace(/ (?=\w+$)/, "\u00a0"); // The day stays with its month.
}

/** For guests far away, whose own calendar shows another day than the hotel's. Otherwise empty. */
export function otherDayAtHotel(today: string): string {
  const guestsDay = localDate(new Date(serverNow()));
  if (guestsDay === today) return "";
  return `At the hotel it is ${guestsDay < today ? "already" : "still"} ${dayAndMonth(today)}.`;
}

/** What the guest is told about cancelling before booking, for exactly these dates. */
export function cancellationTerms({ checkIn }: Stay, today: string): string {
  const daysLeft = daysBetween(today, checkIn);
  if (daysLeft >= 7) {
    return `Cancel before ${endOfHotelDay(addDays(checkIn, -7))}, your time, and all of it comes back; before ${endOfHotelDay(addDays(checkIn, -2))}, half.`;
  }
  if (daysLeft >= 2) return `Cancel before ${endOfHotelDay(addDays(checkIn, -2))}, your time, and half of it comes back; after that, nothing.`;
  return "Arrival is so close that nothing comes back if you cancel.";
}

/** The same for a stay on the waiting list, which costs nothing until it becomes a booking by itself. */
export function waitingTerms(stay: Stay, today: string): string {
  return refundShare(stay, today) === 0
    ? "Arrival is so close that nothing comes back if you cancel once it is yours."
    : `Once it is yours, ${cancellationTerms(stay, today).replace("Cancel", "cancel")}`;
}

/** What a change of dates does to the refund. `isWorse`: cancelled today, the new dates bring back less than the old. */
export function movedTerms(booking: Booking, stay: Stay, today: string): { isWorse: boolean; text: string } {
  const terms = cancellationTerms(stay, today);
  if (booking.status !== "confirmed") return { isWorse: false, text: terms };
  const before = refundShare(booking, today);
  const after = refundShare(stay, today);
  if (after < before) {
    const newTerms = after > 0
      ? `it is half at most, and nothing after ${endOfHotelDay(addDays(stay.checkIn, -2))}, your time.`
      : "nothing comes back.";
    return {
      isWorse: true,
      text: `Mind the refund: today you could still cancel and get ${before === 1 ? "everything" : "half"} back. With the new dates ${newTerms}`,
    };
  }
  const isSooner = after > 0 && stay.checkIn < booking.checkIn;
  return { isWorse: false, text: `${isSooner ? "With the new dates the time to cancel ends sooner. " : ""}${terms}` };
}

/** Said when the guest has chosen more nights than one stay can have. `end` is the end that had to give way. */
export const cutNote = (stay: Stay, end: "arrival" | "departure") =>
  `Our longest stay is ${nightCount(MAX_NIGHTS)}, so this one ${
    end === "departure" ? `ends on ${dayAndMonth(stay.checkOut)}` : `begins on ${dayAndMonth(stay.checkIn)}`
  }.`;

/** Own waiting stays that become bookings because of what the guest is about to do. Empty if there are none. */
export function nextInLine(waiting: Booking[]): string {
  if (waiting.length === 0) return "";
  const stays = waiting.map((booking) => `${stayDates(booking)}, for ${money(booking.totalPrice)}`);
  return `Your waiting ${stays.length === 1 ? "stay" : "stays"} ${stays.join(", and ")}, would then be booked at once, unless somebody has waited longer.`;
}

/** What exactly happens if this booking is cancelled today. */
export function cancelQuestion(booking: Booking, today: string): string {
  if (booking.status === "waiting") return "You lose your place in the queue. Nothing was paid, so nothing is owed.";
  if (booking.status === "held") return "The nights are given back at once. A hold costs nothing, so nothing is owed.";

  const daysLeft = daysBetween(today, booking.checkIn);
  const refund = refundIfCancelled(booking, today);
  const arrival =
    daysLeft > 1 ? `Arrival is in ${daysLeft} days`
    : daysLeft === 1 ? "Arrival is tomorrow"
    : daysLeft === 0 ? "Arrival is today"
    : "This stay has already begun";
  const when = `${otherDayAtHotel(today)} ${arrival}`.trim();
  if (refund === booking.totalPrice) return `${when}, so everything comes back: ${money(refund)}.`;
  if (refund > 0) return `${when}, so half comes back: ${money(refund)} of ${money(booking.totalPrice)}.`;
  return `${when}, which is too late for a refund. Nothing of the ${money(booking.totalPrice)} comes back.`;
}

/** Said when a booking has just been made, changed or found. `was`: what it was before it was cancelled, if known. */
export function bookingNews(booking: Booking, today: string, was?: BookingStatus): string {
  switch (booking.status) {
    case "confirmed":
      if (booking.checkOut <= today) return "This stay is over. We hope you slept well.";
      return covers(booking, today)
        ? "The room is yours. Come up, the lamps are on."
        : `The room is yours. We expect you on ${weekdayAndDay(booking.checkIn)}.`;
    case "held":
      return "Nobody else can take these nights until the time runs out. Confirm to keep them.";
    case "waiting":
      return booking.checkIn < today
        ? "Arrival day has passed, so this can no longer become a booking."
        : "This is not a booking yet. It becomes one by itself as soon as every night is free.";
    case "cancelled":
      if (booking.refundAmount > 0) return `${money(booking.refundAmount)} comes back to you.`;
      if (was === "held") return "The hold is gone. Nothing was charged.";
      if (was === "waiting") return "You are off the waiting list. Nothing was charged.";
      return was === "confirmed" ? "It was too late for a refund, so nothing comes back." : "Nothing comes back for this one.";
    case "expired":
      return "The time ran out before it was confirmed, so the nights were given back.";
  }
}

/** Said when a request turns out to have arrived although it seemed to have failed. */
export const arrivedAfterAll = (news: string) =>
  `Your request did reach us after all; only our answer got lost on the way. ${news}`;

/** The same, while the guest is already busy with other nights: those of a new booking, or of a stay on the move. */
export const earlierArrivedAfterAll = (booking: Booking, isMoving: boolean) =>
  `Your request for ${stayDates(booking)} did reach us; see Your stays.${isMoving ? "" : " This card is not booked yet."}`;

const allDates = (stays: Stay[]) =>
  [...stays].sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1)).map((stay) => stayDates(stay)).join(", and ");

/** Said in the room while the desk is closed. */
export const RECEPTION_CALLS = {
  holdEnds: (stay: Stay) => `Reception: less than a minute is left to confirm your hold, ${stayDates(stay)}.`,
  /** What has changed at the same moment is said in one go, because every call takes the place of the one before. */
  changed(ranOut: Stay[], cameFree: Stay[]) {
    const over = ranOut.length > 0 && `your ${ranOut.length === 1 ? "hold has" : "holds have"} run out, ${allDates(ranOut)}.`;
    const booked = cameFree.length > 0 && `the nights came free. You are booked, ${allDates(cameFree)}.`;
    return `Reception: ${[over, booked].filter(Boolean).join(" Then ")}`;
  },
  arrivedAfterAll: (stay: Stay) => `Reception: your request for ${stayDates(stay)} did reach us after all.`,
};

export const MISSING_NEWS = "The hotel cannot find this booking at the moment. We keep looking; please keep the number.";

export const describeStay = (stay: Stay) => `${stayDates(stay)}, ${nightCount(countNights(stay))}`;
