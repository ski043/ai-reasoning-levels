"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Booking } from "@/lib/db";
import type { RoomDetails } from "@/lib/room-config";

interface NightAvailability {
  date: string;
  available: boolean;
}

interface BookingPanelProps {
  open: boolean;
  onClose: () => void;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function todayUTCString(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUTC(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDays(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function formatCountdown(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const remSec = Math.max(0, Math.ceil((Date.parse(iso) - nowMs) / 1000));
  const m = Math.floor(remSec / 60);
  const s = remSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function BookingPanel({ open, onClose }: BookingPanelProps) {
  const [room, setRoom] = useState<RoomDetails | null>(null);
  const [nights, setNights] = useState<NightAvailability[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [calOffsetDays, setCalOffsetDays] = useState(0);

  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => addDaysUTC(todayUTCString(), 1));
  const [checkOut, setCheckOut] = useState(() => addDaysUTC(todayUTCString(), 3));

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const calStart = useMemo(() => addDaysUTC(todayUTCString(), calOffsetDays), [calOffsetDays]);
  const calEnd = useMemo(() => addDaysUTC(calStart, 35), [calStart]);

  const refreshAll = useCallback(async () => {
    try {
      const [roomRes, availRes, bookRes] = await Promise.all([
        fetch("/api/room", { cache: "no-store" }),
        fetch(`/api/availability?from=${calStart}&to=${calEnd}`, { cache: "no-store" }),
        fetch("/api/bookings", { cache: "no-store" }),
      ]);
      if (roomRes.ok) {
        setRoom(await roomRes.json());
      }
      if (availRes.ok) {
        const data = await availRes.json();
        setNights(data.nights ?? []);
      }
      if (bookRes.ok) {
        const data = await bookRes.json();
        setBookings(data.bookings ?? []);
      }
    } catch {
      setError("Could not reach the booking server.");
    }
  }, [calStart, calEnd]);

  useEffect(() => {
    if (!open) return;
    refreshAll();
  }, [open, refreshAll]);

  // Tick every second while panel is open to keep hold countdowns fresh
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [open]);

  const selectedNightCount = useMemo(() => {
    if (!checkIn || !checkOut) return 0;
    const d = diffDays(checkIn, checkOut);
    return Number.isFinite(d) && d > 0 ? d : 0;
  }, [checkIn, checkOut]);

  const hasUnavailableInSelection = useMemo(() => {
    if (selectedNightCount <= 0) return false;
    const availMap = new Map(nights.map((n) => [n.date, n.available]));
    for (let i = 0; i < selectedNightCount; i++) {
      const d = addDaysUTC(checkIn, i);
      if (availMap.get(d) === false) return true;
    }
    return false;
  }, [nights, checkIn, selectedNightCount]);

  function handleCalendarClick(date: string) {
    setError(null);
    if (!checkIn || (checkIn && checkOut && diffDays(checkIn, checkOut) > 0 && date <= checkIn)) {
      setCheckIn(date);
      setCheckOut(addDaysUTC(date, 1));
    } else if (date > checkIn) {
      setCheckOut(addDaysUTC(date, 1));
    }
  }

  async function submitBooking(mode: "confirm" | "hold" | "waitlist") {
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
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Booking request failed.");
      } else {
        const b = data as Booking;
        setNotice(
          b.status === "held"
            ? `Room held for ${b.guestName} (${b.checkIn} to ${b.checkOut}). Confirm before the timer runs out.`
            : b.status === "waiting"
              ? `${b.guestName} added to the waiting list for ${b.checkIn} to ${b.checkOut}.`
              : `Confirmed stay for ${b.guestName} (${b.checkIn} to ${b.checkOut}) — ${formatCents(b.totalPrice)}.`
        );
        setGuestName("");
        await refreshAll();
      }
    } catch {
      setError("Network error while creating booking.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmHold(id: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not confirm hold.");
      } else {
        setNotice(`Booking for ${data.guestName} is now confirmed.`);
      }
      await refreshAll();
    } catch {
      setError("Network error while confirming hold.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveBooking(id: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: editCheckIn, checkOut: editCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not move booking.");
      } else {
        setNotice(
          `Moved ${data.guestName}'s stay to ${data.checkIn} – ${data.checkOut} (${formatCents(data.totalPrice)}).`
        );
        setEditingId(null);
      }
      await refreshAll();
    } catch {
      setError("Network error while changing dates.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelBooking(id: string) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not cancel booking.");
      } else {
        const b = data as Booking;
        setNotice(
          b.refundAmount > 0
            ? `Cancelled ${b.guestName}'s booking. Refund issued: ${formatCents(b.refundAmount)}.`
            : `Cancelled ${b.guestName}'s booking.`
        );
      }
      await refreshAll();
    } catch {
      setError("Network error while cancelling booking.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="booking-overlay" role="dialog" aria-label="Suite Concierge & Reservations">
      <div className="booking-drawer">
        <div className="booking-header">
          <div>
            <h2>{room?.name ?? "The Bathysphere Suite"}</h2>
            <p className="booking-subtitle">
              {room ? `${formatCents(room.pricePerNight)} per night · 3,812 m below sea level` : "Loading suite rate…"}
            </p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close booking panel">
            ✕
          </button>
        </div>

        {room?.description && <p className="booking-desc">{room.description}</p>}

        {error && (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="banner banner-ok" role="status">
            {notice}
          </div>
        )}

        {/* 1. Availability Calendar */}
        <section className="booking-section">
          <div className="section-row">
            <h3>Availability ({calStart} to {calEnd})</h3>
            <div className="cal-nav">
              <button
                type="button"
                className="btn-small"
                disabled={calOffsetDays <= 0}
                onClick={() => setCalOffsetDays((d) => Math.max(0, d - 14))}
              >
                ← Earlier
              </button>
              <button
                type="button"
                className="btn-small"
                onClick={() => setCalOffsetDays((d) => d + 14)}
              >
                Later →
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
                  onClick={() => handleCalendarClick(n.date)}
                  className={`cal-cell ${n.available ? "cal-free" : "cal-taken"} ${inRange ? "cal-selected" : ""}`}
                  title={`${n.date} — ${n.available ? "Available" : "Occupied / Held"}`}
                >
                  <span className="cal-month">{n.date.slice(5, 7)}/{n.date.slice(8, 10)}</span>
                  <span className="cal-dot">{n.available ? "Open" : "Full"}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Reserve / Hold / Join Waitlist */}
        <section className="booking-section">
          <h3>Reserve, Hold, or Join Waiting List</h3>
          <div className="form-grid">
            <label className="field field-full">
              <span>Guest Name</span>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Captain Nemo"
                maxLength={100}
              />
            </label>
            <label className="field">
              <span>Check-in (UTC)</span>
              <input
                type="date"
                value={checkIn}
                min={todayUTCString()}
                onChange={(e) => setCheckIn(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Check-out (UTC)</span>
              <input
                type="date"
                value={checkOut}
                min={addDaysUTC(checkIn || todayUTCString(), 1)}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </label>
          </div>

          <div className="price-summary">
            <span>
              {selectedNightCount > 0
                ? `${selectedNightCount} night${selectedNightCount === 1 ? "" : "s"}`
                : "Select valid dates"}
            </span>
            <strong>
              {room && selectedNightCount > 0
                ? formatCents(selectedNightCount * room.pricePerNight)
                : "—"}
            </strong>
          </div>

          <div className="action-row">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => submitBooking("confirm")}
            >
              Book Now
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => submitBooking("hold")}
            >
              Hold Room
            </button>
            <button
              type="button"
              className={hasUnavailableInSelection ? "btn-waitlist-active" : "btn-secondary"}
              disabled={busy}
              onClick={() => submitBooking("waitlist")}
            >
              Join Waitlist
            </button>
          </div>
          <p className="hint-text">
            Cancellation refunds: 7+ days before check-in = 100%, 2–6 days = 50%, 0–1 days = 0%.
          </p>
        </section>

        {/* 3. Bookings Ledger */}
        <section className="booking-section">
          <div className="section-row">
            <h3>Reservations Ledger ({bookings.length})</h3>
            <button type="button" className="btn-small" onClick={refreshAll} disabled={busy}>
              Refresh
            </button>
          </div>

          {bookings.length === 0 ? (
            <p className="empty-text">No reservations yet. Be the first guest to descend to Suite 43.</p>
          ) : (
            <div className="booking-list">
              {[...bookings].reverse().map((b) => (
                <div key={b.id} className="booking-card">
                  <div className="booking-card-top">
                    <div>
                      <strong>{b.guestName}</strong>
                      <div className="booking-dates">
                        {b.checkIn} → {b.checkOut} · {formatCents(b.totalPrice)}
                      </div>
                    </div>
                    <span className={`status-badge status-${b.status}`}>
                      {b.status}
                      {b.status === "held" && b.holdExpiresAt
                        ? ` (${formatCountdown(b.holdExpiresAt, nowMs)})`
                        : ""}
                    </span>
                  </div>

                  {b.status === "cancelled" && b.refundAmount > 0 && (
                    <div className="refund-note">Refunded: {formatCents(b.refundAmount)}</div>
                  )}

                  {editingId === b.id ? (
                    <div className="edit-box">
                      <div className="form-grid">
                        <label className="field">
                          <span>New Check-in</span>
                          <input
                            type="date"
                            value={editCheckIn}
                            min={todayUTCString()}
                            onChange={(e) => setEditCheckIn(e.target.value)}
                          />
                        </label>
                        <label className="field">
                          <span>New Check-out</span>
                          <input
                            type="date"
                            value={editCheckOut}
                            min={addDaysUTC(editCheckIn || todayUTCString(), 1)}
                            onChange={(e) => setEditCheckOut(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="card-actions">
                        <button
                          type="button"
                          className="btn-small btn-primary"
                          disabled={busy}
                          onClick={() => handleMoveBooking(b.id)}
                        >
                          Save Dates
                        </button>
                        <button
                          type="button"
                          className="btn-small"
                          onClick={() => setEditingId(null)}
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
                          className="btn-small btn-primary"
                          disabled={busy}
                          onClick={() => handleConfirmHold(b.id)}
                        >
                          Confirm Hold
                        </button>
                      )}
                      {b.status === "confirmed" && (
                        <button
                          type="button"
                          className="btn-small"
                          disabled={busy}
                          onClick={() => {
                            setEditingId(b.id);
                            setEditCheckIn(b.checkIn);
                            setEditCheckOut(b.checkOut);
                          }}
                        >
                          Change Dates
                        </button>
                      )}
                      {(b.status === "confirmed" || b.status === "held" || b.status === "waiting") && (
                        <button
                          type="button"
                          className="btn-small btn-danger"
                          disabled={busy}
                          onClick={() => handleCancelBooking(b.id)}
                        >
                          {b.status === "waiting" ? "Leave Waitlist" : "Cancel"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
