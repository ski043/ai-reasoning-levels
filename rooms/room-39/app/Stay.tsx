"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { room, type Booking } from "@/lib/room";
import s from "./Stay.module.css";

const DAY = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;
const offset = (date: string, count: number) => iso(Date.parse(date) + count * DAY);
const monthOf = (date: string) => date.slice(0, 7) + "-01";
const shiftMonth = (month: string, count: number) => {
  const date = new Date(month);
  return iso(date.setUTCMonth(date.getUTCMonth() + count));
};
const fmt = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
const fullDate = fmt({ day: "numeric", month: "short", year: "numeric" });
const monthYear = fmt({ month: "long", year: "numeric" });
const display = (date: string) => fullDate.format(Date.parse(date));
const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  });
const nights = (count: number) => `${count} night${count === 1 ? "" : "s"}`;
const statuses = {
  confirmed: "Confirmed",
  held: "On hold",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Expired",
};

async function request<T>(path: string, method = "GET", body?: object): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!data)
    throw new Error(
      response.status === 404
        ? "We couldn’t find this booking."
        : "Couldn’t reach reservations. Please try again.",
    );
  if (!response.ok) throw new Error(data.error || "Please try again.");
  return data;
}

// In an embedded room, the browser may block persistent storage.
const known = new Set<string>();
const storageKey = "snowglobe.stays";
function references() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(saved)) saved.forEach((id) => known.add(id));
  } catch {}
  return known;
}
function remember(id: string) {
  const ids = references().add(id);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...ids]));
  } catch {}
}

const icons = {
  close: "M6 6l12 12M6 18 18 6",
  left: "m14.5 6-6 6 6 6",
  right: "m9.5 6 6 6-6 6",
  arrow: "M3 12h18m-6-6 6 6-6 6",
  calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18M7 14h2m3 0h2m-7 3h2",
  key: "M13.6 14.5a6 6 0 1 0-4.1-4.1L2 18v4h4v-3h3v-2h2zM16 7.5h.5",
  copy: "M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM4 16H3V5q0-2 2-2h11v1",
  check: "m4 12 5.5 5.5L20 7",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2",
  snow: "M12 1v22m-3-20 3 3 3-3m-6 18 3-3 3 3M2.5 6.5l19 11m-18-7.4L7 9l-.8-3.7m11.6 13.4L17 15l3.5-1.1M2.5 17.5l19-11m-18 7.4L7 15l-.8 3.7m11.6-13.4L17 9l3.5 1.1",
};
function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={icons[name]} />
    </svg>
  );
}

type View = { page: "new" | "manage" } | { page: "details" | "edit"; booking: Booking };
type Nav = {
  busy: boolean;
  open: (booking: Booking) => void;
  run: (action: () => Promise<Booking>) => void;
  navigate: (view: View) => void;
};

