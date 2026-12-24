"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface Night {
  date: string;
  available: boolean;
}

const DAY = 86_400_000;
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY;
export const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0 })}`;
const pretty = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("The line to the front desk is down. Please try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "The front desk did not understand that.");
  return data as T;
}

// Remember which stays were made in this browser. Storage can be blocked inside an iframe.
const KEY = "room9.stays";
let memory: string[] = [];
function mine(): string[] {
  try {
    memory = [...new Set([...memory, ...JSON.parse(localStorage.getItem(KEY) ?? "[]")])];
  } catch {}
  return memory;
}
function remember(id: string) {
  memory = [...new Set([...mine(), id])];
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {}
}

export default function Ledger({
  onClose,
  onChanged,
  onMood,
}: {
  onClose: () => void;
  onChanged: () => void;
  onMood: (m: "good" | "bad") => void;
}) {
  const [tab, setTab] = useState<"book" | "stays">("book");
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [nights, setNights] = useState<Record<string, boolean>>({});
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [rangeFree, setRangeFree] = useState<boolean | null>(null);
  const [name, setName] = useState("");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [price, setPrice] = useState<number | null>(null);
  const [moving, setMoving] = useState<Booking | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [version, setVersion] = useState(0);
  const panel = useRef<HTMLDivElement>(null);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    panel.current?.focus();
    api<{ pricePerNight: number }>("/api/room").then((r) => setPrice(r.pricePerNight)).catch(() => {});
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(refresh, 10_000);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(poll);
    };
  }, [refresh]);

  const first = `${month}-01`;
  const nextMonth = addDays(first, 32).slice(0, 7);

  useEffect(() => {
    let live = true;
    api<{ nights: Night[] }>(`/api/availability?from=${first}&to=${nextMonth}-01`)
      .then((r) => live && setNights(Object.fromEntries(r.nights.map((n) => [n.date, n.available]))))
      .catch((e) => live && setNotice({ text: e.message, bad: true }));
    api<{ bookings: Booking[] }>("/api/bookings")
      .then((r) => live && setBookings(r.bookings))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [first, nextMonth, version]);

  const count = from && to ? daysBetween(from, to) : 0;
  const isOwn = useCallback((d: string) => !!moving && d >= moving.checkIn && d < moving.checkOut, [moving]);

  useEffect(() => {
    let live = true;
    setRangeFree(null);
    if (from && to && daysBetween(from, to) <= 30) {
      api<{ nights: Night[] }>(`/api/availability?from=${from}&to=${to}`)
        .then((r) => live && setRangeFree(r.nights.every((n) => n.available || isOwn(n.date))))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [from, to, version, isOwn]);

  function choose(d: string) {
    setNotice(null);
    if (!from || to || d <= from) {
      setFrom(d);
      setTo(null);
    } else if (daysBetween(from, d) > 30) {
      setNotice({ text: "A stay can be at most 30 nights.", bad: true });
    } else setTo(d);
  }

  async function run(work: () => Promise<string>, mood: "good" | "bad" = "good") {
    setBusy(true);
    setNotice(null);
    try {
      const text = await work();
      setNotice({ text });
      onMood(mood);
    } catch (e) {
      setNotice({ text: (e as Error).message, bad: true });
      onMood("bad");
    }
    setBusy(false);
    refresh();
    onChanged();
  }

  const reserve = (kind: "book" | "hold" | "waitlist") =>
    run(async () => {
      const b = await api<Booking>("/api/bookings", "POST", {
        guestName: name,
        checkIn: from,
        checkOut: to,
        hold: kind === "hold",
        waitlist: kind === "waitlist",
      });
      remember(b.id);
      setFrom(null);
      setTo(null);
      setTab("stays");
      if (b.status === "held") return "Held for you. Confirm below before the sand runs out.";
      if (b.status === "waiting") return "You are on the waiting list. If the nights come free, they become yours automatically.";
      return `Booked! ${money(b.totalPrice)} for ${pretty(b.checkIn)} to ${pretty(b.checkOut)}. The Night Porter has been told.`;
    });

  const applyMove = () =>
    run(async () => {
      const b = await api<Booking>(`/api/bookings/${moving!.id}`, "PATCH", { checkIn: from, checkOut: to });
      setMoving(null);
      setFrom(null);
      setTo(null);
      setTab("stays");
      return `Moved to ${pretty(b.checkIn)} – ${pretty(b.checkOut)}. New total ${money(b.totalPrice)}.`;
    });

  const confirm = (b: Booking) =>
    run(async () => {
      await api(`/api/bookings/${b.id}/confirm`, "POST");
      return "Confirmed. Your bed under the shell is waiting.";
    });

  const cancel = (b: Booking) =>
    run(async () => {
      const c = await api<Booking>(`/api/bookings/${b.id}`, "DELETE");
      setCancelling(null);
      if (b.status === "waiting") return "You have left the waiting list.";
      if (b.status === "held") return "The hold is released.";
      return `Cancelled. Refund: ${money(c.refundAmount)}.`;
    });

  function refundPreview(b: Booking) {
    if (b.status === "waiting") return "Leave the waiting list?";
    if (b.status === "held") return "Release this hold? Nothing has been charged.";
    const d = daysBetween(today(), b.checkIn);
    const r = d >= 7 ? b.totalPrice : d >= 2 ? Math.floor(b.totalPrice / 2) : 0;
    return `Cancel this stay? You will be refunded ${money(r)} of ${money(b.totalPrice)}.`;
  }

  const waitingIds = bookings.filter((b) => b.status === "waiting" && b.checkIn >= today()).map((b) => b.id);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    const ids = new Set(mine());
    return bookings.filter((b) => (q ? b.guestName.toLowerCase().includes(q) || b.id === q : ids.has(b.id))).reverse();
  }, [bookings, find]);

  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const length = daysBetween(first, `${nextMonth}-01`);
  const named = name.trim().length > 0;

  return (
    <div
      className="ledger"
      role="dialog"
      aria-label="The Tide Ledger"
      tabIndex={-1}
      ref={panel}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <header>
        <div>
          <h2>The Tide Ledger</h2>
          <p>{price ? `${money(price)} a night · one party per night · dates in UTC` : "Room 9"}</p>
        </div>
        <button className="x" onClick={onClose} aria-label="Close the ledger">
          ×
        </button>
      </header>
      <nav>
        <button className={tab === "book" ? "on" : ""} onClick={() => setTab("book")}>
          {moving ? "New dates" : "Book a stay"}
        </button>
        <button className={tab === "stays" ? "on" : ""} onClick={() => setTab("stays")}>
          My stays
        </button>
      </nav>

      {notice && (
        <p className={`notice ${notice.bad ? "bad" : ""}`} role="status">
          {notice.text}
        </p>
      )}

      {tab === "book" && (
        <section>
          {moving && (
            <p className="moving">
              Moving {moving.guestName}’s stay of {pretty(moving.checkIn)} – {pretty(moving.checkOut)}.{" "}
              <button
                className="link"
                onClick={() => {
                  setMoving(null);
                  setFrom(null);
                  setTo(null);
                }}
              >
                Keep the old dates
              </button>
            </p>
          )}
          <div className="month">
            <button onClick={() => setMonth(addDays(first, -1).slice(0, 7))} disabled={month <= today().slice(0, 7)} aria-label="Previous month">
              ‹
            </button>
            <strong>{new Date(`${first}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
            <button onClick={() => setMonth(nextMonth)} aria-label="Next month">
              ›
            </button>
          </div>
          <div className="grid">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="dow">
                {d}
              </span>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <span key={i} />
            ))}
            {Array.from({ length }, (_, i) => {
              const d = addDays(first, i);
              const past = d < today();
              const own = isOwn(d);
              const free = nights[d] !== false || own;
              const inside = from && to ? d > from && d < to : false;
              const cls = [free ? "free" : "taken", own ? "own" : "", d === from ? "start" : "", d === to ? "end" : "", inside ? "inside" : ""].join(" ");
              return (
                <button
                  key={d}
                  className={cls}
                  disabled={past}
                  onClick={() => choose(d)}
                  aria-label={`${pretty(d)}, ${free ? "free" : "taken"}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <p className="legend">
            <i className="l-free" /> free <i className="l-taken" /> taken {moving && <><i className="l-own" /> yours now</>}
          </p>

          <p className="summary">
            {!from && "Pick your check-in day."}
            {from && !to && `Check-in ${pretty(from)}. Now pick your check-out day.`}
            {from && to && (
              <>
                <b>
                  {pretty(from)} → {pretty(to)}
                </b>
                <br />
                {count} night{count > 1 ? "s" : ""}
                {price ? ` · ${money(count * price)}` : ""}
                {rangeFree === false && <span className="warn"> · some nights are taken</span>}
              </>
            )}
          </p>

          {moving ? (
            <div className="actions">
              <button className="primary" disabled={busy || !to || rangeFree !== true} onClick={applyMove}>
                Move my stay
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (named && to && rangeFree) void reserve("book");
              }}
            >
              <label>
                Your name
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Ada Lovelace" autoComplete="name" />
              </label>
              <div className="actions">
                {rangeFree === false ? (
                  <button type="button" className="primary" disabled={busy || !named} onClick={() => reserve("waitlist")}>
                    Join the waiting list
                  </button>
                ) : (
                  <>
                    <button type="submit" className="primary" disabled={busy || !named || !rangeFree}>
                      Book now
                    </button>
                    <button type="button" disabled={busy || !named || !rangeFree} onClick={() => reserve("hold")}>
                      Hold for a while
                    </button>
                  </>
                )}
              </div>
              {to && !named && <p className="hint">Sign your name to continue.</p>}
            </form>
          )}
        </section>
      )}

      {tab === "stays" && (
        <section>
          <label>
            Find another stay (name or booking number)
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Leave empty for stays made here" />
          </label>
          {shown.length === 0 && <p className="summary">{find ? "Nothing under that name." : "No stays yet. The ledger is waiting."}</p>}
          <ul>
            {shown.map((b) => {
              const left = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
              const live = b.status === "confirmed" || b.status === "held" || b.status === "waiting";
              return (
                <li key={b.id} className={b.status}>
                  <div className="row">
                    <strong>{b.guestName}</strong>
                    <span className={`tag ${b.status}`}>{b.status}</span>
                  </div>
                  <div>
                    {pretty(b.checkIn)} → {pretty(b.checkOut)} · {money(b.totalPrice)}
                  </div>
                  {b.status === "held" && (
                    <div className="warn">
                      {left > 0 ? `Held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} more` : "The hold is running out…"}
                    </div>
                  )}
                  {b.status === "waiting" && waitingIds.includes(b.id) && <div>Number {waitingIds.indexOf(b.id) + 1} on the waiting list</div>}
                  {b.status === "cancelled" && b.refundAmount > 0 && <div>Refunded {money(b.refundAmount)}</div>}
                  <div className="ref">No. {b.id}</div>
                  {live && cancelling !== b.id && (
                    <div className="actions">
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
                            setFrom(null);
                            setTo(null);
                            setNotice(null);
                            setMonth((b.checkIn < today() ? today() : b.checkIn).slice(0, 7));
                            setTab("book");
                          }}
                        >
                          Change dates
                        </button>
                      )}
                      <button disabled={busy} onClick={() => setCancelling(b.id)}>
                        {b.status === "waiting" ? "Leave list" : "Cancel"}
                      </button>
                    </div>
                  )}
                  {live && cancelling === b.id && (
                    <div className="confirm">
                      <p>{refundPreview(b)}</p>
                      <div className="actions">
                        <button className="danger" disabled={busy} onClick={() => cancel(b)}>
                          Yes, cancel
                        </button>
                        <button onClick={() => setCancelling(null)}>Keep it</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
