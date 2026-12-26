"use client";
import { type FormEvent, useState } from "react";
import { daysBetween, eachDay } from "@/lib/booking/dates";
import type { Booking } from "@/lib/booking/types";
import { Calendar, type Range } from "./Calendar";
import { DeskError, desk } from "./client";
import { money, nightsText, stayDates } from "./format";
import type { Availability } from "./useAvailability";

interface Props {
  availability: Availability;
  today: string;
  price: number | null;
  name: string;
  onName: (name: string) => void;
  onBooked: (booking: Booking) => void;
}

type Way = "book" | "hold" | "waitlist";

/** Choosing dates, and booking, holding or waiting for them. */
export function NewStay({ availability, today, price, name, onName, onBooked }: Props) {
  const [range, setRange] = useState<Range>({ checkIn: null, checkOut: null });
  const [busy, setBusy] = useState<Way | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { checkIn, checkOut } = range;
  const nights = checkIn && checkOut ? eachDay(checkIn, checkOut) : [];
  const taken = nights.filter((n) => availability.isFree(n) === false);
  const waiting = taken.length > 0;

  const send = async (way: Way) => {
    if (!checkIn || !checkOut) return;
    if (!name.trim()) {
      setError("Please write your name first.");
      document.getElementById("guest-name")?.focus();
      return;
    }
    setBusy(way);
    setError(null);
    try {
      const booking = await desk.book({ guestName: name.trim(), checkIn, checkOut, ...(way === "hold" && { hold: true }), ...(way === "waitlist" && { waitlist: true }) });
      setRange({ checkIn: null, checkOut: null });
      onBooked(booking);
    } catch (e) {
      setError(e instanceof DeskError && e.status === 409 ? "Another guest was faster, and at least one of these nights is gone. You can join the waiting list for them." : (e as Error).message);
    }
    setBusy(null);
    void availability.refresh();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(waiting ? "waitlist" : "book");
  };

  return (
    <form onSubmit={submit} className="new-stay">
      <p className="lead">{!checkIn ? "Choose the day you arrive." : !checkOut ? "Now choose the day you leave." : stayDates(checkIn, checkOut)}</p>
      <Calendar range={range} onChange={(r) => { setRange(r); setError(null); }} availability={availability} today={today} />

      {checkIn && checkOut && (
        <div className="summary">
          <dl>
            <div><dt>{nightsText(nights.length)}{price !== null && ` at ${money(price)}`}</dt><dd>{price === null ? "" : money(daysBetween(checkIn, checkOut) * price)}</dd></div>
          </dl>
          {waiting && (
            <p className="note">
              {taken.length === nights.length ? "These nights are taken." : `${taken.length === 1 ? "One of these nights is" : `${taken.length} of these nights are`} taken.`} Join the waiting list, and the stay becomes yours as soon as every night is free.
            </p>
          )}
          <label className="field">
            <span>Your name</span>
            <input id="guest-name" value={name} onChange={(e) => onName(e.target.value)} maxLength={100} autoComplete="name" placeholder="As it should stand in the guest book" />
          </label>
          <div className="actions">
            {waiting ? (
              <button type="submit" className="button main" disabled={busy !== null}>{busy ? "Writing you down" : "Join the waiting list"}</button>
            ) : (
              <>
                <button type="submit" className="button main" disabled={busy !== null}>{busy === "book" ? "Booking" : "Book this stay"}</button>
                <button type="button" className="button" disabled={busy !== null} onClick={() => void send("hold")}>{busy === "hold" ? "Holding" : "Hold it for me"}</button>
              </>
            )}
          </div>
          {!waiting && <p className="small">A hold keeps the nights for a short while. Nothing is booked until you confirm.</p>}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
