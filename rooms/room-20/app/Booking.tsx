"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import s from "./Booking.module.css";

type Stay = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  refundAmount: number;
  status: "held" | "waiting" | "confirmed" | "cancelled" | "expired";
  holdExpiresAt: string | null;
};
type Room = { pricePerNight: number };
type Availability = { nights: { date: string; available: boolean }[] };
type RequestAction = (path: string, method: string, body?: object) => Promise<void>;

const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(Date.parse(date) + day * n);
const nights = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / day;
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
});
const money = (cents: number) => usd.format(cents / 100);
const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const monthTitle = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const formatDate = (date: string) => fullDate.format(Date.parse(date));
const startMonth = (date: string) => date.slice(0, 7) + "-01";

function shiftMonth(month: string, offset: number) {
  const d = new Date(month);
  return iso(d.setUTCMonth(d.getUTCMonth() + offset));
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch("/api/" + path, { cache: "no-store", ...options });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The front desk is unavailable. Try again in a moment.");
  }
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "Please try again.");
  return value;
}

function errorMessage(e: unknown) {
  return e instanceof Error && !(e instanceof TypeError)
    ? e.message
    : "Couldn’t reach the front desk. Please check your connection.";
}

// Ignore stale responses when navigating the calendar or updating a reservation.
function useLive<T>(path: string, revision: number, poll = true) {
  const [result, setResult] = useState<{ path: string; value?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const value = await request<T>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ path, value });
      } catch (e) {
        if (!controller.signal.aborted) setResult({ path, error: errorMessage(e) });
      } finally {
        pending = false;
      }
    }
    void refresh();
    const interval = poll ? window.setInterval(refresh, 6000) : undefined;
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [path, revision, poll]);
  return result?.path === path ? result : undefined;
}

// The server owns the reservations. Only remember their references on this device.
const storageKey = "manta-suite.stays";
const sessionIds = new Set<string>();
function savedStays() {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(ids))
      for (const id of ids) {
        if (typeof id === "string") sessionIds.add(id);
      }
  } catch {
    /* Storage can be unavailable in embedded pages. */
  }
  return sessionIds;
}

function remember(id: string) {
  const ids = savedStays();
  ids.add(id);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...ids]));
  } catch {
    /* Session only. */
  }
}

function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" fill="none">
      <path d={back ? "M12 4l-6 6 6 6" : "M8 4l6 6-6 6"} stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true" fill="none">
      <path d="M1 8h17m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function Warning({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className={s.warning}>
      {message}
      {retry && (
        <button type="button" onClick={retry} className={s.textButton}>
          Retry
        </button>
      )}
    </div>
  );
}

function availabilityPath(from: string, to: string) {
  return "availability?from=" + from + "&to=" + to;
}

