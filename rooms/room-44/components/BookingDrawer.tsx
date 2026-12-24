"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  Booking,
  BookingStatus,
  NightAvailability,
  RoomInfo,
} from "@/lib/booking/service";

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
  onBookingsCountChange?: (activeCount: number) => void;
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtc(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysUtc(fromStr: string, toStr: string): number {
  const [y1, m1, d1] = fromStr.split("-").map(Number);
  const [y2, m2, d2] = toStr.split("-").map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((ms2 - ms1) / 86_400_000);
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCountdown(expiresIso: string | null, nowMs: number): string {
  if (!expiresIso) return "";
  const remaining = Math.max(0, Math.ceil((Date.parse(expiresIso) - nowMs) / 1000));
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getMonthRange(year: number, monthIndex: number): {
  from: string;
  to: string;
  daysInMonth: number;
  firstWeekday: number;
  label: string;
} {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const nextMonth = new Date(Date.UTC(year, monthIndex + 1, 1));
  const from = first.toISOString().slice(0, 10);
  const to = nextMonth.toISOString().slice(0, 10);
  const daysInMonth = diffDaysUtc(from, to);
  const firstWeekday = first.getUTCDay();
  const label = first.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return { from, to, daysInMonth, firstWeekday, label };
}

const STATUS_STYLES: Record<BookingStatus, { bg: string; border: string; text: string; label: string }> = {
  confirmed: {
    bg: "rgba(18, 128, 114, 0.24)",
    border: "rgba(56, 224, 200, 0.45)",
    text: "#7ef5e4",
    label: "Confirmed",
  },
  held: {
    bg: "rgba(196, 138, 36, 0.24)",
    border: "rgba(240, 190, 88, 0.5)",
    text: "#f8d58b",
    label: "Held",
  },
  waiting: {
    bg: "rgba(74, 114, 214, 0.24)",
    border: "rgba(128, 168, 255, 0.45)",
    text: "#a9c7ff",
    label: "Waiting list",
  },
  cancelled: {
    bg: "rgba(164, 62, 62, 0.2)",
    border: "rgba(220, 112, 112, 0.35)",
    text: "#f0a6a6",
    label: "Cancelled",
  },
  expired: {
    bg: "rgba(110, 122, 134, 0.22)",
    border: "rgba(155, 170, 184, 0.32)",
    text: "#b8c5d0",
    label: "Expired",
  },
};

export function BookingDrawer({
  open,
  onClose,
  onBookingsCountChange,
}: BookingDrawerProps) {
  const todayUtc = getTodayUtc();
  const initialDate = useMemo(() => new Date(), []);

  const [activeTab, setActiveTab] = useState<"reserve" | "manage">("reserve");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, boolean>>({});
  const [calYear, setCalYear] = useState<number>(initialDate.getUTCFullYear());
  const [calMonth, setCalMonth] = useState<number>(initialDate.getUTCMonth());

  // Reservation form state
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => addDaysUtc(todayUtc, 1));
  const [checkOut, setCheckOut] = useState(() => addDaysUtc(todayUtc, 3));
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Manage bookings state
  const [statusFilter, setStatusFilter] = useState<"all" | BookingStatus>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const monthInfo = useMemo(
    () => getMonthRange(calYear, calMonth),
    [calYear, calMonth]
  );

  const fetchRoom = useCallback(async () => {
    try {
      const res = await fetch("/api/room", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as RoomInfo;
        setRoom(data);
      }
    } catch {
      // Ignore silent background load error
    }
  }, []);

  const fetchBookings = useCallback(async () => {
    try {
      const res = await fetch("/api/bookings", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { bookings: Booking[] };
        setBookings(data.bookings);
        const activeCount = data.bookings.filter(
          (b) => b.status === "confirmed" || b.status === "held" || b.status === "waiting"
        ).length;
        onBookingsCountChange?.(activeCount);
      }
    } catch {
      // Ignore silent background load error
    }
  }, [onBookingsCountChange]);

  const fetchAvailability = useCallback(
    async (fromDate: string, toDate: string) => {
      try {
        const res = await fetch(
          `/api/availability?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = (await res.json()) as { nights: NightAvailability[] };
          setAvailabilityMap((prev) => {
            const next = { ...prev };
            for (const n of data.nights) {
              next[n.date] = n.available;
            }
            return next;
          });
        }
      } catch {
        // Ignore silent background load error
      }
    },
    []
  );

  const refreshAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      fetchRoom(),
      fetchBookings(),
      fetchAvailability(monthInfo.from, monthInfo.to),
    ]);
    setLoading(false);
  }, [fetchRoom, fetchBookings, fetchAvailability, monthInfo.from, monthInfo.to]);

  useEffect(() => {
    fetchRoom();
    fetchBookings();
  }, [fetchRoom, fetchBookings]);

  useEffect(() => {
    if (open) {
      refreshAll();
    }
  }, [open, refreshAll]);

  useEffect(() => {
    if (open) {
      fetchAvailability(monthInfo.from, monthInfo.to);
    }
  }, [open, monthInfo.from, monthInfo.to, fetchAvailability]);

  // Live 1-second timer for active holds, auto-refreshing immediately when any hold expires
  const hasActiveHold = useMemo(
    () => bookings.some((b) => b.status === "held"),
    [bookings]
  );

  useEffect(() => {
    if (!hasActiveHold) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const anyExpired = bookings.some(
        (b) => b.status === "held" && b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= now
      );
      if (anyExpired) {
        fetchBookings();
        fetchAvailability(monthInfo.from, monthInfo.to);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasActiveHold, bookings, fetchBookings, fetchAvailability, monthInfo.from, monthInfo.to]);

  const stayNights = useMemo(() => {
    if (!checkIn || !checkOut) return 0;
    return diffDaysUtc(checkIn, checkOut);
  }, [checkIn, checkOut]);

  const selectionHasConflict = useMemo(() => {
    if (stayNights < 1 || stayNights > 30) return false;
    for (let i = 0; i < stayNights; i++) {
      const d = addDaysUtc(checkIn, i);
      if (availabilityMap[d] === false) return true;
    }
    return false;
  }, [checkIn, stayNights, availabilityMap]);

  const handleCalendarDayClick = (dateStr: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    if (dateStr < todayUtc) return;

    if (!checkIn || (checkIn && checkOut && diffDaysUtc(checkIn, checkOut) > 0 && dateStr <= checkIn)) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
    } else if (dateStr > checkIn) {
      const span = diffDaysUtc(checkIn, dateStr);
      if (span > 30) {
        setCheckIn(dateStr);
        setCheckOut(addDaysUtc(dateStr, 1));
      } else {
        setCheckOut(dateStr);
      }
    }
  };

  const handleCreateBooking = async (mode: "confirm" | "hold" | "waitlist") => {
    setErrorMsg(null);
    setNoticeMsg(null);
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
        setErrorMsg(data.error || "Could not complete reservation.");
        return;
      }

      const created = data as Booking;
      if (created.status === "held") {
        setNoticeMsg(
          `Hold placed for ${created.guestName} (${created.checkIn} to ${created.checkOut}). Confirm before it expires.`
        );
      } else if (created.status === "waiting") {
        setNoticeMsg(
          `${created.guestName} added to the waiting list for ${created.checkIn} to ${created.checkOut}.`
        );
      } else {
        setNoticeMsg(
          `Reservation confirmed for ${created.guestName} (${created.checkIn} to ${created.checkOut}) — ${formatCents(created.totalPrice)}.`
        );
      }
      setGuestName("");
      await Promise.all([
        fetchBookings(),
        fetchAvailability(monthInfo.from, monthInfo.to),
      ]);
      setActiveTab("manage");
    } catch {
      setErrorMsg("Network error communicating with the booking desk.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyBookingId(id);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not confirm hold.");
      } else {
        const b = data as Booking;
        setNoticeMsg(`Hold confirmed for ${b.guestName} (${b.checkIn} to ${b.checkOut}).`);
      }
      await Promise.all([
        fetchBookings(),
        fetchAvailability(monthInfo.from, monthInfo.to),
      ]);
    } catch {
      setErrorMsg("Network error confirming hold.");
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleSaveMove = async (id: string) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyBookingId(id);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: editCheckIn, checkOut: editCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not change stay dates.");
        return;
      }
      const b = data as Booking;
      setNoticeMsg(
        `Updated stay for ${b.guestName} to ${b.checkIn} – ${b.checkOut} (${formatCents(b.totalPrice)}).`
      );
      setEditingId(null);
      await Promise.all([
        fetchBookings(),
        fetchAvailability(monthInfo.from, monthInfo.to),
      ]);
    } catch {
      setErrorMsg("Network error updating booking dates.");
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleCancelBooking = async (booking: Booking) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    setBusyBookingId(booking.id);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not cancel booking.");
      } else {
        const cancelled = data as Booking;
        const refundNote =
          cancelled.refundAmount > 0
            ? ` Refund issued: ${formatCents(cancelled.refundAmount)}.`
            : " No refund applicable.";
        setNoticeMsg(
          `Cancelled stay for ${cancelled.guestName}.${
            booking.status === "confirmed" ? refundNote : ""
          }`
        );
      }
      await Promise.all([
        fetchBookings(),
        fetchAvailability(monthInfo.from, monthInfo.to),
      ]);
    } catch {
      setErrorMsg("Network error cancelling booking.");
    } finally {
      setBusyBookingId(null);
    }
  };

  const filteredBookings = useMemo(() => {
    if (statusFilter === "all") return bookings;
    return bookings.filter((b) => b.status === statusFilter);
  }, [bookings, statusFilter]);

  const waitlistOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 1;
    for (const b of bookings) {
      if (b.status === "waiting") {
        map.set(b.id, idx++);
      }
    }
    return map;
  }, [bookings]);

  if (!open) return null;

  const estimatedTotal =
    room && stayNights >= 1 && stayNights <= 30
      ? stayNights * room.pricePerNight
      : null;

  return (
    <div
      className="booking-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Suite 44 booking desk"
    >
      <div className="booking-drawer">
        {/* Header */}
        <div className="drawer-header">
          <div>
            <h2 className="drawer-title">
              {room ? room.name : "Suite 44 — The Bathysphere Conservatory"}
            </h2>
            <p className="drawer-subtitle">
              {room
                ? `${formatCents(room.pricePerNight)} per night • Depth 3,840 m`
                : "Loading suite rate…"}
            </p>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            aria-label="Close booking desk"
          >
            ✕
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${activeTab === "reserve" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("reserve");
              setErrorMsg(null);
            }}
          >
            Availability & reserve
          </button>
          <button
            type="button"
            className={`drawer-tab ${activeTab === "manage" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("manage");
              setErrorMsg(null);
              fetchBookings();
            }}
          >
            Bookings & waitlist ({bookings.length})
          </button>
        </div>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="drawer-banner error" role="alert">
            {errorMsg}
          </div>
        )}
        {noticeMsg && (
          <div className="drawer-banner success" role="status">
            {noticeMsg}
          </div>
        )}

        {/* Content */}
        <div className="drawer-body">
          {activeTab === "reserve" ? (
            <div className="reserve-view">
              {room && <p className="room-desc">{room.description}</p>}

              {/* Interactive Monthly Availability Calendar */}
              <div className="calendar-card">
                <div className="calendar-header">
                  <button
                    type="button"
                    className="cal-nav-btn"
                    onClick={() => {
                      if (calMonth === 0) {
                        setCalYear((y) => y - 1);
                        setCalMonth(11);
                      } else {
                        setCalMonth((m) => m - 1);
                      }
                    }}
                  >
                    ‹ Prev
                  </button>
                  <span className="cal-month-label">{monthInfo.label}</span>
                  <button
                    type="button"
                    className="cal-nav-btn"
                    onClick={() => {
                      if (calMonth === 11) {
                        setCalYear((y) => y + 1);
                        setCalMonth(0);
                      } else {
                        setCalMonth((m) => m + 1);
                      }
                    }}
                  >
                    Next ›
                  </button>
                </div>

                <div className="cal-weekdays">
                  {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                    <span key={d}>{d}</span>
                  ))}
                </div>

                <div className="cal-grid">
                  {Array.from({ length: monthInfo.firstWeekday }).map((_, i) => (
                    <span key={`pad-${i}`} className="cal-pad" />
                  ))}
                  {Array.from({ length: monthInfo.daysInMonth }).map((_, idx) => {
                    const dayNum = idx + 1;
                    const dateStr = `${calYear}-${String(calMonth + 1).padStart(
                      2,
                      "0"
                    )}-${String(dayNum).padStart(2, "0")}`;
                    const isPast = dateStr < todayUtc;
                    const avail = availabilityMap[dateStr];
                    const isCheckIn = dateStr === checkIn;
                    const isCheckOut = dateStr === checkOut;
                    const isInStay =
                      checkIn && checkOut && dateStr >= checkIn && dateStr < checkOut;

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={isPast}
                        onClick={() => handleCalendarDayClick(dateStr)}
                        title={
                          isPast
                            ? "Past date"
                            : avail === false
                              ? `${dateStr}: Booked or held (eligible for waitlist)`
                              : `${dateStr}: Available`
                        }
                        className={[
                          "cal-day",
                          isPast ? "past" : "",
                          avail === false ? "unavailable" : "available",
                          isInStay ? "in-stay" : "",
                          isCheckIn ? "check-in" : "",
                          isCheckOut ? "check-out" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        <span>{dayNum}</span>
                        {!isPast && (
                          <span
                            className={`cal-dot ${
                              avail === false ? "taken" : "free"
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="cal-legend">
                  <span>
                    <i className="legend-dot free" /> Available night
                  </span>
                  <span>
                    <i className="legend-dot taken" /> Booked / held
                  </span>
                  <span>Check-out day is free for the next guest</span>
                </div>
              </div>

              {/* Stay Form */}
              <div className="form-card">
                <label className="field-label">
                  Guest name
                  <input
                    type="text"
                    className="field-input"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="e.g. Captain Nemo"
                    maxLength={100}
                  />
                </label>

                <div className="date-row">
                  <label className="field-label">
                    Check-in (UTC)
                    <input
                      type="date"
                      className="field-input"
                      value={checkIn}
                      min={todayUtc}
                      onChange={(e) => setCheckIn(e.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    Check-out (UTC)
                    <input
                      type="date"
                      className="field-input"
                      value={checkOut}
                      min={addDaysUtc(checkIn || todayUtc, 1)}
                      onChange={(e) => setCheckOut(e.target.value)}
                    />
                  </label>
                </div>

                <div className="price-summary">
                  <div>
                    <span className="summary-label">
                      {stayNights > 0
                        ? `${stayNights} ${stayNights === 1 ? "night" : "nights"}`
                        : "Select valid dates"}
                    </span>
                    {selectionHasConflict && (
                      <span className="conflict-note">
                        Some selected nights are taken — join the waiting list to be
                        auto-confirmed first when they open.
                      </span>
                    )}
                  </div>
                  <div className="summary-price">
                    {estimatedTotal !== null ? formatCents(estimatedTotal) : "—"}
                  </div>
                </div>

                <div className="action-row">
                  {!selectionHasConflict ? (
                    <>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={submitting}
                        onClick={() => handleCreateBooking("confirm")}
                      >
                        {submitting ? "Booking…" : "Book stay"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={submitting}
                        onClick={() => handleCreateBooking("hold")}
                      >
                        Hold room
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn-waitlist"
                      disabled={submitting}
                      onClick={() => handleCreateBooking("waitlist")}
                    >
                      {submitting ? "Joining…" : "Join waiting list"}
                    </button>
                  )}
                </div>

                <p className="policy-note">
                  Cancellation policy for confirmed stays: 7+ days before check-in =
                  full refund; 2–6 days = 50% refund; 0–1 days = no refund.
                </p>
              </div>
            </div>
          ) : (
            <div className="manage-view">
              {/* Filter Bar */}
              <div className="filter-bar">
                {(
                  ["all", "confirmed", "held", "waiting", "cancelled", "expired"] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    className={`filter-pill ${statusFilter === st ? "active" : ""}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st === "all" ? "All" : STATUS_STYLES[st].label}
                  </button>
                ))}
                <button
                  type="button"
                  className="filter-refresh"
                  onClick={() => refreshAll()}
                  disabled={loading}
                >
                  {loading ? "Syncing…" : "Refresh"}
                </button>
              </div>

              {filteredBookings.length === 0 ? (
                <div className="empty-state">
                  No bookings in this view yet. Reserve Suite 44 or place a hold from
                  the availability tab.
                </div>
              ) : (
                <div className="booking-list">
                  {filteredBookings.map((b) => {
                    const style = STATUS_STYLES[b.status];
                    const nights = diffDaysUtc(b.checkIn, b.checkOut);
                    const isEditing = editingId === b.id;
                    const isBusy = busyBookingId === b.id;
                    const waitPos = waitlistOrderMap.get(b.id);

                    return (
                      <div key={b.id} className="booking-card">
                        <div className="booking-card-top">
                          <div>
                            <div className="booking-guest">{b.guestName}</div>
                            <div className="booking-dates">
                              {b.checkIn} → {b.checkOut} ({nights}{" "}
                              {nights === 1 ? "night" : "nights"})
                            </div>
                          </div>
                          <span
                            className="status-badge"
                            style={{
                              background: style.bg,
                              borderColor: style.border,
                              color: style.text,
                            }}
                          >
                            {style.label}
                            {waitPos ? ` #${waitPos}` : ""}
                          </span>
                        </div>

                        <div className="booking-meta">
                          <span>Total: {formatCents(b.totalPrice)}</span>
                          {b.status === "held" && b.holdExpiresAt && (
                            <span className="hold-timer">
                              Expires in {formatCountdown(b.holdExpiresAt, nowMs)}
                            </span>
                          )}
                          {b.status === "cancelled" && b.refundAmount > 0 && (
                            <span className="refund-tag">
                              Refunded: {formatCents(b.refundAmount)}
                            </span>
                          )}
                          <span className="booking-id">{b.id}</span>
                        </div>

                        {isEditing && (
                          <div className="edit-dates-box">
                            <div className="date-row">
                              <label className="field-label">
                                New check-in
                                <input
                                  type="date"
                                  className="field-input"
                                  value={editCheckIn}
                                  min={todayUtc}
                                  onChange={(e) => setEditCheckIn(e.target.value)}
                                />
                              </label>
                              <label className="field-label">
                                New check-out
                                <input
                                  type="date"
                                  className="field-input"
                                  value={editCheckOut}
                                  min={addDaysUtc(editCheckIn || todayUtc, 1)}
                                  onChange={(e) => setEditCheckOut(e.target.value)}
                                />
                              </label>
                            </div>
                            <div className="edit-actions">
                              <button
                                type="button"
                                className="btn-primary small"
                                disabled={isBusy}
                                onClick={() => handleSaveMove(b.id)}
                              >
                                {isBusy ? "Saving…" : "Save new dates"}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost small"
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
                              className="btn-primary small"
                              disabled={isBusy}
                              onClick={() => handleConfirmHold(b.id)}
                            >
                              Confirm hold
                            </button>
                          )}

                          {b.status === "confirmed" && !isEditing && (
                            <button
                              type="button"
                              className="btn-secondary small"
                              disabled={isBusy}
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
                              className="btn-danger small"
                              disabled={isBusy}
                              onClick={() => handleCancelBooking(b)}
                            >
                              {b.status === "waiting"
                                ? "Leave waitlist"
                                : "Cancel booking"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
