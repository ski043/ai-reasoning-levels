import { useEffect, useRef, useState } from "react";
import { Booking, dateAt, day, room } from "./room";

const dollars = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 });
const offset = (date: string, n: number) => dateAt(Date.parse(date) + day * n);
const display = (date: string) =>
  new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
function monthOf(date: string, n = 0) {
  const d = new Date(date);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  return dateAt(d.getTime());
}
async function request(path: string, method = "GET", data?: unknown) {
  const res = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const payload = await res.json();
  if (!res.ok) throw new Error(payload.error);
  return payload;
}
type Night = { date: string; available: boolean };

export default function Reservations({ close }: { close: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(Date.now);
  const today = dateAt(now);
  const [month, setMonth] = useState(() => monthOf(today));
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [guest, setGuest] = useState("");
  const [view, setView] = useState<"new" | "change" | "manage">("new");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [editing, setEditing] = useState<Booking | null>(null);
  const [cancel, setCancel] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [working, setWorking] = useState(false);
  const [selected, setSelected] = useState(""),
    [search, setSearch] = useState("");
  const [calendar, setCalendar] = useState<Night[]>([]);
  const [update, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const next = month === "9999-12-01" ? "9999-12-31" : monthOf(month, 1);
  const count = (Date.parse(to) - Date.parse(from)) / day;
  const valid = from.length === 10 && to.length === 10 && from >= today && count >= 1 && count <= 30;
  const first = from && from < month && valid ? from : month;
  const last = valid && to > next ? to : next;
  const busyDates = new Set(calendar.filter((n) => !n.available).map((n) => n.date));
  const unavailable = (date: string) =>
    busyDates.has(date) && !(editing && editing.checkIn <= date && editing.checkOut > date);
  const conflict = valid && calendar.some((n) => n.date >= from && n.date < to && unavailable(n.date));
  const covered = calendar[0]?.date === first && calendar[calendar.length - 1]?.date === offset(last, -1);
  useEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(tick);
      dialog.close();
    };
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (view === "manage") {
          const data = await request("bookings");
          if (active) {
            setBookings(data.bookings.reverse());
            const current = data.bookings.find((b: Booking) => b.id === selected);
            if (current?.status === "expired") setNotice("Your hold has expired.");
            if (current?.status === "confirmed")
              setNotice((n) =>
                n.startsWith("You’re on") || n.includes("on hold") ? "Your stay is confirmed." : n,
              );
          }
        } else {
          const data = await request("availability?from=" + first + "&to=" + last);
          if (active) setCalendar(data.nights);
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    const timer = setInterval(load, view === "manage" ? 2000 : 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [first, last, view, update, selected]);
  function reset() {
    setNotice("");
    setError("");
    setCancel("");
    setSelected("");
  }
  function tab(page: "manage" | "new", book?: Booking) {
    reset();
    setSearch("");
    setEditing(book ?? null);
    setFrom(book?.checkIn || "");
    setTo(book?.checkOut || "");
    setMonth(monthOf(book && book.checkIn > today ? book.checkIn : today));
    setView(book ? "change" : page);
    setLoading(true);
    refresh((i) => i + 1);
    panel.current?.scrollTo(0, 0);
  }
  async function change(path: string, method: string, data?: unknown) {
    setWorking(true);
    setNotice("");
    setError("");
    setCancel("");
    try {
      const booking: Booking = await request(path, method, data);
      setBookings((old) => [booking, ...old.filter((b) => b.id !== booking.id)]);
      tab("manage");
      setSelected(booking.id);
      setNotice(
        method === "PATCH"
          ? "Your dates have been updated."
          : {
              held: "Your room is on hold. Confirm before time runs out.",
              confirmed: "Your stay is confirmed.",
              waiting:
                "You’re on the waiting list. Your stay will be confirmed automatically if all nights open up.",
              cancelled: "Reservation cancelled. Your refund is " + dollars(booking.refundAmount) + ".",
              expired: "Your hold has expired.",
            }[booking.status],
      );
    } catch (e) {
      setError((e as Error).message);
      refresh((i) => i + 1);
      panel.current?.scrollTo(0, 0);
    } finally {
      setWorking(false);
    }
  }
  function choose(date: string) {
    reset();
    if (!from || to || date <= from) {
      setFrom(date);
      setTo("");
    } else setTo(date);
  }
  const save = (hold: boolean) =>
    editing
      ? change("bookings/" + editing.id, "PATCH", { checkIn: from, checkOut: to })
      : change("bookings", "POST", {
          guestName: guest,
          checkIn: from,
          checkOut: to,
          hold,
          waitlist: conflict,
        });
  const disabled = !covered || !valid || working || (!editing && !guest.trim()) || !!(editing && conflict);
  const list = bookings.filter((b) => b.guestName.toLowerCase().includes(search.toLowerCase().trim()));
  if (selected) list.sort((a, b) => Number(b.id === selected) - Number(a.id === selected));
  return (
    <dialog
      className="panel"
      ref={panel}
      onCancel={close}
      aria-label="Reservations"
      onClick={(e) => {
        if (e.target === panel.current && e.clientX < panel.current!.getBoundingClientRect().left) close();
      }}
    >
      <div className="spread">
        <div>
          <div className="small">
            Tsukimi Suite <em>✦</em> Room 60
          </div>
          <h2>{editing ? "Change dates" : "Reservations"}</h2>
        </div>
        <button className="round" onClick={close} aria-label="Close reservations">
          ×
        </button>
      </div>
      <div className="tabs">
        <button disabled={working} className={view !== "manage" ? "on" : ""} onClick={() => tab("new")}>
          New stay
        </button>
        <button disabled={working} className={view === "manage" ? "on" : ""} onClick={() => tab("manage")}>
          Manage stays
        </button>
      </div>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {view !== "manage" ? (
        <>
          <div className="spread rate">
            <span>{editing ? "For " + editing.guestName : "Up to 30 nights"}</span>
            <span>
              <b>{dollars(room.pricePerNight)}</b> / night
            </span>
          </div>
          <div className="dates">
            <label>
              Check-in
              <input
                type="date"
                min={today}
                value={from}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.length > 10) return;
                  reset();
                  setFrom(v);
                  if (to <= v) setTo("");
                  if (v >= today && v.length === 10) setMonth(monthOf(v));
                }}
              />
            </label>
            <label>
              Check-out
              <input
                type="date"
                min={from ? offset(from, 1) : offset(today, 1)}
                max={from ? offset(from, 30) : undefined}
                value={to}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.length > 10) return;
                  reset();
                  setTo(v);
                  if (v >= today && v.length === 10) setMonth(monthOf(v));
                }}
              />
            </label>
          </div>
          <div className="spread month">
            <button
              aria-label="Previous month"
              disabled={month <= monthOf(today)}
              onClick={() => setMonth(monthOf(month, -1))}
            >
              ‹
            </button>
            {new Date(month).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
            <button aria-label="Next month" disabled={month === "9999-12-01"} onClick={() => setMonth(next)}>
              ›
            </button>
          </div>
          <div className="calendar">
            {"SMTWTFS".split("").map((d, i) => (
              <small key={i}>{d}</small>
            ))}
            {Array.from({ length: new Date(month).getUTCDay() }, (_, i) => (
              <div key={i} />
            ))}
            {Array.from({ length: (Date.parse(next) - Date.parse(month)) / day }, (_, i) => {
              const d = offset(month, i),
                busy = unavailable(d);
              return (
                <button
                  key={d}
                  aria-label={display(d) + (busy ? " · Unavailable" : "")}
                  disabled={d < today || !covered}
                  className={[
                    d === from || d === to ? "end" : d > from && d < to && from ? "range" : "",
                    busy ? "taken" : "",
                  ].join(" ")}
                  onClick={() => choose(d)}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="legend">Unavailable night{!editing && " · Select to join the waiting list"}</div>
          {!editing && (
            <label>
              Guest name
              <input
                value={guest}
                placeholder="Full name"
                autoComplete="name"
                onChange={(e) => setGuest(e.target.value)}
              />
            </label>
          )}
          {from && to && !valid && <p className="alert">Choose 1 to 30 nights starting today or later.</p>}
          {conflict && (
            <p className="alert">
              {editing
                ? "These dates are taken. Choose another stay."
                : "Some nights are taken. Joining the list confirms your stay automatically when all nights are available."}
            </p>
          )}
          <div className="spread total">
            {valid ? (
              <>
                <span>
                  {count} night{count !== 1 ? "s" : ""} · Total
                </span>
                <b>{dollars(count * room.pricePerNight)}</b>
              </>
            ) : (
              <span>Select {from ? "a check-out date" : "your dates"}</span>
            )}
          </div>
          <div className="actions">
            {editing ? (
              <button onClick={() => tab("manage")}>Back</button>
            ) : (
              !conflict && (
                <button disabled={disabled} onClick={() => save(true)}>
                  Hold room
                </button>
              )
            )}
            <button className="primary" disabled={disabled} onClick={() => save(false)}>
              {editing ? "Save dates" : conflict ? "Join waiting list" : "Book now"}
            </button>
          </div>
          <p className="policy">
            Cancel 7+ days before check-in for a full refund, 2–6 days for 50%, or later for no refund. All
            dates use UTC.
          </p>
        </>
      ) : (
        <>
          {bookings.length > 4 && (
            <label>
              Find a stay
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  reset();
                }}
                placeholder="Search by guest name"
              />
            </label>
          )}
          {!list.length && (
            <p className="notice">
              {loading ? "Looking up stays…" : search ? "No matching stays." : "No reservations yet."}
            </p>
          )}
          {list.map((b) => {
            const left = b.holdExpiresAt
              ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000))
              : 0;
            const held = b.status === "held",
              confirmed = b.status === "confirmed",
              active = held || confirmed || b.status === "waiting";
            const days = (Date.parse(b.checkIn) - Date.parse(today)) / day;
            const refund = confirmed && days >= 2 ? Math.floor(b.totalPrice * (days >= 7 ? 1 : 0.5)) : 0;
            return (
              <article key={b.id}>
                <div className="spread">
                  <h3>{b.guestName}</h3>
                  <strong className={"status " + b.status}>{b.status}</strong>
                </div>
                <p>
                  {display(b.checkIn)} – {display(b.checkOut)}
                </p>
                <div className="spread">
                  <b>{dollars(b.totalPrice)}</b>
                  {held && (
                    <span>
                      Hold · {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                    </span>
                  )}
                  {b.status === "cancelled" && <span>Refunded {dollars(b.refundAmount)}</span>}
                </div>
                {active &&
                  (cancel === b.id ? (
                    <>
                      <p>Cancel this reservation? Refund of {dollars(refund)}.</p>
                      <div className="actions">
                        <button onClick={() => setCancel("")}>Keep stay</button>
                        <button
                          className="primary"
                          disabled={working}
                          onClick={() => change("bookings/" + b.id, "DELETE")}
                        >
                          Yes, cancel
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="actions">
                      <button
                        disabled={working}
                        onClick={() => {
                          setNotice("");
                          setError("");
                          setCancel(b.id);
                        }}
                      >
                        Cancel
                      </button>
                      {held && (
                        <button
                          className="primary"
                          disabled={working || !left}
                          onClick={() => change("bookings/" + b.id + "/confirm", "POST")}
                        >
                          Confirm stay
                        </button>
                      )}
                      {confirmed && (
                        <button className="primary" disabled={working} onClick={() => tab("new", b)}>
                          Change dates
                        </button>
                      )}
                    </div>
                  ))}
              </article>
            );
          })}
        </>
      )}
    </dialog>
  );
}