function Reservation({
  today,
  price,
  editing,
  busy,
  submit,
  error,
  clearError,
  revision,
  reload,
  back,
}: {
  today: string;
  price?: number;
  editing?: Stay;
  busy: boolean;
  submit: RequestAction;
  error: string;
  clearError: () => void;
  revision: number;
  reload: () => void;
  back: () => void;
}) {
  const [guestName, setGuest] = useState(editing?.guestName ?? "");
  const [checkIn, setIn] = useState(editing?.checkIn ?? "");
  const [checkOut, setOut] = useState(editing?.checkOut ?? "");
  const [month, setMonth] = useState(startMonth(checkIn >= today ? checkIn : today));
  const [choosingEnd, setChoosingEnd] = useState(false);
  const [hovered, setHovered] = useState("");
  const [hint, setHint] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const first = addDays(month, -new Date(month).getUTCDay());
  const count = Math.ceil(nights(first, shiftMonth(month, 1)) / 7) * 7;
  const end = addDays(first, count);
  const from = first > today ? first : today;
  const dates = useLive<Availability>(availabilityPath(from, end), revision);
  const length = checkIn && checkOut ? nights(checkIn, checkOut) : 0;
  const validRange = checkIn >= today && length > 0 && length <= 30;
  const offScreen = validRange && (checkIn < from || checkOut > end);
  const other = useLive<Availability>(offScreen ? availabilityPath(checkIn, checkOut) : "", revision);
  const selected = offScreen ? other : dates;
  // The API marks the current stay's nights as taken, but they may be reused in a move.
  const occupiedBySelf = (d: string) => editing && d >= editing.checkIn && d < editing.checkOut;
  const conflicts =
    validRange &&
    !!selected?.value?.nights.some(
      ({ date, available }) => date >= checkIn && date < checkOut && !available && !occupiedBySelf(date),
    );
  const unchanged = editing && editing.checkIn === checkIn && editing.checkOut === checkOut;
  const ready = validRange && !!price && !!selected?.value && !busy && !unchanged && !(editing && conflicts);
  const preview = choosingEnd && hovered > checkIn && nights(checkIn, hovered) <= 30 ? hovered : checkOut;
  const loadError = dates?.error || other?.error;

  function choose(date: string) {
    clearError();
    setHint("");
    setHovered("");
    if (choosingEnd && date > checkIn) {
      if (nights(checkIn, date) > 30) {
        setHint("Select a check-out date within 30 nights of check-in.");
        return;
      }
      setOut(date);
      setChoosingEnd(false);
    } else {
      setIn(date);
      setOut("");
      setChoosingEnd(true);
    }
    setMonth(startMonth(date));
  }

  function save(hold: boolean) {
    if (!ready || !form.current?.reportValidity()) return;
    if (editing) {
      void submit("bookings/" + editing.id, "PATCH", { checkIn, checkOut });
    } else {
      void submit("bookings", "POST", {
        guestName: guestName.trim(),
        checkIn,
        checkOut,
        hold,
        waitlist: conflicts,
      });
    }
  }

  function book(event: FormEvent) {
    event.preventDefault();
    save(false);
  }

  return (
    <form ref={form} className={s.form} onSubmit={book}>
      <div className={s.scroll}>
        <div className={s.dates}>
          <button
            type="button"
            className={!choosingEnd ? s.activeDate : ""}
            onClick={() => {
              setChoosingEnd(false);
              setHint("");
              if (checkIn >= today) setMonth(startMonth(checkIn));
            }}
          >
            <span>Check-in</span>
            {checkIn ? formatDate(checkIn) : "Add date"}
          </button>
          <Arrow />
          <button
            type="button"
            disabled={!checkIn}
            className={choosingEnd ? s.activeDate : ""}
            onClick={() => {
              setChoosingEnd(true);
              setHint("");
              setMonth(startMonth((checkOut || checkIn) < today ? today : checkOut || checkIn));
            }}
          >
            <span>Check-out</span>
            {checkOut ? formatDate(checkOut) : "Add date"}
          </button>
        </div>
        <div className={s.month}>
          <h3 aria-live="polite">{monthTitle.format(Date.parse(month))}</h3>
          <button
            type="button"
            className={s.iconButton}
            disabled={month <= startMonth(today)}
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="Previous month"
          >
            <Chevron back />
          </button>
          <button
            type="button"
            className={s.iconButton}
            disabled={month === "9999-11-01"}
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="Next month"
          >
            <Chevron />
          </button>
        </div>
        <div className={s.calendar} onMouseLeave={() => setHovered("")}>
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
            <div key={d} className={s.weekday}>
              {d}
            </div>
          ))}
          {Array.from({ length: count }, (_, index) => {
            const date = addDays(first, index);
            const past = date < today;
            const taken =
              !past && !occupiedBySelf(date) && dates?.value?.nights[nights(from, date)]?.available === false;
            const edge = date === checkIn || date === checkOut;
            const range = date > checkIn && date < preview;
            const state = [
              s.day,
              startMonth(date) !== month ? s.neighbor : "",
              taken ? s.taken : "",
              edge ? s.edge : "",
              range ? s.range : "",
              preview && date === checkIn ? s.first : "",
              date === preview ? s.last : "",
              date === today ? s.today : "",
            ].join(" ");
            const description = past
              ? "past"
              : taken
                ? "occupied"
                : dates?.value
                  ? "available"
                  : "checking availability";
            return (
              <button
                type="button"
                key={date}
                disabled={past || busy}
                className={state}
                onClick={() => choose(date)}
                onMouseEnter={() => setHovered(date)}
                aria-label={formatDate(date) + ", " + description}
                aria-pressed={edge || (date > checkIn && date < checkOut)}
                aria-current={date === today ? "date" : undefined}
              >
                <span>{Number(date.slice(-2))}</span>
              </button>
            );
          })}
        </div>
        <div className={s.legend}>
          <span>
            <i />
            {editing ? "Occupied" : "Waitlist only"}
          </span>
          <span>
            {dates?.value ? "1–30 nights" : loadError ? "Availability unknown" : "Checking availability…"}
          </span>
        </div>
        {loadError && <Warning message={loadError} retry={reload} />}
        {hint && <Warning message={hint} />}
        {editing ? (
          <p className={s.original}>
            Current stay for <strong>{editing.guestName}</strong>
            <br />
            {formatDate(editing.checkIn)} – {formatDate(editing.checkOut)}
          </p>
        ) : (
          <label className={s.label}>
            Guest name
            <input
              className={s.input}
              type="text"
              autoComplete="name"
              placeholder="Full name"
              maxLength={100}
              value={guestName}
              required
              pattern=".*\S.*"
              title="Enter the guest’s name"
              disabled={busy}
              onChange={(e) => {
                setGuest(e.target.value);
                clearError();
              }}
            />
          </label>
        )}
        {!editing && (
          <details className={s.terms}>
            <summary>Cancellation policy</summary>
            <p>
              Cancel at least 7 days before check-in for a full refund, or 2–6 days before for half. There’s no
              refund within 1 day of check-in. Dates follow UTC.
            </p>
          </details>
        )}
      </div>
      <div className={s.bottom}>
        {error && <Warning message={error} retry={reload} />}
        {conflicts && (
          <p role="status" className={s.note}>
            {editing
              ? "Some nights are taken. Choose different dates to move your stay."
              : "Join the waiting list to book automatically when all nights are free."}
          </p>
        )}
        <div className={s.total} aria-live="polite">
          {validRange && price ? (
            <>
              <span>
                {length} {length === 1 ? "night" : "nights"} × {money(price)}
              </span>
              <strong>{money(length * price)}</strong>
            </>
          ) : (
            <span>{choosingEnd ? "Select your check-out date" : "Select your check-in date"}</span>
          )}
        </div>
        <div className={s.actions}>
          {editing ? (
            <button type="button" className={s.secondary} onClick={back} disabled={busy}>
              Go back
            </button>
          ) : (
            !conflicts && (
              <button type="button" className={s.secondary} disabled={!ready} onClick={() => save(true)}>
                Hold dates
              </button>
            )
          )}
          <button type="submit" className={s.primary} disabled={!ready}>
            {busy ? "Saving…" : editing ? "Save changes" : conflicts ? "Join waiting list" : "Book now"}{" "}
            <Arrow />
          </button>
        </div>
      </div>
    </form>
  );
}

