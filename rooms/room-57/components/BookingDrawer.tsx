"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { Booking, NightAvailability } from "@/lib/booking-types";
import type { RoomDetails } from "@/lib/room-config";

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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

function formatMoney(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTodayUtcStr(): string {
  const now = new Date();
  const y = String(now.getUTCFullYear()).padStart(4, "0");
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysUtcStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(
    dt.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function diffNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const [y1, m1, d1] = checkIn.split("-").map(Number);
  const [y2, m2, d2] = checkOut.split("-").map(Number);
  const ms = Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1);
  return Math.round(ms / 86_400_000);
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const remMs = Date.parse(expiresAtIso) - nowMs;
  if (remMs <= 0) return "Expiring...";
  const totalSec = Math.ceil(remMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, "0")}s left`;
  }
  return `${secs}s left`;
}

function refundTierHint(checkIn: string, todayUtc: string): string {
  const days = diffNights(todayUtc, checkIn);
  if (days >= 7) return "Full refund (7+ days notice)";
  if (days >= 2) return "50% refund (2–6 days notice)";
  return "No refund (0–1 days notice)";
}

export function BookingDrawer({ open, onClose }: BookingDrawerProps) {
  const todayUtc = useMemo(() => getTodayUtcStr(), []);
  const initialDate = useMemo(() => {
    const [y, m] = todayUtc.split("-").map(Number);
    return { year: y, month: m - 1 };
  }, [todayUtc]);

  const [room, setRoom] = useState<RoomDetails | null>(null);
  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);
  const [availabilityMap, setAvailabilityMap] = useState<
    Record<string, boolean>
  >({});
  const [bookings, setBookings] = useState<Booking[]>([]);

  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => addDaysUtcStr(todayUtc, 1));
  const [checkOut, setCheckOut] = useState(() => addDaysUtcStr(todayUtc, 3));
  const [selectingEnd, setSelectingEnd] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeTab, setActiveTab] = useState<"reserve" | "manage">("reserve");

  const monthRange = useMemo(() => {
    const first = `${String(viewYear).padStart(4, "0")}-${String(
      viewMonth + 1
    ).padStart(2, "0")}-01`;
    // Fetch 2 months of availability so ranges spanning month boundaries are covered
    const nextEnd = new Date(Date.UTC(viewYear, viewMonth + 2, 1));
    const to = `${String(nextEnd.getUTCFullYear()).padStart(4, "0")}-${String(
      nextEnd.getUTCMonth() + 1
    ).padStart(2, "0")}-01`;
    return { from: first, to };
  }, [viewYear, viewMonth]);

  const refreshAll = useCallback(async () => {
    try {
      const [roomRes, availRes, bookRes] = await Promise.all([
        fetch("/api/room", { cache: "no-store" }),
        fetch(
          `/api/availability?from=${monthRange.from}&to=${monthRange.to}`,
          { cache: "no-store" }
        ),
        fetch("/api/bookings", { cache: "no-store" }),
      ]);

      if (roomRes.ok) {
        setRoom((await roomRes.json()) as RoomDetails);
      }
      if (availRes.ok) {
        const data = (await availRes.json()) as { nights: NightAvailability[] };
        const nextMap: Record<string, boolean> = {};
        for (const n of data.nights) {
          nextMap[n.date] = n.available;
        }
        setAvailabilityMap(nextMap);
      }
      if (bookRes.ok) {
        const data = (await bookRes.json()) as { bookings: Booking[] };
        setBookings(data.bookings);
      }
    } catch {
      setErrorMsg("Could not reach the Suite 57 reservation desk.");
    }
  }, [monthRange.from, monthRange.to]);

  useEffect(() => {
    if (!open) return;
    refreshAll();
  }, [open, refreshAll]);

  // Live ticker for held bookings + automatic refresh when a hold expires
  const hasHeld = useMemo(
    () => bookings.some((b) => b.status === "held"),
    [bookings]
  );

  useEffect(() => {
    if (!open || !hasHeld) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const expiredNow = bookings.some(
        (b) =>
          b.status === "held" &&
          b.holdExpiresAt &&
          Date.parse(b.holdExpiresAt) <= current
      );
      if (expiredNow) {
        refreshAll();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [open, hasHeld, bookings, refreshAll]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(
      Date.UTC(viewYear, viewMonth, 1)
    ).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0)
    ).getUTCDate();

    const cells: Array<{ date: string | null; day: number }> = [];
    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ date: null, day: 0 });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${String(viewYear).padStart(4, "0")}-${String(
        viewMonth + 1
      ).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ date: dateStr, day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const selectedNightsCount = diffNights(checkIn, checkOut);
  const selectedRangeHasConflict = useMemo(() => {
    if (selectedNightsCount < 1 || selectedNightsCount > 30) return false;
    for (let i = 0; i < selectedNightsCount; i++) {
      const d = addDaysUtcStr(checkIn, i);
      if (availabilityMap[d] === false) return true;
    }
    return false;
  }, [checkIn, selectedNightsCount, availabilityMap]);

  const handleDayClick = (dateStr: string) => {
    if (dateStr < todayUtc) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!selectingEnd || dateStr <= checkIn) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtcStr(dateStr, 1));
      setSelectingEnd(true);
    } else {
      setCheckOut(dateStr);
      setSelectingEnd(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  };

  const submitBooking = async (mode: "book" | "hold" | "waitlist") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guestName,
          checkIn,
          checkOut,
          hold: mode === "hold",
          waitlist: mode === "waitlist",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not complete request.");
        return;
      }
      const created = data as Booking;
      if (created.status === "held") {
        setSuccessMsg(
          `Suite held for ${created.guestName} (${created.checkIn} to ${created.checkOut}). Confirm before the timer runs out.`
        );
      } else if (created.status === "waiting") {
        setSuccessMsg(
          `${created.guestName} joined the waiting list for ${created.checkIn} to ${created.checkOut}.`
        );
      } else {
        setSuccessMsg(
          `Confirmed! ${created.guestName} is booked for ${created.checkIn} to ${created.checkOut} (${formatMoney(created.totalPrice)}).`
        );
      }
      await refreshAll();
      setActiveTab("manage");
    } catch {
      setErrorMsg("Network error while creating reservation.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not confirm hold.");
        await refreshAll();
        return;
      }
      const confirmed = data as Booking;
      setSuccessMsg(
        `Hold confirmed for ${confirmed.guestName} (${confirmed.checkIn} to ${confirmed.checkOut}).`
      );
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSubmit = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkIn: editCheckIn,
          checkOut: editCheckOut,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not move reservation.");
        return;
      }
      const moved = data as Booking;
      setEditingId(null);
      setSuccessMsg(
        `Stay moved to ${moved.checkIn} – ${moved.checkOut} (${formatMoney(moved.totalPrice)}).`
      );
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelBooking = async (id: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not cancel reservation.");
        await refreshAll();
        return;
      }
      const cancelled = data as Booking;
      const refundText =
        cancelled.refundAmount > 0
          ? ` Refund issued: ${formatMoney(cancelled.refundAmount)}.`
          : "";
      setSuccessMsg(
        `Reservation for ${cancelled.guestName} was cancelled.${refundText}`
      );
      if (editingId === id) setEditingId(null);
      await refreshAll();
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const pricePerNight = room?.pricePerNight ?? 45700;
  const estimatedTotal =
    selectedNightsCount > 0 ? selectedNightsCount * pricePerNight : 0;

  const activeBookingsCount = bookings.filter(
    (b) =>
      b.status === "confirmed" || b.status === "held" || b.status === "waiting"
  ).length;

  const waitingIds = bookings
    .filter((b) => b.status === "waiting")
    .map((b) => b.id);

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Suite 57 Reservations"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="booking-drawer">
        <header className="drawer-header">
          <div>
            <h2 className="drawer-title">
              {room?.name ?? "Suite 57 — The Midnight Observatory"}
            </h2>
            <p className="drawer-subtitle">
              {formatMoney(pricePerNight)} per night · UTC dates · Check-out day
              free for next arrival
            </p>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close reservations"
          >
            ✕
          </button>
        </header>

        {room?.description && (
          <p className="drawer-description">{room.description}</p>
        )}

        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${activeTab === "reserve" ? "active" : ""}`}
            onClick={() => setActiveTab("reserve")}
          >
            Availability &amp; Book
          </button>
          <button
            type="button"
            className={`drawer-tab ${activeTab === "manage" ? "active" : ""}`}
            onClick={() => setActiveTab("manage")}
          >
            Reservations ({bookings.length}
            {activeBookingsCount > 0 ? ` · ${activeBookingsCount} active` : ""})
          </button>
        </div>

        {errorMsg && (
          <div className="alert-banner alert-error" role="alert">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="alert-banner alert-success" role="status">
            {successMsg}
          </div>
        )}

        <div className="drawer-body">
          {activeTab === "reserve" ? (
            <>
              {/* Availability Month Calendar */}
              <section className="calendar-card">
                <div className="calendar-nav">
                  <button
                    type="button"
                    className="cal-nav-btn"
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                  >
                    ‹
                  </button>
                  <span className="calendar-month-label">
                    {MONTH_NAMES[viewMonth]} {viewYear}
                  </span>
                  <button
                    type="button"
                    className="cal-nav-btn"
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                  >
                    ›
                  </button>
                </div>

                <div className="calendar-grid">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="cal-weekday">
                      {w}
                    </div>
                  ))}
                  {calendarCells.map((cell, idx) => {
                    if (!cell.date) {
                      return <div key={`empty-${idx}`} className="cal-empty" />;
                    }
                    const isPast = cell.date < todayUtc;
                    const isOccupied = availabilityMap[cell.date] === false;
                    const isStart = cell.date === checkIn;
                    const isEnd = cell.date === checkOut;
                    const inStay =
                      cell.date >= checkIn && cell.date < checkOut;

                    const classes = ["cal-day"];
                    if (isPast) classes.push("past");
                    if (isOccupied) classes.push("occupied");
                    if (inStay) classes.push("in-stay");
                    if (isStart) classes.push("start");
                    if (isEnd) classes.push("end");

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        disabled={isPast}
                        className={classes.join(" ")}
                        onClick={() => handleDayClick(cell.date!)}
                        title={
                          isPast
                            ? "Past date"
                            : isOccupied
                            ? `${cell.date} — Reserved (can join waitlist or use as check-out)`
                            : `${cell.date} — Available`
                        }
                      >
                        <span>{cell.day}</span>
                        {!isPast && (
                          <span
                            className={`cal-dot ${
                              isOccupied ? "dot-busy" : "dot-free"
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="calendar-legend">
                  <span>
                    <i className="legend-dot dot-free" /> Available night
                  </span>
                  <span>
                    <i className="legend-dot dot-busy" /> Booked / held
                  </span>
                  <span>
                    <i className="legend-dot dot-selected" /> Selected stay
                  </span>
                </div>
              </section>

              {/* Reservation Form */}
              <section className="reserve-form">
                <label className="form-field">
                  <span>Guest name</span>
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Ada Lovelace"
                    maxLength={100}
                    autoComplete="name"
                  />
                </label>

                <div className="date-row">
                  <label className="form-field">
                    <span>Check-in (UTC)</span>
                    <input
                      type="date"
                      value={checkIn}
                      min={todayUtc}
                      onChange={(e) => {
                        setCheckIn(e.target.value);
                        setSelectingEnd(false);
                      }}
                    />
                  </label>
                  <label className="form-field">
                    <span>Check-out (UTC)</span>
                    <input
                      type="date"
                      value={checkOut}
                      min={addDaysUtcStr(todayUtc, 1)}
                      onChange={(e) => {
                        setCheckOut(e.target.value);
                        setSelectingEnd(false);
                      }}
                    />
                  </label>
                </div>

                <div className="price-summary">
                  <div>
                    <div className="summary-main">
                      {selectedNightsCount > 0
                        ? `${selectedNightsCount} ${
                            selectedNightsCount === 1 ? "night" : "nights"
                          } · ${formatMoney(estimatedTotal)}`
                        : "Select valid check-in and check-out dates"}
                    </div>
                    <div className="summary-note">
                      {selectedRangeHasConflict
                        ? "Some nights are taken — you can join the waiting list in order."
                        : "All selected nights are open for instant booking or a short hold."}
                    </div>
                  </div>
                </div>

                <div className="action-buttons">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() => submitBooking("book")}
                  >
                    Book stay
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => submitBooking("hold")}
                  >
                    Hold room
                  </button>
                  <button
                    type="button"
                    className={
                      selectedRangeHasConflict ? "btn-waitlist-highlight" : "btn-secondary"
                    }
                    disabled={busy}
                    onClick={() => submitBooking("waitlist")}
                  >
                    Join waiting list
                  </button>
                </div>

                <p className="policy-note">
                  Cancellation refunds on confirmed stays: 7+ days before
                  check-in gives 100%, 2–6 days gives 50%, 0–1 days gives $0.
                </p>
              </section>
            </>
          ) : (
            <section className="bookings-list">
              <div className="list-toolbar">
                <span>Showing all bookings in creation order</span>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={refreshAll}
                  disabled={busy}
                >
                  Refresh
                </button>
              </div>

              {bookings.length === 0 ? (
                <div className="empty-state">
                  No reservations yet. Switch to &ldquo;Availability &amp;
                  Book&rdquo; to reserve Suite 57.
                </div>
              ) : (
                bookings.map((b) => {
                  const nights = diffNights(b.checkIn, b.checkOut);
                  const waitIdx = waitingIds.indexOf(b.id);
                  const isEditing = editingId === b.id;

                  return (
                    <article
                      key={b.id}
                      className={`booking-card status-${b.status}`}
                    >
                      <div className="booking-card-top">
                        <div>
                          <div className="booking-guest">{b.guestName}</div>
                          <div className="booking-dates">
                            {b.checkIn} → {b.checkOut} ({nights}{" "}
                            {nights === 1 ? "night" : "nights"})
                          </div>
                        </div>
                        <span className={`status-pill pill-${b.status}`}>
                          {b.status === "waiting" && waitIdx >= 0
                            ? `Waiting #${waitIdx + 1}`
                            : b.status[0].toUpperCase() + b.status.slice(1)}
                        </span>
                      </div>

                      <div className="booking-meta-row">
                        <span>Total: {formatMoney(b.totalPrice)}</span>
                        {b.status === "held" && b.holdExpiresAt && (
                          <span className="hold-timer">
                            {formatCountdown(b.holdExpiresAt, nowMs)}
                          </span>
                        )}
                        {b.status === "cancelled" && b.refundAmount > 0 && (
                          <span className="refund-tag">
                            Refunded {formatMoney(b.refundAmount)}
                          </span>
                        )}
                        {b.status === "confirmed" && (
                          <span className="refund-preview">
                            {refundTierHint(b.checkIn, todayUtc)}
                          </span>
                        )}
                      </div>

                      {isEditing && b.status === "confirmed" && (
                        <div className="move-editor">
                          <div className="date-row">
                            <label className="form-field">
                              <span>New check-in</span>
                              <input
                                type="date"
                                value={editCheckIn}
                                min={todayUtc}
                                onChange={(e) => setEditCheckIn(e.target.value)}
                              />
                            </label>
                            <label className="form-field">
                              <span>New check-out</span>
                              <input
                                type="date"
                                value={editCheckOut}
                                min={addDaysUtcStr(todayUtc, 1)}
                                onChange={(e) => setEditCheckOut(e.target.value)}
                              />
                            </label>
                          </div>
                          <div className="move-actions">
                            <button
                              type="button"
                              className="btn-primary-sm"
                              disabled={busy}
                              onClick={() => handleMoveSubmit(b.id)}
                            >
                              Save new dates
                            </button>
                            <button
                              type="button"
                              className="btn-ghost-sm"
                              disabled={busy}
                              onClick={() => setEditingId(null)}
                            >
                              Cancel edit
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="booking-card-actions">
                        {b.status === "held" && (
                          <button
                            type="button"
                            className="btn-primary-sm"
                            disabled={busy}
                            onClick={() => handleConfirmHold(b.id)}
                          >
                            Confirm hold
                          </button>
                        )}
                        {b.status === "confirmed" && !isEditing && (
                          <button
                            type="button"
                            className="btn-secondary-sm"
                            disabled={busy}
                            onClick={() => {
                              setEditingId(b.id);
                              setEditCheckIn(b.checkIn);
                              setEditCheckOut(b.checkOut);
                              setErrorMsg(null);
                            }}
                          >
                            Change dates
                          </button>
                        )}
                        {(b.status === "confirmed" ||
                          b.status === "held" ||
                          b.status === "waiting") && (
                          <button
                            type="button"
                            className="btn-danger-sm"
                            disabled={busy}
                            onClick={() => handleCancelBooking(b.id)}
                          >
                            {b.status === "waiting"
                              ? "Leave waitlist"
                              : "Cancel stay"}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
