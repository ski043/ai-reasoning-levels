import { useEffect, useRef, useState } from "react";
import { DAY, isoDate, nights, refund, room, type Booking, type Night } from "@/lib/room";
import { Icon, Lettering, Whale } from "./pixels";
import "./reservations.css";

type Mode = "plan" | "manage" | "details" | "edit";
type Status = Booking["status"];
const statusLabels: Record<Status, string> = {
  held: "On hold",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  expired: "Expired",
  waiting: "Waiting list",
};
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  });
function formatDate(value: string, year = false) {
  return new Date(value).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: year ? "numeric" : undefined,
  });
}
const monthOf = (value: string) => value.slice(0, 7) + "-01";
function nextMonth(value: string, delta: number) {
  const d = new Date(value);
  d.setUTCMonth(d.getUTCMonth() + delta, 1);
  return isoDate(d.getTime());
}

async function api<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "We couldn't complete that request. Try again.");
  return value;
}
function message(e: unknown) {
  return e instanceof Error && !(e instanceof TypeError) ? e.message : "Connection lost. Please try again.";
}

// Keep just opaque references here. Status, prices and dates always come from
// the API, including when the hotel embeds the room in a storage-limited frame.
const storageKey = "whalesong-reservation-ids";
let memoryIds: string[] = [];
function remembered() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(stored))
      return Array.from(new Set([...memoryIds, ...stored.filter((id) => typeof id === "string")]));
  } catch {}
  return memoryIds;
}
function remember(id: string) {
  memoryIds = [id, ...remembered().filter((key) => key !== id)];
  try {
    localStorage.setItem(storageKey, JSON.stringify(memoryIds));
  } catch {}
}
const bookingPath = (id: string) => "bookings/" + encodeURIComponent(id);
const fetchBooking = (id: string) => api<Booking>(bookingPath(id));