export default function Stay({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ page: "new" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      el.close();
    };
  }, []);

  const navigate = useCallback((next: View) => {
    setError("");
    setView(next);
    body.current?.scrollTo(0, 0);
  }, []);
  const open = useCallback(
    (booking: Booking) => {
      remember(booking.id);
      setNow(Date.now());
      navigate({ page: "details", booking });
    },
    [navigate],
  );
  async function run(action: () => Promise<Booking>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      open(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save this stay. Please try again.");
      refresh((x) => x + 1);
    } finally {
      setBusy(false);
    }
  }
  const nav: Nav = { busy, open, run, navigate };

  return (
    <dialog
      aria-labelledby="stay-title"
      className={s.drawer}
      ref={dialog}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className={s.panel}>
        <header className={s.header}>
          <div className={s.eyebrow}>
            <Icon name="snow" size={16} /> Room 39 &nbsp; / &nbsp; Reservations
          </div>
          <h2 id="stay-title">{room.name}</h2>
          <button className={s.close} aria-label="Close reservations" disabled={busy} onClick={onClose}>
            <Icon name="close" size={21} />
          </button>
        </header>
        <nav className={s.tabs} aria-label="Reservations">
          <button
            disabled={busy}
            aria-current={view.page === "new"}
            onClick={() => navigate({ page: "new" })}
          >
            <Icon name="calendar" /> New stay
          </button>
          <button
            disabled={busy}
            aria-current={view.page !== "new"}
            onClick={() => navigate({ page: "manage" })}
          >
            <Icon name="key" /> Manage stays
          </button>
        </nav>
        <div className={s.body} ref={body}>
          {(view.page === "new" || view.page === "edit") && (
            <Dates
              key={view.page}
              {...nav}
              revision={revision}
              today={iso(now)}
              original={view.page === "edit" ? view.booking : undefined}
            />
          )}
          {view.page === "manage" && <Manage {...nav} />}
          {view.page === "details" && (
            <Receipt
              key={view.booking.id + view.booking.status}
              {...nav}
              booking={view.booking}
              now={now}
              revision={revision}
            />
          )}
        </div>
        {error && (
          <div className={s.error} role="alert">
            {error}
            <button onClick={() => setError("")} aria-label="Dismiss message">
              <Icon name="close" />
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

type Availability = { nights: { date: string; available: boolean }[] };

// Keep the selection checked when a guest browses beyond its month.
function useAvailability(today: string, month: string, start: string, end: string, revision: number) {
  const [availability, setAvailability] = useState<Record<string, boolean | undefined>>({});
  const [failed, setFailed] = useState(false);
  const from = month < today ? today : month;
  const to = shiftMonth(month, 1);
  const extra = start && end && (start < from || end > to) ? `from=${start}&to=${end}` : "";
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const ranges = [`from=${from}&to=${to}`, extra].filter(Boolean);
        const results = await Promise.all(ranges.map((r) => request<Availability>("availability?" + r)));
        if (!active) return;
        const data: Record<string, boolean> = {};
        for (const { nights } of results) for (const n of nights) data[n.date] = n.available;
        setAvailability(data);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
    }
    load();
    const id = window.setInterval(load, 10_000);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(id);
      window.removeEventListener("focus", load);
    };
  }, [from, to, extra, revision]);
  return { availability, failed };
}

