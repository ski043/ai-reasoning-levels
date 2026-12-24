"use client";
import { useEffect, useState, useRef } from "react";
import { build } from "./scene";
const fmt = (n: number) => "$" + n / 100;
const day = (n: number) =>
  new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
type Stay = {
  guestName: string;
  id: string;
  status: string;
  totalPrice: number;
  checkIn: string;
  checkOut: string;
  refundAmount: number;
  holdExpiresAt: string;
};
function Desk({ close }: { close: () => void }) {
  const [a, A] = useState(day(1)),
    [b, B] = useState(day(3)),
    [name, N] = useState(""),
    [list, L] = useState<Stay[]>([]),
    [edit, E] = useState(""),
    [msg, M] = useState(""),
    [busy, P] = useState(false),
    [free, F] = useState<boolean[]>([]),
    [tab, T] = useState(false);
  const nights = (Date.parse(b) - Date.parse(a)) / 86400000;
  const valid = a >= day(0) && nights >= 1 && nights <= 30;
  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const r = await fetch("/api/bookings").then((r) => r.json());
        if (alive) L(r.bookings.reverse());
        if (valid) {
          const data = await fetch(
            "/api/availability?from=" + a + "&to=" + b,
          ).then((r) => r.json());
          if (alive)
            F(data.nights.map((n: { available: boolean }) => n.available));
        }
      } catch {
        if (alive) M("Could not reach the front desk.");
      }
    }
    F([]);
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [a, b, valid, busy]);
  async function send(method: string, path = "", body?: object) {
    P(true);
    M("");
    try {
      const r = await fetch("/api/bookings" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) return M(data.error);
      L((old) => [data, ...old.filter((s) => s.id !== data.id)]);
      E("");
      T(true);
      M(
        data.guestName +
          " · " +
          data.status +
          (method === "DELETE" ? " · Refund " + fmt(data.refundAmount) : ""),
      );
    } catch {
      M("Connection interrupted. Check stays before retrying.");
    } finally {
      P(false);
    }
  }
  const book = (flags: object) =>
    send("POST", "", { guestName: name, checkIn: a, checkOut: b, ...flags });
  return (
    <aside>
      <button className="close" onClick={close} aria-label="Close">
        ×
      </button>
      <small>SUITE 34　 /　 FRONT DESK</small>
      <h2>Reservations</h2>
      <nav>
        {["New stay", "All stays"].map((t, i) => (
          <button
            key={t}
            className={tab === !!i ? "selected" : ""}
            onClick={() => {
              T(!!i);
              E("");
              M("");
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      {msg && <p role="status">{msg}</p>}
      <fieldset disabled={busy}>
        {tab ? (
          <>
            {!list.length && <p>No reservations yet.</p>}
            {list.map((s) => (
              <article key={s.id}>
                <small>
                  {s.status}　·　{fmt(s.totalPrice)}
                </small>
                <h3>{s.guestName}</h3>
                {s.checkIn} → {s.checkOut}
                {s.holdExpiresAt && (
                  <p>Held until {new Date(s.holdExpiresAt).toLocaleString()}</p>
                )}
                {s.status === "cancelled" && (
                  <p>Refund {fmt(s.refundAmount)}</p>
                )}
                <div>
                  {s.status === "held" && (
                    <button
                      onClick={() => send("POST", "/" + s.id + "/confirm")}
                    >
                      Confirm
                    </button>
                  )}
                  {s.status === "confirmed" && (
                    <button
                      onClick={() => {
                        E(s.id);
                        A(s.checkIn);
                        B(s.checkOut);
                        T(false);
                        M("");
                      }}
                    >
                      Change dates
                    </button>
                  )}
                  {["held", "waiting", "confirmed"].includes(s.status) && (
                    <button onClick={() => send("DELETE", "/" + s.id)}>
                      Cancel
                    </button>
                  )}
                </div>
              </article>
            ))}
          </>
        ) : (
          <>
            {edit ? (
              <h3>Change your dates</h3>
            ) : (
              <label>
                Guest name
                <input
                  value={name}
                  placeholder="Full name"
                  onChange={(e) => N(e.target.value)}
                />
              </label>
            )}
            <div className="dates">
              <label>
                Check-in
                <input
                  type="date"
                  min={day(0)}
                  value={a}
                  onChange={(e) => A(e.target.value)}
                />
              </label>
              <label>
                Check-out
                <input
                  type="date"
                  min={a}
                  value={b}
                  onChange={(e) => B(e.target.value)}
                />
              </label>
            </div>
            {!valid ? (
              <p>Choose 1–30 nights starting today or later.</p>
            ) : (
              <>
                <p>
                  {nights} × $280 per night　 ·　 {fmt(nights * 28000)}
                </p>
                {edit ? (
                  <button
                    onClick={() =>
                      send("PATCH", "/" + edit, { checkIn: a, checkOut: b })
                    }
                  >
                    Save dates
                  </button>
                ) : free.length === nights ? (
                  <>
                    {free.every(Boolean) ? (
                      <>
                        <p>Available for your entire stay</p>
                        <button onClick={() => book({})}>Book now</button>
                        <button onClick={() => book({ hold: true })}>
                          Hold room
                        </button>
                      </>
                    ) : (
                      <>
                        <p>
                          Unavailable nights
                          <br />
                          {free.map((v, i) =>
                            v
                              ? null
                              : new Date(Date.parse(a) + 86400000 * i)
                                  .toISOString()
                                  .slice(0, 10) + " ",
                          )}
                        </p>
                        <button onClick={() => book({ waitlist: true })}>
                          Join waiting list
                        </button>
                        <p>Your stay confirms automatically when available.</p>
                      </>
                    )}
                  </>
                ) : (
                  <p>Checking availability…</p>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
      <footer>
        Cancellation refunds by days before arrival
        <br />
        7+ days · 100%　 2–6 days · 50%　 0–1 days · 0%
      </footer>
    </aside>
  );
}
export default function Page() {
  const ref = useRef<HTMLDivElement>(null),
    room = useRef<ReturnType<typeof build> | null>(null);
  const [open, O] = useState(false),
    [hint, H] = useState("");
  useEffect(() => {
    const r = (room.current = build(ref.current!, H));
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") O(false);
    };
    window.addEventListener("keydown", key);
    return () => {
      r.dispose();
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <main>
      <div ref={ref} />
      <header>
        <div>
          <small>✦　 ALPINE RAIL　 /　 SUITE 34</small>
          <h1>The Midnight Express</h1>
        </div>
        <button className="book" onClick={() => O(true)}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.7"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 2v6M17 2v6M3 11h18" />
          </svg>
          Book a stay
        </button>
      </header>
      {hint && !open && <output>{hint}</output>}
      <section>
        <span>
          <kbd>W A S D</kbd> Move
        </span>
        <span>↔　Drag to look</span>
        <button onClick={() => room.current?.switchLights()}>
          <kbd>L</kbd> Lights
        </button>
        <button onClick={() => room.current?.surprise()}>
          <i /> Red button
        </button>
        <button
          onClick={() => room.current?.home()}
          title="Reset view (H)"
          aria-label="Reset view"
        >
          ↺
        </button>
      </section>
      {open && (
        <>
          <div className="shade" onClick={() => O(false)} />
          <Desk close={() => O(false)} />
        </>
      )}
    </main>
  );
}
