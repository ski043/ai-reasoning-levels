import { useCallback, useEffect, useRef, useState } from "react";
import { type Booking, dateKey, nightsBetween, refundFor, room } from "@/lib/room";
import { Calendar, monthRange } from "./calendar";
import { Dialog } from "./dialog";
import { Emblem, Icon } from "./icons";
import {
  type Dates,
  firstOf,
  formatPrice,
  remember,
  request,
  RequestError,
  showDate,
  useNights,
  useStays,
} from "./stays";
import "./reservations.css";

type Mode = "new" | "mine" | "details" | "change" | "cancel";
const blank: Dates = { checkIn: "", checkOut: "" };
const labels: Record<Booking["status"], string> = {
  held: "On hold",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Expired",
};
const titles: Record<Booking["status"], string> = {
  held: "Your stay is on hold",
  confirmed: "Stay confirmed",
  waiting: "You’re on the waiting list",
  cancelled: "Reservation cancelled",
  expired: "This hold has expired",
};

function Amount({ nights, total }: { nights: number; total: number }) {
  return (
    <div className="amount">
      <span>
        {nights} {nights === 1 ? "night" : "nights"} × {formatPrice(room.pricePerNight)}
      </span>
      <strong>{formatPrice(total)}</strong>
    </div>
  );
}

function Status({ value }: { value: Booking["status"] }) {
  return <span className={"status " + value}>{labels[value]}</span>;
}

function Policy() {
  return (
    <details className="policy">
      <summary>Cancellation policy</summary>
      <p>
        Cancel at least 7 days before check-in for a full refund, or 2–6 days before for a 50% refund. Later
        cancellations are non-refundable. We use UTC dates.
      </p>
      <p>
        Holds and waiting list places are free. Once a stay is confirmed, the same cancellation terms apply.
      </p>
    </details>
  );
}

function StayFacts({ booking }: { booking: Booking }) {
  return (
    <div className="stay-facts">
      <div>
        <span>Guest</span>
        <strong>{booking.guestName}</strong>
      </div>
      <div>
        <span>Check-in</span>
        <strong>{showDate(booking.checkIn)}</strong>
      </div>
      <div>
        <span>Check-out</span>
        <strong>{showDate(booking.checkOut)}</strong>
      </div>
      <Amount nights={nightsBetween(booking.checkIn, booking.checkOut)} total={booking.totalPrice} />
      {booking.status === "cancelled" && (
        <div className="refunded">
          <span>Refund</span>
          <strong>{formatPrice(booking.refundAmount)}</strong>
        </div>
      )}
    </div>
  );
}

function Reference({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  async function copy() {
    const input = ref.current!;
    input.select();
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      setCopied(document.execCommand("copy"));
    }
  }
  return (
    <div className="reference">
      <label htmlFor="reference">Booking ID</label>
      <div>
        <input readOnly id="reference" ref={ref} value={id} onFocus={(e) => e.currentTarget.select()} />
        <button aria-label={copied ? "Copied booking ID" : "Copy booking ID"} onClick={copy}>
          <Icon name={copied ? "check" : "copy"} size={17} />
        </button>
      </div>
      <p>{copied ? "Copied. " : ""}Save this ID to find your stay on another device.</p>
    </div>
  );
}

function Countdown({ expires, refresh }: { expires: string; refresh: () => void }) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (seconds === 0) refresh();
  }, [seconds, refresh]);
  return (
    <div className="countdown">
      <Icon name="clock" />
      {seconds > 0 ? (
        <span>
          Time to confirm{" "}
          <b>
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </b>
        </span>
      ) : (
        "Checking your hold…"
      )}
    </div>
  );
}