function useNights(active: boolean, from: string, to: string, revision: number) {
  const [result, setResult] = useState<{ key: string; data: Night[]; error: boolean }>();
  const key = from + "/" + to + "/" + revision;
  useEffect(() => {
    if (!active) return;
    let stale = false;
    async function refresh() {
      try {
        const { nights } = await api<{ nights: Night[] }>(`availability?from=${from}&to=${to}`);
        if (!stale) setResult({ key, data: nights, error: false });
      } catch {
        if (!stale) setResult({ key, data: [], error: true });
      }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [from, to, key, active, revision]);
  return active && result?.key === key ? result : null;
}
function StatusTag({ status }: { status: Status }) {
  return <span className={"status " + status}>{statusLabels[status]}</span>;
}
function Calendar({
  month,
  setMonth,
  today,
  days,
  taken,
  start,
  end,
  choose,
}: {
  month: string;
  setMonth: (value: string) => void;
  today: string;
  days: Night[];
  taken: (n: Night) => boolean;
  start: string;
  end: string;
  choose: (day: string) => void;
}) {
  const first = new Date(month);
  const gap = (first.getUTCDay() + 6) % 7;
  const count = nights(month, nextMonth(month, 1));
  return (
    <section className="calendar" aria-label="Nightly availability">
      <div className="month">
        <button
          type="button"
          className="previous"
          aria-label="Previous month"
          disabled={month <= monthOf(today)}
          onClick={() => setMonth(nextMonth(month, -1))}
        >
          <Icon name="arrow" />
        </button>
        <h3>{first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>
        <button
          type="button"
          aria-label="Next month"
          disabled={month === "9999-11-01"}
          onClick={() => setMonth(nextMonth(month, 1))}
        >
          <Icon name="arrow" />
        </button>
      </div>
      <div className="cal-grid">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span className="weekday" key={d}>
            {d}
          </span>
        ))}
        {Array.from({ length: gap }, (_, i) => (
          <div key={i} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const d = isoDate(first.getTime() + i * DAY);
          const past = d < today;
          const full = !!days[i] && taken(days[i]);
          const classes = [
            "day",
            full && !past ? "busy" : "",
            d === today ? "today" : "",
            d === start ? "first" : "",
            d === end ? "last" : "",
            d > start && d < end ? "between" : "",
          ].join(" ");
          const description = past ? "Past" : !days[i] ? "Checking" : full ? "Taken" : "Available";
          return (
            <button
              type="button"
              className={classes}
              aria-label={formatDate(d, true) + ", " + description}
              aria-pressed={d === start || d === end}
              key={d}
              onClick={() => choose(d)}
              disabled={past || !days[i]}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="legend">
        <span>Available</span>
        <span>Taken</span>
        <span>Selected</span>
      </div>
    </section>
  );
}

export default function Reservations({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>("plan");
  const [now, setNow] = useState(Date.now);
  const today = isoDate(now);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(isoDate(now + DAY));
  const [month, setMonth] = useState(monthOf(today));
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [booking, setBooking] = useState<Booking>();
  const [stays, setStays] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(false);
  const [reference, setReference] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [copied, setCopied] = useState(false);
  const editor = mode === "plan" || mode === "edit";
  const changing = mode === "edit";
  const duration = nights(start, end);
  const valid = start >= today && duration >= 1 && duration <= 30 && start.length === 10 && end.length === 10;
  const calendar = useNights(editor, month, nextMonth(month, 1), revision);
  const selected = useNights(editor && valid, start, end, revision);
  const taken = (n: Night) =>
    !n.available && !(changing && booking && n.date >= booking.checkIn && n.date < booking.checkOut);
  const occupied = selected?.data.some(taken);
  const ready = valid && !!selected && !selected.error;
  const id = booking?.id;
  const held = booking?.status === "held";
  const left = held ? Math.max(0, Math.ceil((Date.parse(booking.holdExpiresAt!) - now) / 1000)) : 0;
  const expired = held && left === 0;
  const live = held || booking?.status === "waiting";
  const waiting = booking?.status === "waiting";
  const price = duration * room.pricePerNight;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      element.close();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (mode !== "manage" && mode !== "details") return;
    let stale = false;
    let timer: number | undefined;
    async function refresh(first: boolean) {
      if (pending) return;
      try {
        if (mode === "manage") {
          if (first) setLoading(true);
          const results = await Promise.allSettled(remembered().map(fetchBooking));
          if (stale) return;
          setStays(results.flatMap((item) => (item.status === "fulfilled" ? [item.value] : [])));
          if (results.some((item) => item.status === "rejected")) setError("Some saved stays could not be loaded.");
        } else if (id) {
          const current = await fetchBooking(id);
          if (!stale) setBooking(current);
        }
      } catch (e) {
        if (!stale) setError(message(e));
      } finally {
        if (!stale) {
          setLoading(false);
          timer = window.setTimeout(() => refresh(false), expired ? 650 : live ? 2000 : 5000);
        }
      }
    }
    void refresh(true);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [mode, id, pending, revision, expired, live]);

  function go(target: Mode) {
    setError("");
    setCancelling(false);
    setCopied(false);
    setMode(target);
    dialog.current?.scrollTo(0, 0);
  }
  function pickStart(day: string) {
    setStart(day);
    setEnd("");
    setError("");
    if (day >= today && day.length === 10 && day < "9999-12-01") setMonth(monthOf(day));
  }
  function choose(day: string) {
    setError("");
    if (!start || end || day <= start || nights(start, day) > 30) pickStart(day);
    else setEnd(day);
  }
  function show(b: Booking) {
    setBooking(b);
    setNow(Date.now());
    go("details");
  }
  function edit(b: Booking) {
    setStart(b.checkIn);
    setEnd(b.checkOut);
    setMonth(monthOf(b.checkIn));
    go("edit");
  }

  async function submit(action: "book" | "hold" | "change" | "confirm" | "cancel" | "lookup") {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      let result: Booking;
      const dates = { checkIn: start, checkOut: end };
      if (action === "book" || action === "hold") {
        if (!name.trim()) throw new Error("Please enter the guest's name.");
        if ([...name.trim()].length > 100) throw new Error("Guest names can have up to 100 characters.");
        result = await api("bookings", "POST", {
          guestName: name.trim(),
          ...dates,
          hold: action === "hold",
          waitlist: action === "book" && !!occupied,
        });
      } else if (action === "lookup") {
        if (!reference.trim()) throw new Error("Enter a reservation ID.");
        result = await fetchBooking(reference.trim());
        setReference("");
      } else if (action === "confirm") {
        result = await api(bookingPath(id!) + "/confirm", "POST");
      } else if (action === "cancel") {
        result = await api(bookingPath(id!), "DELETE");
      } else {
        result = await api(bookingPath(id!), "PATCH", dates);
      }
      remember(result.id);
      show(result);
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(false);
      setRevision((value) => value + 1);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(id!);
      setCopied(true);
    } catch {
      const input = dialog.current?.querySelector<HTMLInputElement>(".reference input");
      input?.select();
    }
  }
  const issue =
    calendar?.error || selected?.error
      ? "Availability could not be loaded. Retrying…"
      : start && start < today
        ? "Check-in must be today or later."
        : !start || !end
          ? ""
          : !valid
            ? "Choose a stay of 1 to 30 nights."
            : !ready
              ? ""
              : occupied
                ? changing
                  ? "Those nights are taken. Please choose another stay."
                  : "These nights are taken. If they open up, your stay will be confirmed automatically."
                : "";
  const refAmount = booking ? refund(booking, today) : 0;

  return (
    <dialog
      className={"reservations" + (editor ? " wide" : "")}
      aria-label="Reservations"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onClose();
      }}
      onClick={(e) => {
        if (!pending && e.target === dialog.current) onClose();
      }}
    >
      <div className="window">
        <header className="desk-header">
          <div>
            <Whale />
            <h2 aria-label="Reservations">
              <Lettering value="Reservations" />
            </h2>
          </div>
          <button type="button" className="close" disabled={pending} aria-label="Close reservations" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="tabs">
          <button className={mode === "plan" ? "selected" : ""} disabled={pending} onClick={() => go("plan")}>
            New stay
          </button>
          <button className={mode !== "plan" ? "selected" : ""} disabled={pending} onClick={() => go("manage")}>
            My stays
          </button>
        </div>
        {editor && (
          <form
            className="planner"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready && !(changing && occupied)) void submit(changing ? "change" : "book");
            }}
          >
            <fieldset disabled={pending}>
              <Calendar
                month={month}
                setMonth={setMonth}
                today={today}
                days={calendar?.data || []}
                taken={taken}
                start={start}
                end={end}
                choose={choose}
              />
              <div className="policy">
                Dates use UTC. Select 1–30 nights. Another guest may check in on your check-out date.
              </div>
            </fieldset>
            <fieldset disabled={pending} className="stay-form">
              <div className="room-label">ROOM 19</div>
              <h3>{changing ? "Change dates" : room.name}</h3>
              <p className="rate">{money(room.pricePerNight)} per night</p>
              <div className="date-row">
                <label>
                  Check-in
                  <input
                    type="date"
                    required
                    value={start}
                    min={today}
                    max="9999-12-30"
                    onChange={(e) => pickStart(e.target.value)}
                  />
                </label>
                <label>
                  Check-out
                  <input
                    type="date"
                    required
                    value={end}
                    min={start ? isoDate(Date.parse(start) + DAY) : today}
                    max="9999-12-31"
                    onChange={(e) => {
                      const v = e.target.value;
                      setEnd(v);
                      setError("");
                      if (v >= today && v.length === 10 && v < "9999-12-01") setMonth(monthOf(v));
                    }}
                  />
                </label>
              </div>
              <label>
                Guest name
                <input
                  type="text"
                  placeholder="Full name"
                  autoComplete="name"
                  value={changing ? booking?.guestName : name}
                  disabled={changing}
                  required
                  onChange={(e) => {
                    setName(e.target.value);
                    setError("");
                  }}
                />
              </label>
              <div className="summary">
                <span aria-live="polite">
                  {!start
                    ? "Choose check-in"
                    : !end
                      ? "Choose check-out"
                      : !valid
                        ? "Stay total"
                        : !ready
                          ? "Checking dates…"
                          : duration + (duration === 1 ? " night" : " nights")}
                </span>
                <strong>{valid ? money(price) : "—"}</strong>
              </div>
              {(issue || error) && (
                <div role="status" className={error ? "error" : "notice"}>
                  {error || issue}
                </div>
              )}
              <button type="submit" className="primary" disabled={!ready || (changing && !!occupied)}>
                {pending ? "Saving…" : changing ? "Save new dates" : occupied ? "Join waiting list" : "Book now"}
              </button>
              {changing ? (
                <button type="button" className="secondary" onClick={() => go("details")}>
                  Keep current dates
                </button>
              ) : (
                !occupied && (
                  <button type="button" className="secondary" disabled={!ready} onClick={() => void submit("hold")}>
                    Hold room
                  </button>
                )
              )}
            </fieldset>
          </form>
        )}
        {mode === "manage" && (
          <section className="manage">
            {loading ? (
              <p>Looking up your stays…</p>
            ) : stays.length === 0 ? (
              <div className="empty">
                <Icon name="calendar" />
                <h3>No stays saved here</h3>
                <p>Book a new stay or look up an existing one below.</p>
              </div>
            ) : (
              <div className="stay-list">
                {stays.map((b) => (
                  <button key={b.id} disabled={pending} onClick={() => show(b)}>
                    <div>
                      <strong>
                        {formatDate(b.checkIn)} – {formatDate(b.checkOut, true)}
                      </strong>
                      <p>{b.guestName}</p>
                    </div>
                    <StatusTag status={b.status} />
                    <Icon name="arrow" />
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit("lookup");
              }}
            >
              <label>
                Find a stay by reservation ID
                <span className="lookup">
                  <input
                    value={reference}
                    autoComplete="off"
                    placeholder="Reservation ID"
                    onChange={(e) => {
                      setReference(e.target.value);
                      setError("");
                    }}
                  />
                  <button className="secondary" disabled={pending}>
                    Find
                  </button>
                </span>
              </label>
            </form>
            {error && (
              <div role="alert" className="error">
                {error}
              </div>
            )}
          </section>
        )}
        {mode === "details" && booking && (
          <section className="details">
            <div className="receipt">
              <div className="row">
                <h3>{room.name}</h3>
                <StatusTag status={booking.status} />
              </div>
              <p className="guest">{booking.guestName}</p>
              <div className="row dates">
                <p>
                  Check-in<strong>{formatDate(booking.checkIn, true)}</strong>
                </p>
                <Icon name="arrow" />
                <p>
                  Check-out<strong>{formatDate(booking.checkOut, true)}</strong>
                </p>
              </div>
              <div className="summary">
                <span>Stay total</span>
                <strong>{money(booking.totalPrice)}</strong>
              </div>
              {booking.status === "cancelled" && (
                <div className="row">
                  <span>Refund</span>
                  <strong>{money(booking.refundAmount)}</strong>
                </div>
              )}
              <label className="reference">
                Reservation ID
                <span>
                  <input readOnly value={booking.id} onClick={(e) => e.currentTarget.select()} />
                  <button onClick={copy}>{copied ? "Copied" : "Copy"}</button>
                </span>
              </label>
            </div>
            {!cancelling && held && (
              <p className="countdown">
                {expired
                  ? "Checking hold…"
                  : "Hold expires in " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0")}
              </p>
            )}
            {!cancelling && waiting && (
              <p>Your stay will be confirmed automatically when all your nights become available.</p>
            )}
            {error && (
              <div role="alert" className="error">
                {error}
              </div>
            )}
            {cancelling ? (
              <div className="cancel-check">
                <h3>{waiting ? "Leave the waiting list?" : held ? "Release your hold?" : "Cancel this stay?"}</h3>
                {booking.status === "confirmed" && (
                  <p>
                    Your refund today is <strong>{money(refAmount)}</strong>. Cancellations 7 or more days before
                    check-in receive a full refund, 2–6 days receive half, and later cancellations receive no refund.
                  </p>
                )}
                <button className="danger" disabled={pending} onClick={() => void submit("cancel")}>
                  {pending ? "Cancelling…" : "Yes, cancel"}
                </button>
                <button className="secondary" disabled={pending} onClick={() => setCancelling(false)}>
                  Go back
                </button>
              </div>
            ) : (
              <>
                {held && (
                  <button className="primary" disabled={pending || expired} onClick={() => void submit("confirm")}>
                    Confirm booking
                  </button>
                )}
                {booking.status === "confirmed" && (
                  <button className="primary" disabled={pending} onClick={() => edit(booking)}>
                    Change dates
                  </button>
                )}
                {booking.status === "confirmed" || live ? (
                  <button className="cancel-link" disabled={pending || expired} onClick={() => setCancelling(true)}>
                    {waiting ? "Leave waiting list" : held ? "Release hold" : "Cancel stay"}
                  </button>
                ) : (
                  <button className="primary" onClick={() => go("plan")}>
                    Book another stay
                  </button>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </dialog>
  );
}
