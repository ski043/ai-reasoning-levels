"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { isoDay, nightCount, refund, room, type Booking, type Status } from "@/lib/contracts";
import { Calendar, brief } from "./calendar";
import { api, body, DeskError, remember, saved } from "./client";
import { Icon, Crest } from "./icons";
import "./desk.css";

const price = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
const cancellationTerms =
  "Cancel at least 7 days before arrival for a full refund, or 2–6 days before for a 50% refund. There’s no refund for cancellations on the day of arrival or the day before. Dates use UTC.";
const lengthText = (n: number) => n + " night" + (n === 1 ? "" : "s");
const label: Record<Status, string> = {
  held: "On hold",
  confirmed: "Confirmed",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Expired",
};
const titles: Record<Status, string> = {
  held: "Your dates are held",
  confirmed: "Your stay is booked",
  waiting: "You’re on the list",
  cancelled: "Stay cancelled",
  expired: "Your hold expired",
};
type Mode = "new" | "find" | "details" | "move";

function State({ status }: { status: Status }) {
  return <span className={"status " + status}>{label[status]}</span>;
}
function remainingTime(when: string | null, clock: number) {
  if (!when) return "";
  const seconds = Math.max(0, Math.ceil((Date.parse(when) - clock) / 1000));
  const m = Math.floor(seconds / 60),
    s = seconds % 60;
  return m + ":" + String(s).padStart(2, "0");
}

function Reference({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  async function copy() {
    ref.current?.select();
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      try {
        setCopied(document.execCommand("copy"));
      } catch {}
    }
  }
  return (
    <div className="reference">
      <label htmlFor="booking-code">Booking ID</label>
      <div>
        <input
          ref={ref}
          aria-label="Booking ID"
          readOnly
          id="booking-code"
          value={code}
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy booking ID"}
          title="Copy booking ID"
          onClick={copy}
        >
          <Icon name={copied ? "check" : "copy"} size={17} />
        </button>
      </div>
      <p>{copied ? "Copied. " : ""}Save this ID to find your stay on another device.</p>
    </div>
  );
}

function receiptDate(date: string) {
  return brief(date) + ", " + date.slice(0, 4);
}
function Receipt({ booking, now }: { booking: Booking; now: number }) {
  const nights = nightCount(booking.checkIn, booking.checkOut);
  return (
    <div className="ticket">
      <div className="ticket-row name-row">
        <span>Guest</span>
        <b>{booking.guestName}</b>
      </div>
      <div className="ticket-row">
        <span>Check-in</span>
        <b>{receiptDate(booking.checkIn)}</b>
      </div>
      <div className="ticket-row">
        <span>Check-out</span>
        <b>{receiptDate(booking.checkOut)}</b>
      </div>
      <div className="ticket-row total-row">
        <span>{lengthText(nights)} · USD</span>
        <b>{price(booking.totalPrice)}</b>
      </div>
      {booking.holdExpiresAt && (
        <div className="ticket-row expires">
          <Icon name="clock" size={17} />
          Hold expires in <b>{remainingTime(booking.holdExpiresAt, now)}</b>
        </div>
      )}
      {booking.status === "cancelled" && (
        <div className="ticket-row">
          <span>Refund</span>
          <b>{price(booking.refundAmount)}</b>
        </div>
      )}
    </div>
  );
}

