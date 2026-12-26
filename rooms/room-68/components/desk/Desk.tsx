"use client";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Booking } from "@/lib/booking/types";
import { NewStay } from "./NewStay";
import { StayCard } from "./StayCard";
import { desk, mine, today as hotelToday } from "./client";
import { money } from "./format";
import type { Availability } from "./useAvailability";

export type DeskEvent = "opened" | "held" | "confirmed" | "waiting" | "moved" | "cancelled";

interface Props {
  open: boolean;
  onClose: () => void;
  availability: Availability;
  price: number | null;
  onEvent: (event: DeskEvent) => void;
}

/** The front desk, on a sheet of hotel paper. Built on the same public API as everything else. */
export function Desk({ open, onClose, availability, price, onEvent }: Props) {
  const [tab, setTab] = useState<"new" | "mine">("new");
  const [stays, setStays] = useState<Booking[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [reference, setReference] = useState("");
  const [lost, setLost] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const today = hotelToday();

  const keep = useCallback((booking: Booking, first = false) => {
    setStays((list) => {
      const known = list.some((b) => b.id === booking.id);
      const next = known ? list.map((b) => (b.id === booking.id ? booking : b)) : first ? [booking, ...list] : [...list, booking];
      return next;
    });
    const ids = mine.read();
    if (!ids.includes(booking.id)) mine.write([booking.id, ...ids]);
  }, []);

  // Look after the stays this visitor made earlier, and notice what the hotel did meanwhile.
  const refresh = useCallback(async () => {
    const found = await Promise.all(mine.read().map((id) => desk.find(id).catch((e: { status?: number }) => (e.status === 404 ? id : null))));
    const gone = found.filter((x): x is string => typeof x === "string");
    if (gone.length) mine.write(mine.read().filter((id) => !gone.includes(id)));
    const known = found.filter((x): x is Booking => typeof x === "object" && x !== null);
    setStays((list) => [
      ...known, ...list.filter((b) => !known.some((k) => k.id === b.id) && !gone.includes(b.id)),
    ]);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    void refresh();
    panel.current?.focus({ preventScroll: true });
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 9000);
    return () => clearInterval(timer);
  }, [open, refresh]);

  const booked = (booking: Booking) => {
    keep(booking, true);
    setFresh(booking.id);
    setTab("mine");
    onEvent(booking.status === "held" ? "held" : booking.status === "waiting" ? "waiting" : "confirmed");
  };

  const find = async (event: FormEvent) => {
    event.preventDefault();
    const id = reference.trim();
    if (!id) return;
    setLost(null);
    try {
      const booking = await desk.find(id);
      keep(booking, true);
      setFresh(booking.id);
      setReference("");
    } catch (e) {
      setLost((e as Error).message);
    }
  };

  const active = stays.filter((b) => b.status === "held" || b.status === "confirmed" || b.status === "waiting").length;

  return (
    <aside
      ref={panel} className={`desk${open ? " open" : ""}`} aria-label="Front desk" aria-hidden={!open} inert={!open} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
    >
      <div className="sheet">
        <header className="desk-head">
          <div>
            <h2>Room 68</h2>
            <p>{price === null ? "The front desk" : `${money(price)} for one night, set by the hotel`}</p>
          </div>
          <button type="button" className="close" onClick={onClose} aria-label="Close the front desk">
            <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4.5 4.5l11 11m0-11l-11 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </header>
        <div className="tabs" role="tablist" aria-label="Front desk">
          <button type="button" role="tab" id="tab-new" aria-selected={tab === "new"} aria-controls="desk-new" onClick={() => setTab("new")}>New stay</button>
          <button type="button" role="tab" id="tab-mine" aria-selected={tab === "mine"} aria-controls="desk-mine" onClick={() => setTab("mine")}>My stays{active > 0 && <span className="count">{active}</span>}</button>
        </div>
        <div className="desk-body">
          <div id="desk-new" role="tabpanel" aria-labelledby="tab-new" hidden={tab !== "new"}>
            <NewStay availability={availability} today={today} price={price} name={name} onName={setName} onBooked={booked} />
          </div>
          <div id="desk-mine" role="tabpanel" aria-labelledby="tab-mine" hidden={tab !== "mine"}>
            {stays.length === 0 && <p className="lead">No stays yet. Book one, or look one up with its reference.</p>}
            {stays.map((booking) => (
              <StayCard
                key={booking.id} booking={booking} fresh={fresh === booking.id} availability={availability} today={today} price={price}
                onChange={(b, what) => { keep(b); if (what !== "seen") { setFresh(b.id); onEvent(what); void refresh(); } }}
                onForget={(id) => { mine.write(mine.read().filter((x) => x !== id)); setStays((list) => list.filter((b) => b.id !== id)); }}
              />
            ))}
            <form className="find" onSubmit={(e) => void find(e)}>
              <label className="field">
                <span>Find a stay by its reference</span>
                <input value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" spellCheck={false} />
              </label>
              <button type="submit" className="button">Find it</button>
              {lost && <p className="error" role="alert">{lost}</p>}
            </form>
          </div>
        </div>
      </div>
    </aside>
  );
}
