"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react";

interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

type BookingStatus = "held" | "confirmed" | "waiting" | "cancelled" | "expired";

interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

interface AvailabilityNight {
  date: string;
  available: boolean;
}

interface BookingModalProps {
  open: boolean;
  onClose: () => void;
  onBookingActionSuccess?: () => void;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtc(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function diffDaysUtc(fromStr: string, toStr: string): number {
  const [y1, m1, d1] = fromStr.split("-").map(Number);
  const [y2, m2, d2] = toStr.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function monthRange(year: number, monthIndex: number): { from: string; to: string; daysInMonth: number; firstWeekday: number } {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const next = new Date(Date.UTC(year, monthIndex + 1, 1));
  const daysInMonth = Math.round((next.getTime() - first.getTime()) / 86_400_000);
  return {
    from: first.toISOString().slice(0, 10),
    to: next.toISOString().slice(0, 10),
    daysInMonth,
    firstWeekday: first.getUTCDay(),
  };
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function BookingModal({ open, onClose, onBookingActionSuccess }: BookingModalProps) {
  const [tab, setTab] = useState<"book" | "manage">("book");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const initialToday = useMemo(() => todayUtc(), []);
  const [viewYear, setViewYear] = useState(() => Number(initialToday.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(initialToday.slice(5, 7)) - 1);

  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => addDaysUtc(initialToday, 1));
  const [checkOut, setCheckOut] = useState(() => addDaysUtc(initialToday, 4));

  // Inline date-change state for a confirmed booking
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const range = monthRange(viewYear, viewMonth);
      // Also fetch next month so multi-month stays show accurate availability
      const nextMonthEnd = monthRange(viewYear, viewMonth + 1).to;
      const [roomRes, availRes, bookingsRes] = await Promise.all([
        fetch("/api/room", { cache: "no-store" }),
        fetch(`/api/availability?from=${range.from}&to=${nextMonthEnd}`, { cache: "no-store" }),
        fetch("/api/bookings", { cache: "no-store" }),
      ]);

      if (roomRes.ok) {
        setRoom((await roomRes.json()) as RoomInfo);
      }
      if (availRes.ok) {
        const av = (await availRes.json()) as { nights: AvailabilityNight[] };
        const map: Record<string, boolean> = {};
        for (const n of av.nights) {
          map[n.date] = n.available;
        }
        setAvailabilityMap(map);
      }
      if (bookingsRes.ok) {
        const bk = (await bookingsRes.json()) as { bookings: Booking[] };
        setBookings(bk.bookings);
      }
    } catch {
      setErrorMsg("Unable to reach the hotel booking desk.");
    } finally {
      setLoading(false);
    }
  }, [viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    void fetchAll();
  }, [open, fetchAll]);

  // Live 1-second timer for active hold countdowns + auto-refresh when a hold expires
  useEffect(() => {
    if (!open) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      const anyJustExpired = bookings.some(
        (b) => b.status === "held" && b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= now,
      );
      if (anyJustExpired) {
        void fetchAll();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [open, bookings, fetchAll]);

  // Selected stay availability check
  const stayStats = useMemo(() => {
    if (!checkIn || !checkOut) {
      return { valid: false, nights: 0, allAvailable: true, unavailableNights: [] as string[] };
    }
    const nights = diffDaysUtc(checkIn, checkOut);
    if (nights < 1 || nights > 30) {
      return { valid: false, nights, allAvailable: true, unavailableNights: [] as string[] };
    }
    const unavailableNights: string[] = [];
    for (let i = 0; i < nights; i++) {
      const d = addDaysUtc(checkIn, i);
      if (availabilityMap[d] === false) {
        unavailableNights.push(d);
      }
    }
    return {
      valid: true,
      nights,
      allAvailable: unavailableNights.length === 0,
      unavailableNights,
    };
  }, [checkIn, checkOut, availabilityMap]);

  const handleDayClick = (dateStr: string) => {
    const today = todayUtc();
    if (dateStr < today) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!checkIn || (checkIn && checkOut && diffDaysUtc(checkIn, checkOut) >= 1 && dateStr <= checkIn)) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
      return;
    }

    const span = diffDaysUtc(checkIn, dateStr);
    if (span >= 1 && span <= 30) {
      setCheckOut(dateStr);
    } else {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
    }
  };

  const handleCreate = async (mode: "confirm" | "hold" | "waitlist") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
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
        setErrorMsg(data.error || "Could not complete request.");
        return;
      }

