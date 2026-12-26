"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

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

interface BookingPanelProps {
  open: boolean;
  onClose: () => void;
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDays(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
  );
}

function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatCountdown(iso: string | null, nowMs: number): string {
  if (!iso) return "";
  const remaining = Math.max(0, Math.ceil((Date.parse(iso) - nowMs) / 1000));
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export default function BookingPanel({ open, onClose }: BookingPanelProps) {
  const today = useMemo(() => getTodayUtc(), []);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [nights, setNights] = useState<AvailabilityNight[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Form state
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDays(today, 2));

  // Inline move booking state
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveCheckIn, setMoveCheckIn] = useState("");
  const [moveCheckOut, setMoveCheckOut] = useState("");

  // Live clock for hold countdowns
  const [nowMs, setNowMs] = useState(() => Date.now());

  const refreshAll = useCallback(async () => {
    try {
      const calFrom = getTodayUtc();
      const calTo = addDays(calFrom, 30);
      const [roomRes, availRes, bookRes] = await Promise.all([
        fetch("/api/room"),
        fetch(`/api/availability?from=${calFrom}&to=${calTo}`),
        fetch("/api/bookings"),
      ]);

      if (roomRes.ok) {
        setRoom(await roomRes.json());
      }
      if (availRes.ok) {
        const data = await availRes.json();
        setNights(data.nights || []);
      }
      if (bookRes.ok) {
        const data = await bookRes.json();
        setBookings(data.bookings || []);
      }
    } catch {
      setError("Could not reach the booking desk. Please try again.");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshAll();
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    const poll = setInterval(() => refreshAll(), 5000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [open, refreshAll]);

  const stayNights = useMemo(() => {
    if (!checkIn || !checkOut) return 0;
    return diffDays(checkIn, checkOut);
  }, [checkIn, checkOut]);

  const estimatedPrice = useMemo(() => {
    if (!room || stayNights <= 0) return 0;
    return stayNights * room.pricePerNight;
  }, [room, stayNights]);

  const selectionHasConflict = useMemo(() => {
    if (stayNights <= 0) return false;
    const nightMap = new Map(nights.map((n) => [n.date, n.available]));
    for (let i = 0; i < stayNights; i++) {
      const d = addDays(checkIn, i);
      if (nightMap.get(d) === false) return true;
    }
    return false;
  }, [nights, checkIn, stayNights]);

  async function submitBooking(mode: "book" | "hold" | "waitlist") {
    setError(null);
    setNotice(null);
    setLoading(true);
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
        setError(data.error || "Unable to complete request.");
      } else {
        if (data.status === "held") {
          setNotice(
            `Room held for ${data.guestName} (${data.checkIn} to ${data.checkOut}). Confirm before the hold expires.`
          );
        } else if (data.status === "waiting") {
          setNotice(
            `${data.guestName} added to the waiting list for ${data.checkIn} to ${data.checkOut}.`
          );
        } else {
          setNotice(
            `Confirmed stay for ${data.guestName} (${data.checkIn} to ${data.checkOut}) — ${formatMoney(data.totalPrice)}.`
          );
        }
        setGuestName("");
        await refreshAll();
      }
    } catch {
      setError("Network error while creating booking.");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmHold(id: string) {
    setError(null);
    setNotice(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not confirm hold.");
      } else {
        setNotice(`Booking ${data.id} is now confirmed.`);
        await refreshAll();
      }
    } catch {
      setError("Network error while confirming hold.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(id: string) {
    setError(null);
    setNotice(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not cancel booking.");
      } else {
        const refundText =
          data.refundAmount > 0
            ? ` Refund issued: ${formatMoney(data.refundAmount)}.`
            : "";
        setNotice(`Booking ${data.id} cancelled.${refundText}`);
        await refreshAll();
      }
    } catch {
      setError("Network error while cancelling booking.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMoveSubmit(id: string) {
    setError(null);
    setNotice(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkIn: moveCheckIn, checkOut: moveCheckOut }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not move booking.");
      } else {
        setNotice(
          `Moved booking ${data.id} to ${data.checkIn} – ${data.checkOut} (${formatMoney(data.totalPrice)}).`
        );
        setMovingId(null);
        await refreshAll();
      }
    } catch {
      setError("Network error while moving booking.");
    } finally {
      setBusyId(null);
    }
  }

  function handleDayClick(date: string) {
    if (!checkIn || (checkIn && checkOut && date <= checkIn)) {
      setCheckIn(date);
      setCheckOut(addDays(date, 1));
    } else {
      setCheckOut(addDays(date, 1));
    }
  }

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        justifyContent: "flex-end",
        background: "rgba(5, 8, 16, 0.55)",
        backdropFilter: "blur(4px)",
      }}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(500px, 95vw)",
          height: "100%",
          background: "linear-gradient(180deg, #101726 0%, #0b101b 100%)",
          borderLeft: "1px solid rgba(212, 175, 95, 0.35)",
          color: "#f2eadc",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "-12px 0 40px rgba(0,0,0,0.6)",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "20px 24px",
            borderBottom: "1px solid rgba(212, 175, 95, 0.22)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "12px",
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: "20px",
                fontWeight: 600,
                color: "#f5d78e",
                fontFamily: "Georgia, serif",
              }}
            >
              {room ? room.name : "Suite 54 Concierge"}
            </h2>
            <p
              style={{
                margin: "6px 0 0",
                fontSize: "13px",
                color: "#b8c0d4",
                lineHeight: 1.45,
              }}
            >
              {room
                ? `${formatMoney(room.pricePerNight)} per night · ${room.description}`
                : "Loading suite details..."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking panel"
            style={{
              background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.16)",
              color: "#f2eadc",
              borderRadius: "8px",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: "14px",
            }}
          >
            Close
          </button>
        </div>

        {/* Scrollable body */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "20px 24px",
            display: "flex",
            flexDirection: "column",
            gap: "22px",
          }}
        >
          {error && (
            <div
              role="alert"
              style={{
                background: "rgba(220, 53, 69, 0.16)",
                border: "1px solid rgba(248, 113, 113, 0.45)",
                color: "#fecaca",
                padding: "10px 14px",
                borderRadius: "8px",
                fontSize: "13px",
              }}
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              style={{
                background: "rgba(34, 197, 94, 0.14)",
                border: "1px solid rgba(74, 222, 128, 0.4)",
                color: "#bbf7d0",
                padding: "10px 14px",
                borderRadius: "8px",
                fontSize: "13px",
              }}
            >
              {notice}
            </div>
          )}

          {/* 30-day availability calendar */}
          <section>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "10px",
              }}
            >
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                Next 30 nights availability
              </h3>
              <span style={{ fontSize: "12px", color: "#9aa5be" }}>
                Click dates to select
              </span>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(6, 1fr)",
                gap: "6px",
              }}
            >
              {nights.map((n) => {
                const inRange =
                  stayNights > 0 && n.date >= checkIn && n.date < checkOut;
                return (
                  <button
                    key={n.date}
                    type="button"
                    onClick={() => handleDayClick(n.date)}
                    title={`${n.date}: ${n.available ? "Available" : "Occupied"}`}
                    style={{
                      padding: "7px 4px",
                      borderRadius: "6px",
                      border: inRange
                        ? "1px solid #f5d78e"
                        : "1px solid rgba(255,255,255,0.1)",
                      background: inRange
                        ? "rgba(212, 175, 95, 0.28)"
                        : n.available
                          ? "rgba(34, 197, 94, 0.14)"
                          : "rgba(239, 68, 68, 0.18)",
                      color: n.available ? "#e6f9ed" : "#fca5a5",
                      fontSize: "11px",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "2px",
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>{n.date.slice(5)}</span>
                    <span style={{ fontSize: "10px", opacity: 0.85 }}>
                      {n.available ? "Free" : "Booked"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Reserve / Hold / Waitlist form */}
          <section
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(212, 175, 95, 0.2)",
              borderRadius: "12px",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
              Reserve your stay
            </h3>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
              <span>Guest name</span>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Ada Lovelace"
                style={{
                  background: "#0a0f1a",
                  border: "1px solid rgba(255,255,255,0.18)",
                  borderRadius: "8px",
                  padding: "8px 10px",
                  color: "#f2eadc",
                  fontSize: "14px",
                }}
              />
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
                <span>Check-in (UTC)</span>
                <input
                  type="date"
                  value={checkIn}
                  min={today}
                  onChange={(e) => setCheckIn(e.target.value)}
                  style={{
                    background: "#0a0f1a",
                    border: "1px solid rgba(255,255,255,0.18)",
                    borderRadius: "8px",
                    padding: "8px 10px",
                    color: "#f2eadc",
                    fontSize: "13px",
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
                <span>Check-out (UTC)</span>
                <input
                  type="date"
                  value={checkOut}
                  min={addDays(checkIn || today, 1)}
                  onChange={(e) => setCheckOut(e.target.value)}
                  style={{
                    background: "#0a0f1a",
                    border: "1px solid rgba(255,255,255,0.18)",
                    borderRadius: "8px",
                    padding: "8px 10px",
                    color: "#f2eadc",
                    fontSize: "13px",
                  }}
                />
              </label>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "13px",
                color: "#d7c9ab",
              }}
            >
              <span>
                {stayNights > 0
                  ? `${stayNights} ${stayNights === 1 ? "night" : "nights"}`
                  : "Invalid date range"}
              </span>
              <strong>
                {estimatedPrice > 0 ? formatMoney(estimatedPrice) : "—"}
              </strong>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={loading}
                onClick={() => submitBooking("book")}
                style={{
                  flex: 1,
                  background: "#d4af5f",
                  color: "#111622",
                  border: "none",
                  borderRadius: "8px",
                  padding: "9px 12px",
                  fontWeight: 600,
                  fontSize: "13px",
                  cursor: loading ? "wait" : "pointer",
                }}
              >
                Book now
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => submitBooking("hold")}
                style={{
                  flex: 1,
                  background: "rgba(212, 175, 95, 0.16)",
                  color: "#f5d78e",
                  border: "1px solid rgba(212, 175, 95, 0.45)",
                  borderRadius: "8px",
                  padding: "9px 12px",
                  fontWeight: 600,
                  fontSize: "13px",
                  cursor: loading ? "wait" : "pointer",
                }}
              >
                Hold room
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => submitBooking("waitlist")}
                style={{
                  flex: 1,
                  background: selectionHasConflict
                    ? "rgba(99, 102, 241, 0.28)"
                    : "rgba(255,255,255,0.06)",
                  color: "#e0e7ff",
                  border: "1px solid rgba(129, 140, 248, 0.4)",
                  borderRadius: "8px",
                  padding: "9px 12px",
                  fontWeight: 600,
                  fontSize: "13px",
                  cursor: loading ? "wait" : "pointer",
                }}
              >
                Join waitlist
              </button>
            </div>
          </section>

          {/* Reservations list */}
          <section style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
                Guest ledger ({bookings.length})
              </h3>
              <button
                type="button"
                onClick={refreshAll}
                style={{
                  background: "transparent",
                  border: "1px solid rgba(255,255,255,0.16)",
                  color: "#cbd5e1",
                  borderRadius: "6px",
                  padding: "4px 10px",
                  fontSize: "12px",
                  cursor: "pointer",
                }}
              >
                Refresh
              </button>
            </div>

            {bookings.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "#94a3b8" }}>
                No reservations yet. Be the first guest to book Suite 54.
              </p>
            ) : (
              [...bookings].reverse().map((b) => {
                const isMoving = movingId === b.id;
                const statusColors: Record<Booking["status"], string> = {
                  confirmed: "#4ade80",
                  held: "#fbbf24",
                  waiting: "#818cf8",
                  cancelled: "#f87171",
                  expired: "#94a3b8",
                };
                return (
                  <div
                    key={b.id}
                    style={{
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "10px",
                      padding: "12px 14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <strong style={{ fontSize: "14px" }}>{b.guestName}</strong>
                      <span
                        style={{
                          fontSize: "12px",
                          fontWeight: 600,
                          color: statusColors[b.status],
                          background: "rgba(255,255,255,0.06)",
                          padding: "2px 8px",
                          borderRadius: "999px",
                        }}
                      >
                        {b.status}
                        {b.status === "held" && b.holdExpiresAt
                          ? ` · ${formatCountdown(b.holdExpiresAt, nowMs)}`
                          : ""}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "12px",
                        color: "#b8c0d4",
                      }}
                    >
                      <span>
                        {b.checkIn} → {b.checkOut}
                      </span>
                      <span>
                        {formatMoney(b.totalPrice)}
                        {b.refundAmount > 0
                          ? ` (refunded ${formatMoney(b.refundAmount)})`
                          : ""}
                      </span>
                    </div>

                    {isMoving && (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "8px",
                          paddingTop: "6px",
                          borderTop: "1px solid rgba(255,255,255,0.08)",
                        }}
                      >
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "8px",
                          }}
                        >
                          <input
                            type="date"
                            value={moveCheckIn}
                            min={today}
                            onChange={(e) => setMoveCheckIn(e.target.value)}
                            style={{
                              background: "#0a0f1a",
                              border: "1px solid rgba(255,255,255,0.18)",
                              borderRadius: "6px",
                              padding: "6px 8px",
                              color: "#f2eadc",
                              fontSize: "12px",
                            }}
                          />
                          <input
                            type="date"
                            value={moveCheckOut}
                            min={addDays(moveCheckIn || today, 1)}
                            onChange={(e) => setMoveCheckOut(e.target.value)}
                            style={{
                              background: "#0a0f1a",
                              border: "1px solid rgba(255,255,255,0.18)",
                              borderRadius: "6px",
                              padding: "6px 8px",
                              color: "#f2eadc",
                              fontSize: "12px",
                            }}
                          />
                        </div>
                        <div style={{ display: "flex", gap: "8px" }}>
                          <button
                            type="button"
                            disabled={busyId === b.id}
                            onClick={() => handleMoveSubmit(b.id)}
                            style={{
                              background: "#d4af5f",
                              color: "#111622",
                              border: "none",
                              borderRadius: "6px",
                              padding: "6px 10px",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            Save new dates
                          </button>
                          <button
                            type="button"
                            onClick={() => setMovingId(null)}
                            style={{
                              background: "transparent",
                              color: "#cbd5e1",
                              border: "1px solid rgba(255,255,255,0.16)",
                              borderRadius: "6px",
                              padding: "6px 10px",
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {b.status === "held" && (
                        <button
                          type="button"
                          disabled={busyId === b.id}
                          onClick={() => handleConfirmHold(b.id)}
                          style={{
                            background: "rgba(34, 197, 94, 0.22)",
                            color: "#bbf7d0",
                            border: "1px solid rgba(74, 222, 128, 0.45)",
                            borderRadius: "6px",
                            padding: "5px 10px",
                            fontSize: "12px",
                            cursor: "pointer",
                          }}
                        >
                          Confirm hold
                        </button>
                      )}
                      {b.status === "confirmed" && !isMoving && (
                        <button
                          type="button"
                          disabled={busyId === b.id}
                          onClick={() => {
                            setMovingId(b.id);
                            setMoveCheckIn(b.checkIn);
                            setMoveCheckOut(b.checkOut);
                          }}
                          style={{
                            background: "rgba(212, 175, 95, 0.15)",
                            color: "#f5d78e",
                            border: "1px solid rgba(212, 175, 95, 0.35)",
                            borderRadius: "6px",
                            padding: "5px 10px",
                            fontSize: "12px",
                            cursor: "pointer",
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
                          disabled={busyId === b.id}
                          onClick={() => handleCancel(b.id)}
                          style={{
                            background: "rgba(239, 68, 68, 0.15)",
                            color: "#fca5a5",
                            border: "1px solid rgba(248, 113, 113, 0.35)",
                            borderRadius: "6px",
                            padding: "5px 10px",
                            fontSize: "12px",
                            cursor: "pointer",
                          }}
                        >
                          Cancel stay
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
