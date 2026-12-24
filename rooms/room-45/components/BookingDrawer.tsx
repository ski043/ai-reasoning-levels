"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { RoomInfo } from "@/lib/booking/config";
import type { AvailabilityNight, Booking } from "@/lib/booking/service";

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
  room: RoomInfo | null;
  bookings: Booking[];
  onRefreshBookings: () => Promise<void>;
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

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTodayUtcStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtc(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function diffDaysUtc(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000
  );
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const remainingSec = Math.max(
    0,
    Math.ceil((new Date(expiresAtIso).getTime() - nowMs) / 1000)
  );
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

function estimateRefund(booking: Booking, todayUtc: string): number {
  if (booking.status !== "confirmed") return 0;
  const days = diffDaysUtc(todayUtc, booking.checkIn);
  if (days >= 7) return booking.totalPrice;
  if (days >= 2) return Math.floor(booking.totalPrice / 2);
  return 0;
}

export function BookingDrawer({
  open,
  onClose,
  room,
  bookings,
  onRefreshBookings,
}: BookingDrawerProps) {
  const todayUtc = getTodayUtcStr();
  const [activeTab, setActiveTab] = useState<"book" | "manage">("book");
  const [filter, setFilter] = useState<"active" | "waiting" | "all">("active");

  // Calendar month view (UTC year/month)
  const [viewYear, setViewYear] = useState(() => Number(todayUtc.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(
    () => Number(todayUtc.slice(5, 7)) - 1
  );
  const [availabilityMap, setAvailabilityMap] = useState<
    Record<string, boolean>
  >({});
  const [loadingAvail, setLoadingAvail] = useState(false);

  // New booking form state
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => addDaysUtc(todayUtc, 1));
  const [checkOut, setCheckOut] = useState(() => addDaysUtc(todayUtc, 3));
  const [pickingCheckout, setPickingCheckout] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Move dates inline state
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveCheckIn, setMoveCheckIn] = useState("");
  const [moveCheckOut, setMoveCheckOut] = useState("");
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  // Feedback banners
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Live 1-second clock for active hold countdowns
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchMonthAvailability = useCallback(
    async (year: number, month: number) => {
      setLoadingAvail(true);
      try {
        const firstOfMonth = new Date(Date.UTC(year, month, 1))
          .toISOString()
          .slice(0, 10);
        // Fetch 62 days so spans crossing into next month also have live availability
        const endDate = addDaysUtc(firstOfMonth, 62);
        const res = await fetch(
          `/api/availability?from=${encodeURIComponent(firstOfMonth)}&to=${encodeURIComponent(endDate)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { nights: AvailabilityNight[] };
        setAvailabilityMap((prev) => {
          const next = { ...prev };
          for (const n of data.nights) {
            next[n.date] = n.available;
          }
          return next;
        });
      } finally {
        setLoadingAvail(false);
      }
    },
    []
  );

  // Refresh availability & bookings whenever drawer opens or viewed month changes
  useEffect(() => {
    if (!open) return;
    void fetchMonthAvailability(viewYear, viewMonth);
    void onRefreshBookings();
  }, [open, viewYear, viewMonth, fetchMonthAvailability, onRefreshBookings]);

  // Also fetch availability covering selected checkIn..checkOut if outside current month
  useEffect(() => {
    if (!open || !checkIn || !checkOut || checkOut <= checkIn) return;
    const span = diffDaysUtc(checkIn, checkOut);
    if (span < 1 || span > 30) return;
    let missing = false;
    for (let i = 0; i < span; i++) {
      if (availabilityMap[addDaysUtc(checkIn, i)] === undefined) {
        missing = true;
        break;
      }
    }
    if (!missing) return;
    void (async () => {
      const res = await fetch(
        `/api/availability?from=${encodeURIComponent(checkIn)}&to=${encodeURIComponent(checkOut)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { nights: AvailabilityNight[] };
      setAvailabilityMap((prev) => {
        const next = { ...prev };
        for (const n of data.nights) {
          next[n.date] = n.available;
        }
        return next;
      });
    })();
  }, [open, checkIn, checkOut, availabilityMap]);

  // Tick every second while any booking is held, and auto-refresh right when a hold expires
  const heldBookings = useMemo(
    () => bookings.filter((b) => b.status === "held" && b.holdExpiresAt),
    [bookings]
  );

  useEffect(() => {
    if (!open || heldBookings.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const anyExpired = heldBookings.some(
        (b) => b.holdExpiresAt && new Date(b.holdExpiresAt).getTime() <= now
      );
      if (anyExpired) {
        void onRefreshBookings();
        void fetchMonthAvailability(viewYear, viewMonth);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    open,
    heldBookings,
    onRefreshBookings,
    fetchMonthAvailability,
    viewYear,
    viewMonth,
  ]);

  const stayInfo = useMemo(() => {
    if (!checkIn || !checkOut) {
      return { valid: false, nights: 0, totalPrice: 0, allAvailable: true };
    }
    const nights = diffDaysUtc(checkIn, checkOut);
    if (nights < 1 || nights > 30 || checkIn < todayUtc) {
      return { valid: false, nights, totalPrice: 0, allAvailable: true };
    }
    let allAvailable = true;
    for (let i = 0; i < nights; i++) {
      const d = addDaysUtc(checkIn, i);
      if (availabilityMap[d] === false) {
        allAvailable = false;
        break;
      }
    }
    const totalPrice = nights * (room?.pricePerNight ?? 0);
    return { valid: true, nights, totalPrice, allAvailable };
  }, [checkIn, checkOut, todayUtc, availabilityMap, room]);

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0)
    ).getUTCDate();
    const cells: Array<{ date: string; dayNum: number } | null> = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(viewMonth + 1).padStart(2, "0");
      const dd = String(d).padStart(2, "0");
      cells.push({ date: `${viewYear}-${mm}-${dd}`, dayNum: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const waitlistOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let pos = 1;
    for (const b of bookings) {
      if (b.status === "waiting") {
        map.set(b.id, pos++);
      }
    }
    return map;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    if (filter === "active") {
      return bookings.filter(
        (b) => b.status === "confirmed" || b.status === "held"
      );
    }
    if (filter === "waiting") {
      return bookings.filter((b) => b.status === "waiting");
    }
    return bookings;
  }, [bookings, filter]);

  const handleDayClick = (dateStr: string) => {
    if (dateStr < todayUtc) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!pickingCheckout || dateStr <= checkIn) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
      setPickingCheckout(true);
    } else {
      const span = diffDaysUtc(checkIn, dateStr);
      if (span > 30) {
        setErrorMsg("A stay can be at most 30 nights long.");
        return;
      }
      setCheckOut(dateStr);
      setPickingCheckout(false);
    }
  };

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  };

  const refreshAll = async () => {
    await Promise.all([
      onRefreshBookings(),
      fetchMonthAvailability(viewYear, viewMonth),
    ]);
  };

  const handleCreateBooking = async (mode: "confirm" | "hold" | "waitlist") => {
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
      setPickingCheckout(false);
      await refreshAll();

      if (created.status === "held") {
        setSuccessMsg(
          `Room held for ${created.guestName} (${created.checkIn} to ${created.checkOut}). Confirm it in Reservations before the timer runs out.`
        );
        setActiveTab("manage");
        setFilter("active");
      } else if (created.status === "waiting") {
        setSuccessMsg(
          `${created.guestName} joined the waiting list for ${created.checkIn} to ${created.checkOut}. You will be confirmed automatically in order if those nights open.`
        );
        setActiveTab("manage");
        setFilter("waiting");
      } else {
        setSuccessMsg(
          `Booking confirmed for ${created.guestName} (${created.checkIn} to ${created.checkOut}, ${formatCents(created.totalPrice)}).`
        );
        setActiveTab("manage");
        setFilter("active");
      }
    } catch {
      setErrorMsg("Network error while reaching the booking desk.");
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
      } else {
        const b = data as Booking;
        setSuccessMsg(
          `Hold confirmed for ${b.guestName} (${b.checkIn} to ${b.checkOut}).`
        );
      }
      await refreshAll();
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
        body: JSON.stringify({
          checkIn: moveCheckIn,
          checkOut: moveCheckOut,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not change stay dates.");
      } else {
        const b = data as Booking;
        setMovingId(null);
        setSuccessMsg(
          `Stay moved to ${b.checkIn} – ${b.checkOut} (updated total ${formatCents(b.totalPrice)}).`
        );
      }
      await refreshAll();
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
      } else {
        const b = data as Booking;
        setConfirmCancelId(null);
        setMovingId(null);
        const refundNote =
          b.refundAmount > 0
            ? ` Refund issued: ${formatCents(b.refundAmount)}.`
            : "";
        setSuccessMsg(`Cancelled reservation for ${b.guestName}.${refundNote}`);
      }
      await refreshAll();
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const activeCount = bookings.filter(
    (b) => b.status === "confirmed" || b.status === "held"
  ).length;
  const waitingCount = bookings.filter((b) => b.status === "waiting").length;

  return (
    <div
      className="drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Suite 45 Concierge and Booking Desk"
    >
      <div className="drawer-panel">
        <div className="drawer-header">
          <div>
            <h2 className="drawer-title">
              {room?.name ?? "Suite 45 — The Bathysphere Observatory"}
            </h2>
            <p className="drawer-price-line">
              {room ? `${formatCents(room.pricePerNight)} per night` : "Loading rate..."}
            </p>
            {room && <p className="drawer-desc">{room.description}</p>}
          </div>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close booking desk"
          >
            ×
          </button>
        </div>

        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${activeTab === "book" ? "drawer-tab-active" : ""}`}
            onClick={() => {
              setActiveTab("book");
              setErrorMsg(null);
            }}
          >
            Availability &amp; Book
          </button>
          <button
            type="button"
            className={`drawer-tab ${activeTab === "manage" ? "drawer-tab-active" : ""}`}
            onClick={() => {
              setActiveTab("manage");
              setErrorMsg(null);
              void refreshAll();
            }}
          >
            Reservations &amp; Waitlist
            {activeCount + waitingCount > 0 && (
              <span className="hud-pill-badge">
                {activeCount + waitingCount}
              </span>
            )}
          </button>
        </div>

        <div className="drawer-body">
          {errorMsg && <div className="banner banner-error">{errorMsg}</div>}
          {successMsg && (
            <div className="banner banner-success">{successMsg}</div>
          )}

          {activeTab === "book" ? (
            <>
              <div className="calendar-card">
                <div className="calendar-nav">
                  <button
                    type="button"
                    className="cal-nav-btn"
                    onClick={() => stepMonth(-1)}
                    aria-label="Previous month"
                  >
                    ‹
                  </button>
                  <span className="calendar-month">
                    {MONTH_NAMES[viewMonth]} {viewYear}
                    {loadingAvail ? " · updating..." : ""}
                  </span>
                  <button
                    type="button"
                    className="cal-nav-btn"
                    onClick={() => stepMonth(1)}
                    aria-label="Next month"
                  >
                    ›
                  </button>
                </div>

                <div className="calendar-weekdays">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="calendar-weekday">
                      {w}
                    </div>
                  ))}
                </div>

                <div className="calendar-grid">
                  {calendarCells.map((cell, idx) => {
                    if (!cell) {
                      return <div key={`empty-${idx}`} />;
                    }
                    const isPast = cell.date < todayUtc;
                    const isToday = cell.date === todayUtc;
                    const isBooked = availabilityMap[cell.date] === false;
                    const isInStay =
                      checkIn &&
                      checkOut &&
                      cell.date >= checkIn &&
                      cell.date < checkOut;
                    const isCheckOutDay = Boolean(
                      checkOut && cell.date === checkOut
                    );

                    const classes = ["cal-day"];
                    if (isPast) classes.push("cal-day-past");
                    else if (isInStay) classes.push("cal-day-in-stay");
                    else if (isCheckOutDay) classes.push("cal-day-checkout");
                    else if (isBooked) classes.push("cal-day-booked");
                    if (isToday) classes.push("cal-day-today");

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        disabled={isPast}
                        className={classes.join(" ")}
                        onClick={() => handleDayClick(cell.date)}
                        title={
                          isPast
                            ? `${cell.date} (past)`
                            : isBooked
                              ? `${cell.date} (occupied — waitlist eligible)`
                              : `${cell.date} (available)`
                        }
                      >
                        {cell.dayNum}
                      </button>
                    );
                  })}
                </div>

                <div className="calendar-legend">
                  <span className="legend-item">
                    <span
                      className="legend-swatch"
                      style={{
                        background: "rgba(255,255,255,0.08)",
                        border: "1px solid rgba(255,255,255,0.18)",
                      }}
                    />
                    Available
                  </span>
                  <span className="legend-item">
                    <span
                      className="legend-swatch"
                      style={{
                        background: "rgba(232,69,82,0.28)",
                        border: "1px solid rgba(232,69,82,0.5)",
                      }}
                    />
                    Booked / Held
                  </span>
                  <span className="legend-item">
                    <span
                      className="legend-swatch"
                      style={{
                        background: "rgba(223,178,100,0.42)",
                        border: "1px solid #f5d491",
                      }}
                    />
                    Selected nights
                  </span>
                  <span className="legend-item">
                    <span
                      className="legend-swatch"
                      style={{
                        background: "rgba(90,232,245,0.2)",
                        border: "1px dashed #5ae8f5",
                      }}
                    />
                    Check-out day
                  </span>
                </div>
              </div>

              <div className="form-section">
                <div className="field">
                  <label className="field-label" htmlFor="guest-name-input">
                    Guest name
                  </label>
                  <input
                    id="guest-name-input"
                    type="text"
                    className="field-input"
                    placeholder="Ada Lovelace"
                    maxLength={100}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                  />
                </div>

                <div className="field-row">
                  <div className="field">
                    <label className="field-label" htmlFor="checkin-input">
                      Check-in (UTC)
                    </label>
                    <input
                      id="checkin-input"
                      type="date"
                      className="field-input"
                      min={todayUtc}
                      value={checkIn}
                      onChange={(e) => {
                        setCheckIn(e.target.value);
                        setPickingCheckout(false);
                      }}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="checkout-input">
                      Check-out (UTC)
                    </label>
                    <input
                      id="checkout-input"
                      type="date"
                      className="field-input"
                      min={addDaysUtc(todayUtc, 1)}
                      value={checkOut}
                      onChange={(e) => {
                        setCheckOut(e.target.value);
                        setPickingCheckout(false);
                      }}
                    />
                  </div>
                </div>

                <div className="summary-box">
                  {stayInfo.valid ? (
                    <>
                      <div className="summary-row">
                        <span>
                          {stayInfo.nights}{" "}
                          {stayInfo.nights === 1 ? "night" : "nights"} ·{" "}
                          {checkIn} to {checkOut}
                        </span>
                        <span className="summary-total">
                          {formatCents(stayInfo.totalPrice)}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: "12px",
                          color: stayInfo.allAvailable ? "#7bf2cd" : "#f4a4ac",
                        }}
                      >
                        {stayInfo.allAvailable
                          ? "All selected nights are open. Check-out day stays free for the next guest."
                          : "One or more selected nights are currently taken — you can join the waiting list."}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: "12.5px", color: "#f4a4ac" }}>
                      Select a stay of 1 to 30 nights starting today ({todayUtc})
                      or later.
                    </div>
                  )}
                </div>

                <div className="action-row">
                  {stayInfo.allAvailable ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={submitting}
                        onClick={() => void handleCreateBooking("confirm")}
                      >
                        {submitting ? "Working..." : "Confirm booking"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={submitting}
                        onClick={() => void handleCreateBooking("hold")}
                      >
                        Hold room
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-aqua"
                      disabled={submitting}
                      onClick={() => void handleCreateBooking("waitlist")}
                    >
                      {submitting ? "Working..." : "Join waiting list"}
                    </button>
                  )}
                </div>

                <p className="policy-note" style={{ margin: 0 }}>
                  Cancellation refunds for confirmed stays: 7+ days before
                  check-in receives a 100% refund; 2–6 days receives 50%; 0–1
                  days is non-refundable. Released nights automatically confirm
                  waiting guests in order.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="filter-row">
                <button
                  type="button"
                  className={`filter-pill ${filter === "active" ? "filter-pill-active" : ""}`}
                  onClick={() => setFilter("active")}
                >
                  Active ({activeCount})
                </button>
                <button
                  type="button"
                  className={`filter-pill ${filter === "waiting" ? "filter-pill-active" : ""}`}
                  onClick={() => setFilter("waiting")}
                >
                  Waiting list ({waitingCount})
                </button>
                <button
                  type="button"
                  className={`filter-pill ${filter === "all" ? "filter-pill-active" : ""}`}
                  onClick={() => setFilter("all")}
                >
                  All history ({bookings.length})
                </button>
              </div>

              {filteredBookings.length === 0 ? (
                <div className="empty-state">
                  No reservations in this view yet. Pick dates in the
                  Availability tab to book, hold, or join the waiting list.
                </div>
              ) : (
                filteredBookings.map((b) => {
                  const nights = diffDaysUtc(b.checkIn, b.checkOut);
                  const queuePos = waitlistOrderMap.get(b.id);
                  const isMoving = movingId === b.id;
                  const isConfirmingCancel = confirmCancelId === b.id;
                  const previewRefund = estimateRefund(b, todayUtc);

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
                        <span className={`status-badge status-${b.status}`}>
                          {b.status === "waiting" && queuePos
                            ? `Waiting #${queuePos}`
                            : b.status.charAt(0).toUpperCase() +
                              b.status.slice(1)}
                        </span>
                      </div>

                      <div className="booking-meta">
                        <span className="booking-price">
                          {formatCents(b.totalPrice)}
                        </span>
                        <span>
                          {b.status === "held" && b.holdExpiresAt
                            ? `Hold expires in ${formatCountdown(b.holdExpiresAt, nowMs)}`
                            : b.status === "cancelled"
                              ? b.refundAmount > 0
                                ? `Refunded ${formatCents(b.refundAmount)}`
                                : "Cancelled · no refund"
                              : b.status === "expired"
                                ? "Hold timed out"
                                : `Ref ${b.id}`}
                        </span>
                      </div>

                      {b.status === "held" && (
                        <div className="action-row">
                          <button
                            type="button"
                            className="btn btn-gold btn-sm"
                            disabled={submitting}
                            onClick={() => void handleConfirmHold(b.id)}
                          >
                            Confirm hold
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={submitting}
                            onClick={() => void handleCancelBooking(b.id)}
                          >
                            Release hold
                          </button>
                        </div>
                      )}

                      {b.status === "confirmed" && !isMoving && !isConfirmingCancel && (
                        <div className="action-row">
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={submitting}
                            onClick={() => {
                              setMovingId(b.id);
                              setMoveCheckIn(b.checkIn);
                              setMoveCheckOut(b.checkOut);
                              setConfirmCancelId(null);
                              setErrorMsg(null);
                            }}
                          >
                            Change dates
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={submitting}
                            onClick={() => {
                              setConfirmCancelId(b.id);
                              setMovingId(null);
                              setErrorMsg(null);
                            }}
                          >
                            Cancel stay
                          </button>
                        </div>
                      )}

                      {b.status === "waiting" && (
                        <div className="action-row">
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={submitting}
                            onClick={() => void handleCancelBooking(b.id)}
                          >
                            Leave waiting list
                          </button>
                        </div>
                      )}

                      {isMoving && (
                        <div className="move-editor">
                          <div className="field-row">
                            <div className="field">
                              <label className="field-label">New check-in</label>
                              <input
                                type="date"
                                className="field-input"
                                min={todayUtc}
                                value={moveCheckIn}
                                onChange={(e) => setMoveCheckIn(e.target.value)}
                              />
                            </div>
                            <div className="field">
                              <label className="field-label">
                                New check-out
                              </label>
                              <input
                                type="date"
                                className="field-input"
                                min={addDaysUtc(todayUtc, 1)}
                                value={moveCheckOut}
                                onChange={(e) =>
                                  setMoveCheckOut(e.target.value)
                                }
                              />
                            </div>
                          </div>
                          {moveCheckIn &&
                            moveCheckOut &&
                            moveCheckOut > moveCheckIn &&
                            room && (
                              <div className="policy-note">
                                Updated total:{" "}
                                <strong style={{ color: "#f5d491" }}>
                                  {formatCents(
                                    diffDaysUtc(moveCheckIn, moveCheckOut) *
                                      room.pricePerNight
                                  )}
                                </strong>
                              </div>
                            )}
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-gold btn-sm"
                              disabled={submitting}
                              onClick={() => void handleSaveMove(b.id)}
                            >
                              Save new dates
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setMovingId(null)}
                            >
                              Back
                            </button>
                          </div>
                        </div>
                      )}

                      {isConfirmingCancel && (
                        <div className="move-editor">
                          <div className="policy-note" style={{ color: "#f3ecdf" }}>
                            Cancel stay for <strong>{b.guestName}</strong>?
                            Estimated refund:{" "}
                            <strong style={{ color: "#7bf2cd" }}>
                              {formatCents(previewRefund)}
                            </strong>
                            . Freed nights will be offered to the waiting list
                            immediately.
                          </div>
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={submitting}
                              onClick={() => void handleCancelBooking(b.id)}
                            >
                              Confirm cancellation
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setConfirmCancelId(null)}
                            >
                              Keep stay
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
