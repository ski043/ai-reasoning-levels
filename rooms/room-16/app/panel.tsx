import { useState, useEffect, useRef } from "react";
import { Booking, room } from "./room";
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plus = (d: string, n: number) => date(Date.parse(d) + 86400000 * n);
const money = (c: number) => "$" + (c / 100).toLocaleString("en-US");
async function api(path: string, method = "GET", body?: object) {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
type Night = { date: string; available: boolean };
export default function BookingPanel({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const today = date(Date.now());
  const [start, setStart] = useState(plus(today, 1)),
    [end, setEnd] = useState(plus(today, 3)),
    [name, setName] = useState("");
  const [stays, setStays] = useState<Booking[]>([]),
    [manage, setManage] = useState(false),
    [edit, setEdit] = useState<Booking>(),
    [cancel, setCancel] = useState("");
  const [nights, setNights] = useState<Night[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [tick, setTick] = useState(0);
  const count = (Date.parse(end) - Date.parse(start)) / 86400000;
  const valid = count >= 1 && count <= 30 && start >= today;
  useEffect(() => {
    dialog.current?.showModal();
    const timer = setInterval(() => setTick((n) => n + 1), 4000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    if (manage)
      api("bookings")
        .then((data) => {
          if (active) setStays(data.bookings.reverse());
        })
        .catch((e) => setError(e.message));
    else if (valid)
      api("availability?from=" + start + "&to=" + end)
        .then((data) => {
          if (active) setNights(data.nights);
        })
        .catch((e) => setError(e.message));
    return () => {
      active = false;
    };
  }, [start, end, manage, tick, valid]);
  const taken = nights.some(
    (n) =>
      !n.available &&
      !(edit && edit.checkIn <= n.date && edit.checkOut > n.date),
  );
  const loaded = valid && nights.length === count && nights[0]?.date === start;
  function tab(m: boolean) {
    setManage(m);
    setError("");
    setCancel("");
    setEdit(undefined);
    setTick((n) => n + 1);
  }
  async function run(path: string, method: string, body?: object) {
    setBusy(true);
    setError("");
    try {
      const result: Booking = await api("bookings" + path, method, body);
      setStays((old) => [result, ...old.filter((b) => b.id !== result.id)]);
      tab(true);
    } catch (e) {
      setError((e as Error).message);
      setTick((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <section>
        <button className="close" aria-label="Close" onClick={close}>
          ×
        </button>
        <small>ROOM 16</small>
        <h2>{room.name}</h2>
        <nav>
          <button aria-pressed={!manage} onClick={() => tab(false)}>
            Plan a stay
          </button>
          <button aria-pressed={manage} onClick={() => tab(true)}>
            Manage stays
          </button>
        </nav>
        {error && <p role="alert">{error}</p>}
        {manage ? (
          <>
            {!stays.length && <p>No reservations yet.</p>}
            {stays.map((b) => (
              <article key={b.id}>
                <small>{b.status.toUpperCase()}</small>
                <h3>{b.guestName}</h3>
                <p>
                  {b.checkIn} → {b.checkOut} · {money(b.totalPrice)}
                </p>
                {b.holdExpiresAt && (
                  <p>
                    Held until {new Date(b.holdExpiresAt).toLocaleTimeString()}
                  </p>
                )}
                {b.status === "cancelled" && (
                  <p>Refund {money(b.refundAmount)}</p>
                )}
                <div className="actions">
                  {cancel === b.id ? (
                    <>
                      <button
                        disabled={busy}
                        onClick={() => run("/" + b.id, "DELETE")}
                      >
                        Confirm cancellation
                      </button>
                      <button onClick={() => setCancel("")}>Keep</button>
                    </>
                  ) : (
                    <>
                      {b.status === "held" && (
                        <button
                          disabled={busy}
                          onClick={() => run("/" + b.id + "/confirm", "POST")}
                        >
                          Confirm stay
                        </button>
                      )}
                      {b.status === "confirmed" && (
                        <button
                          onClick={() => {
                            tab(false);
                            setEdit(b);
                            setStart(b.checkIn);
                            setEnd(b.checkOut);
                            setNights([]);
                          }}
                        >
                          Change dates
                        </button>
                      )}
                      {["held", "waiting", "confirmed"].includes(b.status) && (
                        <button onClick={() => setCancel(b.id)}>Cancel</button>
                      )}
                    </>
                  )}
                </div>
              </article>
            ))}
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (edit)
                run("/" + edit.id, "PATCH", { checkIn: start, checkOut: end });
              else
                run("", "POST", {
                  guestName: name,
                  checkIn: start,
                  checkOut: end,
                  hold: (e.nativeEvent as SubmitEvent).submitter?.id === "hold",
                  waitlist: taken,
                });
            }}
          >
            {edit ? (
              <h3>Change stay for {edit.guestName}</h3>
            ) : (
              <label>
                Guest name
                <input
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                />
              </label>
            )}
            <div className="dates">
              <label>
                Check-in
                <input
                  required
                  type="date"
                  min={today}
                  value={start}
                  onChange={(e) => {
                    const s = e.target.value;
                    setStart(s);
                    if (s && s >= end) setEnd(plus(s, 1));
                  }}
                />
              </label>
              <label>
                Check-out
                <input
                  required
                  type="date"
                  min={start ? plus(start, 1) : today}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            </div>
            <p>
              {!valid
                ? "Choose 1–30 nights starting today or later."
                : !loaded
                  ? "Checking availability…"
                  : taken
                    ? "Unavailable on " +
                      nights
                        .filter(
                          (n) =>
                            !n.available &&
                            !(
                              edit &&
                              edit.checkIn <= n.date &&
                              edit.checkOut > n.date
                            ),
                        )
                        .map((n) => n.date)
                        .join(", ")
                    : "✓ Available for your stay"}
            </p>
            {valid && (
              <div className="total">
                {money(room.pricePerNight)} × {count} night
                {count === 1 ? "" : "s"}{" "}
                <strong>{money(room.pricePerNight * count)}</strong>
              </div>
            )}
            <div className="actions">
              <button disabled={busy || !loaded || (!!edit && taken)}>
                {edit
                  ? "Save changes"
                  : taken
                    ? "Join waiting list"
                    : "Book now"}
              </button>
              {!edit && !taken && (
                <button id="hold" disabled={busy || !loaded}>
                  Hold dates
                </button>
              )}
            </div>
            {taken && !edit && (
              <p>
                Waiting stays are confirmed automatically when all nights become
                available.
              </p>
            )}
          </form>
        )}
        <p className="policy">
          Cancel at least 7 days before arrival for a full refund, or 2–6 days
          before for half. Later cancellations are nonrefundable. Dates follow
          UTC.
        </p>
      </section>
    </dialog>
  );
}
