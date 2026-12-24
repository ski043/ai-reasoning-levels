"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

interface NightAvailability {
  date: string;
  available: boolean;
}

interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
}

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
}

function getTodayUtcStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtc(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d + days);
  return new Date(ms).toISOString().slice(0, 10);
}

function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function nightsBetween(checkIn: string, checkOut: string): number {
  const [y1, m1, d1] = checkIn.split("-").map(Number);
  const [y2, m2, d2] = checkOut.split("-").map(Number);
  if (!y1 || !y2) return 0;
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
  );
}

export default function BookingDrawer({ open, onClose }: BookingDrawerProps) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [availability, setAvailability] = useState<NightAvailability[]>([]);
  const [calStart, setCalStart] = useState<string>(() => getTodayUtcStr());

  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => getTodayUtcStr());
  const [checkOut, setCheckOut] = useState(() => addDaysUtc(getTodayUtcStr(), 2));

  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveCheckIn, setMoveCheckIn] = useState("");
  const [moveCheckOut, setMoveCheckOut] = useState("");

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const calEnd = useMemo(() => addDaysUtc(calStart, 28), [calStart]);

  const fetchAll = useCallback(async () => {
    try {
      const [roomRes, availRes, bookRes] = await Promise.all([
        fetch("/api/room", { cache: "no-store" }),
        fetch(`/api/availability?from=${calStart}&to=${calEnd}`, {
          cache: "no-store",
        }),
        fetch("/api/bookings", { cache: "no-store" }),
      ]);
      if (roomRes.ok) {
        setRoom(await roomRes.json());
      }
      if (availRes.ok) {
        const data = await availRes.json();
        setAvailability(data.nights || []);
      }
      if (bookRes.ok) {
        const data = await bookRes.json();
        setBookings(data.bookings || []);
      }
    } catch {
      setErrorMsg("Could not reach the hotel booking system.");
    }
  }, [calStart, calEnd]);

  useEffect(() => {
    if (!open) return;
    fetchAll();
  }, [open, fetchAll]);

  // Live 1-second tick for hold countdowns + auto-refresh when a hold expires
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      const anyJustExpired = bookings.some(
        (b) =>
          b.status === "held" &&
          b.holdExpiresAt !== null &&
          Date.parse(b.holdExpiresAt) <= t
      );
      if (anyJustExpired) {
        fetchAll();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, bookings, fetchAll]);

  const selectedNights = useMemo(
    () => nightsBetween(checkIn, checkOut),
    [checkIn, checkOut]
  );

  const estimatedTotal = useMemo(() => {
    if (!room || selectedNights < 1 || selectedNights > 30) return null;
    return selectedNights * room.pricePerNight;
  }, [room, selectedNights]);

  const handleDayClick = (dateStr: string) => {
    setErrorMsg(null);
    if (dateStr < checkIn || (checkIn && checkOut && nightsBetween(checkIn, checkOut) > 1)) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
    } else if (dateStr === checkIn) {
      setCheckOut(addDaysUtc(dateStr, 1));
    } else {
      setCheckOut(addDaysUtc(dateStr, 1));
    }
  };

  const handleCreate = async (mode: "confirm" | "hold" | "waitlist") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        guestName,
        checkIn,
        checkOut,
      };
      if (mode === "hold") payload.hold = true;
      if (mode === "waitlist") payload.waitlist = true;

      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not create booking.");
      } else {
        const statusText =
          data.status === "held"
            ? "Room held! Confirm before the timer runs out."
            : data.status === "waiting"
            ? "Added to the waiting list — you will be confirmed automatically if nights free up."
            : "Reservation confirmed!";
        setSuccessMsg(`${statusText} (${data.checkIn} to ${data.checkOut})`);
        setGuestName("");
        await fetchAll();
      }
    } catch {
      setErrorMsg("Network error while submitting booking.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${id}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not confirm hold.");
      } else {
        setSuccessMsg(`Booking for ${data.guestName} is now confirmed!`);
      }
      await fetchAll();
    } catch {
      setErrorMsg("Network error while confirming hold.");
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSubmit = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: moveCheckIn, checkOut: moveCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not move booking.");
      } else {
        setSuccessMsg(
          `Moved ${data.guestName}'s stay to ${data.checkIn} – ${data.checkOut} (${formatMoney(
            data.totalPrice
          )}).`
        );
        setMovingId(null);
      }
      await fetchAll();
    } catch {
      setErrorMsg("Network error while moving booking.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not cancel booking.");
      } else {
        const refundNote =
          data.refundAmount > 0
            ? ` Refund issued: ${formatMoney(data.refundAmount)}.`
            : "";
        setSuccessMsg(`Booking cancelled.${refundNote}`);
      }
      await fetchAll();
    } catch {
      setErrorMsg("Network error while cancelling booking.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const todayUtc = getTodayUtcStr();

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer-panel"
        onClick={(e) => e.stopPropagation()}
        aria-label="Room Booking & Concierge"
      >
        <header className="drawer-header">
          <div>
            <h2>{room?.name || "The St. Nicholas Observatory"}</h2>
            <p className="drawer-subtitle">
              {room ? `${formatMoney(room.pricePerNight)} per night · UTC dates` : "Loading room details..."}
            </p>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close booking panel"
          >
            ✕
          </button>
        </header>

        <div className="drawer-body">
          {errorMsg && <div className="banner banner-error">{errorMsg}</div>}
          {successMsg && <div className="banner banner-success">{successMsg}</div>}

          {/* Availability Calendar */}
          <section className="drawer-section">
            <div className="section-row">
              <h3>Availability Calendar</h3>
              <div className="cal-nav">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setCalStart((s) => addDaysUtc(s, -14))}
                  disabled={calStart <= todayUtc}
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setCalStart(todayUtc)}
                >
                  Today
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setCalStart((s) => addDaysUtc(s, 14))}
                >
                  Next →
                </button>
              </div>
            </div>
            <p className="helper-text">
              Click any date to select your stay. Green nights are open; red nights are taken (you can still join the waiting list).
            </p>
            <div className="cal-grid">
              {availability.map((night) => {
                const inRange = night.date >= checkIn && night.date < checkOut;
                return (
                  <button
                    key={night.date}
                    type="button"
                    onClick={() => handleDayClick(night.date)}
                    className={`cal-cell ${
                      night.available ? "cal-open" : "cal-booked"
                    } ${inRange ? "cal-selected" : ""}`}
                    title={`${night.date}: ${night.available ? "Available" : "Occupied"}`}
                  >
                    <span className="cal-month">{night.date.slice(5, 7)}/{night.date.slice(8, 10)}</span>
                    <span className="cal-dot" />
                  </button>
                );
              })}
            </div>
          </section>

          {/* New Booking Form */}
          <section className="drawer-section">
            <h3>Reserve Your Stay</h3>
            <div className="form-grid">
              <label className="field field-full">
                <span>Guest name</span>
                <input
                  type="text"
                  placeholder="Ada Lovelace"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  maxLength={100}
                />
              </label>
              <label className="field">
                <span>Check-in (UTC)</span>
                <input
                  type="date"
                  value={checkIn}
                  min={todayUtc}
                  onChange={(e) => setCheckIn(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Check-out (UTC)</span>
                <input
                  type="date"
                  value={checkOut}
                  min={addDaysUtc(checkIn || todayUtc, 1)}
                  onChange={(e) => setCheckOut(e.target.value)}
                />
              </label>
            </div>

            <div className="price-summary">
              {estimatedTotal !== null ? (
                <>
                  <span>
                    {selectedNights} {selectedNights === 1 ? "night" : "nights"} ×{" "}
                    {room ? formatMoney(room.pricePerNight) : ""}
                  </span>
                  <strong>{formatMoney(estimatedTotal)}</strong>
                </>
              ) : (
                <span className="muted">Choose a stay of 1 to 30 nights</span>
              )}
            </div>

            <div className="action-row">
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => handleCreate("confirm")}
              >
                Book Now
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => handleCreate("hold")}
              >
                Hold Room
              </button>
              <button
                type="button"
                className="btn-outline"
                disabled={busy}
                onClick={() => handleCreate("waitlist")}
              >
                Join Waiting List
              </button>
            </div>
            <p className="helper-text">
              Cancellation refunds: 7+ days before check-in = 100%, 2–6 days = 50%, 0–1 days = 0%.
            </p>
          </section>

          {/* Bookings & Waitlist Ledger */}
          <section className="drawer-section">
            <div className="section-row">
              <h3>Guest Ledger ({bookings.length})</h3>
              <button type="button" className="btn-ghost" onClick={fetchAll}>
                Refresh
              </button>
            </div>

            {bookings.length === 0 ? (
              <p className="muted">No reservations yet. Be the first guest this Christmas!</p>
            ) : (
              <div className="booking-list">
                {bookings.map((b) => {
                  const secsLeft =
                    b.status === "held" && b.holdExpiresAt
                      ? Math.max(
                          0,
                          Math.ceil((Date.parse(b.holdExpiresAt) - nowMs) / 1000)
                        )
                      : null;

                  const isMoving = movingId === b.id;

                  return (
                    <div key={b.id} className="booking-card">
                      <div className="booking-top">
                        <div>
                          <strong>{b.guestName}</strong>
                          <div className="booking-dates">
                            {b.checkIn} → {b.checkOut} · {formatMoney(b.totalPrice)}
                          </div>
                        </div>
                        <span className={`status-pill status-${b.status}`}>
                          {b.status}
                        </span>
                      </div>

                      {secsLeft !== null && (
                        <div className="hold-note">
                          Hold expires in {Math.floor(secsLeft / 60)}:
                          {String(secsLeft % 60).padStart(2, "0")}
                        </div>
                      )}

                      {b.status === "cancelled" && b.refundAmount > 0 && (
                        <div className="refund-note">
                          Refunded {formatMoney(b.refundAmount)}
                        </div>
                      )}

                      {isMoving && (
                        <div className="move-box">
                          <div className="form-grid">
                            <label className="field">
                              <span>New check-in</span>
                              <input
                                type="date"
                                value={moveCheckIn}
                                min={todayUtc}
                                onChange={(e) => setMoveCheckIn(e.target.value)}
                              />
                            </label>
                            <label className="field">
                              <span>New check-out</span>
                              <input
                                type="date"
                                value={moveCheckOut}
                                min={addDaysUtc(moveCheckIn || todayUtc, 1)}
                                onChange={(e) => setMoveCheckOut(e.target.value)}
                              />
                            </label>
                          </div>
                          <div className="card-actions">
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => handleMoveSubmit(b.id)}
                            >
                              Save New Dates
                            </button>
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() => setMovingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="card-actions">
                        {b.status === "held" && (
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => handleConfirmHold(b.id)}
                          >
                            Confirm Hold
                          </button>
                        )}
                        {b.status === "confirmed" && !isMoving && (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setMovingId(b.id);
                              setMoveCheckIn(b.checkIn);
                              setMoveCheckOut(b.checkOut);
                            }}
                          >
                            Change Dates
                          </button>
                        )}
                        {(b.status === "confirmed" ||
                          b.status === "held" ||
                          b.status === "waiting") && (
                          <button
                            type="button"
                            className="btn-danger btn-sm"
                            disabled={busy}
                            onClick={() => handleCancel(b.id)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
