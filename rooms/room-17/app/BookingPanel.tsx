import { useEffect, useRef, useState } from "react";
import { Booking, dateString, nights, refund, room } from "./room";
import { Icon } from "./Icon";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
function display(date: string, year = false) {
  return new Date(date).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: year ? "numeric" : undefined,
  });
}
function monthOf(date: string) {
  return date.slice(0, 7) + "-01";
}
function shift(month: string, n: number) {
  const d = new Date(month);
  return dateString(d.setUTCMonth(d.getUTCMonth() + n));
}
async function request<T>(route: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch("/api/" + route, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Unable to update your stay.");
  return result;
}
type View = "new" | "manage" | "edit" | "detail" | "cancel";
type Night = { date: string; available: boolean };
export default function BookingPanel({ close }: { close: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View>("new");
  const [now, setNow] = useState(Date.now);
  const today = dateString(now);
  const [month, setMonth] = useState(monthOf(today));
  const [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  const [name, setName] = useState(""),
    [query, setQuery] = useState("");
  const [stays, setStays] = useState<Booking[]>([]);
  const [current, select] = useState<Booking>();
  const [calendar, setCalendar] = useState<Night[]>([]);
  const [message, setMessage] = useState(""),
    [network, setNetwork] = useState("");
  const [saving, setSaving] = useState(false),
    [reload, refresh] = useState(0);

  const editing = view === "edit";
  const scheduling = view === "new" || editing;
  const from = start && start >= today && start < month ? start : month;
  const to = end && end > shift(month, 1) ? end : shift(month, 1);
  const ready = calendar[0]?.date === from && calendar.length === nights(from, to);
  const loading = !!(network || !ready);
  const taken = (night: Night) =>
    !night.available &&
    !(editing && current && current.checkIn <= night.date && current.checkOut > night.date);
  const length = end && start ? nights(start, end) : 0;
  const busy = calendar.some((n) => n.date >= start && n.date < end && taken(n));
  useEffect(() => {
    const node = panel.current!;
    node.showModal();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      node.close();
    };
  }, []);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        if (scheduling) {
          const { nights } = await request<{ nights: Night[] }>(`availability?from=${from}&to=${to}`);
          if (active) setCalendar(nights);
        } else if (view === "manage") {
          const { bookings } = await request<{ bookings: Booking[] }>("bookings");
          if (active) setStays(bookings.reverse());
        } else if (current) {
          const booking = await request<Booking>("bookings/" + current.id);
          if (active) select(booking);
        }
        if (active) setNetwork("");
      } catch {
        if (active) setNetwork("Unable to refresh availability. Retrying…");
      }
      if (active) timer = setTimeout(update, view === "detail" ? 1200 : 3500);
    }
    if (!saving) void update();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [from, to, view, reload, scheduling, current?.id, saving]);
  function navigate(next: View) {
    setMessage("");
    setNetwork("");
    setView(next);
    if (next === "new") {
      setCalendar([]);
      refresh((x) => x + 1);
      setStart("");
      setEnd("");
      setMonth(monthOf(today));
      setName("");
      select(undefined);
    }
    if (next === "manage") setQuery("");
    panel.current?.scrollTo(0, 0);
  }
  function pick(date: string) {
    if (!start || end || date <= start || start < today) {
      setStart(date);
      setEnd("");
    } else if (nights(start, date) > 30) {
      setMessage("Choose a check-out within 30 nights.");
      return;
    } else setEnd(date);
    setMessage("");
  }
  async function submit(action: "book" | "hold" | "wait" | "move" | "cancel" | "confirm") {
    setMessage("");
    setSaving(true);
    try {
      const path = "bookings/" + current?.id;
      const b =
        action === "confirm"
          ? await request<Booking>(path + "/confirm", "POST")
          : action === "cancel"
            ? await request<Booking>(path, "DELETE")
            : action === "move"
              ? await request<Booking>(path, "PATCH", { checkIn: start, checkOut: end })
              : await request<Booking>("bookings", "POST", {
                  checkIn: start,
                  checkOut: end,
                  guestName: name,
                  hold: action === "hold",
                  waitlist: action === "wait",
                });
      select(b);
      navigate("detail");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to save. Check your stays before trying again.");
      refresh((x) => x + 1);
    } finally {
      setSaving(false);
    }
  }
  const monthsDays = calendar.filter((n) => monthOf(n.date) === month);
  const seconds = current?.holdExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(current.holdExpiresAt) - now) / 1000))
    : 0;
  const matches = stays.filter((b) =>
    (b.guestName + " " + b.id).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const disabled =
    saving || loading || !length || start < today || (!editing && !name.trim()) || (editing && busy);
  return (
    <dialog
      ref={panel}
      onCancel={(e) => {
        if (saving) e.preventDefault();
        else close();
      }}
      aria-label="Manta Suite reservations"
      onClick={(e) => {
        if (e.target === panel.current && !saving) close();
      }}
    >
      <section className="panel">
        <div className="panelTop">
          <span>ROOM 17 &nbsp; / &nbsp; RESERVATIONS</span>
          <button title="Close" disabled={saving} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="suite">
          <h2>Manta Suite</h2>
          <div>
            <strong>{money(room.pricePerNight)}</strong> / night
          </div>
        </div>
        <div className="tabs">
          <button
            className={view === "new" ? "chosen" : ""}
            onClick={() => navigate("new")}
            disabled={saving}
          >
            Book a stay
          </button>
          <button
            className={view !== "new" ? "chosen" : ""}
            onClick={() => navigate("manage")}
            disabled={saving}
          >
            Manage stays
          </button>
        </div>
        {scheduling && (
          <>
            {editing && <h3>Move {current?.guestName}’s stay</h3>}
            <div className="range">
              <button
                onClick={() => {
                  setStart("");
                  setEnd("");
                  setMessage("");
                }}
                className={!start ? "active" : ""}
              >
                <small>Check-in</small>
                {start ? display(start, true) : "Select date"}
              </button>
              <button
                onClick={() => {
                  if (start) {
                    setMonth(monthOf(start));
                    setEnd("");
                  }
                }}
                className={start && !end ? "active" : ""}
              >
                <small>Check-out</small>
                {end ? display(end, true) : "Select date"}
              </button>
            </div>
            <div className="month">
              <button
                title="Previous month"
                disabled={month <= monthOf(today)}
                onClick={() => setMonth(shift(month, -1))}
              >
                <Icon name="left" />
              </button>
              {new Date(month).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
              <button title="Next month" onClick={() => setMonth(shift(month, 1))}>
                <Icon name="right" />
              </button>
            </div>
            <div className="grid">
              {"SMTWTFS".split("").map((d, i) => (
                <small key={i}>{d}</small>
              ))}
              {ready ? (
                monthsDays.map((n, i) => {
                  const d = n.date,
                    full = taken(n);
                  return (
                    <button
                      key={d}
                      disabled={d < today || saving}
                      aria-label={display(d, true) + (full ? ", occupied" : ", available")}
                      title={full ? "Occupied night" : "Available night"}
                      style={!i ? { gridColumnStart: new Date(month).getUTCDay() + 1 } : undefined}
                      className={[
                        d === start || d === end ? "selected" : d > start && d < end ? "within" : "",
                        full ? "taken" : "",
                        d === today ? "today" : "",
                      ].join(" ")}
                      onClick={() => pick(d)}
                    >
                      {Number(d.slice(-2))}
                    </button>
                  );
                })
              ) : (
                <p>Checking dates…</p>
              )}
            </div>
            <div className="legend">
              <span className="taken" />
              Occupied night · Select it to join the waiting list
            </div>
            {!editing && (
              <label>
                Guest name
                <input
                  placeholder="Full name"
                  value={name}
                  autoComplete="name"
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {length > 0 && (
              <div className="total">
                <span>
                  {length} night{length > 1 ? "s" : ""}
                </span>
                <strong>{money(room.pricePerNight * length)}</strong>
              </div>
            )}
            {busy && !loading && (
              <p>
                {editing
                  ? "Another stay overlaps these dates. Choose different nights."
                  : "These nights are taken. Joining the list confirms your stay automatically as soon as all nights are free."}
              </p>
            )}
            {editing ? (
              <div className="row">
                <button className="secondary" onClick={() => navigate("detail")}>
                  Back
                </button>
                <button className="primary" disabled={disabled} onClick={() => submit("move")}>
                  Save dates
                </button>
              </div>
            ) : busy ? (
              <button className="primary" disabled={disabled} onClick={() => submit("wait")}>
                Join waiting list
              </button>
            ) : (
              <div className="row">
                <button className="secondary" disabled={disabled} onClick={() => submit("hold")}>
                  Hold dates
                </button>
                <button disabled={disabled} className="primary" onClick={() => submit("book")}>
                  Book now
                </button>
              </div>
            )}
          </>
        )}
        {view === "manage" && (
          <>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find by guest name or booking ID"
              aria-label="Find a stay"
            />
            {!matches.length && !network && <p>{query ? "No matching stays." : "No stays yet."}</p>}
            {matches.map((b) => (
              <button
                className="stay"
                key={b.id}
                onClick={() => {
                  select(b);
                  navigate("detail");
                }}
              >
                <span>
                  <strong>{b.guestName}</strong>
                  <small>
                    {display(b.checkIn)} – {display(b.checkOut, true)}
                  </small>
                </span>
                <em className={b.status}>{b.status}</em>
                <Icon name="right" />
              </button>
            ))}
          </>
        )}
        {current && (view === "detail" || view === "cancel") && (
          <>
            <em className={current.status}>{current.status}</em>
            <h3>{view === "cancel" ? "Cancel this stay?" : current.guestName}</h3>
            <div className="receipt">
              <div>
                Check-in<strong>{display(current.checkIn, true)}</strong>
              </div>
              <div>
                Check-out<strong>{display(current.checkOut, true)}</strong>
              </div>
              <div>
                Total<strong>{money(current.totalPrice)}</strong>
              </div>
              {(view === "cancel" || current.status === "cancelled") && (
                <div>
                  Refund
                  <strong>{money(view === "cancel" ? refund(current, today) : current.refundAmount)}</strong>
                </div>
              )}
            </div>
            <small className="id">Booking ID &nbsp;{current.id}</small>
            {view === "cancel" ? (
              <>
                {current.status === "confirmed" && (
                  <p>
                    Full refund 7 or more days before check-in, half 2–6 days before, and no refund after
                    that.
                  </p>
                )}
                <div className="row">
                  <button className="secondary" onClick={() => navigate("detail")}>
                    Keep stay
                  </button>
                  <button disabled={saving} className="primary danger" onClick={() => submit("cancel")}>
                    Confirm cancellation
                  </button>
                </div>
              </>
            ) : (
              <>
                {current.status === "held" && (
                  <>
                    <p>
                      Time to confirm &nbsp;{" "}
                      <strong>
                        {Math.floor(seconds / 60)}m {seconds % 60}s
                      </strong>
                    </p>
                    <button
                      className="primary"
                      disabled={saving || seconds === 0}
                      onClick={() => submit("confirm")}
                    >
                      Confirm booking
                    </button>
                  </>
                )}
                {current.status === "waiting" && (
                  <p>
                    You're on the waiting list. This stay will be confirmed automatically when the nights
                    become available.
                  </p>
                )}
                {current.status === "confirmed" && (
                  <button
                    className="primary"
                    onClick={() => {
                      setStart(current.checkIn);
                      setEnd(current.checkOut);
                      setMonth(monthOf(current.checkIn < today ? today : current.checkIn));
                      navigate("edit");
                    }}
                  >
                    Change dates
                  </button>
                )}
                {["confirmed", "held", "waiting"].includes(current.status) ? (
                  <button className="cancel" disabled={saving} onClick={() => navigate("cancel")}>
                    {current.status === "waiting"
                      ? "Leave waiting list"
                      : current.status === "held"
                        ? "Release hold"
                        : "Cancel booking"}
                  </button>
                ) : (
                  <button className="primary" onClick={() => navigate("new")}>
                    Book another stay
                  </button>
                )}
              </>
            )}
          </>
        )}
        {(message || network) && (
          <p className="error" role="alert">
            {message || network}
          </p>
        )}
      </section>
    </dialog>
  );
}
