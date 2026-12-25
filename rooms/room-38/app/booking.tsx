import { useCallback, useEffect, useRef, useState } from "react";
import { room, refund, isoDay, addDays, nights, type Booking, type Night } from "./hotel";
import { Icon } from "./icons";

const cacheKey = "northstar-suite-38";
let memory: string[] = [];
function ticketIds(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(cacheKey) || "[]");
    if (Array.isArray(value))
      return [...new Set([...memory, ...value.filter((id) => typeof id === "string")])];
  } catch {
    /* Some hotel frames disable local storage. Keep the reference in memory. */
  }
  return memory;
}
function remember(id: string) {
  memory = [...new Set([id, ...ticketIds()])];
  try {
    localStorage.setItem(cacheKey, JSON.stringify(memory));
  } catch {
    /* memory still works */
  }
}
async function api<T>(path: string, method = "GET", body?: object) {
  const response = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Please try again.");
  return data as T;
}

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
const label = (
  date: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" },
) => new Date(date + "T00:00:00Z").toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
const countLabel = (n: number) => n + (n === 1 ? " night" : " nights");
const firstDay = (date: string) => date.slice(0, 7) + "-01";
const paths = (id: string) => "bookings/" + encodeURIComponent(id);
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Connection lost. Please try again.");
const statusLabels = {
  confirmed: "Confirmed",
  waiting: "Waiting list",
  expired: "Expired",
  cancelled: "Cancelled",
  held: "On hold",
};

type Task = (work: () => Promise<Booking>) => Promise<void>;

