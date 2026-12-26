"use client";

import { useEffect, useRef, useState } from "react";
import s from "./reservations.module.css";

type Booking = {
  id: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired";
  holdExpiresAt: string | null;
  totalPrice: number;
  refundAmount: number;
};
type Action = (path: string, method?: string, body?: object) => void;
type Controls = { run: Action; busy: boolean; error: string };
const storageKey = "aurora-suite:room-63:bookings";
const day = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const add = (date: string, days: number) => iso(Date.parse(date) + days * day);
const count = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / day;
const monthOf = (date: string) => date.slice(0, 7) + "-01";
const human = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
const shortDate = (date: string) => human(date, { month: "short", day: "numeric", year: "numeric" });
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  });
const nightsLabel = (n: number) => n + (n === 1 ? " night" : " nights");

const paths = {
  close: "M6 6l12 12M6 18 18 6",
  left: "m15 5-7 7 7 7",
  right: "m9 5 7 7-7 7",
  arrow: "M3 12h18m-6-6 6 6-6 6",
  copy: "M9 9h11v12H9zM5 15H3V3h11v2",
  check: "m4 12 5 5L20 6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18ZM12 7v5l3 2",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

async function api<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Please try again.");
  return data;
}

// Sandboxed hotel frames can deny persistent browser storage. Keep IDs for this page too.
let pageIds: string[] = [];
function savedIds(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(value))
      return [...new Set([...pageIds, ...value.filter((id) => typeof id === "string" && /^[\w-]+$/.test(id))])];
  } catch {
    /* Embedded browsers may block local storage. */
  }
  return pageIds;
}

export default function Reservations({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<"reserve" | "manage" | Booking>("reserve");
  const [price, setPrice] = useState<number>();
  const [ids, setIds] = useState(savedIds);
  const [recent, setRecent] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const today = iso(now);

  useEffect(() => {
    const dialog = panel.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const loadPrice = () =>
      api<{ pricePerNight: number }>("room")
        .then((room) => {
          setPrice(room.pricePerNight);
          clearInterval(retry);
        })
        .catch(() => {});
    const retry = window.setInterval(loadPrice, 5000);
    void loadPrice();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
      clearInterval(timer);
      clearInterval(retry);
    };
  }, []);

  function show(next: typeof view) {
    setError("");
    setView(next);
    panel.current?.scrollTo(0, 0);
  }

  async function run(path: string, method?: string, body?: object) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const record = await api<Booking>(path, method, body);
      const updated = [...new Set([record.id, ...ids, ...savedIds()])];
      pageIds = updated;
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {
        /* ID still shown. */
      }
      setNow(Date.now());
      setIds(updated);
      setRecent(record);
      show("manage");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update your stay. Please try again.");
      requestAnimationFrame(() =>
        panel.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "nearest" }),
      );
    } finally {
      setBusy(false);
    }
  }

  const controls = { run, busy, error };
  return (
    <dialog
      ref={panel}
      className={s.sheet}
      aria-labelledby="suite-name"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === panel.current && e.clientX < e.currentTarget.getBoundingClientRect().left) onClose();
      }}
    >
      <header className={s.header}>
        <div>
          <div className={s.kicker}>
            Room 63{" "}
            {price && (
              <>
                {" "}
                <span /> {money(price)} per night
              </>
            )}
          </div>
          <h1 id="suite-name">Aurora Suite</h1>
        </div>
        <button type="button" className={s.close} onClick={onClose} aria-label="Close reservations">
          <Icon name="close" />
        </button>
      </header>
      <nav className={s.tabs} aria-label="Reservations">
        <button aria-current={view === "reserve"} disabled={busy} onClick={() => show("reserve")}>
          Reserve
        </button>
        <button aria-current={view !== "reserve"} disabled={busy} onClick={() => show("manage")}>
          My stays
        </button>
      </nav>
      {view === "manage" ? (
        <Stays {...controls} ids={ids} recent={recent} now={now} onEdit={show} />
      ) : (
        <Editor
          {...controls}
          key={view === "reserve" ? view : view.id}
          editing={view === "reserve" ? null : view}
          price={price}
          today={today}
          back={() => show("manage")}
        />
      )}
    </dialog>
  );
}

