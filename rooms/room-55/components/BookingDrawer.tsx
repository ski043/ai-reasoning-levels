"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

interface RoomDetails {
  name: string;
  description: string;
  pricePerNight: number;
}

interface NightAvailability {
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

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function addUtcDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function diffNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const [y1, m1, d1] = checkIn.split("-").map(Number);
  const [y2, m2, d2] = checkOut.split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
  );
}

function monthRange(year: number, monthIndex: number): { from: string; to: string } {
  const from = new Date(Date.UTC(year, monthIndex, 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(year, monthIndex + 1, 1)).toISOString().slice(0, 10);
  return { from, to };
}

export default function BookingDrawer({ open, onClose }: BookingDrawerProps) {
  const today = useMemo(() => utcToday(), []);
  const [tab, setTab] = useState<"reserve" | "manage">("reserve");
  const [room, setRoom] = useState<RoomDetails | null>(null);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [availability, setAvailability] = useState<NightAvailability[]>([]);

  const initDate = new Date();
  const [viewYear, setViewYear] = useState(initDate.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(initDate.getUTCMonth());

  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addUtcDays(today, 2));

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCheckIn, setEditCheckIn] = useState("");
  const [editCheckOut, setEditCheckOut] = useState("");
  const [nowTick, setNowTick] = useState(() => Date.now());

  const fetchRoom = useCallback(async () => {
    try {
      const res = await fetch("/api/room", { cache: "no-store" });
      if (res.ok) setRoom(await res.json());
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchAvailability = useCallback(async (y: number, m: number) => {
    const { from, to } = monthRange(y, m);
    try {
      const res = await fetch(`/api/availability?from=${from}&to=${to}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setAvailability(data.nights ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchBookings = useCallback(async () => {
    try {
      const res = await fetch("/api/bookings", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setBookings(data.bookings ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      fetchRoom(),
      fetchAvailability(viewYear, viewMonth),
      fetchBookings(),
    ]);
  }, [fetchRoom, fetchAvailability, fetchBookings, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    void refreshAll();
    const interval = window.setInterval(() => {
      void fetchAvailability(viewYear, viewMonth);
      void fetchBookings();
    }, 5000);
    return () => clearInterval(interval);
  }, [open, refreshAll, fetchAvailability, fetchBookings, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open]);

  if (!open) return null;

  const nightsCount = diffNights(checkIn, checkOut);
  const estimatedPrice =
    room && nightsCount > 0 ? nightsCount * room.pricePerNight : 0;

  const availMap = new Map(availability.map((n) => [n.date, n.available]));
  let selectedHasConflict = false;
  if (nightsCount > 0 && nightsCount <= 30) {
    for (let i = 0; i < nightsCount; i++) {
      const d = addUtcDays(checkIn, i);
      if (availMap.get(d) === false) {
        selectedHasConflict = true;
        break;
      }
    }
  }

  const handleCreate = async (mode: "confirm" | "hold" | "waitlist") => {
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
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
        const b = data as BookingItem;
        setNoticeMsg(
          b.status === "held"
            ? `Room held for ${b.guestName} (${b.checkIn} to ${b.checkOut}). Confirm before it expires.`
            : b.status === "waiting"
              ? `${b.guestName} added to the waiting list for ${b.checkIn} to ${b.checkOut}.`
              : `Confirmed stay for ${b.guestName} (${b.checkIn} to ${b.checkOut}) — ${formatCents(b.totalPrice)}.`
        );
        setGuestName("");
        await refreshAll();
        setTab("manage");
      }
    } catch {
      setErrorMsg("Network error while communicating with the booking desk.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHold = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not confirm hold.");
      } else {
        setNoticeMsg(`Hold confirmed for ${data.guestName}!`);
        await refreshAll();
      }
    } catch {
      setErrorMsg("Network error while confirming hold.");
    } finally {
      setBusy(false);
    }
  };

  const handleMoveSave = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: editCheckIn, checkOut: editCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not change dates.");
      } else {
        setNoticeMsg(
          `Moved stay for ${data.guestName} to ${data.checkIn} → ${data.checkOut} (${formatCents(data.totalPrice)}).`
        );
        setEditingId(null);
        await refreshAll();
      }
    } catch {
      setErrorMsg("Network error while updating stay.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not cancel booking.");
      } else {
        const b = data as BookingItem;
        setNoticeMsg(
          b.refundAmount > 0
            ? `Cancelled ${b.guestName}'s stay. Refund: ${formatCents(b.refundAmount)}.`
            : `Cancelled ${b.guestName}'s reservation.`
        );
        await refreshAll();
      }
    } catch {
      setErrorMsg("Network error while cancelling.");
    } finally {
      setBusy(false);
    }
  };

  const handleCalendarDayClick = (dateStr: string) => {
    if (dateStr < today) return;
    if (!checkIn || dateStr <= checkIn || diffNights(checkIn, dateStr) > 30) {
      setCheckIn(dateStr);
      setCheckOut(addUtcDays(dateStr, 1));
    } else {
      setCheckOut(dateStr);
    }
  };

  const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
  const monthLabel = new Date(Date.UTC(viewYear, viewMonth, 1)).toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" }
  );

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  };

  const statusColors: Record<BookingItem["status"], { bg: string; fg: string }> = {
    confirmed: { bg: "rgba(34, 197, 94, 0.18)", fg: "#86efac" },
    held: { bg: "rgba(245, 158, 11, 0.22)", fg: "#fcd34d" },
    waiting: { bg: "rgba(96, 165, 250, 0.2)", fg: "#93c5fd" },
    cancelled: { bg: "rgba(244, 63, 94, 0.18)", fg: "#fda4af" },
    expired: { bg: "rgba(148, 163, 184, 0.18)", fg: "#cbd5e1" },
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        justifyContent: "flex-end",
        background: "rgba(4, 7, 18, 0.56)",
        backdropFilter: "blur(5px)",
      }}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(480px, 100vw)",
          height: "100vh",
          background: "linear-gradient(180deg, #0d1324 0%, #090d1a 100%)",
          borderLeft: "1px solid rgba(212, 175, 95, 0.35)",
          color: "#f1efe9",
          display: "flex",
          flexDirection: "column",
          boxShadow: "-12px 0 40px rgba(0,0,0,0.65)",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "18px 22px",
            borderBottom: "1px solid rgba(212, 175, 95, 0.22)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: 19,
                fontWeight: 600,
                color: "#f3d58d",
                fontFamily: "Georgia, serif",
              }}
            >
              {room?.name ?? "Suite 55 — The Midnight Observatory"}
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#9fb0cc" }}>
              {room ? `${formatCents(room.pricePerNight)} per night · UTC dates` : "Loading rate..."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking desk"
            style={{
              background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.16)",
              color: "#e2e8f0",
              borderRadius: 8,
              padding: "6px 11px",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Close
          </button>
        </div>

        {/* Tabs */}
        <div
          style={{
            display: "flex",
            gap: 8,
            padding: "12px 22px",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <button
            type="button"
            onClick={() => setTab("reserve")}
            style={{
              flex: 1,
              padding: "8px 12px",
              borderRadius: 8,
              border:
                tab === "reserve"
                  ? "1px solid rgba(212, 175, 95, 0.6)"
                  : "1px solid rgba(255,255,255,0.12)",
              background:
                tab === "reserve"
                  ? "rgba(212, 175, 95, 0.16)"
                  : "rgba(255,255,255,0.04)",
              color: tab === "reserve" ? "#f5d996" : "#cbd5e1",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Availability &amp; Book
          </button>
          <button
            type="button"
            onClick={() => setTab("manage")}
            style={{
              flex: 1,
              padding: "8px 12px",
              borderRadius: 8,
              border:
                tab === "manage"
                  ? "1px solid rgba(212, 175, 95, 0.6)"
                  : "1px solid rgba(255,255,255,0.12)",
              background:
                tab === "manage"
                  ? "rgba(212, 175, 95, 0.16)"
                  : "rgba(255,255,255,0.04)",
              color: tab === "manage" ? "#f5d996" : "#cbd5e1",
              fontWeight: 600,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Reservations ({bookings.length})
          </button>
        </div>

        {/* Alerts */}
        {(errorMsg || noticeMsg) && (
          <div style={{ padding: "10px 22px 0" }}>
            {errorMsg && (
              <div
                style={{
                  background: "rgba(225, 29, 72, 0.18)",
                  border: "1px solid rgba(244, 63, 94, 0.45)",
                  color: "#fecdd3",
                  padding: "9px 12px",
                  borderRadius: 8,
                  fontSize: 13,
                }}
              >
                {errorMsg}
              </div>
            )}
            {noticeMsg && (
              <div
                style={{
                  background: "rgba(16, 185, 129, 0.16)",
                  border: "1px solid rgba(52, 211, 153, 0.4)",
                  color: "#a7f3d0",
                  padding: "9px 12px",
                  borderRadius: 8,
                  fontSize: 13,
                }}
              >
                {noticeMsg}
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 22px 24px" }}>
          {tab === "reserve" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {room && (
                <p style={{ margin: 0, fontSize: 13, color: "#b6c2d9", lineHeight: 1.5 }}>
                  {room.description}
                </p>
              )}

              {/* Availability Calendar */}
              <div
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(212, 175, 95, 0.22)",
                  borderRadius: 10,
                  padding: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 10,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    style={{
                      background: "rgba(255,255,255,0.07)",
                      border: "none",
                      color: "#e2e8f0",
                      borderRadius: 6,
                      padding: "4px 10px",
                      cursor: "pointer",
                    }}
                  >
                    ‹
                  </button>
                  <span style={{ fontSize: 14, fontWeight: 600, color: "#f3d58d" }}>
                    {monthLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    style={{
                      background: "rgba(255,255,255,0.07)",
                      border: "none",
                      color: "#e2e8f0",
                      borderRadius: 6,
                      padding: "4px 10px",
                      cursor: "pointer",
                    }}
                  >
                    ›
                  </button>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(7, 1fr)",
                    gap: 4,
                    textAlign: "center",
                    fontSize: 11,
                    color: "#8b9bb8",
                    marginBottom: 6,
                  }}
                >
                  {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(7, 1fr)",
                    gap: 4,
                  }}
                >
                  {Array.from({ length: firstWeekday }).map((_, idx) => (
                    <div key={`pad-${idx}`} />
                  ))}
                  {availability.map((night) => {
                    const dayNum = Number(night.date.slice(8, 10));
                    const isPast = night.date < today;
                    const isSelected =
                      night.date >= checkIn && night.date < checkOut;
                    const isCheckOutEdge = night.date === checkOut;

                    let bg = night.available
                      ? "rgba(34, 197, 94, 0.14)"
                      : "rgba(244, 63, 94, 0.22)";
                    let border = "1px solid transparent";
                    if (isPast) {
                      bg = "rgba(148, 163, 184, 0.06)";
                    }
                    if (isSelected) {
                      bg = night.available
                        ? "rgba(212, 175, 95, 0.36)"
                        : "rgba(245, 158, 11, 0.36)";
                      border = "1px solid #e6c373";
                    } else if (isCheckOutEdge) {
                      border = "1px dashed #e6c373";
                    }

                    return (
                      <button
                        key={night.date}
                        type="button"
                        disabled={isPast}
                        onClick={() => handleCalendarDayClick(night.date)}
                        title={
                          isPast
                            ? "Past date"
                            : night.available
                              ? `${night.date}: Available`
                              : `${night.date}: Taken (can join waitlist)`
                        }
                        style={{
                          padding: "6px 0",
                          borderRadius: 6,
                          border,
                          background: bg,
                          color: isPast
                            ? "#526078"
                            : night.available
                              ? "#e2f5ea"
                              : "#fecdd3",
                          fontSize: 12,
                          fontWeight: isSelected ? 700 : 500,
                          cursor: isPast ? "not-allowed" : "pointer",
                        }}
                      >
                        {dayNum}
                      </button>
                    );
                  })}
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: 14,
                    marginTop: 10,
                    fontSize: 11,
                    color: "#9fb0cc",
                  }}
                >
                  <span>● Green: Available</span>
                  <span>● Red: Booked / Held</span>
                  <span>● Gold: Selected</span>
                </div>
              </div>

              {/* Booking Form */}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                  <span style={{ color: "#cbd5e1" }}>Guest name</span>
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Ada Lovelace"
                    maxLength={100}
                    style={{
                      padding: "9px 11px",
                      borderRadius: 8,
                      border: "1px solid rgba(255,255,255,0.18)",
                      background: "rgba(255,255,255,0.06)",
                      color: "#fff",
                      fontSize: 14,
                    }}
                  />
                </label>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                    <span style={{ color: "#cbd5e1" }}>Check-in (UTC)</span>
                    <input
                      type="date"
                      value={checkIn}
                      min={today}
                      onChange={(e) => setCheckIn(e.target.value)}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: "1px solid rgba(255,255,255,0.18)",
                        background: "rgba(255,255,255,0.06)",
                        color: "#fff",
                        fontSize: 13,
                      }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                    <span style={{ color: "#cbd5e1" }}>Check-out (UTC)</span>
                    <input
                      type="date"
                      value={checkOut}
                      min={addUtcDays(checkIn || today, 1)}
                      onChange={(e) => setCheckOut(e.target.value)}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: "1px solid rgba(255,255,255,0.18)",
                        background: "rgba(255,255,255,0.06)",
                        color: "#fff",
                        fontSize: 13,
                      }}
                    />
                  </label>
                </div>

                {/* Price summary */}
                <div
                  style={{
                    background: "rgba(212, 175, 95, 0.08)",
                    border: "1px solid rgba(212, 175, 95, 0.25)",
                    borderRadius: 8,
                    padding: "10px 12px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: 13,
                  }}
                >
                  <span style={{ color: "#cbd5e1" }}>
                    {nightsCount > 0
                      ? `${nightsCount} night${nightsCount === 1 ? "" : "s"}`
                      : "Select valid dates"}
                    {selectedHasConflict ? " · Dates taken (Waitlist available)" : ""}
                  </span>
                  <strong style={{ color: "#f5d996", fontSize: 15 }}>
                    {formatCents(estimatedPrice)}
                  </strong>
                </div>

                {/* Actions */}
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCreate("confirm")}
                      style={{
                        flex: 1,
                        padding: "10px 14px",
                        borderRadius: 8,
                        border: "none",
                        background: "#d4af5f",
                        color: "#0b0f1c",
                        fontWeight: 700,
                        fontSize: 14,
                        cursor: busy ? "wait" : "pointer",
                      }}
                    >
                      Book Now
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCreate("hold")}
                      style={{
                        flex: 1,
                        padding: "10px 14px",
                        borderRadius: 8,
                        border: "1px solid rgba(212, 175, 95, 0.55)",
                        background: "rgba(212, 175, 95, 0.14)",
                        color: "#f5d996",
                        fontWeight: 600,
                        fontSize: 14,
                        cursor: busy ? "wait" : "pointer",
                      }}
                    >
                      Hold Room
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleCreate("waitlist")}
                    style={{
                      width: "100%",
                      padding: "9px 14px",
                      borderRadius: 8,
                      border: "1px solid rgba(147, 197, 253, 0.45)",
                      background: selectedHasConflict
                        ? "rgba(59, 130, 246, 0.25)"
                        : "rgba(59, 130, 246, 0.1)",
                      color: "#bfdbfe",
                      fontWeight: 600,
                      fontSize: 13,
                      cursor: busy ? "wait" : "pointer",
                    }}
                  >
                    Join Waiting List (or Book if Free)
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {bookings.length === 0 ? (
                <p style={{ color: "#94a3b8", fontSize: 14, textAlign: "center", padding: 24 }}>
                  No reservations yet. Be the first guest to book Suite 55!
                </p>
              ) : (
                [...bookings].reverse().map((b) => {
                  const badge = statusColors[b.status];
                  const holdLeftSec =
                    b.status === "held" && b.holdExpiresAt
                      ? Math.max(
                          0,
                          Math.ceil((Date.parse(b.holdExpiresAt) - nowTick) / 1000)
                        )
                      : null;

                  return (
                    <div
                      key={b.id}
                      style={{
                        background: "rgba(255,255,255,0.035)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: 10,
                        padding: 13,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <strong style={{ fontSize: 14, color: "#f8fafc" }}>
                          {b.guestName}
                        </strong>
                        <span
                          style={{
                            padding: "2px 9px",
                            borderRadius: 999,
                            fontSize: 12,
                            fontWeight: 600,
                            background: badge.bg,
                            color: badge.fg,
                          }}
                        >
                          {b.status}
                        </span>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 13,
                          color: "#cbd5e1",
                        }}
                      >
                        <span>
                          {b.checkIn} → {b.checkOut}
                        </span>
                        <span style={{ color: "#f3d58d", fontWeight: 600 }}>
                          {formatCents(b.totalPrice)}
                        </span>
                      </div>

                      {holdLeftSec !== null && (
                        <div style={{ fontSize: 12, color: "#fcd34d" }}>
                          Hold expires in {Math.floor(holdLeftSec / 60)}m{" "}
                          {String(holdLeftSec % 60).padStart(2, "0")}s
                        </div>
                      )}

                      {b.status === "cancelled" && (
                        <div style={{ fontSize: 12, color: "#fda4af" }}>
                          Refund issued: {formatCents(b.refundAmount)}
                        </div>
                      )}

                      {editingId === b.id ? (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                            marginTop: 4,
                            paddingTop: 8,
                            borderTop: "1px solid rgba(255,255,255,0.08)",
                          }}
                        >
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                            <input
                              type="date"
                              value={editCheckIn}
                              min={today}
                              onChange={(e) => setEditCheckIn(e.target.value)}
                              style={{
                                padding: "6px 8px",
                                borderRadius: 6,
                                border: "1px solid rgba(255,255,255,0.2)",
                                background: "rgba(255,255,255,0.08)",
                                color: "#fff",
                                fontSize: 12,
                              }}
                            />
                            <input
                              type="date"
                              value={editCheckOut}
                              min={addUtcDays(editCheckIn || today, 1)}
                              onChange={(e) => setEditCheckOut(e.target.value)}
                              style={{
                                padding: "6px 8px",
                                borderRadius: 6,
                                border: "1px solid rgba(255,255,255,0.2)",
                                background: "rgba(255,255,255,0.08)",
                                color: "#fff",
                                fontSize: 12,
                              }}
                            />
                          </div>
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleMoveSave(b.id)}
                              style={{
                                flex: 1,
                                padding: "6px 10px",
                                borderRadius: 6,
                                border: "none",
                                background: "#d4af5f",
                                color: "#0b0f1c",
                                fontWeight: 600,
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              Save New Dates
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              style={{
                                padding: "6px 10px",
                                borderRadius: 6,
                                border: "1px solid rgba(255,255,255,0.2)",
                                background: "transparent",
                                color: "#cbd5e1",
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
                          {b.status === "held" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConfirmHold(b.id)}
                              style={{
                                padding: "6px 10px",
                                borderRadius: 6,
                                border: "none",
                                background: "#22c55e",
                                color: "#052e16",
                                fontWeight: 700,
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              Confirm Hold
                            </button>
                          )}
                          {b.status === "confirmed" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setEditingId(b.id);
                                setEditCheckIn(b.checkIn);
                                setEditCheckOut(b.checkOut);
                              }}
                              style={{
                                padding: "6px 10px",
                                borderRadius: 6,
                                border: "1px solid rgba(212, 175, 95, 0.45)",
                                background: "rgba(212, 175, 95, 0.12)",
                                color: "#f5d996",
                                fontWeight: 600,
                                fontSize: 12,
                                cursor: "pointer",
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
                              disabled={busy}
                              onClick={() => handleCancel(b.id)}
                              style={{
                                padding: "6px 10px",
                                borderRadius: 6,
                                border: "1px solid rgba(244, 63, 94, 0.45)",
                                background: "rgba(244, 63, 94, 0.12)",
                                color: "#fda4af",
                                fontWeight: 600,
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              Cancel Stay
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