function refund(stay: Stay, today: string) {
  if (stay.status !== "confirmed") return 0;
  const remaining = nights(today, stay.checkIn);
  return remaining >= 7 ? stay.totalPrice : remaining >= 2 ? Math.floor(stay.totalPrice / 2) : 0;
}

function remaining(stay: Stay, now: number) {
  return stay.holdExpiresAt ? Math.max(0, Math.ceil((Date.parse(stay.holdExpiresAt) - now) / 1000)) : 0;
}

function countdown(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

const statusText = {
  waiting: "Waiting list",
  confirmed: "Confirmed",
  expired: "Expired",
  cancelled: "Cancelled",
  held: "Held",
};

function Manage({
  recent,
  notice,
  busy,
  change,
  submit,
  today,
  revision,
  reload,
  error,
}: {
  recent?: Stay;
  notice: string;
  busy: boolean;
  change: (stay: Stay) => void;
  submit: RequestAction;
  today: string;
  revision: number;
  reload: () => void;
  error: string;
}) {
  const list = useLive<{ bookings: Stay[] }>("bookings", revision);
  const [search, setSearch] = useState("");
  const [cancel, setCancel] = useState<Stay>();
  const [now, setNow] = useState(Date.now);
  const [ids] = useState(savedStays);
  const query = search.trim().toLowerCase();
  const records = list?.value?.bookings ?? (recent ? [recent] : []);
  const shown = records
    .filter((b) =>
      query ? b.guestName.toLowerCase() === query || b.id.toLowerCase() === query : ids.has(b.id),
    )
    .reverse();
  const focusIndex = shown.findIndex((b) => b.id === recent?.id);
  if (focusIndex > 0) shown.unshift(...shown.splice(focusIndex, 1));
  const current = shown[0];
  const updatedNotice =
    current && current.id === recent?.id && current.status !== recent.status
      ? current.status === "expired"
        ? "Your hold has expired."
        : current.status === "confirmed"
          ? "Your stay is confirmed."
          : ""
      : notice;

  const holds = shown.some((b) => b.status === "held");
  const overdue = shown.some((b) => b.status === "held" && !remaining(b, now));
  useEffect(() => {
    if (!holds) return;
    setNow(Date.now());
    const clock = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(clock);
  }, [holds]);
  useEffect(() => {
    if (overdue) reload();
  }, [overdue, reload]);

  return (
    <div className={s.scroll}>
      <label className={s.label}>
        Find a stay
        <input
          className={s.input}
          type="search"
          placeholder="Full guest name or booking ID"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setCancel(undefined);
          }}
        />
      </label>
      {updatedNotice && !query && (
        <div className={s.success} role="status">
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none">
            <path d="m3 10 5 5 9-10" stroke="currentColor" strokeWidth="1.6" />
          </svg>
          {updatedNotice}
        </div>
      )}
      {list?.error && <Warning message={list.error} retry={reload} />}
      {error && <Warning message={error} retry={reload} />}
      {!shown.length && !list?.error && (
        <p className={s.empty}>
          {!list?.value
            ? "Retrieving stays…"
            : query
              ? "No stays match this name or ID."
              : "No stays saved on this device."}
        </p>
      )}
      {shown.map((stay) => {
        const { status, id, guestName, checkIn, checkOut } = stay;
        const elapsed = status === "held" && !remaining(stay, now);
        const canCancel = status === "confirmed" || status === "held" || status === "waiting";
        const ask =
          cancel?.id === id &&
          cancel.status === status &&
          cancel.checkIn === checkIn &&
          cancel.checkOut === checkOut;
        const cancelLabel =
          status === "held" ? "Release hold" : status === "waiting" ? "Leave waiting list" : "Cancel stay";
        const path = "bookings/" + id;
        return (
          <article className={s.card} key={id}>
            <div className={s.cardTop}>
              <h3>{guestName}</h3>
              <span className={s.badge} data-status={status}>
                {statusText[status]}
              </span>
            </div>
            <p className={s.stayDates}>
              {formatDate(checkIn)} <Arrow /> {formatDate(checkOut)}
            </p>
            <div className={s.total}>
              <span>{status === "waiting" ? "Total if booked" : "Stay total"}</span>
              <strong>{money(stay.totalPrice)}</strong>
            </div>
            {status === "cancelled" && (
              <p className={s.note}>
                Refund amount <strong>{money(stay.refundAmount)}</strong>
              </p>
            )}
            {status === "held" && (
              <p className={s.note} role="timer">
                {elapsed ? (
                  "Refreshing hold…"
                ) : (
                  <>
                    Hold expires in <strong>{countdown(remaining(stay, now))}</strong>
                  </>
                )}
              </p>
            )}
            {status === "waiting" && (
              <p className={s.note}>
                {checkIn < today
                  ? "Your check-in date has passed."
                  : "Your stay will be confirmed automatically if all nights become available."}
              </p>
            )}
            <div className={s.reference}>
              Booking ID <code>{id}</code>
            </div>
            {canCancel &&
              !elapsed &&
              (ask ? (
                <div className={s.confirmation}>
                  <p>
                    {cancelLabel}?{" "}
                    {status === "confirmed" && "Your refund will be " + money(refund(stay, today)) + "."}
                  </p>
                  <div className={s.actions}>
                    <button className={s.secondary} disabled={busy} onClick={() => setCancel(undefined)}>
                      Go back
                    </button>
                    <button className={s.danger} disabled={busy} onClick={() => void submit(path, "DELETE")}>
                      {cancelLabel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className={s.actions}>
                  {status === "held" && (
                    <button
                      className={s.primary}
                      disabled={busy}
                      onClick={() => void submit(path + "/confirm", "POST")}
                    >
                      Confirm booking
                    </button>
                  )}
                  {status === "confirmed" && (
                    <button className={s.secondary} disabled={busy} onClick={() => change(stay)}>
                      Change dates
                    </button>
                  )}
                  <button className={s.textButton} disabled={busy} onClick={() => setCancel(stay)}>
                    {cancelLabel}
                  </button>
                </div>
              ))}
          </article>
        );
      })}
    </div>
  );
}

