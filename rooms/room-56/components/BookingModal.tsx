"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

interface RoomDetails {
  name: string;
  description: string;
  pricePerNight: number;
}

interface AvailabilityNight {
  date: string;
  available: boolean;
}

interface BookingItem {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
}

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtc(dateStr: string, days: number): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function diffDaysUtc(fromStr: string, toStr: string): number {
  const a = Date.UTC(
    Number(fromStr.slice(0, 4)),
    Number(fromStr.slice(5, 7)) - 1,
    Number(fromStr.slice(8, 10))
  );
  const b = Date.UTC(
    Number(toStr.slice(0, 4)),
    Number(toStr.slice(5, 7)) - 1,
    Number(toStr.slice(8, 10))
  );
  return Math.round((b - a) / 86_400_000);
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCountdown(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const diffSec = Math.max(0, Math.ceil((Date.parse(iso) - nowMs) / 1000));
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatShortDate(dateStr: string): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function BookingModal({ isOpen, onClose }: BookingModalProps) {
  const todayUtc = useMemo(() => getTodayUtc(), []);
  const [room, setRoom] = useState<RoomDetails | null>(null);
  const [calendarStart, setCalendarStart] = useState<string>(todayUtc);
  const [nights, setNights] = useState<AvailabilityNight[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [activeTab, setActiveTab] = useState<"reserve" | "ledger">("reserve");

  // Form state
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState<string>(todayUtc);
  const [checkOut, setCheckOut] = useState<string>(() => addDaysUtc(todayUtc, 2));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(
    null
  );

  // Reschedule state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");

  // Live ticker for active holds
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const fetchAll = useCallback(async () => {
    try {
      const calEnd = addDaysUtc(calendarStart, 35);
      const [roomRes, availRes, bookRes] = await Promise.all([
        fetch("/api/room", { cache: "no-store" }),
        fetch(`/api/availability?from=${calendarStart}&to=${calEnd}`, {
          cache: "no-store",
        }),
        fetch("/api/bookings", { cache: "no-store" }),
      ]);

      if (roomRes.ok) {
        setRoom((await roomRes.json()) as RoomDetails);
      }
      if (availRes.ok) {
        const data = (await availRes.json()) as { nights: AvailabilityNight[] };
        setNights(data.nights);
      }
      if (bookRes.ok) {
        const data = (await bookRes.json()) as { bookings: BookingItem[] };
        setBookings(data.bookings);
      }
    } catch {
      setFeedback({ type: "error", text: "Could not reach the hotel booking system." });
    }
  }, [calendarStart]);

  useEffect(() => {
    if (!isOpen) return;
    void fetchAll();
  }, [isOpen, fetchAll]);

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      // If any held booking just crossed its expiration timestamp, refresh immediately
      const expiredNow = bookings.some(
        (b) => b.status === "held" && b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= current
      );
      if (expiredNow) {
        void fetchAll();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOpen, bookings, fetchAll]);

  const stayNightsCount = useMemo(() => {
    if (!checkIn || !checkOut) return 0;
    return diffDaysUtc(checkIn, checkOut);
  }, [checkIn, checkOut]);

  const selectedHasUnavailable = useMemo(() => {
    if (stayNightsCount <= 0) return false;
    const availMap = new Map(nights.map((n) => [n.date, n.available]));
    for (let i = 0; i < stayNightsCount; i++) {
      const d = addDaysUtc(checkIn, i);
      if (availMap.get(d) === false) {
        return true;
      }
    }
    return false;
  }, [checkIn, stayNightsCount, nights]);

  const handleDayClick = (dateStr: string) => {
    setFeedback(null);
    if (dateStr < todayUtc) return;
    if (!checkIn || (checkIn && checkOut && diffDaysUtc(checkIn, checkOut) > 0 && dateStr <= checkIn)) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
      return;
    }
    if (dateStr > checkIn && diffDaysUtc(checkIn, dateStr) <= 30) {
      setCheckOut(dateStr);
    } else {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
    }
  };

  const handleCreate = async (mode: "confirm" | "hold" | "waitlist") => {
    setFeedback(null);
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
      const data = (await res.json()) as BookingItem & { error?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Unable to complete reservation.",
        });
      } else {
        const label =
          data.status === "held"
            ? `Hold placed for ${data.guestName} (${data.checkIn} to ${data.checkOut}). Confirm before it expires.`
            : data.status === "waiting"
              ? `${data.guestName} added to the waiting list for ${data.checkIn} to ${data.checkOut}.`
              : `Reservation confirmed for ${data.guestName} (${formatCents(data.totalPrice)}).`;
        setFeedback({ type: "ok", text: label });
        setGuestName("");
        await fetchAll();
        setActiveTab("ledger");
      }
    } catch {
      setFeedback({ type: "error", text: "Network error while creating reservation." });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = (await res.json()) as BookingItem & { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Could not confirm hold." });
      } else {
        setFeedback({
          type: "ok",
          text: `Hold confirmed for ${data.guestName}!`,
        });
      }
      await fetchAll();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMove = async (id: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: editCheckIn, checkOut: editCheckOut }),
      });
      const data = (await res.json()) as BookingItem & { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Could not move dates." });
      } else {
        setEditingId(null);
        setFeedback({
          type: "ok",
          text: `Booking moved to ${data.checkIn} – ${data.checkOut} (${formatCents(data.totalPrice)}).`,
        });
        await fetchAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (booking: BookingItem) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as BookingItem & { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Could not cancel booking." });
      } else {
        const refundNote =
          data.refundAmount > 0
            ? ` Refund issued: ${formatCents(data.refundAmount)}.`
            : "";
        setFeedback({
          type: "ok",
          text: `Cancelled booking for ${data.guestName}.${refundNote}`,
        });
        await fetchAll();
      }
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen) return null;

  const activeCount = bookings.filter(
    (b) => b.status === "confirmed" || b.status === "held" || b.status === "waiting"
  ).length;

  return (
    <div
      className="ledger-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Suite 56 Concierge & Booking Ledger"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ledger-panel">
        <header className="ledger-header">
          <div>
            <h2>{room?.name ?? "Suite 56 — The Horologist's Observatory"}</h2>
            <p className="ledger-subtitle">
              {room
                ? `${formatCents(room.pricePerNight)} per night · Hotel-set rate · UTC dates`
                : "Loading suite details..."}
            </p>
          </div>
          <button
            type="button"
            className="ledger-close"
            onClick={onClose}
            aria-label="Close booking ledger"
          >
            ✕
          </button>
        </header>

        <nav className="ledger-tabs">
          <button
            type="button"
            className={`ledger-tab ${activeTab === "reserve" ? "active" : ""}`}
            onClick={() => setActiveTab("reserve")}
          >
            Availability & Reserve
          </button>
          <button
            type="button"
            className={`ledger-tab ${activeTab === "ledger" ? "active" : ""}`}
            onClick={() => setActiveTab("ledger")}
          >
            Guest Ledger & Waitlist ({activeCount} active / {bookings.length} total)
          </button>
        </nav>

        {feedback && (
          <div className={`ledger-alert ${feedback.type}`} role="status">
            {feedback.text}
          </div>
        )}

        {activeTab === "reserve" ? (
          <div className="ledger-body reserve-grid">
            <section className="calendar-section">
              <div className="calendar-toolbar">
                <div>
                  <strong>Nightly Availability</strong>
                  <span className="muted-inline">
                    {" "}
                    (click a start night, then check-out day)
                  </span>
                </div>
                <div className="calendar-nav">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setCalendarStart(addDaysUtc(calendarStart, -14))}
                  >
                    ← Prev
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setCalendarStart(todayUtc)}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setCalendarStart(addDaysUtc(calendarStart, 14))}
                  >
                    Next →
                  </button>
                </div>
              </div>

              <div className="calendar-grid">
                {nights.map((n) => {
                  const isPast = n.date < todayUtc;
                  const inStay = n.date >= checkIn && n.date < checkOut;
                  const isCheckOut = n.date === checkOut;
                  return (
                    <button
                      key={n.date}
                      type="button"
                      disabled={isPast}
                      onClick={() => handleDayClick(n.date)}
                      className={[
                        "cal-day",
                        n.available ? "avail" : "booked",
                        isPast ? "past" : "",
                        inStay ? "selected" : "",
                        isCheckOut ? "checkout-marker" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      title={`${n.date} — ${n.available ? "Available" : "Occupied"}`}
                    >
                      <span className="cal-date">{formatShortDate(n.date)}</span>
                      <span className="cal-status">
                        {isCheckOut ? "Check-out" : n.available ? "Open" : "Taken"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="calendar-legend">
                <span>
                  <i className="dot avail" /> Available night
                </span>
                <span>
                  <i className="dot booked" /> Held or confirmed
                </span>
                <span>
                  <i className="dot selected" /> Selected stay (check-out day is free for next
                  guest)
                </span>
              </div>
            </section>

            <section className="form-section">
              <h3>Reserve Suite 56</h3>
              <label className="field">
                <span>Guest Name</span>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Ada Lovelace"
                  maxLength={100}
                />
              </label>

              <div className="date-row">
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
                <div>
                  <span>Stay length</span>
                  <strong>
                    {stayNightsCount > 0 ? `${stayNightsCount} night${stayNightsCount === 1 ? "" : "s"}` : "Invalid range"}
                  </strong>
                </div>
                <div>
                  <span>Total price</span>
                  <strong>
                    {room && stayNightsCount > 0
                      ? formatCents(stayNightsCount * room.pricePerNight)
                      : "—"}
                  </strong>
                </div>
              </div>

              {selectedHasUnavailable && (
                <p className="waitlist-hint">
                  One or more selected nights are currently occupied. You can join the waiting
                  list — you will be automatically confirmed in order as soon as those nights
                  become free.
                </p>
              )}

              <div className="form-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busy}
                  onClick={() => void handleCreate("confirm")}
                >
                  Confirm Booking
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => void handleCreate("hold")}
                >
                  Place Hold
                </button>
                <button
                  type="button"
                  className={selectedHasUnavailable ? "btn-primary" : "btn-ghost"}
                  disabled={busy}
                  onClick={() => void handleCreate("waitlist")}
                >
                  Join Waiting List
                </button>
              </div>

              <p className="policy-note">
                Cancellation policy: 100% refund 7+ days before check-in, 50% refund 2–6 days
                before check-in, non-refundable within 1 day.
              </p>
            </section>
          </div>
        ) : (
          <div className="ledger-body">
            {bookings.length === 0 ? (
              <div className="empty-ledger">
                No reservations in the ledger yet. Switch to Availability & Reserve to book
                Suite 56.
              </div>
            ) : (
              <div className="booking-list">
                {bookings.map((b) => {
                  const nightsCount = diffDaysUtc(b.checkIn, b.checkOut);
                  const daysUntil = diffDaysUtc(todayUtc, b.checkIn);
                  const estimatedRefund =
                    b.status === "confirmed"
                      ? daysUntil >= 7
                        ? b.totalPrice
                        : daysUntil >= 2
                          ? Math.floor(b.totalPrice / 2)
                          : 0
                      : 0;

                  const isEditing = editingId === b.id;

                  return (
                    <article key={b.id} className={`booking-card status-${b.status}`}>
                      <div className="booking-card-top">
                        <div>
                          <strong>{b.guestName}</strong>
                          <span className="booking-dates">
                            {b.checkIn} → {b.checkOut} ({nightsCount} night
                            {nightsCount === 1 ? "" : "s"})
                          </span>
                        </div>
                        <span className={`status-pill ${b.status}`}>
                          {b.status === "held"
                            ? `Held · ${formatCountdown(b.holdExpiresAt, nowMs)}`
                            : b.status}
                        </span>
                      </div>

                      <div className="booking-card-meta">
                        <span>Total: {formatCents(b.totalPrice)}</span>
                        <span>Ref: {b.id}</span>
                        {b.refundAmount > 0 && (
                          <span className="refund-tag">
                            Refunded: {formatCents(b.refundAmount)}
                          </span>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="inline-edit">
                          <input
                            type="date"
                            value={editCheckIn}
                            min={todayUtc}
                            onChange={(e) => setEditCheckIn(e.target.value)}
                          />
                          <span>→</span>
                          <input
                            type="date"
                            value={editCheckOut}
                            min={addDaysUtc(editCheckIn || todayUtc, 1)}
                            onChange={(e) => setEditCheckOut(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => void handleSaveMove(b.id)}
                          >
                            Save Dates
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="booking-card-actions">
                          {b.status === "held" && (
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => void handleConfirmHold(b.id)}
                            >
                              Confirm Hold
                            </button>
                          )}
                          {b.status === "confirmed" && (
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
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
                          {(b.status === "confirmed" ||
                            b.status === "held" ||
                            b.status === "waiting") && (
                            <button
                              type="button"
                              className="btn-danger btn-sm"
                              disabled={busy}
                              onClick={() => void handleCancel(b)}
                              title={
                                b.status === "confirmed"
                                  ? `Cancelling today refunds ${formatCents(estimatedRefund)}`
                                  : "Cancel reservation"
                              }
                            >
                              Cancel
                              {b.status === "confirmed"
                                ? ` (Refund ${formatCents(estimatedRefund)})`
                                : ""}
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