      const created = data as Booking;
      if (created.status === "confirmed") {
        setSuccessMsg(
          `Confirmed stay for ${created.guestName} (${created.checkIn} to ${created.checkOut}) — ${formatCents(created.totalPrice)}.`,
        );
      } else if (created.status === "held") {
        setSuccessMsg(
          `Room held for ${created.guestName}! Confirm before the hold expires to lock in your stay.`,
        );
      } else if (created.status === "waiting") {
        setSuccessMsg(
          `${created.guestName} joined the waiting list for ${created.checkIn} to ${created.checkOut}. You will be confirmed automatically in order if nights free up.`,
        );
      }
      onBookingActionSuccess?.();
      await fetchAll();
      setTab("manage");
    } catch {
      setErrorMsg("Network error while creating booking.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not confirm hold.");
        return;
      }
      setSuccessMsg(`Hold confirmed for ${(data as Booking).guestName}!`);
      onBookingActionSuccess?.();
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBooking = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not cancel booking.");
        return;
      }
      const cancelled = data as Booking;
      const refundNote =
        cancelled.refundAmount > 0
          ? ` Refund issued: ${formatCents(cancelled.refundAmount)}.`
          : "";
      setSuccessMsg(`Cancelled reservation for ${cancelled.guestName}.${refundNote}`);
      if (editingId === id) setEditingId(null);
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMove = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: editCheckIn, checkOut: editCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not move booking.");
        return;
      }
      const moved = data as Booking;
      setSuccessMsg(
        `Moved ${moved.guestName} to ${moved.checkIn} – ${moved.checkOut} (${formatCents(moved.totalPrice)}).`,
      );
      setEditingId(null);
      onBookingActionSuccess?.();
      await fetchAll();
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const { daysInMonth, firstWeekday } = monthRange(viewYear, viewMonth);
  const today = todayUtc();

  const waitingIds = bookings.filter((b) => b.status === "waiting").map((b) => b.id);
  const activeCount = bookings.filter(
    (b) => b.status === "confirmed" || b.status === "held" || b.status === "waiting",
  ).length;

  const stepMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  };

  const formatRemaining = (iso: string | null): string => {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.ceil((Date.parse(iso) - nowTick) / 1000));
    const m = Math.floor(diffSec / 60);
    const s = diffSec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Hotel Concierge Booking Desk">
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2 className="modal-title">{room?.name ?? "Suite 48 — The Snowglobe Conservatory"}</h2>
            <p className="modal-subtitle">
              {room ? `${formatCents(room.pricePerNight)} per night · UTC dates` : "Loading suite rate..."}
            </p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={() => void fetchAll()}
              title="Refresh availability and bookings"
              disabled={loading}
            >
              <RefreshCw size={16} className={loading ? "spin" : ""} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close booking desk">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={`modal-tab ${tab === "book" ? "active" : ""}`}
            onClick={() => {
              setTab("book");
              setErrorMsg(null);
            }}
          >
            <Calendar size={15} />
            Availability & Reserve
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === "manage" ? "active" : ""}`}
            onClick={() => {
              setTab("manage");
              setErrorMsg(null);
            }}
          >
            <Users size={15} />
            Guest Ledger ({activeCount} active / {bookings.length} total)
          </button>
        </div>

        {errorMsg && (
          <div className="alert alert-error" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="alert-dismiss" onClick={() => setErrorMsg(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        {successMsg && (
          <div className="alert alert-success" role="status">
            <span>{successMsg}</span>
            <button type="button" className="alert-dismiss" onClick={() => setSuccessMsg(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        <div className="modal-body">
          {tab === "book" ? (
            <div className="book-grid">
              {/* Left: Live Month Availability Calendar */}
              <div className="calendar-panel">
                <div className="calendar-nav">
                  <button type="button" className="icon-btn" onClick={() => stepMonth(-1)} aria-label="Previous month">
                    <ChevronLeft size={16} />
                  </button>
                  <span className="calendar-month-label">
                    {MONTH_NAMES[viewMonth]} {viewYear}
                  </span>
                  <button type="button" className="icon-btn" onClick={() => stepMonth(1)} aria-label="Next month">
                    <ChevronRight size={16} />
                  </button>
                </div>

                <div className="calendar-weekdays">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="calendar-weekday">
                      {w}
                    </div>
                  ))}
                </div>

                <div className="calendar-days">
                  {Array.from({ length: firstWeekday }).map((_, i) => (
                    <div key={`empty-${i}`} className="calendar-day empty" />
                  ))}
                  {Array.from({ length: daysInMonth }).map((_, idx) => {
                    const dayNum = idx + 1;
                    const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
                    const isPast = dateStr < today;
                    const isOccupied = availabilityMap[dateStr] === false;
                    const isCheckIn = dateStr === checkIn;
                    const isCheckOut = dateStr === checkOut;
                    const isInStay = checkIn && checkOut && dateStr >= checkIn && dateStr < checkOut;

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={isPast}
                        onClick={() => handleDayClick(dateStr)}
                        className={[
                          "calendar-day",
                          isPast ? "past" : "",
                          isOccupied ? "occupied" : "available",
                          isInStay ? "selected-night" : "",
                          isCheckIn ? "is-checkin" : "",
                          isCheckOut ? "is-checkout" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        title={
                          isPast
                            ? "Past date"
                            : isOccupied
                              ? `${dateStr}: Booked or held (check-out morning is free)`
                              : `${dateStr}: Available`
                        }
                      >
                        <span>{dayNum}</span>
                        {!isPast && <span className={`day-dot ${isOccupied ? "dot-busy" : "dot-free"}`} />}
                      </button>
                    );
                  })}
                </div>

                <div className="calendar-legend">
                  <span className="legend-item">
                    <span className="day-dot dot-free" /> Available
                  </span>
                  <span className="legend-item">
                    <span className="day-dot dot-busy" /> Booked / Held
                  </span>
                  <span className="legend-item">
                    <span className="legend-box selected-night" /> Selected stay
                  </span>
                </div>
              </div>

              {/* Right: Reservation Form */}
              <div className="form-panel">
                <div className="field">
                  <label htmlFor="guest-name-input">Guest name</label>
                  <input
                    id="guest-name-input"
                    type="text"
                    maxLength={100}
                    placeholder="e.g. Clara Vance"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                  />
                </div>

                <div className="date-row">
                  <div className="field">
                    <label htmlFor="checkin-input">Check-in (UTC)</label>
                    <input
                      id="checkin-input"
                      type="date"
                      min={today}
                      value={checkIn}
                      onChange={(e) => setCheckIn(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="checkout-input">Check-out (UTC)</label>
                    <input
                      id="checkout-input"
                      type="date"
                      min={checkIn ? addDaysUtc(checkIn, 1) : today}
                      value={checkOut}
                      onChange={(e) => setCheckOut(e.target.value)}
                    />
                  </div>
                </div>

                <div className="price-summary">
                  {stayStats.valid && room ? (
                    <>
                      <div className="price-row">
                        <span>
                          {stayStats.nights} {stayStats.nights === 1 ? "night" : "nights"} ×{" "}
                          {formatCents(room.pricePerNight)}
                        </span>
                        <strong>{formatCents(stayStats.nights * room.pricePerNight)}</strong>
                      </div>
                      <p className="price-note">
                        {stayStats.allAvailable
                          ? "All selected nights are currently open. Check-out day is free for the next guest."
                          : `${stayStats.unavailableNights.length} selected ${stayStats.unavailableNights.length === 1 ? "night is" : "nights are"} taken — you can join the waiting list and be confirmed automatically in order when free.`}
                      </p>
                    </>
                  ) : (
                    <p className="price-note">Choose a stay between 1 and 30 nights starting today or later.</p>
                  )}
                </div>

                <div className="action-stack">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={submitting || !guestName.trim() || !stayStats.valid || !stayStats.allAvailable}
                    onClick={() => void handleCreate("confirm")}
                  >
                    <Check size={16} />
                    Confirm Booking
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={submitting || !guestName.trim() || !stayStats.valid || !stayStats.allAvailable}
                    onClick={() => void handleCreate("hold")}
                  >
                    <Clock size={16} />
                    Hold Room Briefly
                  </button>

                  {stayStats.valid && !stayStats.allAvailable && (
                    <button
                      type="button"
                      className="btn btn-waitlist"
                      disabled={submitting || !guestName.trim()}
                      onClick={() => void handleCreate("waitlist")}
                    >
                      <Users size={16} />
                      Join Waiting List
                    </button>
                  )}
                </div>

                <div className="policy-box">
                  <strong>Cancellation & refund policy</strong>
                  <p>7+ days before check-in: 100% refund · 2–6 days: 50% refund · 0–1 days: no refund.</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="ledger-list">
              {bookings.length === 0 ? (
                <div className="empty-ledger">
                  <p>No reservations yet in Suite 48.</p>
                  <button type="button" className="btn btn-primary" onClick={() => setTab("book")}>
                    Reserve your Christmas stay
                  </button>
                </div>
              ) : (
                bookings.map((b) => {
                  const nights = diffDaysUtc(b.checkIn, b.checkOut);
                  const waitPos = b.status === "waiting" ? waitingIds.indexOf(b.id) + 1 : null;
                  const isEditing = editingId === b.id;

                  return (
                    <div key={b.id} className={`booking-card status-${b.status}`}>
                      <div className="booking-card-top">
                        <div>
                          <div className="booking-guest">
                            <strong>{b.guestName}</strong>
                            <span className={`status-pill pill-${b.status}`}>
                              {b.status === "waiting" && waitPos
                                ? `Waiting #${waitPos}`
                                : b.status === "held"
                                  ? `Held (${formatRemaining(b.holdExpiresAt)})`
                                  : b.status.charAt(0).toUpperCase() + b.status.slice(1)}
                            </span>
                          </div>
                          <div className="booking-dates">
                            {b.checkIn} → {b.checkOut} ({nights} {nights === 1 ? "night" : "nights"}) ·{" "}
                            <strong>{formatCents(b.totalPrice)}</strong>
                            {b.status === "cancelled" && b.refundAmount > 0 && (
                              <span className="refund-badge"> · Refunded {formatCents(b.refundAmount)}</span>
                            )}
                          </div>
                        </div>

                        <div className="booking-card-actions">
                          {b.status === "held" && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={submitting}
                              onClick={() => void handleConfirmHold(b.id)}
                            >
                              <Check size={14} /> Confirm
                            </button>
                          )}

                          {b.status === "confirmed" && !isEditing && (
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              disabled={submitting}
                              onClick={() => {
                                setEditingId(b.id);
                                setEditCheckIn(b.checkIn);
                                setEditCheckOut(b.checkOut);
                                setErrorMsg(null);
                              }}
                            >
                              <Edit3 size={14} /> Change Dates
                            </button>
                          )}

                          {(b.status === "confirmed" || b.status === "held" || b.status === "waiting") && (
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={submitting}
                              onClick={() => void handleCancelBooking(b.id)}
                            >
                              <Trash2 size={14} /> {b.status === "waiting" ? "Leave" : "Cancel"}
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditing && (
                        <div className="move-editor">
                          <div className="date-row">
                            <div className="field">
                              <label>New check-in</label>
                              <input
                                type="date"
                                min={today}
                                value={editCheckIn}
                                onChange={(e) => setEditCheckIn(e.target.value)}
                              />
                            </div>
                            <div className="field">
                              <label>New check-out</label>
                              <input
                                type="date"
                                min={editCheckIn ? addDaysUtc(editCheckIn, 1) : today}
                                value={editCheckOut}
                                onChange={(e) => setEditCheckOut(e.target.value)}
                              />
                            </div>
                          </div>
                          <div className="move-editor-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={submitting}
                              onClick={() => void handleSaveMove(b.id)}
                            >
                              Save New Dates
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => setEditingId(null)}
                            >
                              Discard
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
