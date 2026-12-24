"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Booking, RoomInfo } from "@/lib/booking-db";
import { abyssalAudio } from "@/lib/audio";

interface AvailabilityNight {
  date: string;
  available: boolean;
}

interface BookingDrawerProps {
  open: boolean;
  onClose: () => void;
}

function addDaysUtc(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function diffDays(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
  );
}

export default function BookingDrawer({ open, onClose }: BookingDrawerProps) {
  const todayUtc = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const rangeEnd = useMemo(() => addDaysUtc(todayUtc, 42), [todayUtc]);

  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [nights, setNights] = useState<AvailabilityNight[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New booking form state
  const [guestName, setGuestName] = useState("");
  const [checkIn, setCheckIn] = useState(todayUtc);
  const [checkOut, setCheckOut] = useState(addDaysUtc(todayUtc, 2));

  // Move booking state
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moveCheckIn, setMoveCheckIn] = useState("");
  const [moveCheckOut, setMoveCheckOut] = useState("");

  // Live clock for hold countdowns
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open]);

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      const [roomRes, availRes, bookRes] = await Promise.all([
        fetch("/api/room"),
        fetch(`/api/availability?from=${todayUtc}&to=${rangeEnd}`),
        fetch("/api/bookings"),
      ]);
      if (roomRes.ok) setRoom(await roomRes.json());
      if (availRes.ok) {
        const data = await availRes.json();
        setNights(data.nights || []);
      }
      if (bookRes.ok) {
        const data = await bookRes.json();
        setBookings(data.bookings || []);
      }
    } catch {
      setError("Could not reach the booking server.");
    } finally {
      setLoading(false);
    }
  }, [todayUtc, rangeEnd]);

  useEffect(() => {
    if (open) {
      setError(null);
      setNotice(null);
      refreshData();
    }
  }, [open, refreshData]);

  const selectedNightCount = useMemo(() => {
    if (!checkIn || !checkOut) return 0;
    return diffDays(checkIn, checkOut);
  }, [checkIn, checkOut]);

  const selectedHasConflict = useMemo(() => {
    if (selectedNightCount <= 0) return false;
    const availMap = new Map(nights.map((n) => [n.date, n.available]));
    for (let i = 0; i < selectedNightCount; i++) {
      const d = addDaysUtc(checkIn, i);
      if (availMap.get(d) === false) return true;
    }
    return false;
  }, [nights, checkIn, selectedNightCount]);

  async function submitBooking(mode: "book" | "hold" | "waitlist") {
    setError(null);
    setNotice(null);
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
        setError(data.error || "Booking request failed.");
        return;
      }
      abyssalAudio.playBookingChime();
      setNotice(
        data.status === "held"
          ? `Hold placed for ${data.guestName} (${data.checkIn} to ${data.checkOut}).`
          : data.status === "waiting"
            ? `${data.guestName} joined the waiting list for ${data.checkIn} to ${data.checkOut}.`
            : `Confirmed stay for ${data.guestName} (${data.checkIn} to ${data.checkOut}).`
      );
      setGuestName("");
      await refreshData();
    } catch {
      setError("Network error while creating booking.");
    }
  }

  async function handleConfirm(id: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/bookings/${encodeURIComponent(id)}/confirm`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not confirm hold.");
      await refreshData();
      return;
    }
    abyssalAudio.playBookingChime();
    setNotice(`Hold confirmed for ${data.guestName}.`);
    await refreshData();
  }

  async function handleMove(id: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checkIn: moveCheckIn, checkOut: moveCheckOut }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not move booking.");
      return;
    }
    abyssalAudio.playBookingChime();
    setMovingId(null);
    setNotice(`Moved stay to ${data.checkIn} – ${data.checkOut}.`);
    await refreshData();
  }

  async function handleCancel(id: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not cancel booking.");
      await refreshData();
      return;
    }
    setNotice(
      data.refundAmount > 0
        ? `Cancelled stay for ${data.guestName}. Refund: ${formatCents(data.refundAmount)}.`
        : `Cancelled stay for ${data.guestName}.`
    );
    await refreshData();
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
        background: "rgba(2, 8, 18, 0.58)",
        backdropFilter: "blur(4px)",
      }}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(520px, 95vw)",
          height: "100vh",
          overflowY: "auto",
          background: "linear-gradient(180deg, #071422 0%, #0b1b2e 100%)",
          borderLeft: "1px solid rgba(201, 156, 74, 0.35)",
          color: "#e6edf5",
          padding: "24px",
          fontFamily: "system-ui, -apple-system, sans-serif",
          boxShadow: "-12px 0 40px rgba(0, 0, 0, 0.65)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "12px",
            marginBottom: "18px",
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: "20px",
                fontWeight: 600,
                color: "#f3d9a4",
              }}
            >
              {room ? room.name : "Suite 42: The Abyssal Observatory"}
            </h2>
            <p
              style={{
                margin: "6px 0 0",
                fontSize: "13px",
                lineHeight: 1.45,
                color: "#a7bfd4",
              }}
            >
              {room?.description}
            </p>
            {room && (
              <div
                style={{
                  marginTop: "8px",
                  fontSize: "15px",
                  fontWeight: 600,
                  color: "#67e8f9",
                }}
              >
                {formatCents(room.pricePerNight)} / night
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close booking panel"
            style={{
              background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.16)",
              color: "#e6edf5",
              borderRadius: "8px",
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: "14px",
            }}
          >
            Close
          </button>
        </div>

        {error && (
          <div
            style={{
              background: "rgba(185, 28, 28, 0.25)",
              border: "1px solid rgba(248, 113, 113, 0.55)",
              color: "#fecaca",
              padding: "10px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              marginBottom: "14px",
            }}
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            style={{
              background: "rgba(13, 148, 136, 0.22)",
              border: "1px solid rgba(45, 212, 191, 0.5)",
              color: "#ccfbf1",
              padding: "10px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              marginBottom: "14px",
            }}
          >
            {notice}
          </div>
        )}

        {/* Availability Grid */}
        <section style={{ marginBottom: "20px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "8px",
            }}
          >
            <h3 style={{ margin: 0, fontSize: "14px", color: "#f3d9a4" }}>
              Availability (Next 42 Nights · UTC)
            </h3>
            <span style={{ fontSize: "12px", color: "#8ba6bf" }}>
              Click a night to set check-in
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, 1fr)",
              gap: "5px",
            }}
          >
            {nights.map((n) => {
              const isInRange =
                selectedNightCount > 0 &&
                n.date >= checkIn &&
                n.date < checkOut;
              return (
                <button
                  key={n.date}
                  type="button"
                  onClick={() => {
                    setCheckIn(n.date);
                    setCheckOut(addDaysUtc(n.date, 2));
                  }}
                  title={`${n.date}: ${n.available ? "Available" : "Occupied"}`}
                  style={{
                    padding: "6px 2px",
                    borderRadius: "6px",
                    fontSize: "11px",
                    cursor: "pointer",
                    border: isInRange
                      ? "1px solid #67e8f9"
                      : "1px solid rgba(255,255,255,0.1)",
                    background: n.available
                      ? isInRange
                        ? "rgba(34, 211, 238, 0.28)"
                        : "rgba(16, 185, 129, 0.16)"
                      : isInRange
                        ? "rgba(245, 158, 11, 0.35)"
                        : "rgba(239, 68, 68, 0.2)",
                    color: n.available ? "#d1fae5" : "#fecaca",
                  }}
                >
                  <div>{n.date.slice(5)}</div>
                  <div style={{ fontSize: "9px", opacity: 0.8 }}>
                    {n.available ? "Free" : "Taken"}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Reserve / Hold / Waitlist Form */}
        <section
          style={{
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(201, 156, 74, 0.25)",
            borderRadius: "10px",
            padding: "14px",
            marginBottom: "22px",
          }}
        >
          <h3 style={{ margin: "0 0 12px", fontSize: "14px", color: "#f3d9a4" }}>
            Reserve Your Stay
          </h3>
          <div style={{ display: "grid", gap: "10px" }}>
            <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
              Guest Name
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Captain Nemo"
                style={{
                  padding: "8px 10px",
                  borderRadius: "6px",
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "rgba(3, 10, 20, 0.7)",
                  color: "#fff",
                  fontSize: "14px",
                }}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
                Check-in (UTC)
                <input
                  type="date"
                  value={checkIn}
                  min={todayUtc}
                  onChange={(e) => setCheckIn(e.target.value)}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "6px",
                    border: "1px solid rgba(255,255,255,0.18)",
                    background: "rgba(3, 10, 20, 0.7)",
                    color: "#fff",
                    fontSize: "13px",
                  }}
                />
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
                Check-out (UTC)
                <input
                  type="date"
                  value={checkOut}
                  min={addDaysUtc(checkIn || todayUtc, 1)}
                  onChange={(e) => setCheckOut(e.target.value)}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "6px",
                    border: "1px solid rgba(255,255,255,0.18)",
                    background: "rgba(3, 10, 20, 0.7)",
                    color: "#fff",
                    fontSize: "13px",
                  }}
                />
              </label>
            </div>

            {room && selectedNightCount > 0 && (
              <div style={{ fontSize: "13px", color: "#cbd5e1" }}>
                {selectedNightCount} night{selectedNightCount === 1 ? "" : "s"} ·{" "}
                <strong>
                  {formatCents(selectedNightCount * room.pricePerNight)}
                </strong>
                {selectedHasConflict && (
                  <span style={{ color: "#fbbf24", marginLeft: "8px" }}>
                    (Some nights occupied — join waiting list)
                  </span>
                )}
              </div>
            )}

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => submitBooking("book")}
                style={{
                  flex: 1,
                  padding: "9px 12px",
                  borderRadius: "7px",
                  border: "none",
                  background: "#c99c4a",
                  color: "#09131f",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontSize: "13px",
                }}
              >
                Book Now
              </button>
              <button
                type="button"
                onClick={() => submitBooking("hold")}
                style={{
                  flex: 1,
                  padding: "9px 12px",
                  borderRadius: "7px",
                  border: "1px solid rgba(103, 232, 249, 0.45)",
                  background: "rgba(34, 211, 238, 0.14)",
                  color: "#a5f3fc",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontSize: "13px",
                }}
              >
                Hold Room
              </button>
              <button
                type="button"
                onClick={() => submitBooking("waitlist")}
                style={{
                  flex: 1,
                  padding: "9px 12px",
                  borderRadius: "7px",
                  border: "1px solid rgba(251, 191, 36, 0.45)",
                  background: "rgba(245, 158, 11, 0.14)",
                  color: "#fde68a",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontSize: "13px",
                }}
              >
                Join Waitlist
              </button>
            </div>
          </div>
        </section>

        {/* All Bookings List */}
        <section>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "10px",
            }}
          >
            <h3 style={{ margin: 0, fontSize: "14px", color: "#f3d9a4" }}>
              Guest Ledger ({bookings.length})
            </h3>
            <button
              type="button"
              onClick={refreshData}
              disabled={loading}
              style={{
                background: "transparent",
                border: "1px solid rgba(255,255,255,0.2)",
                color: "#cbd5e1",
                borderRadius: "6px",
                padding: "4px 9px",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          {bookings.length === 0 ? (
            <p style={{ fontSize: "13px", color: "#8ba6bf" }}>
              No reservations recorded yet.
            </p>
          ) : (
            <div style={{ display: "grid", gap: "10px" }}>
              {bookings.map((b) => {
                const holdLeftSec =
                  b.status === "held" && b.holdExpiresAt
                    ? Math.max(
                        0,
                        Math.ceil(
                          (new Date(b.holdExpiresAt).getTime() - nowMs) / 1000
                        )
                      )
                    : null;

                return (
                  <div
                    key={b.id}
                    style={{
                      background: "rgba(255,255,255,0.035)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "8px",
                      padding: "12px",
                      fontSize: "13px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "4px",
                      }}
                    >
                      <strong style={{ color: "#f8fafc" }}>{b.guestName}</strong>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "999px",
                          fontSize: "11px",
                          fontWeight: 600,
                          background:
                            b.status === "confirmed"
                              ? "rgba(16, 185, 129, 0.22)"
                              : b.status === "held"
                                ? "rgba(34, 211, 238, 0.22)"
                                : b.status === "waiting"
                                  ? "rgba(245, 158, 11, 0.22)"
                                  : "rgba(148, 163, 184, 0.2)",
                          color:
                            b.status === "confirmed"
                              ? "#6ee7b7"
                              : b.status === "held"
                                ? "#67e8f9"
                                : b.status === "waiting"
                                  ? "#fcd34d"
                                  : "#cbd5e1",
                        }}
                      >
                        {b.status}
                        {holdLeftSec !== null ? ` (${holdLeftSec}s)` : ""}
                      </span>
                    </div>

                    <div style={{ color: "#a7bfd4", marginBottom: "8px" }}>
                      {b.checkIn} → {b.checkOut} · {formatCents(b.totalPrice)}
                      {b.refundAmount > 0 && (
                        <span style={{ color: "#6ee7b7", marginLeft: "8px" }}>
                          Refunded {formatCents(b.refundAmount)}
                        </span>
                      )}
                    </div>

                    {movingId === b.id ? (
                      <div
                        style={{
                          display: "grid",
                          gap: "8px",
                          paddingTop: "6px",
                          borderTop: "1px solid rgba(255,255,255,0.1)",
                        }}
                      >
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "6px",
                          }}
                        >
                          <input
                            type="date"
                            value={moveCheckIn}
                            min={todayUtc}
                            onChange={(e) => setMoveCheckIn(e.target.value)}
                            style={{
                              padding: "6px",
                              borderRadius: "6px",
                              background: "#040d18",
                              border: "1px solid rgba(255,255,255,0.2)",
                              color: "#fff",
                              fontSize: "12px",
                            }}
                          />
                          <input
                            type="date"
                            value={moveCheckOut}
                            min={addDaysUtc(moveCheckIn || todayUtc, 1)}
                            onChange={(e) => setMoveCheckOut(e.target.value)}
                            style={{
                              padding: "6px",
                              borderRadius: "6px",
                              background: "#040d18",
                              border: "1px solid rgba(255,255,255,0.2)",
                              color: "#fff",
                              fontSize: "12px",
                            }}
                          />
                        </div>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            onClick={() => handleMove(b.id)}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "none",
                              background: "#c99c4a",
                              color: "#09131f",
                              fontWeight: 600,
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                          >
                            Save Dates
                          </button>
                          <button
                            type="button"
                            onClick={() => setMovingId(null)}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "1px solid rgba(255,255,255,0.2)",
                              background: "transparent",
                              color: "#cbd5e1",
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {b.status === "held" && (
                          <button
                            type="button"
                            onClick={() => handleConfirm(b.id)}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "none",
                              background: "#10b981",
                              color: "#042f2e",
                              fontWeight: 600,
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
                          >
                            Confirm Hold
                          </button>
                        )}
                        {b.status === "confirmed" && (
                          <button
                            type="button"
                            onClick={() => {
                              setMovingId(b.id);
                              setMoveCheckIn(b.checkIn);
                              setMoveCheckOut(b.checkOut);
                            }}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "1px solid rgba(201, 156, 74, 0.5)",
                              background: "rgba(201, 156, 74, 0.14)",
                              color: "#f3d9a4",
                              fontSize: "12px",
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
                            onClick={() => handleCancel(b.id)}
                            style={{
                              padding: "5px 10px",
                              borderRadius: "6px",
                              border: "1px solid rgba(248, 113, 113, 0.45)",
                              background: "rgba(239, 68, 68, 0.14)",
                              color: "#fecaca",
                              fontSize: "12px",
                              cursor: "pointer",
                            }}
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
      </aside>
    </div>
  );
}