export function Reservations({ onClose }: { onClose: () => void }) {
  const [today, setToday] = useState(() => dateKey(Date.now()));
  const [mode, setMode] = useState<Mode>("new");
  const [month, setMonth] = useState(() => firstOf(today));
  const [dates, setDates] = useState<Dates>(blank);
  const [name, setName] = useState("");
  const [lookup, setLookup] = useState("");
  const [booking, setBooking] = useState<Booking>();
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [shouldRefresh, refresh] = useState(0);
  const refreshHold = useCallback(() => refresh((n) => n + 1), []);
  const scroll = useRef<HTMLDivElement>(null);
  const changing = mode === "change";
  const editing = mode === "new" || changing;
  const { from, to } = monthRange(month);
  const { checkIn, checkOut } = dates;
  const nights = nightsBetween(checkIn, checkOut);
  const rangeProblem =
    (checkIn && checkIn.length !== 10) || (checkOut && checkOut.length !== 10)
      ? "Enter a four-digit year."
      : checkIn && checkIn < today
        ? "Check-in must be today or later."
        : checkIn && checkOut && (!(nights >= 1) || nights > 30)
          ? "Choose a stay of 1 to 30 nights."
          : "";
  const range = checkIn && checkOut && !rangeProblem ? dates : null;
  const availability = useNights(from, to, range, shouldRefresh, editing);
  const mine = useStays(shouldRefresh, mode === "mine");
  const taken = (date: string) => {
    if (changing && booking && date >= booking.checkIn && date < booking.checkOut) return false;
    return availability?.busy?.has(date) ?? false;
  };
  const occupied =
    !!range &&
    Array.from(availability?.busy ?? []).some((day) => day >= checkIn && day < checkOut && taken(day));
  const ready = !!range && !!availability?.busy;
  const status = booking?.status;
  const id = booking?.id;
  const action = changing ? "Save new dates" : occupied ? "Join waiting list" : "Book stay";

  useEffect(() => {
    const tick = setInterval(() => setToday(dateKey(Date.now())), 5000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
  }, [mode]);
  useEffect(() => {
    if (!id || (mode !== "details" && mode !== "cancel") || status === "expired" || status === "cancelled")
      return;
    let live = true;
    async function sync() {
      if (lock.current) return;
      try {
        const current = await request<Booking>("bookings/" + id);
        if (!live || lock.current) return;
        setBooking(current);
        if (current.status !== status) {
          setMode("details");
          setNotice(current.status === "confirmed" ? "Your dates opened up. The room is yours." : "");
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    }
    void sync();
    const poll = setInterval(sync, status === "confirmed" ? 7500 : 2000);
    window.addEventListener("focus", sync);
    return () => {
      live = false;
      clearInterval(poll);
      window.removeEventListener("focus", sync);
    };
  }, [id, status, mode, shouldRefresh]);

  function go(next: Mode) {
    setError("");
    setNotice("");
    setMode(next);
    refresh((n) => n + 1);
  }
  function reserve() {
    setDates(blank);
    setMonth(firstOf(today));
    setBooking(undefined);
    go("new");
  }
  function show(item: Booking) {
    setBooking(item);
    go("details");
  }
  function edit() {
    if (!booking) return;
    setDates({ checkIn: booking.checkIn, checkOut: booking.checkOut });
    setMonth(firstOf(booking.checkIn < today ? today : booking.checkIn));
    go("change");
  }
  async function submit(path: string, method: string, body?: object, success = "") {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    setConflict(false);
    setNotice("");
    try {
      const item = await request<Booking>("bookings" + path, {
        method,
        ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
      });
      remember(item);
      show(item);
      setNotice(success);
      setLookup("");
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof RequestError && e.status === 409) {
        setConflict(true);
        refresh((n) => n + 1);
      }
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  function book(hold = false) {
    if (!ready || lock.current) return;
    if (changing) {
      if (!occupied) void submit("/" + id, "PATCH", dates, "Your dates have been updated.");
      return;
    }
    const guestName = name.trim();
    setConflict(false);
    if (!guestName || [...guestName].length > 100) {
      setError("Enter a name of 1 to 100 characters.");
      return;
    }
    void submit("", "POST", { guestName, ...dates, hold, waitlist: occupied });
  }
  const sameDates = changing && booking?.checkIn === checkIn && booking?.checkOut === checkOut;
  const warning = (message: string) => (
    <p className="warning" role="alert">
      <Icon name="info" size={17} />
      {message}
    </p>
  );
  const cancelText =
    status === "waiting" ? "Leave waiting list" : status === "held" ? "Release hold" : "Cancel stay";
  return (
    <Dialog label="Reservations" onClose={onClose} className="sheet">
      <div className="sheet-title">
        <div className="eyebrow">
          <Emblem />
          Aurelia Suite
        </div>
        <button type="button" className="round" onClick={onClose} aria-label="Close reservations">
          <Icon name="close" />
        </button>
      </div>
      <div className="sheet-content" ref={scroll}>
        <div className="booking-tabs">
          <button type="button" aria-pressed={mode === "new"} disabled={pending} onClick={reserve}>
            Book a stay
          </button>
          <button type="button" aria-pressed={mode !== "new"} disabled={pending} onClick={() => go("mine")}>
            My stays
          </button>
        </div>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              book();
            }}
          >
            <div className="section-heading">
              <h2>{changing ? "Change dates" : "Plan your stay"}</h2>
              <p>
                <b>{formatPrice(room.pricePerNight)}</b> / night
              </p>
            </div>
            <Calendar
              dates={dates}
              month={month}
              today={today}
              loading={!availability?.busy}
              taken={taken}
              select={(dates) => {
                setDates(dates);
                setError("");
              }}
              changeMonth={setMonth}
            />
            {availability?.error && (
              <div className="refresh">
                {warning(availability.error)}
                <button className="text-link" type="button" onClick={() => refresh((n) => n + 1)}>
                  Retry
                </button>
              </div>
            )}
            {rangeProblem && warning(rangeProblem)}
            {occupied &&
              (changing ? (
                warning("One or more nights are taken. Your original stay is unchanged.")
              ) : (
                <p className="wait-note" role="status">
                  These nights are taken. Join the waiting list for automatic confirmation when they’re
                  free.
                </p>
              ))}
            {!changing && (
              <label className="field">
                Guest name
                <input
                  name="guestName"
                  value={name}
                  placeholder="Full name"
                  autoComplete="name"
                  required
                  onChange={(e) => {
                    setName(e.target.value);
                    setError("");
                  }}
                />
              </label>
            )}
            <div className="booking-bottom">
              {range ? (
                <Amount nights={nights} total={nights * room.pricePerNight} />
              ) : (
                <p className="date-prompt">
                  {checkIn ? "Choose a check-out date" : "Choose your check-in and check-out dates"}
                </p>
              )}
              {error && (!occupied || !conflict) && warning(error)}
              <div className="actions">
                {changing ? (
                  <button
                    className="outline"
                    type="button"
                    disabled={pending}
                    onClick={() => go("details")}
                  >
                    Back
                  </button>
                ) : (
                  !occupied && (
                    <button
                      className="outline"
                      type="button"
                      disabled={!ready || pending}
                      onClick={() => book(true)}
                    >
                      <Icon name="clock" size={17} />
                      Hold
                    </button>
                  )
                )}
                <button
                  type="submit"
                  className="solid"
                  disabled={!ready || pending || sameDates || (changing && occupied)}
                >
                  {pending ? "Saving…" : action}
                  <Icon name="arrow" size={17} />
                </button>
              </div>
            </div>
            <Policy />
          </form>
        )}
        {mode === "mine" && (
          <section>
            <h2>My stays</h2>
            <p className="sub">Reservations saved in this browser</p>
            <div className="stay-list">
              {mine.error ? (
                warning(mine.error)
              ) : !mine.stays ? (
                <p>Checking stays…</p>
              ) : !mine.stays.length ? (
                <div className="no-stays">
                  <Icon name="calendar" size={28} />
                  <p>No stays saved here yet.</p>
                  <button className="text-link" onClick={reserve}>
                    Choose dates
                    <Icon name="arrow" size={16} />
                  </button>
                </div>
              ) : (
                mine.stays.map((item) => (
                  <button
                    type="button"
                    className="stay-card"
                    key={item.id}
                    disabled={pending}
                    onClick={() => show(item)}
                  >
                    <span>
                      <span className="card-date">
                        {showDate(item.checkIn)} – {showDate(item.checkOut)}
                      </span>
                      <span className="card-guest">{item.guestName}</span>
                      <Status value={item.status} />
                    </span>
                    <Icon name="right" size={16} />
                  </button>
                ))
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!lookup.trim()) return;
                if (!/^[a-z0-9-]+$/i.test(lookup.trim())) {
                  setError("Enter the booking ID from your reservation.");
                  return;
                }
                void submit("/" + encodeURIComponent(lookup.trim()), "GET");
              }}
            >
              <label className="field">
                Find a stay by booking ID
                <input
                  type="text"
                  placeholder="Paste a booking ID"
                  required
                  value={lookup}
                  onChange={(e) => {
                    setLookup(e.target.value);
                    setError("");
                  }}
                />
              </label>
              {error && warning(error)}
              <button type="submit" className="solid" disabled={!lookup.trim() || pending}>
                <Icon name="search" size={17} />
                Find stay
              </button>
            </form>
          </section>
        )}
        {mode === "details" && booking && (
          <section className="stay-page">
            <button type="button" className="back" disabled={pending} onClick={() => go("mine")}>
              <Icon name="left" size={14} />
              All my stays
            </button>
            <Status value={booking.status} />
            <h2 role="status">{titles[booking.status]}</h2>
            {notice && <p className="success">{notice}</p>}
            {booking.status === "held" && booking.holdExpiresAt && (
              <Countdown expires={booking.holdExpiresAt} refresh={refreshHold} />
            )}
            {booking.status === "waiting" && (
              <p className="sub">
                We’ll confirm this stay automatically when every night is available. Check back here for
                live updates.
              </p>
            )}
            {booking.status === "expired" && (
              <p className="sub">The room is no longer held for you. Choose new dates to try again.</p>
            )}
            <StayFacts booking={booking} />
            <Reference id={booking.id} />
            {error && warning(error)}
            {status === "held" && (
              <button
                className="solid"
                disabled={pending}
                onClick={() => submit("/" + id + "/confirm", "POST")}
              >
                Confirm stay
                <Icon name="check" size={18} />
              </button>
            )}
            {status === "confirmed" && (
              <button className="solid" disabled={pending} onClick={edit}>
                <Icon name="calendar" size={18} />
                Change dates
              </button>
            )}
            {status === "cancelled" || status === "expired" ? (
              <button className="solid" onClick={reserve}>
                Book a new stay
                <Icon name="arrow" size={18} />
              </button>
            ) : (
              <button className="cancel-action" disabled={pending} onClick={() => go("cancel")}>
                {cancelText}
              </button>
            )}
            {status !== "cancelled" && status !== "expired" && <Policy />}
          </section>
        )}
        {mode === "cancel" && booking && (
          <section className="stay-page">
            <h2>{cancelText}?</h2>
            <p className="sub">
              {status === "waiting"
                ? "You’ll lose your place in the waiting list."
                : status === "held"
                  ? "Your hold will end and the nights will be released."
                  : "This releases your nights. You can’t undo a cancellation."}
            </p>
            <StayFacts booking={booking} />
            {status === "confirmed" && (
              <div className="refund-preview">
                Your refund <strong>{formatPrice(refundFor(booking, today))}</strong>
              </div>
            )}
            {error && warning(error)}
            <div className="actions">
              <button className="outline" disabled={pending} onClick={() => go("details")}>
                Go back
              </button>
              <button
                className="solid danger"
                disabled={pending}
                onClick={() => submit("/" + id, "DELETE")}
              >
                {pending ? "Saving…" : cancelText}
              </button>
            </div>
            <Policy />
          </section>
        )}
      </div>
    </Dialog>
  );
}
