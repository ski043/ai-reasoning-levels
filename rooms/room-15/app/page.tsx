"use client";
import { useEffect, useState, useRef } from "react";
import { create } from "./scene";
import "./style.css";
type Stay = {
  id: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  totalPrice: number;
  status: string;
  holdExpiresAt: string | null;
  refundAmount: number;
};
const money = (n: number) => "$" + (n / 100).toLocaleString("en-US");
const day = (i: number) =>
  new Date(Date.now() + 86400000 * i).toISOString().slice(0, 10);
async function api(path: string, method = "GET", data?: unknown) {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const value = await r.json();
  if (!r.ok) throw Error(value.error);
  return value;
}
function Desk() {
  const [a, A] = useState(day(1)),
    [b, B] = useState(day(3)),
    [name, N] = useState(""),
    [list, L] = useState<Stay[]>([]),
    [edit, E] = useState(""),
    [error, F] = useState(""),
    [busy, P] = useState(false),
    [availability, V] = useState<{ date: string; available: boolean }[]>([]),
    [tab, T] = useState(false),
    [price, R] = useState(0);
  const nights = (Date.parse(b) - Date.parse(a)) / 86400000;
  const valid = nights > 0 && nights <= 30 && a >= day(0);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api("bookings")
        .then((d) => {
          if (alive)
            L((old) => {
              const updated = d.bookings.reverse();
              return JSON.stringify(old) === JSON.stringify(updated)
                ? old
                : updated;
            });
        })
        .catch((e) => F(e.message));
    refresh();
    api("room")
      .then((d) => R(d.pricePerNight))
      .catch((e) => F(e.message));
    const timer = setInterval(refresh, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!valid) {
      V([]);
      return;
    }
    let alive = true;
    api("availability?from=" + a + "&to=" + b)
      .then((d) => {
        if (alive) V(d.nights);
      })
      .catch((e) => F(e.message));
    return () => {
      alive = false;
    };
  }, [a, b, list, valid]);
  const own = list.find((s) => s.id === edit);
  const ready = availability.length === nights && availability[0]?.date === a;
  const taken = availability.filter(
    (d) =>
      !d.available && !(own && d.date >= own.checkIn && d.date < own.checkOut),
  );
  async function act(action: string, id = "") {
    P(true);
    F("");
    try {
      const result = await api(
        "bookings" +
          (id ? "/" + id : "") +
          (action === "confirm" ? "/confirm" : ""),
        action === "cancel" ? "DELETE" : action === "move" ? "PATCH" : "POST",
        action === "cancel" || action === "confirm"
          ? undefined
          : {
              guestName: name,
              checkIn: a,
              checkOut: b,
              hold: action === "hold",
              waitlist: action === "wait",
            },
      );
      L((old) => [result, ...old.filter((s) => s.id !== result.id)]);
      T(true);
      E("");
    } catch (e) {
      F((e as Error).message);
    } finally {
      P(false);
    }
  }
  return (
    <>
      <h1>The Drift</h1>
      <p>Suite 15 &nbsp; · &nbsp; {money(price)} per night</p>
      <nav>
        {["Plan a stay", "Manage stays"].map((s, i) => (
          <button
            key={i}
            className={tab === !!i ? "active" : ""}
            onClick={() => {
              T(!!i);
              E("");
              F("");
            }}
          >
            {s}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {!tab ? (
        <fieldset disabled={busy}>
          {edit ? (
            <h3>Change dates for {own?.guestName}</h3>
          ) : (
            <label>
              Guest name
              <input
                value={name}
                onChange={(e) => N(e.target.value)}
                placeholder="Full name"
                maxLength={100}
              />
            </label>
          )}
          <section>
            <label>
              Check in
              <input
                type="date"
                min={day(0)}
                value={a}
                onChange={(e) => {
                  A(e.target.value);
                  if (e.target.value && e.target.value >= b)
                    B(
                      new Date(Date.parse(e.target.value) + 86400000)
                        .toISOString()
                        .slice(0, 10),
                    );
                }}
              />
            </label>
            <label>
              Check out
              <input
                type="date"
                min={a}
                value={b}
                onChange={(e) => B(e.target.value)}
              />
            </label>
          </section>
          {valid ? (
            <>
              <p>
                {!ready
                  ? "Checking…"
                  : taken.length
                    ? "Unavailable on " + taken.map((d) => d.date).join(", ")
                    : "Available"}{" "}
              </p>
              <h3>
                {nights} {nights === 1 ? "night" : "nights"} ·{" "}
                {money(price * nights)}
              </h3>
              {!ready ? null : edit ? (
                <button
                  className="primary"
                  disabled={!!taken.length}
                  onClick={() => act("move", edit)}
                >
                  Save dates
                </button>
              ) : taken.length ? (
                <>
                  <p>
                    If the room opens up, your stay will be confirmed
                    automatically.
                  </p>
                  <button className="primary" onClick={() => act("wait")}>
                    Join waiting list
                  </button>
                </>
              ) : (
                <section>
                  <button onClick={() => act("hold")}>Hold room</button>
                  <button className="primary" onClick={() => act("book")}>
                    Book now
                  </button>
                </section>
              )}
            </>
          ) : (
            <p>Choose 1 to 30 nights, starting today or later.</p>
          )}
          <small>
            Full refund 7+ days before arrival, half 2–6 days before, and none
            within 1 day. Dates use UTC.
          </small>
        </fieldset>
      ) : (
        <fieldset disabled={busy}>
          {!list.length && <p>No stays yet.</p>}
          {list.map((s) => (
            <article key={s.id}>
              <strong>{s.status}</strong>
              <h3>{s.guestName}</h3>
              {s.checkIn} → {s.checkOut} · {money(s.totalPrice)}
              {s.holdExpiresAt && (
                <p>
                  Held until {new Date(s.holdExpiresAt).toLocaleTimeString()}
                </p>
              )}
              {s.status === "cancelled" && (
                <p>Refund · {money(s.refundAmount)}</p>
              )}
              <section>
                {s.status === "held" && (
                  <button
                    className="primary"
                    onClick={() => act("confirm", s.id)}
                  >
                    Confirm
                  </button>
                )}
                {s.status === "confirmed" && (
                  <button
                    onClick={() => {
                      A(s.checkIn);
                      B(s.checkOut);
                      E(s.id);
                      T(false);
                      F("");
                    }}
                  >
                    Change dates
                  </button>
                )}
                {["held", "confirmed", "waiting"].includes(s.status) && (
                  <button onClick={() => act("cancel", s.id)}>
                    Cancel stay
                  </button>
                )}
              </section>
            </article>
          ))}
        </fieldset>
      )}
    </>
  );
}
function Icon({ d }: { d: string }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}
export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null),
    room = useRef<ReturnType<typeof create> | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [lit, L] = useState(true),
    [open, O] = useState(false);
  useEffect(() => {
    const c = canvas.current!;
    room.current = create(c);
    const power = (e: Event) => L((e as CustomEvent).detail);
    c.addEventListener("power", power);
    return () => {
      room.current?.dispose();
      c.removeEventListener("power", power);
    };
  }, []);
  return (
    <main>
      <canvas ref={canvas} aria-label="Explore The Drift" />
      <header>
        <div>
          <div className="suite">SUITE 15</div>
          <div className="title">The Drift</div>
        </div>
        <button
          className="reserve"
          onClick={() => {
            O(true);
            dialog.current?.showModal();
          }}
        >
          <Icon d="M3 6Q3 4 5 4H19Q21 4 21 6V19Q21 21 19 21H5Q3 21 3 19ZM7 2V6M17 2V6M3 10H21" />
          Book a stay
        </button>
      </header>
      <footer>
        <div className="tips">
          <Icon d="M6 8a6 6 0 0 1 12 0v8a6 6 0 0 1-12 0zM12 6v4" />
          Drag to look <i /> WASD to move <i /> Scroll to zoom
        </div>
        <div className="tools">
          <button
            aria-label="Reset view"
            title="Reset view"
            onClick={() => room.current?.reset()}
          >
            <Icon d="M3 11a9 9 0 1 1 2 7M3 4v7h7" />
          </button>
          <button
            aria-pressed={lit}
            aria-label="Lights"
            title="Switch lights"
            onClick={() => room.current?.toggle()}
          >
            <Icon d="M9 17C9 13 5 13 5 9a7 7 0 1 1 14 0c0 4-4 4-4 8ZM10 21h4" />
          </button>
          <button
            aria-label="Red button"
            title="Press the red button"
            onClick={() => room.current?.surprise()}
          >
            <span />
          </button>
        </div>
      </footer>
      <dialog ref={dialog} onClose={() => O(false)}>
        <button
          className="close"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        {open && <Desk />}
      </dialog>
    </main>
  );
}