function SelectStay({
  current,
  busy,
  save,
  back,
  today,
}: {
  current?: Booking;
  busy: boolean;
  save: Task;
  back: () => void;
  today: string;
}) {
  const [month, setMonth] = useState(firstDay(current?.checkIn ?? today));
  const [start, arrive] = useState(current?.checkIn ?? "");
  const [end, depart] = useState(current?.checkOut ?? "");
  const [name, setName] = useState(current?.guestName ?? "");
  const [availability, change] = useState<Record<string, boolean | undefined>>({});
  const [loadError, setLoadError] = useState("");
  const [retry, again] = useState(0);
  const [loading, load] = useState(true);
  const prev = firstDay(addDays(month, -1)),
    next = firstDay(addDays(month, 32));
  const length = nights(month, next),
    offset = new Date(month).getUTCDay();
  const n = start && end ? nights(start, end) : 0;
  const valid = n > 0 && n <= 30 && start >= today;
  useEffect(() => {
    let active = true;
    load(true);
    async function sync() {
      try {
        const get = async (from: string, to: string) =>
          (await api<{ nights: Night[] }>("availability?from=" + from + "&to=" + to)).nights;
        const days = await get(month, next);
        if (valid && (start < month || end > next)) days.push(...(await get(start, end)));
        if (!active) return;
        const calendar: Record<string, boolean> = {};
        for (const night of days)
          calendar[night.date] =
            night.available || !!(current && night.date >= current.checkIn && night.date < current.checkOut);
        change(calendar);
        setLoadError("");
        load(false);
      } catch (e) {
        if (active) {
          setLoadError(errorMessage(e));
          load(false);
        }
      }
    }
    sync();
    const timer = setInterval(sync, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [month, next, start, end, current, valid, retry]);
  const selected = valid ? Array.from({ length: n }, (_, i) => availability[addDays(start, i)]) : [];
  const taken = selected.includes(false);
  const canSubmit =
    valid && !busy && !loading && !loadError && !selected.includes(undefined) && (!taken || !current);
  const choose = (date: string) => {
    if (start && !end && date > start && nights(start, date) <= 30) depart(date);
    else {
      arrive(date);
      depart("");
    }
  };
  const update = (date: string, first: boolean) => {
    if (first) {
      arrive(date);
      if (end && date >= end) depart("");
    } else depart(date);
    if (date && date.length === 10 && date >= today && date < "9999-12-01") setMonth(firstDay(date));
  };
  const total = money(n * room.pricePerNight);
  const problem =
    start && start < today
      ? "Check-in must be today or later."
      : start && end && !valid
        ? "Choose a stay of 1 to 30 nights."
        : "";
  return (
    <form
      className="stay-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!canSubmit) return;
        const hold = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "hold";
        const range = { checkIn: start, checkOut: end };
        await save(() =>
          current
            ? api(paths(current.id), "PATCH", range)
            : api("bookings", "POST", { ...range, guestName: name, hold, waitlist: taken }),
        );
        again((v) => v + 1);
      }}
    >
      {current && (
        <div className="edit-label">
          <button type="button" onClick={back}>
            <Icon name="left" size={15} />
            Back
          </button>
          Change dates for {current.guestName}
        </div>
      )}
      <div className="dates">
        <label>
          Check-in
          <input
            type="date"
            min={today}
            max="9999-11-30"
            value={start}
            onChange={(e) => update(e.target.value, true)}
            required
          />
        </label>
        <label>
          Check-out
          <input
            type="date"
            min={start ? addDays(start, 1) : addDays(today, 1)}
            max={start ? addDays(start, 30) : "9999-11-30"}
            value={end}
            onChange={(e) => update(e.target.value, false)}
            required
          />
        </label>
      </div>
      <section className="calendar">
        <div className="choose-month">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => setMonth(prev)}
            disabled={month <= firstDay(today)}
          >
            <Icon name="left" size={17} />
          </button>
          <strong>{label(month, { month: "long", year: "numeric" })}</strong>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => setMonth(next)}
            disabled={month >= "9999-11-01"}
          >
            <Icon name="right" size={17} />
          </button>
        </div>
        <div className="days">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
            <span key={d}>{d}</span>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <span key={i} />
          ))}
          {Array.from({ length }, (_, i) => {
            const date = addDays(month, i),
              locked = date < today;
            const booked = availability[date] === false && !locked,
              active = date === start || date === end;
            return (
              <button
                type="button"
                key={date}
                disabled={locked}
                aria-label={label(date) + (booked ? ", occupied" : "")}
                aria-pressed={active}
                className={[
                  active ? "chosen" : "",
                  date > start && start && date < end ? "between" : "",
                  booked ? "occupied" : "",
                  date === today ? "today" : "",
                ].join(" ")}
                onClick={() => choose(date)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="legend">
          <i />
          Occupied night<span>Dates in UTC</span>
        </div>
      </section>
      {loadError ? (
        <div className="warning">
          {loadError}{" "}
          <button type="button" onClick={() => again((v) => v + 1)}>
            Retry
          </button>
        </div>
      ) : problem ? (
        <p className="warning">{problem}</p>
      ) : taken ? (
        <p className="warning">
          {current
            ? "Those dates are occupied. Your original stay is unchanged."
            : "Some nights are taken. Join the waiting list for automatic confirmation when all nights are free."}
        </p>
      ) : null}
      {!current && (
        <label>
          Guest name
          <input
            autoComplete="name"
            placeholder="Full name"
            name="guestName"
            required
            pattern=".*\S.*"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      <div className="total">
        <span>{valid ? countLabel(n) + " × " + money(room.pricePerNight) : "Nightly rate"}</span>
        <strong>{valid ? total : money(room.pricePerNight)}</strong>
      </div>
      <div className="row">
        {!current && !taken && (
          <button className="outline" type="submit" value="hold" disabled={!canSubmit}>
            <Icon name="clock" size={17} />
            Hold
          </button>
        )}
        <button className="primary" type="submit" value="book" disabled={!canSubmit}>
          {busy ? "Saving…" : current ? "Save changes" : taken ? "Join waiting list" : "Book now"}
          <Icon name="arrow" size={18} />
        </button>
      </div>
    </form>
  );
}

function Countdown({ until, refresh }: { until: string; refresh: () => void }) {
  const remaining = () => Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000));
  const [seconds, show] = useState(remaining);
  useEffect(() => {
    const timer = setInterval(() => {
      const left = remaining();
      show(left);
      if (!left) {
        clearInterval(timer);
        refresh();
      }
    }, 500);
    return () => clearInterval(timer);
  });
  return (
    <span>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

function Ticket({
  item,
  refresh,
  save,
  busy,
  edit,
  today,
}: {
  item: Booking;
  refresh: () => void;
  save: Task;
  busy: boolean;
  edit: () => void;
  today: string;
}) {
  const [cancel, setCancel] = useState(false);
  const [copied, setCopied] = useState(false);
  const { id, guestName, status, totalPrice, refundAmount, checkIn, checkOut, holdExpiresAt } = item;
  const active = status === "held" || status === "waiting" || status === "confirmed";
  const path = paths(id);
  return (
    <section className="ticket">
      <div className="receipt">
        <div className={"badge " + status}>{statusLabels[status]}</div>
        <h3>{guestName}</h3>
        <p>
          {label(checkIn)} – {label(checkOut)}
        </p>
        <div className="total">
          <span>{countLabel(nights(checkIn, checkOut))}</span>
          <strong>{money(totalPrice)}</strong>
        </div>
        {holdExpiresAt && (
          <p className="expires">
            Hold expires in <Countdown until={holdExpiresAt} refresh={refresh} />
          </p>
        )}
        {status === "waiting" && (
          <p className="note">Your stay will be confirmed automatically when all nights are available.</p>
        )}
        {status === "cancelled" && <p className="note">Refund issued · {money(refundAmount)}</p>}
        {status === "expired" && <p className="note">This hold has ended.</p>}
      </div>
      <div className="perforation" />
      <div className="stub">
        <div className="overline">{copied ? "Copied" : "Reservation ID"}</div>
        <div className="reference">
          <code id={"id" + id}>{id}</code>
          <button
            aria-label="Copy reservation ID"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(id);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              } catch {
                const sel = window.getSelection();
                sel?.selectAllChildren(document.getElementById("id" + id)!);
              }
            }}
          >
            <Icon name={copied ? "check" : "copy"} size={16} />
          </button>
        </div>
        <p className="note">Keep this ID to find your stay on another device.</p>
        {active &&
          (cancel ? (
            <div className="cancel-choice">
              <p>
                Cancel this{" "}
                {status === "held" ? "hold" : status === "waiting" ? "waiting list request" : "stay"}?
                {status === "confirmed" && " Your refund will be " + money(refund(item, today)) + "."}
              </p>
              <div className="row">
                <button className="outline" disabled={busy} onClick={() => setCancel(false)}>
                  Keep it
                </button>
                <button
                  className="primary danger"
                  disabled={busy}
                  onClick={() => save(() => api(path, "DELETE"))}
                >
                  Yes, cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button className="plain" disabled={busy} onClick={() => setCancel(true)}>
                {status === "waiting"
                  ? "Leave waiting list"
                  : status === "held"
                    ? "Cancel hold"
                    : "Cancel stay"}
              </button>
              {status === "held" && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => save(() => api(path + "/confirm", "POST"))}
                >
                  Confirm stay
                </button>
              )}
              {status === "confirmed" && (
                <button className="outline" disabled={busy} onClick={edit}>
                  Change dates
                </button>
              )}
            </div>
          ))}
      </div>
    </section>
  );
}