function Dates({
  busy,
  open,
  run,
  today,
  original,
  revision,
}: Nav & {
  today: string;
  original?: Booking;
  revision: number;
}) {
  const [name, setName] = useState(original?.guestName || "");
  const [start, setStart] = useState(original?.checkIn || "");
  const [end, setEnd] = useState(original?.checkOut || "");
  const [visible, show] = useState(monthOf(start || today));
  const [picking, pick] = useState<"start" | "end" | null>(original ? null : "start");
  const [hover, preview] = useState("");
  const [warning, warn] = useState("");
  const [cursor, setCursor] = useState("");
  const focusTarget = useRef("");
  const month = visible < monthOf(today) ? monthOf(today) : visible;
  const next = shiftMonth(month, 1);
  const { availability, failed } = useAvailability(today, month, start, end, revision);
  const free = (day: string) =>
    original && day >= original.checkIn && day < original.checkOut ? true : availability[day];
  const count = end ? days(start, end) : 0;
  const selected = Array.from({ length: count }, (_, i) => free(offset(start, i)));
  const ready = count > 0 && start >= today && !failed && !selected.includes(undefined);
  const taken = selected.includes(false);
  const inactive = !ready || busy || !name.trim() || Boolean(original && taken);
  const last = picking === "end" && hover > start && days(start, hover) <= 30 ? hover : end;
  const tabDate = [cursor, start, today].find((d) => d >= today && d >= month && d < next) || month;

  useEffect(() => {
    if (focusTarget.current) {
      document.getElementById("night-" + focusTarget.current)?.focus();
      focusTarget.current = "";
    }
  }, [cursor, month]);

  function moveTo(day: string) {
    focusTarget.current = day;
    show(monthOf(day));
    setCursor(day);
  }

  function moveByKey(event: KeyboardEvent, day: string) {
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -7, ArrowDown: 7 };
    if (!step[event.key]) return;
    event.preventDefault();
    const target = offset(day, step[event.key]);
    if (target >= today) moveTo(target);
  }

  function choose(day: string) {
    warn("");
    if (picking === "end" && day > start) {
      if (days(start, day) > 30) {
        warn(`Choose a check-out by ${display(offset(start, 30))} for a stay of up to 30 nights.`);
        return;
      }
      setEnd(day);
      pick(null);
    } else {
      setStart(day);
      setEnd("");
      pick("end");
      if (offset(day, 1) === next) moveTo(next);
    }
    preview("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inactive) return;
    const dates = { checkIn: start, checkOut: end };
    const hold = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "hold";
    run(() =>
      original
        ? request("bookings/" + original.id, "PATCH", dates)
        : request("bookings", "POST", { ...dates, guestName: name.trim(), hold, waitlist: taken }),
    );
  }

  return (
    <form className={s.form} onSubmit={submit}>
      {original && (
        <button className={s.back} type="button" onClick={() => open(original)} disabled={busy}>
          <Icon name="left" size={15} /> Back to {name}’s stay
        </button>
      )}
      <div className={s.dates}>
        {(["start", "end"] as const).map((field) => {
          const value = field === "start" ? start : end;
          return (
            <button
              type="button"
              key={field}
              aria-pressed={field === picking}
              disabled={busy || (field === "end" && !start)}
              onClick={() => {
                warn("");
                pick(field);
                show(monthOf(value || start || today));
              }}
            >
              <span className={s.label}>{field === "start" ? "Check-in" : "Check-out"}</span>
              <span className={value ? "" : s.placeholder}>{value ? display(value) : "Select date"}</span>
            </button>
          );
        })}
        <Icon name="arrow" size={20} />
      </div>
      <section className={s.calendar} aria-label="Availability">
        <div className={s.month}>
          <button
            type="button"
            aria-label="Previous month"
            disabled={month <= monthOf(today) || busy}
            onClick={() => show(shiftMonth(month, -1))}
          >
            <Icon name="left" />
          </button>
          <h3 aria-live="polite">{monthYear.format(Date.parse(month))}</h3>
          <button type="button" aria-label="Next month" disabled={busy} onClick={() => show(next)}>
            <Icon name="right" />
          </button>
        </div>
        <div className={s.grid} onMouseLeave={() => preview("")}>
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => (
            <span key={day}>{day}</span>
          ))}
          {Array.from({ length: days(month, next) }, (_, i) => {
            const day = offset(month, i);
            const occupied = free(day) === false;
            const middle = day > start && day < last;
            return (
              <button
                key={day}
                type="button"
                aria-label={display(day) + (occupied ? ", waiting list" : "")}
                id={"night-" + day}
                tabIndex={day === tabDate ? 0 : -1}
                onKeyDown={(e) => moveByKey(e, day)}
                onFocus={() => setCursor(day)}
                style={i === 0 ? { gridColumnStart: ((new Date(day).getUTCDay() + 6) % 7) + 1 } : undefined}
                className={[
                  day === today ? s.today : "",
                  occupied ? s.taken : "",
                  day === start
                    ? last
                      ? s.first
                      : s.single
                    : day === last
                      ? s.last
                      : middle
                        ? s.middle
                        : "",
                ].join(" ")}
                aria-pressed={day === start || day === end}
                disabled={busy || day < today}
                onMouseEnter={() => preview(day)}
                onClick={() => choose(day)}
              >
                <span>{i + 1}</span>
              </button>
            );
          })}
        </div>
        <div className={s.legend}>
          <span>
            <i /> Today
          </span>
          <span>
            <i /> Waiting list
          </span>
          <span>1–30 nights</span>
        </div>
      </section>
      {!original && (
        <label className={s.guest}>
          <span className={s.label}>Guest name</span>
          <input
            type="text"
            required
            name="guestName"
            autoComplete="name"
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
        </label>
      )}
      <div className={s.footer}>
        <div role="status">
          {failed ? (
            <p className={s.warning}>Can’t load availability. Retrying shortly.</p>
          ) : warning || (start && start < today) ? (
            <p className={s.warning}>{warning || "Choose a new check-in date."}</p>
          ) : (
            taken && (
              <p className={s.warning}>
                {original
                  ? "Those dates are taken. Select different nights to move your stay."
                  : "Some nights are taken. Joining the waiting list books your stay automatically when all nights are free."}
              </p>
            )
          )}
        </div>
        <div className={s.total}>
          <span>
            {money(room.pricePerNight)} {count ? "× " + nights(count) : "per night"}
          </span>
          <strong>{count ? money(room.pricePerNight * count) : ""}</strong>
        </div>
        <div className={s.actions}>
          {!original && !taken && (
            <button className={s.secondary} type="submit" value="hold" disabled={inactive}>
              <Icon name="clock" size={16} />
              Hold dates
            </button>
          )}
          <button className={s.primary} type="submit" value="book" disabled={inactive}>
            {busy ? "Saving…" : original ? "Save changes" : taken ? "Join waiting list" : "Book now"}{" "}
            <Icon name="arrow" />
          </button>
        </div>
      </div>
    </form>
  );
}