export default function Booking({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [today, setToday] = useState(() => iso(Date.now()));
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  const [editing, setEditing] = useState<Stay>();
  const [manage, setManage] = useState(false);
  const [recent, setRecent] = useState<Stay>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const room = useLive<Room>("room", revision, false);

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    const timer = window.setInterval(() => setToday(iso(Date.now())), 10_000);
    return () => {
      window.clearInterval(timer);
      panel.close();
    };
  }, []);

  function switchTab(toManage: boolean, source?: Stay) {
    setEditing(source);
    setManage(toManage);
    setError("");
    setNotice("");
  }

  const submit: RequestAction = async (path, method, body) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await request<Stay>(path, {
        method,
        ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      remember(saved.id);
      setRecent(saved);
      switchTab(true);
      setNotice(
        method === "PATCH"
          ? "Your dates have been updated."
          : saved.status === "confirmed"
            ? "Your stay is confirmed."
            : saved.status === "waiting"
              ? "You’re on the waiting list."
              : saved.status === "held"
                ? "Dates held. Confirm before time runs out."
                : saved.status === "expired"
                  ? "Your hold has expired."
                  : "Your reservation has been cancelled.",
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRevision((n) => n + 1);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="reservation-title"
      className={s.panel}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && e.clientX < e.currentTarget.getBoundingClientRect().left) onClose();
      }}
    >
      <header className={s.top}>
        <div className={s.eyebrow}>
          <svg width="25" height="14" viewBox="0 0 25 14" fill="none" aria-hidden="true">
            <path
              d="M1 4Q4 1 7 4T13 4T19 4Q22 1 24 4M1 10Q4 7 7 10T13 10T19 10Q22 7 24 10"
              stroke="currentColor"
              strokeWidth="1.3"
            />
          </svg>
          Reservations
        </div>
        <button type="button" className={s.close} onClick={onClose} aria-label="Close reservations">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="m4 4 12 12M4 16 16 4" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        <div className={s.title}>
          <h2 id="reservation-title">The Manta Suite</h2>
          {room?.value && (
            <span>
              <b>{money(room.value.pricePerNight)}</b> / night
            </span>
          )}
        </div>
        <div className={s.tabs}>
          <button disabled={busy} aria-pressed={!manage} onClick={() => manage && switchTab(false)}>
            {editing ? "Change dates" : "Book a stay"}
          </button>
          <button disabled={busy} aria-pressed={manage} onClick={() => !manage && switchTab(true)}>
            Manage stays
          </button>
        </div>
      </header>
      {room?.error && !manage && <Warning message={room.error} retry={reload} />}
      {manage ? (
        <Manage
          key={notice + recent?.id + recent?.status}
          recent={recent}
          notice={notice}
          busy={busy}
          change={(stay) => switchTab(false, stay)}
          submit={submit}
          today={today}
          revision={revision}
          reload={reload}
          error={error}
        />
      ) : (
        <Reservation
          today={today}
          price={room?.value?.pricePerNight}
          editing={editing}
          busy={busy}
          submit={submit}
          error={error}
          clearError={() => setError("")}
          revision={revision}
          reload={() => {
            setError("");
            reload();
          }}
          back={() => switchTab(true)}
        />
      )}
    </dialog>
  );
}