export function BookingDesk({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, go] = useState<"dates" | "stays">("dates");
  const [busy, saving] = useState(false);
  const [err, setError] = useState("");
  const [list, setList] = useState<Booking[]>([]);
  const [edit, change] = useState<Booking>();
  const [id, enterId] = useState("");
  const [today, setToday] = useState(isoDay(Date.now()));
  const [loaded, done] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    try {
      const values = await Promise.all(
        ticketIds().map(async (key) => {
          const res = await fetch("/api/" + paths(key), { cache: "no-store" });
          if (res.status === 404) return null;
          if (!res.ok) throw Error("Could not load your stays.");
          return (await res.json()) as Booking;
        }),
      );
      if (request === version.current) setList(values.filter((x) => x !== null));
    } catch (e) {
      if (request === version.current) setError(errorMessage(e));
    } finally {
      done(true);
    }
  }, []);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    refresh();
    const timer = setInterval(() => setToday(isoDay(Date.now())), 10000);
    return () => {
      clearInterval(timer);
      el.close();
    };
  }, [refresh]);
  useEffect(() => {
    if (page !== "stays" || busy) return;
    refresh();
    const timer = setInterval(refresh, 4000);
    return () => clearInterval(timer);
  }, [page, busy, refresh]);

  function open(mode: "stays" | "dates", item?: Booking) {
    go(mode);
    setError("");
    change(item);
    dialog.current?.scrollTo({ top: 0 });
  }
  const save: Task = async (work) => {
    if (busy) return;
    setError("");
    saving(true);
    version.current++;
    try {
      const result = await work();
      remember(result.id);
      setList((items) => [result, ...items.filter((item) => item.id !== result.id)]);
      enterId("");
      open("stays");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      saving(false);
    }
  };
  return (
    <dialog
      className="desk"
      ref={dialog}
      aria-label="Reservations"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && e.clientX < e.currentTarget.getBoundingClientRect().left && !busy)
          close();
      }}
    >
      <div className="desk-top">
        <div>
          <div className="overline">Northstar Express &nbsp; ✦ &nbsp; 38</div>
          <h2>{page === "stays" ? "My stays" : edit ? "Change dates" : "Book a stay"}</h2>
        </div>
        <button className="dismiss" aria-label="Close reservations" onClick={close} disabled={busy}>
          <Icon name="close" />
        </button>
      </div>
      <div className="tabs">
        <button className={page === "dates" ? "selected" : ""} onClick={() => open("dates")} disabled={busy}>
          Availability
        </button>
        <button className={page === "stays" ? "selected" : ""} onClick={() => open("stays")} disabled={busy}>
          My stays {list.length > 0 && <small>{list.length}</small>}
        </button>
      </div>
      {err && (
        <p className="warning alert" role="alert">
          <span>{err}</span>
          <button onClick={() => setError("")} aria-label="Dismiss error">
            <Icon name="close" size={16} />
          </button>
        </p>
      )}
      {page === "dates" ? (
        <SelectStay
          key={edit?.id ?? "new"}
          current={edit}
          busy={busy}
          save={save}
          back={() => open("stays")}
          today={today}
        />
      ) : (
        <div className="stays">
          {!loaded && <p>Finding your stays…</p>}
          {loaded && !list.length && (
            <p className="empty">
              Your bookings, holds and waiting list requests will appear here. You can also look up an
              existing stay.
            </p>
          )}
          {list.map((item) => (
            <Ticket
              key={item.id + item.status}
              item={item}
              busy={busy}
              edit={() => open("dates", item)}
              refresh={refresh}
              save={save}
              today={today}
            />
          ))}
          <form
            className="lookup"
            onSubmit={(e) => {
              e.preventDefault();
              if (id.trim()) save(() => api(paths(id.trim())));
            }}
          >
            <label>
              Find a stay by reservation ID
              <input
                value={id}
                placeholder="Reservation ID"
                onChange={(e) => enterId(e.target.value)}
                required
              />
            </label>
            <button className="outline" disabled={!id.trim() || busy}>
              Find
            </button>
          </form>
        </div>
      )}
      <p className="terms">
        Confirmed stays receive a full refund 7 or more days before check-in, half 2–6 days before, and no
        refund within 1 day.
      </p>
    </dialog>
  );
}
