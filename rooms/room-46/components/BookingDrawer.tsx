"use client";

import React, { useCallback, useEffect, useState } from "react";

interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

interface AvailabilityNight {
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

export interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function diffDays(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export default function BookingDrawer({ open, onClose }: BookingDrawerProps) {
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [calStart, setCalStart] = useState<string>(() => getTodayUtc());
  const [nights, setNights] = useState<AvailabilityNight[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [guestName, setGuestName] = useState<string>("");
  const [checkIn, setCheckIn] = useState<string>(() => getTodayUtc());
  const [checkOut, setCheckOut] = useState<string>(() => addDays(getTodayUtc(), 2));
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Inline move state
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveCheckIn, setMoveCheckIn] = useState<string>("");
  const [moveCheckOut, setMoveCheckOut] = useState<string>("");

  const refreshAll = useCallback(async () => {
    try {
      const calEnd = addDays(calStart, 28);
      const [roomRes, availRes, bookingsRes] = await Promise.all([
        fetch("/api/room", { cache: "no-store" }),
        fetch(`/api/availability?from=${calStart}&to=${calEnd}`, { cache: "no-store" }),
        fetch("/api/bookings", { cache: "no-store" }),
      ]);
      if (roomRes.ok) {
        setRoom((await roomRes.json()) as RoomInfo);
      }
      if (availRes.ok) {
        const data = (await availRes.json()) as { nights: AvailabilityNight[] };
        setNights(data.nights);
      }
      if (bookingsRes.ok) {
        const data = (await bookingsRes.json()) as { bookings: Booking[] };
        setBookings(data.bookings);
      }
    } catch {
      setError("Could not reach the booking service.");
    }
  }, [calStart]);

  useEffect(() => {
    if (!open) return;
    refreshAll();
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [open, refreshAll]);

  if (!open) return null;

  const stayNights =
    checkIn && checkOut ? Math.max(0, diffDays(checkIn, checkOut)) : 0;
  const estTotal = room ? stayNights * room.pricePerNight : 0;

  const submitBooking = async (mode: "confirm" | "hold" | "waitlist") => {
    setError(null);
    setNotice(null);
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
      const data = (await res.json()) as Booking & { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not create booking.");
      } else {
        setNotice(
          data.status === "held"
            ? `Room held for ${data.guestName} (${data.id}). Confirm before it expires!`
            : data.status === "waiting"
              ? `${data.guestName} added to the waiting list (${data.id}).`
              : `Booking confirmed for ${data.guestName} (${data.id})!`
        );
        setGuestName("");
        await refreshAll();
      }
    } catch {
      setError("Network error while creating booking.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${id}/confirm`, { method: "POST" });
      const data = (await res.json()) as Booking & { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not confirm hold.");
      } else {
        setNotice(`Hold ${id} is now confirmed!`);
        await refreshAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${id}`, { method: "DELETE" });
      const data = (await res.json()) as Booking & { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not cancel booking.");
      } else {
        setNotice(
          data.refundAmount > 0
            ? `Booking ${id} cancelled. Refund: ${formatCents(data.refundAmount)}.`
            : `Booking ${id} cancelled.`
        );
        await refreshAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSubmit = async (id: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: moveCheckIn, checkOut: moveCheckOut }),
      });
      const data = (await res.json()) as Booking & { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not move booking.");
      } else {
        setNotice(
          `Booking ${id} moved to ${data.checkIn} → ${data.checkOut} (${formatCents(data.totalPrice)}).`
        );
        setMovingId(null);
        await refreshAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDayClick = (date: string) => {
    if (!checkIn || (checkIn && checkOut && diffDays(checkIn, checkOut) >= 1 && date <= checkIn)) {
      setCheckIn(date);
      setCheckOut(addDays(date, 1));
    } else if (date > checkIn) {
      setCheckOut(date);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="booking-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="Suite Booking and Availability"
      >
        <div className="drawer-header">
          <div>
            <h2>{room ? room.name : "Suite 46 Concierge"}</h2>
            <p className="drawer-subtitle">
              {room
                ? `${formatCents(room.pricePerNight)} per night · UTC dates`
                : "Loading suite details..."}
            </p>
          </div>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close booking panel"
          >
            ✕
          </button>
        </div>

        <div className="drawer-body">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="alert alert-success" role="status">
              {notice}
            </div>
          )}

          {/* Availability Calendar */}
          <section className="drawer-section">
            <div className="section-row">
              <h3>Availability</h3>
              <div className="cal-nav">
                <button
                  type="button"
                  onClick={() => setCalStart(addDays(calStart, -14))}
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  onClick={() => setCalStart(getTodayUtc())}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setCalStart(addDays(calStart, 14))}
                >
                  Next →
                </button>
              </div>
            </div>
            <div className="cal-grid">
              {nights.map((n) => {
                const inRange = n.date >= checkIn && n.date < checkOut;
                return (
                  <button
                    key={n.date}
                    type="button"
                    className={`cal-day ${n.available ? "avail" : "taken"} ${inRange ? "selected" : ""}`}
                    onClick={() => handleDayClick(n.date)}
                    title={`${n.date}: ${n.available ? "Available" : "Booked / Held"}`}
                  >
                    <span className="cal-date">{n.date.slice(5)}</span>
                    <span className="cal-dot" />
                  </button>
                );
              })}
            </div>
            <div className="cal-legend">
              <span><i className="dot avail" /> Available</span>
              <span><i className="dot taken" /> Booked / Held</span>
              <span><i className="dot selected" /> Selected</span>
            </div>
          </section>

          {/* Create Booking / Hold / Waitlist */}
          <section className="drawer-section">
            <h3>Reserve Suite 46</h3>
            <div className="form-grid">
              <label className="form-field full">
                <span>Guest name</span>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Ada Lovelace"
                  maxLength={100}
                />
              </label>
              <label className="form-field">
                <span>Check-in</span>
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span>Check-out</span>
                <input
                  type="date"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                />
              </label>
            </div>
            <div className="price-summary">
              <span>
                {stayNights > 0
                  ? `${stayNights} night${stayNights === 1 ? "" : "s"}`
                  : "Select valid dates"}
              </span>
              <strong>{stayNights > 0 ? formatCents(estTotal) : "—"}</strong>
            </div>
            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => submitBooking("confirm")}
              >
                Book Now
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => submitBooking("hold")}
              >
                Hold Room
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => submitBooking("waitlist")}
              >
                Join Waitlist
              </button>
            </div>
          </section>

          {/* Existing Bookings */}
          <section className="drawer-section">
            <div className="section-row">
              <h3>Bookings ({bookings.length})</h3>
              <button
                type="button"
                className="btn-link"
                onClick={() => refreshAll()}
              >
                Refresh
              </button>
            </div>

            {bookings.length === 0 ? (
              <p className="empty-state">No reservations yet. Be the first guest this Christmas!</p>
            ) : (
              <div className="booking-list">
                {bookings.map((b) => {
                  const secsLeft =
                    b.status === "held" && b.holdExpiresAt
                      ? Math.max(
                          0,
                          Math.floor((Date.parse(b.holdExpiresAt) - nowMs) / 1000)
                        )
                      : null;

                  return (
                    <div key={b.id} className="booking-card">
                      <div className="booking-top">
                        <strong>{b.guestName}</strong>
                        <span className={`status-badge status-${b.status}`}>
                          {b.status}
                          {secsLeft !== null ? ` (${secsLeft}s)` : ""}
                        </span>
                      </div>
                      <div className="booking-meta">
                        <span>{b.checkIn} → {b.checkOut}</span>
                        <span>{formatCents(b.totalPrice)}</span>
                      </div>
                      {b.status === "cancelled" && b.refundAmount > 0 && (
                        <div className="booking-refund">
                          Refunded: {formatCents(b.refundAmount)}
                        </div>
                      )}

                      {movingId === b.id ? (
                        <div className="move-box">
                          <div className="form-grid">
                            <input
                              type="date"
                              value={moveCheckIn}
                              onChange={(e) => setMoveCheckIn(e.target.value)}
                            />
                            <input
                              type="date"
                              value={moveCheckOut}
                              onChange={(e) => setMoveCheckOut(e.target.value)}
                            />
                          </div>
                          <div className="card-actions">
                            <button
                              type="button"
                              className="btn-sm btn-primary"
                              disabled={busy}
                              onClick={() => handleMoveSubmit(b.id)}
                            >
                              Save Dates
                            </button>
                            <button
                              type="button"
                              className="btn-sm btn-outline"
                              onClick={() => setMovingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="card-actions">
                          {b.status === "held" && (
                            <button
                              type="button"
                              className="btn-sm btn-primary"
                              disabled={busy}
                              onClick={() => handleConfirmHold(b.id)}
                            >
                              Confirm Hold
                            </button>
                          )}
                          {b.status === "confirmed" && (
                            <button
                              type="button"
                              className="btn-sm btn-secondary"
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
                              className="btn-sm btn-danger"
                              disabled={busy}
                              onClick={() => handleCancel(b.id)}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      )}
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