function Editor({
  editing,
  today,
  price,
  run,
  busy,
  error,
  back,
}: Controls & {
  editing: Booking | null;
  today: string;
  price?: number;
  back: () => void;
}) {
  const [guest, setGuest] = useState(editing?.guestName || "");
  const [start, setStart] = useState(editing?.checkIn || "");
  const [end, setEnd] = useState(editing?.checkOut || "");
  const [month, setMonth] = useState(monthOf(start && start > today ? start : today));
  const [availability, setAvailability] = useState<Record<string, boolean>>({});
  const [warning, setWarning] = useState("");
  const [offline, setOffline] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const nextMonth = monthOf(add(month, 31));
  const first = add(month, -new Date(month).getUTCDay());
  const weeks = Math.max(5, Math.ceil(count(first, nextMonth) / 7));
  const after = add(first, weeks * 7);
  const from = start && start < first ? start : first;
  const to = end && end > after ? end : after;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await api<{ nights: { date: string; available: boolean }[] }>(
          `availability?from=${from}&to=${to}`,
        );
        if (!active) return;
        setAvailability(Object.fromEntries(data.nights.map((n) => [n.date, n.available])));
        setOffline(false);
      } catch {
        if (active) setOffline(true);
      }
    }
    void load();
    const timer = window.setInterval(load, 6000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [from, to, busy]);

  function available(date: string) {
    if (editing && date >= editing.checkIn && date < editing.checkOut) return true;
    return availability[date];
  }

  const n = start && end ? count(start, end) : 0;
  const nights = Array.from({ length: n }, (_, i) => available(add(start, i)));
  const taken = nights.includes(false);
  const ready =
    n &&
    start >= today &&
    price &&
    guest.trim() &&
    !busy &&
    !offline &&
    nights.every((value) => value !== undefined) &&
    !(taken && editing);

  function select(date: string) {
    setWarning("");
    if (!start || end || date < start) {
      setStart(date);
      setEnd("");
    } else if (date === start) setStart("");
    else if (count(start, date) > 30) {
      setWarning("Choose up to 30 nights, or clear the dates to start over.");
    } else setEnd(date);
  }

  function reserve(hold = false) {
    if (!ready) return;
    const dates = { checkIn: start, checkOut: end };
    if (editing) run("bookings/" + editing.id, "PATCH", dates);
    else run("bookings", "POST", { ...dates, guestName: guest.trim(), hold, waitlist: taken });
  }

  const cursor = [end, start, today, month].find((d) => d >= first && d < after && d >= today);
  return (
    <form
      className={s.form}
      onSubmit={(event) => {
        event.preventDefault();
        reserve();
      }}
    >
      {editing && (
        <div className={s.changing}>
          <button type="button" aria-label="Back to my stays" onClick={back} disabled={busy}>
            <Icon name="left" />
          </button>
          <span>
            Changing dates for <strong>{editing.guestName}</strong>
          </span>
        </div>
      )}
      <div className={s.range} aria-live="polite">
        <button
          type="button"
          onClick={() => {
            setMonth(monthOf(start || today));
            setStart("");
            setEnd("");
            setWarning("");
          }}
        >
          <span>Check-in</span>
          {start ? shortDate(start) : "Select date"}
        </button>
        <Icon name="arrow" />
        <button
          type="button"
          onClick={() => {
            setMonth(monthOf(end || start || today));
            setEnd("");
            setWarning("");
          }}
        >
          <span>Check-out</span>
          {end ? shortDate(end) : "Select date"}
        </button>
      </div>
      <div className={s.month}>
        <button
          type="button"
          aria-label="Previous month"
          disabled={month <= monthOf(today)}
          onClick={() => setMonth(monthOf(add(month, -1)))}
        >
          <Icon name="left" />
        </button>
        <h2 aria-live="polite">{human(month, { month: "long", year: "numeric" })}</h2>
        <button type="button" aria-label="Next month" onClick={() => setMonth(nextMonth)}>
          <Icon name="right" />
        </button>
      </div>
      <div ref={grid} className={s.calendar} role="group" aria-label="Choose dates. Use arrow keys to move.">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <span key={d}>{d}</span>
        ))}
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const date = add(first, i);
          const endpoint = date === start || date === end;
          const between = date > start && date < end;
          const occupied = available(date) === false;
          const label = human(date, { dateStyle: "full" }) + (occupied ? ", booked, waitlist available" : "");
          return (
            <button
              key={date}
              type="button"
              aria-label={label}
              disabled={date < today}
              aria-pressed={endpoint || between}
              aria-current={date === today ? "date" : undefined}
              data-day={date}
              data-outside={monthOf(date) !== month}
              data-taken={occupied}
              data-range={end && date === start ? "first" : date === end ? "last" : between ? "inside" : ""}
              tabIndex={date === cursor ? 0 : -1}
              onClick={() => select(date)}
              onKeyDown={(e) => {
                const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
                if (!(e.key in delta)) return;
                e.preventDefault();
                const next = add(date, delta[e.key]);
                if (next < today) return;
                if (next < first || next >= after) setMonth(monthOf(next));
                requestAnimationFrame(() =>
                  grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus(),
                );
              }}
            >
              <span>{Number(date.slice(-2))}</span>
            </button>
          );
        })}
      </div>
      <div className={s.legend}>
        <span>
          <i />
          Today
        </span>
        <span>
          <del>12</del> {editing ? "Booked" : "Waitlist available"}
        </span>
        <button
          type="button"
          disabled={!start}
          onClick={() => {
            setStart("");
            setEnd("");
            setWarning("");
          }}
        >
          Clear dates
        </button>
      </div>
      {!editing && (
        <label className={s.field}>
          Guest name
          <input
            required
            autoComplete="name"
            placeholder="Full name"
            maxLength={100}
            value={guest}
            onChange={(e) => setGuest(e.target.value)}
          />
        </label>
      )}
      <div className={s.checkout}>
        <div className={s.total} aria-live="polite">
          <span>{n && price ? `${nightsLabel(n)} × ${money(price)}` : "Total"}</span>
          <b>{n && price ? money(n * price) : "—"}</b>
        </div>
        {(error || warning || offline) && (
          <p role="alert" className={s.error}>
            {warning || error || "Checking availability again. Please wait."}
          </p>
        )}
        {taken && (
          <p className={s.note}>
            {editing
              ? "Some nights are booked. Choose different dates."
              : "These dates are taken. Your stay will be confirmed automatically if they open up."}
          </p>
        )}
        <div className={s.actions}>
          {!editing && !taken && (
            <button type="button" className={s.secondary} disabled={!ready} onClick={() => reserve(true)}>
              <Icon name="clock" /> Hold dates
            </button>
          )}
          <button type="submit" className={s.primary} disabled={!ready}>
            {busy ? "Saving…" : editing ? "Save dates" : taken ? "Join waitlist" : "Book now"}
          </button>
        </div>
      </div>
    </form>
  );
}