function Find({ select, error, searching }: { select: (id: string) => void; error: string; searching: boolean }) {
  const [code, setCode] = useState("");
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [issue, setIssue] = useState(false);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const records = await Promise.allSettled(
        saved().map((id) => api<Booking>("/api/bookings/" + encodeURIComponent(id)))
      );
      if (!active) return;
      setRows(records.flatMap((p) => (p.status === "fulfilled" ? [p.value] : [])));
      setIssue(
        records.some(
          (r) => r.status === "rejected" && (!(r.reason instanceof DeskError) || r.reason.status !== 404)
        )
      );
      setLoading(false);
    };
    load();
    const interval = window.setInterval(load, 6000);
    window.addEventListener("storage", load);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("storage", load);
    };
  }, []);
  return (
    <section className="find">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) select(code.trim());
        }}
      >
        <label htmlFor="lookup">Find a stay by booking ID</label>
        <div className="lookup-row">
          <input
            type="text"
            value={code}
            id="lookup"
            placeholder="Paste your booking ID"
            autoComplete="off"
            onChange={(e) => setCode(e.target.value)}
          />
          <button className="dark" type="submit" disabled={searching || !code.trim()}>
            Find
          </button>
        </div>
      </form>
      {error && (
        <p className="feedback" role="alert">
          {error}
        </p>
      )}
      <h3>On this device</h3>
      {loading ? (
        <p className="desk-note">Looking for stays…</p>
      ) : rows.length === 0 && !issue ? (
        <div className="no-stays">
          <Icon name="key" size={28} />
          <p>Stays you book here will appear on this device. You can also enter an ID above to manage a stay.</p>
        </div>
      ) : null}
      {issue && <p className="feedback">Some stays could not be loaded. Reconnecting…</p>}
      <div className="saved-stays">
        {rows.map((b) => (
          <button className="stay" key={b.id} onClick={() => select(b.id)} disabled={searching}>
            <span>
              <b>{b.guestName}</b>
              <span>
                {brief(b.checkIn)} – {brief(b.checkOut)}, {b.checkOut.slice(0, 4)}
              </span>
            </span>
            <State status={b.status} />
            <Icon name="next" size={15} />
          </button>
        ))}
      </div>
    </section>
  );
}

