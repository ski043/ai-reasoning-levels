"use client";
import { useState, useEffect, useRef } from "react";
import type { scene } from "./scene";
import "./style.css";
const icons = {
  sound: "M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14",
  mute: "M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6",
  light: "M8 16c0-3-3-3-3-8a7 7 0 0 1 14 0c0 5-3 5-3 8z M9 19h6m-5 3h4",
  calendar:
    "M4 5h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V6q0-1 1-1 M7 3v4m10-4v4M3 10h18 M7 14h1m3 0h1m3 0h1M7 17h1m3 0h1",
  mouse: "M5 10a7 7 0 0 1 14 0v4a7 7 0 0 1-14 0z M12 7v4",
  close: "M6 6l12 12M6 18 18 6",
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.65"
    >
      <path d={icons[name]} />
    </svg>
  );
}
function Mark() {
  return (
    <svg
      width="53"
      height="53"
      viewBox="-30 -30 60 60"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.6"
    >
      {Array.from({ length: 8 }, (_, i) => (
        <path
          key={i}
          transform={"rotate(" + i * 45 + ")"}
          d="M0 -28V-10L7 -7 -0 -2 -7 -7 0 -10 M-6 -22L0 -16 6 -22M-4 -25L0 -21 4 -25"
        />
      ))}
    </svg>
  );
}
type Engine = ReturnType<typeof scene>;
export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<Engine | null>(null),
    audio = useRef<AudioContext | null>(null);
  const [lights, setLights] = useState(true),
    [sound, setSound] = useState(false),
    [open, setOpen] = useState(false),
    [ready, setReady] = useState(false);
  function toggle() {
    setLights((old) => !old);
  }
  function surprise() {
    engine.current?.show();
    const ctx = audio.current;
    if (ctx && ctx.state === "running") {
      [523, 659, 784, 1047, 988, 784, 880, 1047, 1319, 1568].forEach((n, i) =>
        tone(ctx, n, ctx.currentTime + i * 0.115, 0.074, 1.65),
      );
    }
  }
  useEffect(() => {
    let stale = false;
    import("./scene").then(({ scene }) => {
      if (stale) return;
      engine.current = scene(canvas.current!, toggle, surprise);
      setReady(true);
    });
    return () => {
      stale = true;
      engine.current?.destroy();
      audio.current?.close();
    };
  }, []);
  useEffect(() => {
    engine.current?.lights(lights);
  }, [lights, ready]);
  useEffect(() => {
    engine.current?.pause(open);
  }, [open, ready]);
  function tone(ctx: AudioContext, n: number, t: number, v: number, d: number) {
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.frequency.value = n;
    o.connect(g);
    g.connect(ctx.destination);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.013);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.start(t);
    o.stop(t + d);
  }
  useEffect(() => {
    if (!sound) return;
    const ctx = audio.current!,
      notes = [
        64, 71, 76, 78, 79, 78, 76, 71, 69, 72, 76, 79, 81, 79, 76, 72, 67, 71,
        74, 76, 78, 76, 74, 71, 66, 69, 71, 75, 78, 75, 71, 69,
      ];
    let i = 0;
    function play() {
      const t = ctx.currentTime;
      if (i % 4 === 0)
        tone(ctx, [82, 98, 110, 131, 98, 123, 92, 123][i / 4], t, 0.043, 3);
      tone(ctx, 440 * 2 ** ((notes[i] - 69) / 12), t, 0.039, 2.2);
      i = (i + 1) % 32;
    }
    play();
    const timer = setInterval(play, 475);
    return () => clearInterval(timer);
  }, [sound]);
  return (
    <main>
      <canvas ref={canvas} aria-label="Explore the sleeper suite" />
      {!ready && (
        <div className="loading">
          <Mark /> Boarding the Midnight Limited…
        </div>
      )}
      <header>
        <div className="brand">
          <Mark />
          <div>
            <small>MIDNIGHT LIMITED　·　35</small>
            <h1>The Evergreen</h1>
          </div>
        </div>
        <nav>
          <button
            className="round"
            title={sound ? "Mute music" : "Play music"}
            onClick={() => {
              const ctx = (audio.current ??= new AudioContext());
              if (sound) ctx.suspend();
              else ctx.resume();
              setSound(!sound);
            }}
          >
            <Icon name={sound ? "sound" : "mute"} />
          </button>
          <button
            className={"round " + (lights ? "on" : "")}
            title={lights ? "Turn lights off" : "Turn lights on"}
            onClick={toggle}
          >
            <Icon name="light" />
          </button>
          <button className="primary" onClick={() => setOpen(true)}>
            <Icon name="calendar" />
            Book a stay
          </button>
        </nav>
      </header>
      <footer>
        <section className="hints">
          <Icon name="mouse" />
          Drag to look <b />
          {["W", "A", "S", "D"].map((k) => (
            <kbd key={k}>{k}</kbd>
          ))}
          <span>Move</span>
        </section>
        <button className="press" onClick={surprise}>
          <i />
          Press me
        </button>
      </footer>
      {open && <Booking close={() => setOpen(false)} />}
    </main>
  );
}
type Stay = {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: string;
  refundAmount: number;
  holdExpiresAt: string | null;
};
const money = (n: number) => "$" + (n / 100).toLocaleString("en-US");
const when = (days: number) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
function Booking({ close }: { close: () => void }) {
  const [list, setList] = useState<Stay[]>([]),
    [tab, setTab] = useState(false),
    [edit, setEdit] = useState<Stay>(),
    [name, setName] = useState(""),
    [start, setStart] = useState(when(0)),
    [end, setEnd] = useState(when(2)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [price, setPrice] = useState(0),
    [taken, setTaken] = useState<string[] | null>(null),
    [rev, refresh] = useState(0),
    [cancel, setCancel] = useState("");
  const days = (Date.parse(end) - Date.parse(start)) / 86400000,
    valid = days >= 1 && days <= 30 && start >= when(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    api("room")
      .then((d) => setPrice(d.pricePerNight))
      .catch((e) => setError(e.message));
    const timer = setInterval(() => refresh((v) => v + 1), 4000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    if (tab)
      api("bookings")
        .then((d) => {
          if (alive) setList(d.bookings.reverse());
        })
        .catch((e) => setError(e.message));
    else if (valid)
      api("availability?from=" + start + "&to=" + end)
        .then((d) => {
          if (alive)
            setTaken(
              d.nights
                .filter(
                  (n: { date: string; available: boolean }) =>
                    !n.available &&
                    !(edit && edit.checkIn <= n.date && edit.checkOut > n.date),
                )
                .map((n: { date: string }) => n.date),
            );
        })
        .catch((e) => setError(e.message));
    return () => {
      alive = false;
    };
  }, [tab, start, end, edit, rev, valid]);
  function change(t: boolean) {
    setTab(t);
    setError("");
    setEdit(undefined);
    setTaken(null);
    setCancel("");
  }
  async function act(path: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    try {
      const stay = await api("bookings" + path, method, body);
      setList((l) => [stay, ...l.filter((b) => b.id !== stay.id)]);
      change(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      refresh((v) => v + 1);
    }
  }
  return (
    <div
      className="cover"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <aside role="dialog" aria-label="Reservations">
        <div className="row">
          <small>MIDNIGHT LIMITED　 /　35</small>
          <button title="Close" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <h2>The Evergreen</h2>
        <div className="tabs">
          {["Book a stay", "Reservations"].map((s, i) => (
            <button
              key={s}
              className={tab === !!i ? "selected" : ""}
              onClick={() => {
                change(!!i);
                refresh((v) => v + 1);
              }}
            >
              {s}
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {tab ? (
          <div>
            {!list.length && <p>No reservations yet.</p>}
            {list.map((b) => (
              <article key={b.id}>
                <div className="row">
                  <strong>{b.guestName}</strong>
                  <small>{b.status}</small>
                </div>
                <p>
                  {b.checkIn} → {b.checkOut} · {money(b.totalPrice)}
                </p>
                {b.holdExpiresAt && (
                  <p>Held until {new Date(b.holdExpiresAt).toLocaleString()}</p>
                )}
                {b.status === "cancelled" && (
                  <p>Refund · {money(b.refundAmount)}</p>
                )}
                <div className="actions">
                  {b.status === "held" && (
                    <button
                      disabled={busy}
                      onClick={() => act("/" + b.id + "/confirm", "POST")}
                    >
                      Confirm stay
                    </button>
                  )}
                  {b.status === "confirmed" && (
                    <button
                      onClick={() => {
                        change(false);
                        setEdit(b);
                        setStart(b.checkIn);
                        setEnd(b.checkOut);
                      }}
                    >
                      Change dates
                    </button>
                  )}
                  {["held", "confirmed", "waiting"].includes(b.status) && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        cancel === b.id
                          ? act("/" + b.id, "DELETE")
                          : setCancel(b.id)
                      }
                    >
                      {cancel === b.id ? "Confirm cancellation" : "Cancel"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (edit)
                act("/" + edit.id, "PATCH", { checkIn: start, checkOut: end });
              else
                act("", "POST", {
                  guestName: name,
                  checkIn: start,
                  checkOut: end,
                  hold: (e.nativeEvent as SubmitEvent).submitter?.id === "hold",
                  waitlist: !!taken?.length,
                });
            }}
          >
            {edit ? (
              <p>Change dates for {edit.guestName}</p>
            ) : (
              <label>
                Guest name
                <input
                  required
                  maxLength={100}
                  placeholder="Full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <div className="row">
              <label>
                Check-in
                <input
                  required
                  type="date"
                  min={when(0)}
                  value={start}
                  onChange={(e) => {
                    const s = e.target.value;
                    setStart(s);
                    setTaken(null);
                    if (s && s >= end)
                      setEnd(
                        new Date(Date.parse(s) + 86400000)
                          .toISOString()
                          .slice(0, 10),
                      );
                  }}
                />
              </label>
              <label>
                Check-out
                <input
                  required
                  type="date"
                  min={start}
                  value={end}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    setTaken(null);
                  }}
                />
              </label>
            </div>
            <p>
              {!valid
                ? "Choose 1 to 30 nights from today."
                : !taken
                  ? "Checking availability…"
                  : taken.length
                    ? "Unavailable nights · " + taken.join(", ")
                    : "✓ Available for your stay"}
            </p>
            {valid && (
              <div className="row total">
                {money(price)} × {days} night{days > 1 ? "s" : ""}
                <strong>{money(price * days)}</strong>
              </div>
            )}
            <button
              disabled={busy || !valid || !taken || !!(edit && taken.length)}
              className="book"
            >
              {edit
                ? "Save dates"
                : taken?.length
                  ? "Join waiting list"
                  : "Book now"}
            </button>
            {!edit && !taken?.length && (
              <button
                className="book secondary"
                id="hold"
                disabled={busy || !valid || !taken}
              >
                Hold these dates
              </button>
            )}
            <p>
              {taken?.length
                ? "Waiting list stays confirm automatically when available. "
                : ""}
              Cancel 7+ days before arrival for a full refund, 2–6 days for
              half, or later for no refund. Dates use UTC.
            </p>
          </form>
        )}
      </aside>
    </div>
  );
}