function Stays({
  ids,
  recent,
  now,
  onEdit,
  run,
  busy,
  error,
}: Controls & {
  ids: string[];
  recent: Booking | null;
  now: number;
  onEdit: (booking: Booking) => void;
}) {
  const [records, setRecords] = useState<Booking[]>(recent ? [recent] : []);
  const [lookup, setLookup] = useState("");
  const [loadError, setLoadError] = useState(false);
  const due = records.some((b) => b.holdExpiresAt && Date.parse(b.holdExpiresAt) <= now);
  useEffect(() => {
    if (recent) setRecords((old) => [recent, ...old.filter((b) => b.id !== recent.id)]);
  }, [recent]);
  useEffect(() => {
    if (busy || !ids.length) return;
    let active = true;
    async function load() {
      const result = await Promise.allSettled(ids.map((id) => api<Booking>("bookings/" + id)));
      if (!active) return;
      setRecords(result.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
      setLoadError(result.some((r) => r.status === "rejected"));
    }
    void load();
    const timer = window.setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [busy, ids, due]);

  return (
    <section className={s.stays} aria-label="Saved stays">
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      {loadError && <p className={s.error}>Some saved stays could not be loaded. Retrying…</p>}
      {!ids.length && (
        <div className={s.empty}>
          <h2>No saved stays</h2>
          <p>
            Reservations made on this device will appear here. You can also look up a stay with its booking ID.
          </p>
        </div>
      )}
      {ids.length > 0 && !records.length && !loadError && <p>Loading stays…</p>}
      {records.map((b) => (
        <Stay key={b.id} booking={b} now={now} onEdit={onEdit} run={run} busy={busy} />
      ))}
      <form
        className={s.find}
        onSubmit={(event) => {
          event.preventDefault();
          run("bookings/" + lookup.trim());
        }}
      >
        <label className={s.field}>
          Booking ID
          <input
            placeholder="Enter a booking ID"
            required
            pattern="[A-Za-z0-9_\-]+"
            autoComplete="off"
            value={lookup}
            onChange={(e) => setLookup(e.target.value.trim())}
          />
        </label>
        <button className={s.primary} type="submit" disabled={!lookup || busy}>
          Find stay
        </button>
      </form>
    </section>
  );
}

function Stay({
  booking: b,
  now,
  onEdit,
  run,
  busy,
}: {
  booking: Booking;
  now: number;
  onEdit: (booking: Booking) => void;
  run: Action;
  busy: boolean;
}) {
  const [cancel, setCancel] = useState(false);
  const [copied, setCopied] = useState(false);
  const reference = useRef<HTMLInputElement>(null);
  const held = b.status === "held";
  const booked = b.status === "confirmed";
  const waiting = b.status === "waiting";
  const remaining = b.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(b.holdExpiresAt) - now) / 1000)) : 0;
  const days = count(iso(now), b.checkIn);
  const refund = days >= 7 ? b.totalPrice : days >= 2 ? Math.floor(b.totalPrice / 2) : 0;
  const cancelLabel = waiting ? "Leave waitlist" : held ? "Release hold" : "Cancel stay";
  const path = "bookings/" + b.id;
  return (
    <article className={s.stay}>
      <div className={s.summary}>
        <span data-status={b.status}>{held ? "On hold" : waiting ? "Waitlisted" : b.status}</span>
        {nightsLabel(count(b.checkIn, b.checkOut))} · {money(b.totalPrice)}
      </div>
      <h2>
        {shortDate(b.checkIn)} – {shortDate(b.checkOut)}
      </h2>
      <p>{b.guestName}</p>
      <div className={s.reference}>
        <span>Booking ID</span>
        <input ref={reference} aria-label="Booking ID" readOnly value={b.id} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy booking ID"}
          title="Copy booking ID"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(b.id);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              reference.current?.focus();
              reference.current?.select();
            }
          }}
        >
          <Icon name={copied ? "check" : "copy"} />
        </button>
      </div>
      {held && (
        <div className={s.countdown}>
          <Icon name="clock" />
          {remaining
            ? `Confirm within ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`
            : "Checking hold…"}
        </div>
      )}
      {waiting && <p className={s.note}>Your stay will be confirmed automatically if these nights open up.</p>}
      {b.status === "cancelled" && <p className={s.note}>Refund amount &nbsp; {money(b.refundAmount)}</p>}
      {(held || booked || waiting) &&
        (cancel ? (
          <>
            <p className={s.note}>
              {cancelLabel}? {booked && `Your refund will be ${money(refund)}.`}
            </p>
            <div className={s.actions}>
              <button className={s.secondary} disabled={busy} onClick={() => setCancel(false)}>
                Go back
              </button>
              <button className={s.danger} disabled={busy} onClick={() => run(path, "DELETE")}>
                {cancelLabel}
              </button>
            </div>
          </>
        ) : (
          <div className={s.actions}>
            {held && (
              <button
                className={s.primary}
                disabled={busy || !remaining}
                onClick={() => run(path + "/confirm", "POST")}
              >
                Confirm hold
              </button>
            )}
            {booked && (
              <button className={s.primary} disabled={busy} onClick={() => onEdit(b)}>
                Change dates
              </button>
            )}
            <button className={s.secondary} disabled={busy} onClick={() => setCancel(true)}>
              {cancelLabel}
            </button>
          </div>
        ))}
    </article>
  );
}
