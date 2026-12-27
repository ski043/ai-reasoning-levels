/** What stands in the last line of the guest register on the desk: the latest stay of this guest. */
import type { Entry } from "../engine/prints";
import type { Booking } from "./api";
import { dayAndMonth, daysBetween, nights } from "./words";

const OPEN = new Set<Booking["status"]>(["held", "confirmed", "waiting"]);

export function signature(stays: Booking[]): Entry | null {
  const stay = stays.find(({ status }) => OPEN.has(status)) ?? stays[0];
  if (!stay) return null;
  const remark = {
    held: "is still deciding",
    confirmed: `${nights(daysBetween(stay.checkIn, stay.checkOut))}, from ${dayAndMonth(stay.checkIn)}`,
    waiting: "waits for the room",
    cancelled: "had a change of heart",
    expired: "took too long to decide",
  }[stay.status];
  return { name: stay.guestName, remark, struck: !OPEN.has(stay.status) };
}