export function Desk() {
  const [mode, setMode] = useState<Mode>("new");
  const [editing, setEditing] = useState<Booking | null>(null);
  const [name, setName] = useState("");
  const [arrival, setArrival] = useState("");
  const [departure, setDeparture] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [rate, setRate] = useState(room.pricePerNight);
  const [busy, setBusy] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const pendingRef = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const today = isoDay(now);
  const length = arrival && departure ? nightCount(arrival, departure) : 0;
  const isMove = mode === "move";
  const isDetails = mode === "details" && !!editing;
  const occupied = busy === true;
  const valid =
    length > 0 &&
    length <= 30 &&
    arrival >= today &&
    busy !== null &&
    !pending &&
    (isMove
      ? !occupied && (editing?.checkIn !== arrival || editing?.checkOut !== departure)
      : !!name.trim() && [...name.trim()].length <= 100);
  useEffect(() => {
    api<typeof room>("/api/room")
      .then((details) => setRate(details.pricePerNight))
      .catch(() => {});
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const show = useCallback((mode: Mode) => {
    setError("");
    setNote("");
    setConfirmCancel(false);
    setTermsOpen(false);
    setMode(mode);
    content.current?.closest(".panel")?.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    if (termsOpen || confirmCancel)
      content.current?.querySelector(".terms, .cancel-verify")?.scrollIntoView({ block: "nearest" });
  }, [termsOpen, confirmCancel]);
  const agenda = useCallback((start: string, end: string) => {
    setArrival(start);
    setDeparture(end);
    setBusy(null);
    setError("");
    setNote("");
  }, []);
  function startNew() {
    agenda("", "");
    setEditing(null);
    setName("");
    show("new");
  }
  function manage(booking: Booking, message = "") {
    setNow(Date.now());
    remember(booking.id);
    setEditing(booking);
    show("details");
    setNote(message);
  }
  const id = editing?.id,
    status = editing?.status,
    expiry = editing?.holdExpiresAt;
  useEffect(() => {
    if (!id || mode !== "details" || !["held", "waiting", "confirmed"].includes(status ?? "")) return;
    let stale = false;
    const refresh = async () => {
      if (pendingRef.current) return;
      try {
        const b = await api<Booking>("/api/bookings/" + encodeURIComponent(id));
        if (!stale && !pendingRef.current) {
          setEditing(b);
          if (b.status !== status) {
            setConfirmCancel(false);
            setNote(
              status === "waiting" && b.status === "confirmed"
                ? "Your dates opened up. Your stay is now confirmed."
                : ""
            );
          }
        }
      } catch {
        /* Retry on the next poll. */
      }
    };
    const poll = window.setInterval(refresh, status === "waiting" ? 2500 : 6000);
    const atExpiry = expiry
      ? window.setTimeout(refresh, Math.max(0, Date.parse(expiry) - Date.now()) + 40)
      : undefined;
    window.addEventListener("focus", refresh);
    return () => {
      stale = true;
      clearInterval(poll);
      clearTimeout(atExpiry);
      window.removeEventListener("focus", refresh);
    };
  }, [id, status, expiry, mode]);

  async function send(path: string, options: RequestInit = {}, message = "") {
    if (pendingRef.current) return;
    setError("");
    setNote("");
    setPending(true);
    pendingRef.current = true;
    try {
      const b = await api<Booking>("/api/bookings" + path, options);
      manage(b, message);
    } catch (e) {
      if (e instanceof DeskError) {
        setError(e.message);
        if (e.status === 409) {
          setRevision((v) => v + 1);
          if (id) {
            const latest = await api<Booking>("/api/bookings/" + id).catch(() => null);
            if (latest) {
              setEditing(latest);
              if (latest.status !== status) {
                setMode("details");
                setConfirmCancel(false);
              }
            }
          }
        }
      } else setError("The desk couldn’t be reached. Please check your connection and try again.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }
  function submit(hold: boolean) {
    if (!valid) return;
    const fields = { checkIn: arrival, checkOut: departure };
    if (isMove) void send("/" + id, { method: "PATCH", ...body(fields) }, "Dates updated.");
    else
      void send("", { method: "POST", ...body({ ...fields, guestName: name.trim(), hold, waitlist: occupied }) });
  }
  function formSubmit(e: FormEvent) {
    e.preventDefault();
    submit(false);
  }
  function move() {
    if (!editing) return;
    agenda(editing.checkIn, editing.checkOut);
    show("move");
  }
  function lookup(code: string) {
    if (!/^[a-zA-Z0-9_-]+$/.test(code)) {
      setError("Enter the booking ID from your reservation.");
      return;
    }
    void send("/" + encodeURIComponent(code));
  }
  return (
    <div className="desk-inner" ref={content}>
      <header className="desk-head">
        <div className="mini-crest">
          <Crest size={29} />
          <span className="eyebrow">Tsukimi · Suite 64</span>
        </div>
        <h2>{isMove ? "Change dates" : isDetails ? "Your stay" : "Reservations"}</h2>
      </header>
      {isDetails && editing ? (
        <section className="detail">
          <button className="text-link" disabled={pending} onClick={() => show("find")}>
            <Icon name="back" size={15} />
            My stays
          </button>
          <div className="message" aria-live="polite">
            <State status={editing.status} />
            <h3>{titles[editing.status]}</h3>
            {note && (
              <p className="desk-note" role="status">
                {note}
              </p>
            )}
            {editing.status === "held" && <p>Confirm before the timer ends to keep these nights.</p>}
            {editing.status === "waiting" && (
              <p>
                Your stay will be confirmed automatically when all your nights become available. Check back here
                for updates.
              </p>
            )}
            {editing.status === "expired" && (
              <p>The hold ended before it was confirmed. You can choose dates again.</p>
            )}
          </div>
          <Receipt booking={editing} now={now} />
          {error && (
            <p className="feedback" role="alert">
              {error}
            </p>
          )}
          {confirmCancel ? (
            <div className="cancel-verify">
              <h3>
                {status === "held"
                  ? "Release this hold?"
                  : status === "waiting"
                    ? "Leave the waiting list?"
                    : "Cancel this stay?"}
              </h3>
              {status === "confirmed" ? (
                <p>
                  Cancel now for a refund of{" "}
                  <strong>{price(refund(editing.checkIn, editing.totalPrice, now))}</strong>. This will release
                  your nights immediately.
                </p>
              ) : (
                <p>
                  {status === "held"
                    ? "This will release the room immediately."
                    : "You’ll lose your place in the queue."}
                </p>
              )}
              <div className="actions">
                <button className="secondary" disabled={pending} onClick={() => setConfirmCancel(false)}>
                  Go back
                </button>
                <button
                  className="primary"
                  disabled={pending}
                  onClick={() => send("/" + id, { method: "DELETE" })}
                >
                  {status === "held" ? "Release hold" : status === "waiting" ? "Leave list" : "Yes, cancel"}
                </button>
              </div>
            </div>
          ) : (
            <div className="manage-actions">
              {status === "held" && (
                <button
                  className="primary"
                  disabled={pending || (!!expiry && Date.parse(expiry) <= now)}
                  onClick={() => send("/" + id + "/confirm", { method: "POST" })}
                >
                  Confirm booking
                  <Icon name="check" size={18} />
                </button>
              )}
              {status === "confirmed" && (
                <button className="primary" onClick={move} disabled={pending}>
                  <Icon name="calendar" size={18} />
                  Change dates
                </button>
              )}
              {status !== "expired" && status !== "cancelled" && (
                <button className="under cancel-link" disabled={pending} onClick={() => setConfirmCancel(true)}>
                  {status === "held"
                    ? "Release hold"
                    : status === "waiting"
                      ? "Leave waiting list"
                      : "Cancel stay"}
                </button>
              )}
              {(status === "cancelled" || status === "expired") && (
                <button className="primary" onClick={startNew}>
                  Choose new dates
                </button>
              )}
            </div>
          )}
          <Reference code={editing.id} />
          {status === "confirmed" && <p className="policy">{cancellationTerms}</p>}
          <button className="under again" onClick={startNew} disabled={pending}>
            Book another stay
          </button>
        </section>
      ) : (
        <>
          {isMove ? (
            <button className="text-link" onClick={() => show("details")} disabled={pending}>
              <Icon name="back" size={15} />
              Keep current dates
            </button>
          ) : (
            <div className="tabs">
              <button
                aria-pressed={mode === "new"}
                disabled={pending}
                onClick={() => {
                  if (mode !== "new") startNew();
                }}
              >
                New stay
              </button>
              <button aria-pressed={mode === "find"} disabled={pending} onClick={() => show("find")}>
                My stays
              </button>
            </div>
          )}
          {mode === "find" ? (
            <Find select={lookup} searching={pending} error={error} />
          ) : (
            <form onSubmit={formSubmit} className="book-form">
              <Calendar
                today={today}
                move={isMove ? editing : null}
                arrival={arrival}
                departure={departure}
                update={agenda}
                onCheck={setBusy}
                revision={revision}
                disabled={pending}
              />
              {!isMove && (
                <div className="guest-field">
                  <label htmlFor="guest-name">Guest name</label>
                  <input
                    id="guest-name"
                    placeholder="Full name"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={pending}
                  />
                  {[...name.trim()].length > 100 && <p className="feedback">Use up to 100 characters.</p>}
                </div>
              )}
              {error && (
                <p className="feedback" role="alert">
                  {error}
                </p>
              )}
              {occupied && (
                <div className="wait-note">
                  <b>Some nights are taken.</b>{" "}
                  {isMove
                    ? "Choose different dates to move this booking."
                    : "Your stay will be confirmed automatically as soon as all nights are free."}
                </div>
              )}
              {arrival && arrival < today && <p className="feedback">Please choose today or a future check-in.</p>}
              <div className="desk-total" aria-live="polite">
                <span>
                  {length ? price(rate) + " × " + lengthText(length) : "Nightly rate"}
                  <small> USD</small>
                </span>
                <strong>{price(rate * (length || 1))}</strong>
              </div>
              <div className="actions">
                {!occupied && !isMove && (
                  <button type="button" disabled={!valid} className="secondary" onClick={() => submit(true)}>
                    <Icon name="clock" size={17} />
                    Hold dates
                  </button>
                )}
                <button type="submit" className="primary" disabled={!valid}>
                  {pending
                    ? "Please wait…"
                    : isMove
                      ? "Save date change"
                      : occupied
                        ? "Join waiting list"
                        : "Book now"}
                  <Icon name="arrow" size={17} />
                </button>
              </div>
              <p className="policy">
                {isMove
                  ? "Your current dates stay booked until you save."
                  : occupied
                    ? "Guests are served in the order they joined the list."
                    : "A hold reserves your dates until its timer ends."}{" "}
                <button
                  type="button"
                  className="under"
                  aria-expanded={termsOpen}
                  onClick={() => setTermsOpen((open) => !open)}
                >
                  Cancellation policy
                </button>
              </p>
              {termsOpen && (
                <div className="terms policy">
                  <p>{cancellationTerms}</p>
                  {length > 0 && (
                    <p>
                      If you booked these dates and cancelled today, your refund would be{" "}
                      <strong>{price(refund(arrival, rate * length, now))}</strong>.
                    </p>
                  )}
                </div>
              )}
            </form>
          )}
        </>
      )}
    </div>
  );
}