function Manage({ open, run, busy }: Nav) {
  const [list, setList] = useState<Booking[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [ref, setRef] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const ids = references();
        const { bookings } = ids.size ? await request<{ bookings: Booking[] }>("bookings") : { bookings: [] };
        if (active) {
          setList(bookings.filter((b) => ids.has(b.id)).reverse());
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
    }
    load();
    const id = window.setInterval(load, 8_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  return (
    <div className={s.manage}>
      <form
        className={s.lookup}
        onSubmit={(event) => {
          event.preventDefault();
          if (ref.trim())
            run(async () => {
              const found = await request<Booking>("bookings/" + encodeURIComponent(ref.trim()));
              if (!found.id) throw new Error("We couldn’t find this booking. Check the reference.");
              return found;
            });
        }}
      >
        <label htmlFor="stay-ref" className={s.label}>
          Find a reservation
        </label>
        <div className={s.actions}>
          <input
            id="stay-ref"
            placeholder="Booking reference"
            value={ref}
            required
            onChange={(e) => setRef(e.target.value)}
          />
          <button className={s.primary} type="submit" disabled={busy || !ref.trim()}>
            Find <Icon name="arrow" size={17} />
          </button>
        </div>
      </form>
      <h3>Stays on this device</h3>
      {failed ? (
        <p className={s.warning}>Can’t load your reservations. Retrying shortly.</p>
      ) : !list ? (
        <p>Loading stays…</p>
      ) : !list.length ? (
        <p>After you book, hold dates or join the waiting list, your stay will appear here.</p>
      ) : (
        list.map((b) => (
          <button className={s.entry} disabled={busy} key={b.id} onClick={() => open(b)}>
            <span className={s.label} data-status={b.status}>
              {statuses[b.status]}
            </span>
            <strong>{b.guestName}</strong>
            <span>
              {display(b.checkIn)} – {display(b.checkOut)}
            </span>
            <Icon name="right" size={19} />
          </button>
        ))
      )}
    </div>
  );
}

function Receipt({
  busy,
  run,
  open,
  booking,
  now,
  navigate,
  revision,
}: Nav & {
  booking: Booking;
  now: number;
  revision: number;
}) {
  const [cancelling, cancel] = useState(false);
  const [copied, copy] = useState(false);
  const [offline, setOffline] = useState(false);
  const { status, id, checkIn, checkOut, holdExpiresAt, totalPrice, refundAmount } = booking;
  const path = "bookings/" + id;
  const upcoming = days(iso(now), checkIn);
  const refund = upcoming >= 7 ? totalPrice : upcoming >= 2 ? Math.floor(totalPrice / 2) : 0;
  const seconds = holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(holdExpiresAt) - now) / 1000)) : 0;
  const active = status === "held" || status === "waiting" || status === "confirmed";
  const expired = status === "held" && seconds === 0;

  useEffect(() => {
    if (!active || busy) return;
    let mounted = true;
    async function check() {
      try {
        const latest = await request<Booking>(path);
        if (!mounted) return;
        if (latest.status !== status || latest.checkIn !== checkIn || latest.checkOut !== checkOut) {
          cancel(false);
          open(latest);
        }
        setOffline(false);
      } catch {
        if (mounted) setOffline(true);
      }
    }
    check();
    const timer = window.setInterval(check, status === "confirmed" ? 12_000 : 3_000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [active, busy, checkIn, checkOut, expired, open, path, revision, status]);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(id);
      copy(true);
      window.setTimeout(() => copy(false), 2_500);
    } catch {
      document.getElementById("stay-id")?.focus();
    }
  }

  return (
    <div className={s.receipt}>
      <button className={s.back} disabled={busy} onClick={() => navigate({ page: "manage" })}>
        <Icon name="left" size={15} /> All stays
      </button>
      <div className={s.status} data-status={status} role="status">
        <span>
          <Icon name={status === "confirmed" ? "check" : active ? "clock" : "close"} size={28} />
        </span>
        <h3>
          {
            {
              confirmed: "Stay confirmed",
              waiting: "On the waiting list",
              cancelled: "Stay cancelled",
              expired: "Hold expired",
              held: "Dates on hold",
            }[status]
          }
        </h3>
        {status === "held" && (
          <p>
            {expired ? (
              "Checking your hold…"
            ) : (
              <>
                Confirm within{" "}
                <b>
                  {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
                </b>{" "}
                to keep these dates.
              </>
            )}
          </p>
        )}
        {status === "waiting" && (
          <p>
            {upcoming < 0
              ? "Your check-in date has passed."
              : "Your stay will be confirmed automatically when all your nights become available."}
          </p>
        )}
        {status === "confirmed" && <p>Your suite is reserved. We look forward to your visit.</p>}
        {status === "expired" && <p>This hold was released. Select New stay to try again.</p>}
        {offline && <p className={s.warning}>Can’t refresh this stay. Retrying shortly.</p>}
      </div>
      <dl className={s.ticket}>
        <div>
          <dt>Guest</dt>
          <dd>{booking.guestName}</dd>
        </div>
        <div>
          <dt>Check-in</dt>
          <dd>{display(checkIn)}</dd>
        </div>
        <div>
          <dt>Check-out</dt>
          <dd>{display(checkOut)}</dd>
        </div>
        <div>
          <dt>{nights(days(checkIn, checkOut))}</dt>
          <dd>{money(totalPrice)}</dd>
        </div>
        {status === "cancelled" && (
          <div>
            <dt>Refund</dt>
            <dd>{money(refundAmount)}</dd>
          </div>
        )}
      </dl>
      <label className={s.label} htmlFor="stay-id">
        Booking reference
      </label>
      <div className={s.reference}>
        <input id="stay-id" readOnly value={id} onFocus={(e) => e.target.select()} />
        <button aria-label={copied ? "Copied" : "Copy reference"} onClick={copyId}>
          <Icon name={copied ? "check" : "copy"} size={16} />
        </button>
      </div>
      {active &&
        (cancelling ? (
          <div className={s.cancel}>
            <h3>
              {status === "waiting"
                ? "Leave the waiting list?"
                : status === "held"
                  ? "Release this hold?"
                  : "Cancel this stay?"}
            </h3>
            {status === "confirmed" && (
              <p>
                Your refund will be <b>{money(refund)}</b>. The full price is refundable at least 7 days
                before check-in, half at 2–6 days and none after that.
              </p>
            )}
            <div className={s.actions}>
              <button className={s.secondary} onClick={() => cancel(false)} disabled={busy}>
                Go back
              </button>
              <button
                className={s.primary}
                disabled={busy}
                onClick={() => run(() => request(path, "DELETE"))}
              >
                Confirm cancellation
              </button>
            </div>
          </div>
        ) : (
          <div className={s.controls}>
            {status === "held" && (
              <button
                className={s.primary}
                disabled={busy || expired}
                onClick={() => run(() => request(path + "/confirm", "POST"))}
              >
                Confirm booking <Icon name="arrow" />
              </button>
            )}
            {status === "confirmed" && (
              <button
                className={s.primary}
                disabled={busy}
                onClick={() => navigate({ page: "edit", booking })}
              >
                <Icon name="calendar" /> Change dates
              </button>
            )}
            <button className={s.textButton} disabled={busy || expired} onClick={() => cancel(true)}>
              {status === "waiting"
                ? "Leave waiting list"
                : status === "held"
                  ? "Cancel hold"
                  : "Cancel booking"}
            </button>
          </div>
        ))}
    </div>
  );
}
