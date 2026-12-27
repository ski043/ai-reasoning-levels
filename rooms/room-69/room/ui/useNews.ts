import { useEffect } from "react";
import type { Front } from "../front";
import type { Noise } from "../sound/noises";
import type { Booking } from "./api";
import { stays } from "./stays";
import { dayAndMonth } from "./words";

const OPEN = new Set<Booking["status"]>(["held", "waiting"]);

/** Keeps an eye on holds and on places in the waiting list while the register is closed, and tells the guest what happened. */
export function useNews(front: Front, play: (name: Noise) => void) {
  useEffect(() => {
    let before = new Map(stays.state.stays.map((stay) => [stay.id, stay.status]));
    const off = stays.watch(() => {
      const { stays: now } = stays.state;
      for (const stay of now) {
        if (front.state.desk || before.get(stay.id) === stay.status) continue;
        const when = `${dayAndMonth(stay.checkIn)} to ${dayAndMonth(stay.checkOut)}`;
        const offer = { label: "Open the register", act: () => front.openDesk("stays") };
        if (before.get(stay.id) === "waiting" && stay.status === "confirmed") {
          play("telephone");
          front.say(`Reception called. Your nights have come free: ${when} is confirmed.`, offer);
        } else if (before.get(stay.id) === "held" && stay.status === "expired") {
          front.say(`Your hold on ${when} has run out.`, offer);
        }
      }
      before = new Map(now.map((stay) => [stay.id, stay.status]));
    });
    void stays.refresh();
    const timer = setInterval(() => {
      if (!front.state.desk && !document.hidden && stays.state.stays.some(({ status }) => OPEN.has(status))) void stays.refresh();
    }, 10_000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [front, play]);
}
