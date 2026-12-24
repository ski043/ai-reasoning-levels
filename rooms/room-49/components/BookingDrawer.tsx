"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { AvailabilityNight, Booking } from "@/lib/booking-service";
import type { RoomDetails } from "@/lib/room-config";

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
  room: RoomDetails | null;
  bookings: Booking[];
  onRefreshBookings: () => Promise<void>;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getTodayUtcString(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtc(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysUtc(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round(
    (Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000
  );
}

function monthBoundsUtc(year: number, monthIndex: number): {
  from: string;
  to: string;
  firstWeekday: number;
  daysInMonth: number;
  title: string;
} {
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const next = new Date(Date.UTC(year, monthIndex + 1, 1));
  const daysInMonth = Math.round(
    (next.getTime() - start.getTime()) / 86_400_000
  );
  const title = start.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return {
    from: start.toISOString().slice(0, 10),
    to: next.toISOString().slice(0, 10),
    firstWeekday: start.getUTCDay(),
    daysInMonth,
    title,
  };
}

function formatCountdown(expiresAt: string | null, nowMs: number): string {
  if (!expiresAt) return "";
  const remainingSec = Math.max(
    0,
    Math.ceil((new Date(expiresAt).getTime() - nowMs) / 1000)
  );
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${secs}s`;
}

function computeRefundPreview(booking: Booking, todayUtc: string): {
  amount: number;
  label: string;
} {
  if (booking.status !== "confirmed") {
    return { amount: 0, label: "No charge to refund" };
  }
  const days = diffDaysUtc(todayUtc, booking.checkIn);
  if (days >= 7) {
    return {
      amount: booking.totalPrice,
      label: `Full refund (${days} days until check-in)`,
    };
  }
  if (days >= 2) {
    return {
      amount: Math.floor(booking.totalPrice / 2),
      label: `50% refund (${days} days until check-in)`,
    };
  }
  return {
    amount: 0,
    label: `No refund (${Math.max(0, days)} day${days === 1 ? "" : "s"} until check-in)`,
  };
}

export function BookingDrawer({
  open,
  onClose,
  room,
  bookings,
  onRefreshBookings,
}: BookingDrawerProps) {
  const todayUtc = getTodayUtcString();
  const [tab, setTab] = useState<"reserve" | "ledger">("reserve");
  const [calYear, setCalYear] = useState(() => Number(todayUtc.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(todayUtc.slice(5, 7)) - 1);

  const [availabilityMap, setAvailabilityMap] = useState<Map<string, boolean>>(
    () => new Map()
  );
  const [loadingAvail, setLoadingAvail] = useState(false);

  // Reservation form state
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(() => addDaysUtc(todayUtc, 1));
  const [checkOut, setCheckOut] = useState(() => addDaysUtc(todayUtc, 3));
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  // Ledger state
  const [filter, setFilter] = useState<"all" | "active" | "waiting" | "history">(
    "all"
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const monthInfo = useMemo(
    () => monthBoundsUtc(calYear, calMonth),
    [calYear, calMonth]
  );

  const fetchAvailability = useCallback(async () => {
    setLoadingAvail(true);
    try {
      // Fetch current displayed month + 31 days ahead so cross-month selections always know status
      const rangeEnd = addDaysUtc(monthInfo.to, 31);
      const res = await fetch(
        `/api/availability?from=${encodeURIComponent(monthInfo.from)}&to=${encodeURIComponent(rangeEnd)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = (await res.json()) as { nights: AvailabilityNight[] };
        const map = new Map<string, boolean>();
        for (const n of data.nights) {
          map.set(n.date, n.available);
        }
        setAvailabilityMap(map);
      }
    } finally {
      setLoadingAvail(false);
    }
  }, [monthInfo.from, monthInfo.to]);

  useEffect(() => {
    if (open) {
      fetchAvailability();
      onRefreshBookings();
    }
  }, [open, fetchAvailability, onRefreshBookings]);

  // Live 1-second timer for held bookings + auto-refresh when a hold expires
  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const hasHeld = bookings.some((b) => b.status === "held");
    if (!hasHeld) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const justExpired = bookings.some(
        (b) =>
          b.status === "held" &&
          b.holdExpiresAt &&
          new Date(b.holdExpiresAt).getTime() <= current
      );
      if (justExpired) {
        onRefreshBookings();
        fetchAvailability();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [open, bookings, onRefreshBookings, fetchAvailability]);

  const stayNights = useMemo(() => {
    if (!checkIn || !checkOut) return 0;
    return diffDaysUtc(checkIn, checkOut);
  }, [checkIn, checkOut]);

  const rangeAvailability = useMemo(() => {
    if (stayNights < 1 || stayNights > 30) {
      return { known: false, allFree: false, conflictCount: 0 };
    }
    let conflicts = 0;
    let unknown = 0;
    for (let i = 0; i < stayNights; i++) {
      const d = addDaysUtc(checkIn, i);
      const avail = availabilityMap.get(d);
      if (avail === undefined) unknown++;
      else if (!avail) conflicts++;
    }
    return {
      known: unknown === 0,
      allFree: conflicts === 0,
      conflictCount: conflicts,
    };
  }, [checkIn, stayNights, availabilityMap]);

  const handleCalendarClick = (dateStr: string) => {
    if (dateStr < todayUtc) return;
    setFeedback(null);
    // If clicking before current checkIn or starting a fresh range after a complete range
    if (!checkIn || (checkIn && checkOut && checkIn !== checkOut)) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
    } else if (dateStr <= checkIn) {
      setCheckIn(dateStr);
      setCheckOut(addDaysUtc(dateStr, 1));
    } else {
      const nights = diffDaysUtc(checkIn, dateStr);
      if (nights <= 30) {
        setCheckOut(dateStr);
      } else {
        setCheckIn(dateStr);
        setCheckOut(addDaysUtc(dateStr, 1));
      }
    }
  };

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(calYear, calMonth + delta, 1));
    setCalYear(dt.getUTCFullYear());
    setCalMonth(dt.getUTCMonth());
  };

  const submitBooking = async (mode: "confirm" | "hold" | "waitlist") => {
    setSubmitting(true);
    setFeedback(null);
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
        setFeedback({
          kind: "error",
          text: data.error || "Could not complete request.",
        });
        return;
      }

      const b = data as Booking;
      if (b.status === "held") {
        setFeedback({
          kind: "success",
          text: `Hold created for ${b.guestName} (${b.checkIn} → ${b.checkOut}). Confirm it in Guest Ledger before it expires!`,
        });
      } else if (b.status === "waiting") {
        setFeedback({
          kind: "success",
          text: `${b.guestName} joined the waiting list for ${b.checkIn} → ${b.checkOut}.`,
        });
      } else {
        setFeedback({
          kind: "success",
          text: `Confirmed stay for ${b.guestName} (${b.checkIn} → ${b.checkOut}, ${formatCents(b.totalPrice)}).`,
        });
      }
      await Promise.all([onRefreshBookings(), fetchAvailability()]);
      setTab("ledger");
    } catch {
      setFeedback({ kind: "error", text: "Network error while creating booking." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setBusyBookingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ kind: "error", text: data.error || "Could not confirm hold." });
      } else {
        setFeedback({
          kind: "success",
          text: `Hold confirmed for ${(data as Booking).guestName}!`,
        });
      }
      await Promise.all([onRefreshBookings(), fetchAvailability()]);
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleSaveMove = async (id: string) => {
    setBusyBookingId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: editCheckIn, checkOut: editCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ kind: "error", text: data.error || "Could not move booking." });
      } else {
        const b = data as Booking;
        setEditingId(null);
        setFeedback({
          kind: "success",
          text: `Moved ${b.guestName}'s stay to ${b.checkIn} → ${b.checkOut} (${formatCents(b.totalPrice)}).`,
        });
      }
      await Promise.all([onRefreshBookings(), fetchAvailability()]);
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleCancel = async (booking: Booking) => {
    setBusyBookingId(booking.id);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/bookings/${encodeURIComponent(booking.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ kind: "error", text: data.error || "Could not cancel booking." });
      } else {
        const cancelled = data as Booking;
        const refundNote =
          cancelled.refundAmount > 0
            ? ` Refund: ${formatCents(cancelled.refundAmount)}.`
            : "";
        setFeedback({
          kind: "success",
          text: `Cancelled ${cancelled.guestName}'s stay.${refundNote}`,
        });
      }
      await Promise.all([onRefreshBookings(), fetchAvailability()]);
    } finally {
      setBusyBookingId(null);
    }
  };

  const waitingOrderMap = useMemo(() => {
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
    return bookings
      .filter((b) => {
        if (filter === "active")
          return b.status === "confirmed" || b.status === "held";
        if (filter === "waiting") return b.status === "waiting";
        if (filter === "history")
          return b.status === "cancelled" || b.status === "expired";
        return true;
      })
      .slice()
      .reverse(); // Newest at top in UI while preserving exact queue indices
  }, [bookings, filter]);

  if (!open) return null;

  const pricePerNight = room?.pricePerNight ?? 34900;
  const estTotal =
    stayNights >= 1 && stayNights <= 30 ? stayNights * pricePerNight : 0;

  return (
    <div
      className="drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer-panel" aria-label="Suite 49 Booking Concierge">
        <div className="drawer-header">
          <div>
            <h2
              className="font-serif-display"
              style={{ margin: 0, fontSize: 20, color: "#f9ebd0" }}
            >
              {room?.name ?? "Suite 49 · Alpine Observatory"}
            </h2>
            <p
              style={{
                margin: "4px 0 0",
                fontSize: 13,
                color: "rgba(242, 224, 194, 0.72)",
              }}
            >
              <span className="tabular-nums" style={{ color: "#f2cb77", fontWeight: 600 }}>
                {formatCents(pricePerNight)}
              </span>{" "}
              per night · UTC calendar · Free check-out day
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking concierge"
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(226,184,102,0.28)",
              color: "#f6e6c8",
              borderRadius: 9,
              width: 34,
              height: 34,
              cursor: "pointer",
              fontSize: 18,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${tab === "reserve" ? "drawer-tab-active" : ""}`}
            onClick={() => setTab("reserve")}
          >
            Availability & Reserve
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === "ledger" ? "drawer-tab-active" : ""}`}
            onClick={() => setTab("ledger")}
          >
            Guest Ledger ({bookings.length})
          </button>
        </div>

        <div className="drawer-body">
          {feedback && (
            <div
              role="status"
              style={{
                padding: "10px 13px",
                borderRadius: 10,
                fontSize: 13,
                lineHeight: 1.45,
                background:
                  feedback.kind === "error"
                    ? "rgba(176, 34, 46, 0.28)"
                    : "rgba(32, 128, 76, 0.28)",
                border: `1px solid ${
                  feedback.kind === "error"
                    ? "rgba(240, 102, 114, 0.55)"
                    : "rgba(92, 206, 142, 0.5)"
                }`,
                color: feedback.kind === "error" ? "#ffd6da" : "#d8fae7",
              }}
            >
              {feedback.text}
            </div>
          )}

          {tab === "reserve" ? (
            <>
              {/* Monthly Availability Calendar */}
              <div className="card-box">
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "5px 10px" }}
                    onClick={() => shiftMonth(-1)}
                  >
                    ‹ Prev
                  </button>
                  <div style={{ textAlign: "center" }}>
                    <div
                      className="font-serif-display"
                      style={{ fontSize: 15, fontWeight: 600, color: "#fae8c6" }}
                    >
                      {monthInfo.title}
                    </div>
                    <div style={{ fontSize: 11, color: "rgba(240,220,185,0.6)" }}>
                      {loadingAvail ? "Checking availability…" : "Click dates to select stay"}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "5px 10px" }}
                    onClick={() => shiftMonth(1)}
                  >
                    Next ›
                  </button>
                </div>

                <div className="calendar-grid">
                  {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                    <div key={d} className="cal-day-header">
                      {d}
                    </div>
                  ))}
                  {Array.from({ length: monthInfo.firstWeekday }).map((_, i) => (
                    <div key={`pad-${i}`} />
                  ))}
                  {Array.from({ length: monthInfo.daysInMonth }).map((_, idx) => {
                    const dayNum = idx + 1;
                    const dateStr = `${calYear}-${String(calMonth + 1).padStart(
                      2,
                      "0"
                    )}-${String(dayNum).padStart(2, "0")}`;
                    const isPast = dateStr < todayUtc;
                    const avail = availabilityMap.get(dateStr) ?? true;
                    const isEdge = dateStr === checkIn || dateStr === checkOut;
                    const isInside =
                      checkIn &&
                      checkOut &&
                      dateStr > checkIn &&
                      dateStr < checkOut;

                    let cls = "cal-cell ";
                    if (isEdge) cls += "cal-cell-selected";
                    else if (isInside) cls += "cal-cell-in-range";
                    else if (avail) cls += "cal-cell-free";
                    else cls += "cal-cell-taken";

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={isPast}
                        className={cls}
                        onClick={() => handleCalendarClick(dateStr)}
                        title={`${dateStr} · ${
                          isPast
                            ? "Past date"
                            : avail
                              ? "Available"
                              : "Booked or held (waitlist available)"
                        }`}
                      >
                        <span className="tabular-nums">{dayNum}</span>
                      </button>
                    );
                  })}
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 14,
                    marginTop: 12,
                    fontSize: 11.5,
                    color: "rgba(242,224,194,0.7)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="status-dot" style={{ background: "#49b87a" }} />
                    Available
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="status-dot" style={{ background: "#db4d58" }} />
                    Booked / Held
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span className="status-dot" style={{ background: "#e5b352" }} />
                    Selected
                  </span>
                </div>
              </div>

              {/* Reservation Form */}
              <div className="card-box" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <label className="field-label" htmlFor="guest-name-input">
                    Guest full name
                  </label>
                  <input
                    id="guest-name-input"
                    type="text"
                    className="field-input"
                    placeholder="e.g. Clara Hoffmann"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    maxLength={100}
                  />
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label className="field-label" htmlFor="checkin-input">
                      Check-in (UTC)
                    </label>
                    <input
                      id="checkin-input"
                      type="date"
                      className="field-input tabular-nums"
                      value={checkIn}
                      min={todayUtc}
                      onChange={(e) => setCheckIn(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="checkout-input">
                      Check-out (UTC)
                    </label>
                    <input
                      id="checkout-input"
                      type="date"
                      className="field-input tabular-nums"
                      value={checkOut}
                      min={checkIn ? addDaysUtc(checkIn, 1) : todayUtc}
                      onChange={(e) => setCheckOut(e.target.value)}
                    />
                  </div>
                </div>

                {/* Live Price & Availability Summary */}
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 9,
                    background: "rgba(0, 0, 0, 0.34)",
                    border: "1px solid rgba(226, 184, 102, 0.16)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: 13,
                  }}
                >
                  <div>
                    {stayNights >= 1 && stayNights <= 30 ? (
                      <>
                        <div className="tabular-nums" style={{ fontWeight: 600, color: "#f9ebd0" }}>
                          {stayNights} night{stayNights === 1 ? "" : "s"}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: rangeAvailability.allFree
                              ? "#8ee6b4"
                              : "#ffb2b8",
                          }}
                        >
                          {rangeAvailability.allFree
                            ? "All nights open — ready to book or hold"
                            : `${rangeAvailability.conflictCount} night${
                                rangeAvailability.conflictCount === 1 ? "" : "s"
                              } occupied — join the waiting list`}
                        </div>
                      </>
                    ) : (
                      <div style={{ color: "#ffb2b8", fontSize: 12.5 }}>
                        Choose a stay of 1 to 30 nights
                      </div>
                    )}
                  </div>
                  <div
                    className="tabular-nums font-serif-display"
                    style={{ fontSize: 19, fontWeight: 700, color: "#f4cb74" }}
                  >
                    {estTotal > 0 ? formatCents(estTotal) : "—"}
                  </div>
                </div>

                {/* Action Buttons: Book, Hold, or Join Waiting List */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={submitting || !guestName.trim() || stayNights < 1}
                    onClick={() => submitBooking("confirm")}
                  >
                    {submitting ? "Working…" : "Book & Confirm"}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={submitting || !guestName.trim() || stayNights < 1}
                    onClick={() => submitBooking("hold")}
                  >
                    Hold Room Briefly
                  </button>
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  style={{
                    width: "100%",
                    borderColor: !rangeAvailability.allFree
                      ? "rgba(116, 168, 250, 0.65)"
                      : undefined,
                    background: !rangeAvailability.allFree
                      ? "rgba(62, 114, 210, 0.28)"
                      : undefined,
                  }}
                  disabled={submitting || !guestName.trim() || stayNights < 1}
                  onClick={() => submitBooking("waitlist")}
                >
                  Join Waiting List (auto-confirms when nights free up)
                </button>

                <p
                  style={{
                    margin: 0,
                    fontSize: 11.5,
                    lineHeight: 1.5,
                    color: "rgba(240, 222, 190, 0.6)",
                  }}
                >
                  Cancellation policy: 7+ days before check-in = 100% refund ·
                  2–6 days = 50% refund · 0–1 days = non-refundable. Waiting
                  list guests are promoted automatically in FIFO order.
                </p>
              </div>
            </>
          ) : (
            <>
              {/* Ledger Filter Bar */}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(
                  [
                    ["all", "All"],
                    ["active", "Confirmed & Held"],
                    ["waiting", "Waiting List"],
                    ["history", "Cancelled / Expired"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`preset-pill ${
                      filter === key ? "preset-pill-active" : ""
                    }`}
                    style={{
                      border: "1px solid rgba(226,184,102,0.22)",
                      fontSize: 12,
                    }}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredBookings.length === 0 ? (
                <div
                  className="card-box"
                  style={{
                    textAlign: "center",
                    padding: "28px 16px",
                    color: "rgba(242,224,194,0.62)",
                    fontSize: 13.5,
                  }}
                >
                  No bookings in this view yet. Reserve or hold Suite 49 from
                  the Availability tab.
                </div>
              ) : (
                filteredBookings.map((b) => {
                  const nights = diffDaysUtc(b.checkIn, b.checkOut);
                  const isEditing = editingId === b.id;
                  const isBusy = busyBookingId === b.id;
                  const refundPreview = computeRefundPreview(b, todayUtc);
                  const waitPos = waitingOrderMap.get(b.id);

                  return (
                    <div
                      key={b.id}
                      className="card-box"
                      style={{ display: "flex", flexDirection: "column", gap: 10 }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: 8,
                        }}
                      >
                        <div>
                          <div
                            style={{
                              fontSize: 15,
                              fontWeight: 600,
                              color: "#faf0dc",
                            }}
                          >
                            {b.guestName}
                          </div>
                          <div
                            className="tabular-nums"
                            style={{
                              fontSize: 12.5,
                              color: "rgba(242, 224, 194, 0.78)",
                              marginTop: 2,
                            }}
                          >
                            {b.checkIn} → {b.checkOut} · {nights} night
                            {nights === 1 ? "" : "s"} ·{" "}
                            <span style={{ color: "#f2cb77", fontWeight: 600 }}>
                              {formatCents(b.totalPrice)}
                            </span>
                          </div>
                        </div>

                        <span className={`status-pill status-${b.status}`}>
                          {b.status === "waiting" && waitPos
                            ? `waiting #${waitPos}`
                            : b.status}
                        </span>
                      </div>

                      {b.status === "held" && b.holdExpiresAt && (
                        <div
                          className="tabular-nums"
                          style={{
                            fontSize: 12,
                            color: "#ffd988",
                            background: "rgba(218, 152, 36, 0.12)",
                            padding: "6px 10px",
                            borderRadius: 8,
                          }}
                        >
                          Hold expires in{" "}
                          <strong>{formatCountdown(b.holdExpiresAt, nowMs)}</strong>
                        </div>
                      )}

                      {b.status === "cancelled" && (
                        <div
                          className="tabular-nums"
                          style={{
                            fontSize: 12,
                            color: "rgba(246, 196, 200, 0.85)",
                          }}
                        >
                          Refund issued: <strong>{formatCents(b.refundAmount)}</strong>
                        </div>
                      )}

                      {/* Move / Change Dates Editor for Confirmed Bookings */}
                      {isEditing && b.status === "confirmed" && (
                        <div
                          style={{
                            padding: 10,
                            borderRadius: 9,
                            background: "rgba(0,0,0,0.35)",
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                          }}
                        >
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr",
                              gap: 8,
                            }}
                          >
                            <div>
                              <label className="field-label">New check-in</label>
                              <input
                                type="date"
                                className="field-input tabular-nums"
                                min={todayUtc}
                                value={editCheckIn}
                                onChange={(e) => setEditCheckIn(e.target.value)}
                              />
                            </div>
                            <div>
                              <label className="field-label">New check-out</label>
                              <input
                                type="date"
                                className="field-input tabular-nums"
                                min={editCheckIn ? addDaysUtc(editCheckIn, 1) : todayUtc}
                                value={editCheckOut}
                                onChange={(e) => setEditCheckOut(e.target.value)}
                              />
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ flex: 1, padding: "8px 10px" }}
                              disabled={isBusy}
                              onClick={() => handleSaveMove(b.id)}
                            >
                              Save New Dates
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: "8px 10px" }}
                              onClick={() => setEditingId(null)}
                            >
                              Discard
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Booking Action Row */}
                      {(b.status === "held" ||
                        b.status === "confirmed" ||
                        b.status === "waiting") && (
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 8,
                            alignItems: "center",
                            justifyContent: "space-between",
                          }}
                        >
                          <div style={{ display: "flex", gap: 8 }}>
                            {b.status === "held" && (
                              <button
                                type="button"
                                className="btn-primary"
                                style={{ padding: "7px 12px" }}
                                disabled={isBusy}
                                onClick={() => handleConfirmHold(b.id)}
                              >
                                Confirm Hold
                              </button>
                            )}
                            {b.status === "confirmed" && !isEditing && (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: "7px 12px" }}
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingId(b.id);
                                  setEditCheckIn(b.checkIn);
                                  setEditCheckOut(b.checkOut);
                                }}
                              >
                                Change Dates
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-danger"
                              disabled={isBusy}
                              onClick={() => handleCancel(b)}
                              title={refundPreview.label}
                            >
                              {b.status === "waiting"
                                ? "Leave Waitlist"
                                : "Cancel Stay"}
                            </button>
                          </div>

                          {b.status === "confirmed" && (
                            <span
                              style={{
                                fontSize: 11,
                                color: "rgba(242,224,194,0.58)",
                              }}
                            >
                              {refundPreview.label}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
