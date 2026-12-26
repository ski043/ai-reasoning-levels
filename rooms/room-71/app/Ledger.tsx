"use client";

import { useCallback, useEffect, useState } from "react";
import type { Booking } from "@/lib/bookings";

const KEY = "room71.stays";
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const time = (d: string) => Date.parse(d + "T00:00:00Z");
const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const nice = (d: string) =>
  new Date(time(d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const nightsOf = (a: string, b: string) => Math.round((time(b) - time(a)) / DAY);

function loadIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, body: body ? JSON.stringify(body) : undefined, headers: { "content-type": "application/json" } });
  } catch {
    throw new Error("The front desk is not answering. Please try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
  return data as T;
}

export default function Ledger({ onClose }: { onClose: () => void }) {
  const today = iso(Date.now());
  const [room, setRoom] = useState<{ name: string; description: string; pricePerNight: number } | null>(null);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [free, setFree] = useState<Record<string, boolean>>({});
  const [checkIn, setIn] = useState("");
  const [checkOut, setOut] = useState("");
  const [rangeFree, setRangeFree] = useState<boolean | null>(null);
  const [name, setName] = useState("");
  const [ids, setIds] = useState<string[]>(loadIds);
  const [stays, setStays] = useState<Booking[]>([]);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [cancelling, setCancelling] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(Date.now);

  const [y, m] = month.split("-").map(Number);
  const first = Date.UTC(y, m - 1, 1);
  const next = Date.UTC(y, m, 1);
  const days = Math.round((next - first) / DAY);
  const offset = (new Date(first).getUTCDay() + 6) % 7;

  const validRange = !!checkIn && !!checkOut && checkOut > checkIn;
  const nights = validRange ? nightsOf(checkIn, checkOut) : 0;

  const remember = useCallback((id: string) => {
    setIds((old) => {
      const all = [...new Set([...old, id])];
      try {
        localStorage.setItem(KEY, JSON.stringify(all));
      } catch {}
      return all;
    });
  }, []);

  const refresh = () => setTick((t) => t + 1);

  useEffect(() => {
    api<NonNullable<typeof room>>("/api/room").then(setRoom, (e) => setNotice({ ok: false, text: e.message }));
    const every = setInterval(refresh, 4000);
    const second = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(every);
      clearInterval(second);
    };
  }, []);

  useEffect(() => {
    let stale = false;
    void (async () => {
      try {
        const a = await api<{ nights: { date: string; available: boolean }[] }>(
          `/api/availability?from=${iso(first)}&to=${iso(next)}`,
        );
        const all = await api<{ bookings: Booking[] }>("/api/bookings");
        let ok: boolean | null = null;
        if (validRange && nights <= 30) {
          const r = await api<{ nights: { date: string; available: boolean }[] }>(
            `/api/availability?from=${checkIn}&to=${checkOut}`,
          );
          // when moving, the stay's own nights count as free
          ok = r.nights.every((n) => n.available || (!!moving && moving.checkIn <= n.date && n.date < moving.checkOut));
        }
        if (stale) return;
        setFree(Object.fromEntries(a.nights.map((n) => [n.date, n.available])));
        setStays(all.bookings.filter((b) => ids.includes(b.id)));
        setRangeFree(ok);
      } catch (e) {
        if (!stale) setNotice({ ok: false, text: (e as Error).message });
      }
    })();
    return () => {
      stale = true;
    };
  }, [first, next, checkIn, checkOut, validRange, nights, moving, ids, tick]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ ok: true, text: await work() });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const clearDates = () => {
    setIn("");
    setOut("");
    setRangeFree(null);
  };

  function choose(date: string) {
    setNotice(null);
    setRangeFree(null);
    if (!checkIn || checkOut || date <= checkIn) {
      setIn(date);
      setOut("");
    } else setOut(date);
  }

  const create = (kind: "book" | "hold" | "waitlist") =>
    run(async () => {
      const b = await api<Booking>("/api/bookings", "POST", {
        guestName: name,
        checkIn,
        checkOut,
        hold: kind === "hold",
        waitlist: kind === "waitlist",
      });
      remember(b.id);
      clearDates();
      if (b.status === "waiting") return "You are on the waiting list. If those nights free up, they are yours automatically.";
      if (b.status === "held") return "Held for you. Confirm below before the time runs out.";
      return `Booked: ${nice(b.checkIn)} to ${nice(b.checkOut)} for ${money(b.totalPrice)}. See you then.`;
    });

  const move = () =>
    run(async () => {
      const b = await api<Booking>(`/api/bookings/${moving!.id}`, "PATCH", { checkIn, checkOut });
      setMoving(null);
      clearDates();
      return `Your stay now runs ${nice(b.checkIn)} to ${nice(b.checkOut)}, ${money(b.totalPrice)}.`;
    });

  const confirm = (b: Booking) =>
    run(async () => {
      await api(`/api/bookings/${b.id}/confirm`, "POST");
      return "Confirmed. The room is yours.";
    });

  const cancel = (b: Booking) =>
    run(async () => {
      const done = await api<Booking>(`/api/bookings/${b.id}`, "DELETE");
      setCancelling("");
      if (moving?.id === b.id) setMoving(null);
      return b.status === "confirmed" ? `Cancelled. Your refund is ${money(done.refundAmount)}.` : "Cancelled.";
    });

  const find = () =>
    run(async () => {
      const b = await api<Booking>(`/api/bookings/${encodeURIComponent(code.trim())}`);
      remember(b.id);
      setCode("");
      return "Found it. It is listed under your stays.";
    });

  function refundPreview(b: Booking) {
    if (b.status !== "confirmed") return "Nothing has been charged.";
    const d = nightsOf(today, b.checkIn);
    const amount = d >= 7 ? b.totalPrice : d >= 2 ? Math.floor(b.totalPrice / 2) : 0;
    return `You will be refunded ${money(amount)} of ${money(b.totalPrice)}.`;
  }

  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="ledger" role="dialog" aria-label="Guest ledger">
        <header>
          <div>
            <h2>{room?.name ?? "Guest ledger"}</h2>
            <p>{room?.description}</p>
            {room && (
              <p className="price">
                {money(room.pricePerNight)} a night · set by the hotel
              </p>
            )}
          </div>
          <button onClick={onClose} aria-label="Close ledger">
            ✕
          </button>
        </header>

        {notice && <div className={`notice ${notice.ok ? "good" : "bad"}`}>{notice.text}</div>}

        <div className="columns">
          <div>
            <h3>{moving ? "Pick your new dates" : "Availability"}</h3>
            <div className="monthbar">
              <button disabled={month <= today.slice(0, 7)} onClick={() => setMonth(iso(first - DAY).slice(0, 7))} aria-label="Previous month">
                ‹
              </button>
              <strong>{new Date(first).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
              <button onClick={() => setMonth(iso(next).slice(0, 7))} aria-label="Next month">
                ›
              </button>
            </div>
            <div className="calendar">
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                <span key={d} className="weekday">
                  {d}
                </span>
              ))}
              {Array.from({ length: offset }, (_, i) => (
                <span key={"o" + i} />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const date = iso(first + i * DAY);
                const own = !!moving && moving.checkIn <= date && date < moving.checkOut;
                const taken = free[date] === false && !own;
                const picked = date === checkIn || date === checkOut || (validRange && date > checkIn && date < checkOut);
                return (
                  <button
                    key={date}
                    data-date={date}
                    disabled={date < today}
                    className={[taken ? "taken" : "free", own ? "own" : "", picked ? "picked" : ""].join(" ")}
                    title={taken ? "Taken (still fine as a check-out day)" : "Free"}
                    onClick={() => choose(date)}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <p className="legend">
              <i className="free" /> free <i className="taken" /> taken <i className="picked" /> your choice
            </p>

            <div className="dates">
              <label>
                Check-in
                <input type="date" min={today} value={checkIn} onChange={(e) => {
                  setIn(e.target.value);
                  setRangeFree(null);
                  if (e.target.value >= today) setMonth(e.target.value.slice(0, 7));
                }} />
              </label>
              <label>
                Check-out
                <input type="date" min={checkIn || today} value={checkOut} onChange={(e) => {
                  setOut(e.target.value);
                  setRangeFree(null);
                }} />
              </label>
            </div>
            <p className="summary">
              {!checkIn && "Choose your first night."}
              {checkIn && !checkOut && "Now choose your check-out day."}
              {validRange && room && (
                <>
                  {nights} night{nights > 1 ? "s" : ""} · <b>{money(nights * room.pricePerNight)}</b>
                  {nights > 30 ? " · stays are limited to 30 nights" : rangeFree === false ? " · not all nights are free" : rangeFree ? " · all free" : ""}
                </>
              )}
              {checkIn && checkOut && !validRange && "Check-out must be after check-in."}
            </p>

            {moving ? (
              <div className="row">
                <button className="primary" disabled={busy || !validRange} onClick={move}>
                  Move my stay here
                </button>
                <button onClick={() => { setMoving(null); clearDates(); }}>Keep old dates</button>
              </div>
            ) : (
              <>
                <label>
                  Guest name
                  <input value={name} maxLength={100} placeholder="Your name" onChange={(e) => setName(e.target.value)} />
                </label>
                <div className="row">
                  {rangeFree === false ? (
                    <button className="primary" disabled={busy || !validRange || !name.trim()} onClick={() => create("waitlist")}>
                      Join the waiting list
                    </button>
                  ) : (
                    <>
                      <button className="primary" disabled={busy || !validRange || !name.trim()} onClick={() => create("book")}>
                        Book now
                      </button>
                      <button disabled={busy || !validRange || !name.trim()} onClick={() => create("hold")}>
                        Hold for a few minutes
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          <div>
            <h3>Your stays</h3>
            {!stays.length && <p className="legend">Nothing yet. Stays booked in this browser appear here.</p>}
            <ul className="stays">
              {[...stays].reverse().map((b) => {
                const left = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
                const live = ["held", "confirmed", "waiting"].includes(b.status);
                return (
                  <li key={b.id} data-id={b.id}>
                    <div>
                      <b>{b.guestName}</b> <span className={`tag ${b.status}`}>{b.status}</span>
                    </div>
                    <div>
                      {nice(b.checkIn)} → {nice(b.checkOut)} · {money(b.totalPrice)}
                    </div>
                    {b.status === "held" && (
                      <div className="hold">Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</div>
                    )}
                    {b.status === "cancelled" && <div>Refunded {money(b.refundAmount)}</div>}
                    <div className="code">code {b.id}</div>
                    {live && cancelling !== b.id && (
                      <div className="row">
                        {b.status === "held" && (
                          <button className="primary" disabled={busy} onClick={() => confirm(b)}>
                            Confirm
                          </button>
                        )}
                        {b.status === "confirmed" && (
                          <button
                            disabled={busy}
                            onClick={() => {
                              setMoving(b);
                              clearDates();
                              if (b.checkIn >= today) setMonth(b.checkIn.slice(0, 7));
                            }}
                          >
                            Change dates
                          </button>
                        )}
                        <button disabled={busy} onClick={() => setCancelling(b.id)}>
                          Cancel
                        </button>
                      </div>
                    )}
                    {live && cancelling === b.id && (
                      <div className="row">
                        <span>{refundPreview(b)}</span>
                        <button className="danger" disabled={busy} onClick={() => cancel(b)}>
                          Yes, cancel
                        </button>
                        <button onClick={() => setCancelling("")}>Keep it</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <label>
              Have a booking code?
              <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="paste it here" />
            </label>
            <div className="row">
              <button disabled={busy || !code.trim()} onClick={find}>
                Find booking
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
