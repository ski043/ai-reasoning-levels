"use client";
import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatDate, parseDate } from "@/lib/booking/dates";
import { api, ApiError, count, day, keep, kept, longDate, monday, money, monthYear, nightsOf, plainDate, refundNow, shortDate, type Stay, today } from "@/lib/stays";
import type { Night } from "@/scene/prints";
import type { Noise } from "@/scene/sound";
import type { Panel } from "@/scene/touch";
import { Arrow, Crest, Cross } from "./icons";

const PAGE = 35;
const MOST = 30;
/** Two years and a bit: further ahead than that not even the sea knows. */
const PAGES = 22;

type Props = {
  panel: Panel | null;
  room: string;
  price: number;
  holdSeconds: number;
  onPanel: (p: Panel | null) => void;
  /** Tells the board on the wall what to show. */
  onNights: (nights: Night[], chosen: Set<string>) => void;
  onSound: (n: Noise) => void;
  onBooked: () => void;
};
type Pick = { from: number; to: number };

const howLong = (seconds: number) => (seconds >= 60 && seconds % 60 === 0 ? count(seconds / 60, "minute") : seconds > 90 ? `about ${count(Math.round(seconds / 60), "minute")}` : count(seconds, "second"));
/** A sandboxed iframe may not send forms, so these never do: the buttons and the Enter key do the work. */
const stayHere = (e: FormEvent) => e.preventDefault();
const onEnter = (go: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
  e.preventDefault();
  go();
};
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");

export function Desk({ panel, room, price, holdSeconds, onPanel, onNights, onSound, onBooked }: Props) {
  const now = today();
  const [start, setStart] = useState(() => monday(today()));
  const [free, setFree] = useState<Map<number, boolean>>(new Map());
  const [pick, setPick] = useState<Pick | null>(null);
  const [moving, setMoving] = useState<Stay | null>(null);
  const [ids, setIds] = useState<string[]>(() => kept().stays);
  const [stays, setStays] = useState<Record<string, Stay>>({});
  const [fresh, setFresh] = useState<string | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const sheet = useRef<HTMLElement>(null);
  const open = panel !== null;

  // ---- what is free
  const from = Math.min(start, pick?.from ?? start);
  const to = Math.max(start + PAGE, (pick?.to ?? start) + 1);
  const refresh = useCallback(async () => {
    try {
      const list = await api.nights(from, to);
      setFree(new Map(list.map((n) => [day(n.date), n.available])));
      setOffline(null);
    } catch (e) {
      setOffline(message(e));
    }
  }, [from, to]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => document.hidden || void refresh(), open ? 4000 : 15000);
    return () => clearInterval(t);
  }, [refresh, open]);

  // ---- the guest's own stays
  const update = useCallback((s: Stay) => setStays((all) => ({ ...all, [s.id]: s })), []);
  const reload = useCallback(
    async (list: string[]) => {
      await Promise.all(
        list.map((id) =>
          api.get(id).then(update, (e) => {
            // the hotel may have been reset since
            if (e instanceof ApiError && e.status === 404) forget(id);
          }),
        ),
      );
    },
    [update],
  );
  const forget = (id: string) =>
    setIds((all) => {
      const next = all.filter((x) => x !== id);
      keep({ stays: next });
      return next;
    });
  const remember = (s: Stay) => {
    update(s);
    setIds((all) => {
      const next = [s.id, ...all.filter((x) => x !== s.id)];
      keep({ stays: next });
      return next;
    });
  };
  useEffect(() => {
    if (!ids.length) return;
    void reload(ids);
    const t = setInterval(() => document.hidden || void reload(ids), panel === "stays" || fresh ? 4000 : 30000);
    return () => clearInterval(t);
  }, [ids, panel, fresh, reload]);

  // ---- the board on the wall shows the same page
  useEffect(() => {
    const nights: Night[] = Array.from({ length: PAGE }, (_, i) => {
      const d = start + i;
      return { date: formatDate(d), state: d < now ? "past" : (free.get(d) ?? false) ? "free" : "taken" };
    });
    const chosen = new Set<string>();
    if (pick) for (let d = pick.from; d <= pick.to; d++) chosen.add(formatDate(d));
    onNights(nights, chosen);
  }, [start, free, pick, now, onNights]);

  // ---- opening and closing
  const back = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement;
    sheet.current?.focus({ preventScroll: true });
    return () => {
      if (back.current instanceof HTMLElement) back.current.focus({ preventScroll: true });
    };
  }, [open]);

  // a new page starts at its top
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (page.current) page.current.scrollTop = 0;
  }, [panel, fresh, moving]);

  const choose = (p: Pick | null) => {
    setPick(p);
    if (p && (p.from < start || p.from >= start + PAGE)) setStart(Math.max(monday(p.from), monday(now)));
  };
  const show = (s: Stay) => {
    remember(s);
    setFresh(s.id);
    setPick(null);
    void refresh();
  };
  const change = (s: Stay) => {
    setMoving(s);
    setFresh(null);
    choose({ from: day(s.checkIn), to: day(s.checkOut) - 1 });
    onPanel("nights");
  };

  if (!open) return null;
  const mine = ids.map((id) => stays[id]).filter(Boolean);
  const card = fresh ? stays[fresh] : null;

  return (
    <aside className="desk" ref={sheet} tabIndex={-1} aria-label="Front desk" onKeyDown={(e) => e.key === "Escape" && onPanel(null)}>
      <header>
        <Crest />
        <div>
          <h2>{room}</h2>
          <p>
            Room 2512 <i>·</i> {money(price)} a night
          </p>
        </div>
        <button type="button" className="shut" onClick={() => onPanel(null)} aria-label="Close the front desk">
          <Cross />
        </button>
      </header>
      <div className="tabs" role="tablist" aria-label="Front desk">
        {(["nights", "stays"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={panel === t}
            aria-controls="desk-page"
            onClick={() => {
              onSound("paper");
              if (t === "nights" && fresh) setFresh(null);
              onPanel(t);
            }}
          >
            {t === "nights" ? (moving ? "Change dates" : "Book a stay") : `Your stays${mine.length ? ` (${mine.length})` : ""}`}
          </button>
        ))}
      </div>
      <div className="page" ref={page} id="desk-page" role="tabpanel" aria-labelledby={`tab-${panel}`}>
        {offline && (
          <p className="notice" role="alert">
            {offline}
          </p>
        )}
        {panel === "nights" ? (
          card ? (
            <>
              <Ticket stay={card} fresh holdSeconds={holdSeconds} onStay={show} onMove={change} onSound={onSound} onBooked={onBooked} onChanged={refresh} />
              {card.status === "confirmed" && <p className="aside">Otto will be at the lift to take your bags. All of them, and all at once.</p>}
              <button type="button" className="quiet" onClick={() => setFresh(null)}>
                Book another stay
              </button>
            </>
          ) : (
            <Nights
              key={moving?.id ?? "new"}
              {...{ now, start, setStart, free, pick, moving, price, holdSeconds, onSound }}
              choose={choose}
              onDone={(s) => {
                setMoving(null);
                show(s);
                if (s.status === "confirmed") onBooked();
              }}
              onRefused={refresh}
              onStop={() => {
                setMoving(null);
                setPick(null);
                onPanel("stays");
              }}
            />
          )
        ) : (
          <Register stays={mine} holdSeconds={holdSeconds} onFound={remember} onStay={remember} onMove={change} onForget={forget} onSound={onSound} onBooked={onBooked} onChanged={refresh} onNew={() => onPanel("nights")} />
        )}
      </div>
    </aside>
  );
}

// ------------------------------------------------------------ choosing nights

function Nights(p: {
  now: number;
  start: number;
  setStart: (d: number) => void;
  free: Map<number, boolean>;
  pick: Pick | null;
  choose: (p: Pick | null) => void;
  moving: Stay | null;
  price: number;
  holdSeconds: number;
  onDone: (s: Stay) => void;
  onRefused: () => void;
  onStop: () => void;
  onSound: (n: Noise) => void;
}) {
  const { now, start, free, pick, moving } = p;
  const [name, setName] = useState(() => kept().name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [half, setHalf] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const first = monday(now);

  const own = (d: number) => !!moving && d >= day(moving.checkIn) && d < day(moving.checkOut);
  const isFree = (d: number) => own(d) || (free.get(d) ?? false);
  const nights = pick ? pick.to - pick.from + 1 : 0;
  const taken = pick ? Array.from({ length: nights }, (_, i) => pick.from + i).filter((d) => free.has(d) && !isFree(d)).length : 0;
  const same = !!moving && !!pick && pick.from === day(moving.checkIn) && pick.to + 1 === day(moving.checkOut);

  const tap = (d: number) => {
    setError(null);
    p.onSound("tap");
    if (pick && half && d > pick.from) {
      if (d - pick.from >= MOST) return setError(`A stay can be at most ${MOST} nights.`);
      setHalf(false);
      return p.choose({ from: pick.from, to: d });
    }
    // one night only: first and last are the same. Once more, and it is let go.
    if (pick && half && d === pick.from) return setHalf(false);
    if (pick && pick.from === d && pick.to === d) return p.choose(null);
    setHalf(true);
    p.choose({ from: d, to: d });
  };
  const keys = (e: KeyboardEvent, d: number) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const to = d + step;
    if (to < now) return;
    if (to < start || to >= start + PAGE) p.setStart(start + Math.sign(step) * PAGE);
    requestAnimationFrame(() => requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${to}"]`)?.focus()));
  };

  const send = async (how: "book" | "hold" | "wait" | "move") => {
    if (!pick || busy) return;
    if (how !== "move" && !name.trim()) {
      setError("Please tell us the name of the guest.");
      return field.current?.focus();
    }
    setBusy(true);
    setError(null);
    try {
      const [a, b] = [formatDate(pick.from), formatDate(pick.to + 1)];
      const stay = how === "move" ? await api.move(moving!.id, a, b) : await api.book(name, a, b, how);
      if (how !== "move") keep({ name: name.trim() });
      p.onSound("stamp");
      p.onDone(stay);
    } catch (e) {
      setError(message(e));
      setBusy(false);
      p.onRefused();
    }
  };

  const go = () => void send(moving ? "move" : taken ? "wait" : "book");
  const end = pick && half && hover !== null && hover > pick.from && hover - pick.from < MOST ? hover : pick?.to;
  const total = nights * p.price;
  return (
    <form className="nights" onSubmit={stayHere}>
      {moving && (
        <p className="notice calm">
          Moving the stay of {moving.guestName}. It is now {plainDate(day(moving.checkIn))} to {plainDate(day(moving.checkOut))}, and stays there until you say so.
        </p>
      )}
      <div className="board">
        <div className="pager">
          <button type="button" onClick={() => p.setStart(Math.max(start - PAGE, first))} disabled={start <= first} aria-label="Earlier nights">
            <Arrow left />
          </button>
          <h3 aria-live="polite">
            {plainDate(Math.max(start, now))} <i>to</i> {plainDate(start + PAGE - 1)} <span>{monthYear(start + PAGE - 1).split(" ")[1]}</span>
          </h3>
          <button type="button" onClick={() => p.setStart(start + PAGE)} disabled={start >= first + PAGES * PAGE} aria-label="Later nights">
            <Arrow />
          </button>
        </div>
        <div className="days" aria-hidden="true">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="windows" ref={grid} role="group" aria-label="Nights" onPointerLeave={() => setHover(null)}>
          {Array.from({ length: PAGE }, (_, i) => {
            const d = start + i;
            const past = d < now;
            const known = free.has(d);
            const lit = isFree(d);
            const chosen = !!pick && d >= pick.from && d <= pick.to;
            const wish = !!pick && !chosen && d > pick.from && d <= (end ?? -1);
            const date = new Date(d * 86_400_000);
            const one = date.getUTCDate() === 1;
            return (
              <button
                key={d}
                type="button"
                data-day={d}
                disabled={past}
                className={[past ? "past" : !known && !own(d) ? "unknown" : lit ? "free" : "taken", chosen && "chosen", wish && "wish", own(d) && "own", pick?.from === d && "first", (end ?? -1) === d && "last"].filter(Boolean).join(" ")}
                aria-pressed={chosen}
                aria-label={`${longDate(d)}, ${past ? "past" : own(d) ? "your own night" : lit ? "free" : "taken"}`}
                tabIndex={d === (pick && pick.from >= start && pick.from < start + PAGE ? pick.from : Math.max(start, now)) ? 0 : -1}
                onClick={() => tap(d)}
                onPointerEnter={() => setHover(d)}
                onKeyDown={(e) => keys(e, d)}
              >
                {one && <small>{plainDate(d).split(" ")[1]}</small>}
                {date.getUTCDate()}
              </button>
            );
          })}
        </div>
        <p className="legend">
          <span className="lit" /> free <span className="out" /> taken <em>Touch your first night, then your last.</em>
        </p>
      </div>

      {!moving && taken > 0 && (
        <p className="hint list">
          {nights === 1 ? "That night is taken." : taken === nights ? "Those nights are all taken." : `${taken} of these ${nights} nights ${taken === 1 ? "is" : "are"} taken.`} Join the waiting list, and the stay is yours the moment it comes free. First come, first served.
        </p>
      )}
      <div className="row">
        <DateField
          label="Arrive"
          value={pick && pick.from}
          min={now}
          max={first + (PAGES + 1) * PAGE}
          onClear={() => p.choose(null)}
          onDate={(d) => {
            setHalf(false);
            setError(null);
            p.choose({ from: d, to: Math.min(Math.max(pick?.to ?? d, d), d + MOST - 1) });
          }}
        />
        <DateField
          label="Leave"
          value={pick && pick.to + 1}
          min={(pick?.from ?? now) + 1}
          max={(pick ? pick.from : first + (PAGES + 1) * PAGE) + MOST}
          onDate={(d) => {
            const a = pick && pick.from < d ? pick.from : d - 1;
            setHalf(false);
            setError(d > a + MOST ? `A stay can be at most ${MOST} nights.` : null);
            p.choose({ from: a, to: Math.min(d, a + MOST) - 1 });
          }}
        />
      </div>
      {!moving && (
        <label className="wide">
          Name of the guest
          <input ref={field} type="text" autoComplete="name" maxLength={100} value={name} placeholder="Ada Lovelace" onChange={(e) => setName(e.target.value)} onKeyDown={onEnter(go)} />
        </label>
      )}

      <div className="foot">
        <p className="sum" aria-live="polite">
          {pick ? (
            <>
              <span>
                {count(nights, "night")}, {shortDate(pick.from)} to {shortDate(pick.to + 1)}
              </span>
              <strong>{money(total)}</strong>
            </>
          ) : (
            <span className="faint">No nights chosen yet.</span>
          )}
        </p>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {moving ? (
          <div className="acts">
            {taken > 0 && <p className="hint">{taken === nights ? (nights === 1 ? "That night is taken." : "Those nights are taken.") : `${count(taken, "of these nights is", "of these nights are")} taken.`} Please choose others.</p>}
            <button type="button" className="main" disabled={!pick || busy || taken > 0 || same} onClick={go}>
              Move my stay here
            </button>
            <button type="button" onClick={p.onStop}>
              Keep the old dates
            </button>
          </div>
        ) : taken ? (
          <div className="acts">
            <button type="button" className="main" disabled={busy} onClick={go}>
              Join the waiting list
            </button>
          </div>
        ) : (
          <div className="acts">
            <button type="button" className="main" disabled={!pick || busy} onClick={go}>
              Book {pick ? (nights === 1 ? "this night" : `these ${nights} nights`) : "a stay"}
            </button>
            <button type="button" disabled={!pick || busy} onClick={() => void send("hold")}>
              Hold for {howLong(p.holdSeconds)}
            </button>
          </div>
        )}
      </div>
      <p className="small">Cancel 7 days or more before arrival and you get everything back, 2 to 6 days before, half. After that we have already heated the cocoa.</p>
    </form>
  );
}

/**
 * A date can be picked or typed. A picked one counts at once. A typed one goes through many
 * dates that nobody meant, so it counts after a pause, on Enter, or when the guest moves on.
 */
function DateField({ label, value, min, max, onDate, onClear }: { label: string; value: number | null; min: number; max: number; onDate: (d: number) => void; onClear?: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const typed = useRef(false);
  const settle = (leaving: boolean) => {
    const d = draft ? parseDate(draft) : null;
    if (d !== null && d >= today()) onDate(d);
    else if (!leaving) return;
    else if (draft === "") onClear?.();
    typed.current = false;
    setDraft(null);
  };
  useEffect(() => {
    if (!draft) return;
    const t = setTimeout(() => settle(false), typed.current ? 900 : 0);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line
  return (
    <label>
      {label}
      <input
        type="date"
        min={formatDate(min)}
        max={formatDate(max)}
        value={draft ?? (value === null ? "" : formatDate(value))}
        onKeyDown={(e) => {
          typed.current = true;
          if (e.key !== "Enter") return;
          e.preventDefault(); // otherwise the form would be sent with the old dates
          settle(true);
        }}
        onPointerDown={() => (typed.current = false)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => settle(true)}
      />
    </label>
  );
}

// ------------------------------------------------------------------ one stay

const STAMP = { held: "On hold", confirmed: "Confirmed", waiting: "Waiting list", cancelled: "Cancelled", expired: "Ran out" } as const;

function Ticket({ stay, fresh = false, holdSeconds, onStay, onMove, onSound, onBooked, onChanged, onForget }: { stay: Stay; fresh?: boolean; holdSeconds: number; onStay: (s: Stay) => void; onMove: (s: Stay) => void; onSound: (n: Noise) => void; onBooked: () => void; onChanged: () => void; onForget?: (id: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLSpanElement>(null);
  const left = useCountdown(stay.holdExpiresAt);
  const refund = refundNow(stay);
  const running = stay.status === "held" && left > 0;

  const run = async (work: () => Promise<Stay>, noise: Noise, then?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      const s = await work();
      onSound(noise);
      onStay(s);
      setAsking(false);
      onChanged();
      then?.();
    } catch (e) {
      setError(message(e));
      api.get(stay.id).then(onStay, () => {});
      onChanged();
    }
    setBusy(false);
  };
  // the moment a hold runs out, ask the desk what has become of it
  useEffect(() => {
    if (stay.status !== "held" || left > 0) return;
    const t = setTimeout(() => {
      api.get(stay.id).then(onStay, () => {});
      onChanged();
    }, 400);
    return () => clearTimeout(t);
  });

  const nights = nightsOf(stay);
  return (
    <article className={`ticket ${stay.status}${fresh ? " fresh" : ""}`} aria-label={`Stay of ${stay.guestName}, ${STAMP[stay.status]}`}>
      <span className="hole" aria-hidden="true" />
      <p className="stamp">{STAMP[stay.status]}</p>
      <h3>{stay.guestName}</h3>
      <p className="when">
        {shortDate(day(stay.checkIn))} <i>to</i> {shortDate(day(stay.checkOut))} <span>{monthYear(day(stay.checkOut)).split(" ")[1]}</span>
      </p>
      <p className="cost">
        {count(nights, "night")}, {money(stay.totalPrice)}
        {stay.status === "cancelled" && (stay.refundAmount ? `, ${money(stay.refundAmount)} refunded` : ", nothing to refund")}
      </p>
      {running && (
        <p className="timer" role="timer">
          <span className="air" style={{ transform: `scaleX(${Math.min(1, left / Math.max(holdSeconds, 1))})` }} />
          We hold our breath for you for another <b>{clock(left)}</b>
        </p>
      )}
      {stay.status === "waiting" && <p className="hint">{day(stay.checkIn) < today() ? "These nights have passed, so this place on the list has run out." : "You are on the list. If these nights come free, they are yours without another click."}</p>}
      {stay.status === "expired" && <p className="hint">The hold ran out and the nights went back on the board. You can book them again if they are still lit.</p>}
      <p className="code">
        <span ref={code}>{stay.id}</span>
        <button
          type="button"
          onClick={() =>
            void copy(code.current!).then((done) => {
              setCopied(done);
              setTimeout(() => setCopied(false), 1600);
            })
          }
        >
          {copied ? "Copied" : "Copy code"}
        </button>
      </p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {asking ? (
        <div className="acts ask" role="group" aria-label="Cancel this stay?">
          <p className="hint">
            {stay.status === "confirmed"
              ? refund === stay.totalPrice
                ? `Cancel this stay? You get all ${money(refund)} back.`
                : refund
                  ? `Cancel this stay? This close to arrival you get half back: ${money(refund)}.`
                  : "Cancel this stay? This close to arrival there is no refund."
              : stay.status === "held"
                ? "Let go of these nights?"
                : "Leave the waiting list? You would lose your place."}
          </p>
          <button type="button" className="main" disabled={busy} onClick={() => void run(() => api.cancel(stay.id), "stamp")}>
            {stay.status === "confirmed" ? "Yes, cancel it" : stay.status === "held" ? "Yes, let go" : "Yes, leave the list"}
          </button>
          <button type="button" disabled={busy} onClick={() => setAsking(false)}>
            No, keep it
          </button>
        </div>
      ) : (
        <div className="acts">
          {running && (
            <button type="button" className="main" disabled={busy} onClick={() => void run(() => api.confirm(stay.id), "stamp", onBooked)}>
              Confirm this stay
            </button>
          )}
          {stay.status === "confirmed" && (
            <button type="button" disabled={busy} onClick={() => onMove(stay)}>
              Change dates
            </button>
          )}
          {(running || stay.status === "confirmed" || stay.status === "waiting") && (
            <button type="button" disabled={busy} onClick={() => setAsking(true)}>
              {stay.status === "confirmed" ? "Cancel stay" : stay.status === "held" ? "Let go" : "Leave the list"}
            </button>
          )}
          {(stay.status === "cancelled" || stay.status === "expired") && onForget && (
            <button type="button" onClick={() => onForget(stay.id)}>
              Remove from this list
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** Inside a frame the clipboard may be locked. Then the old way often still works, and at the very least the code is marked. */
async function copy(el: HTMLElement) {
  try {
    await navigator.clipboard.writeText(el.textContent!);
    return true;
  } catch {
    getSelection()?.selectAllChildren(el);
    return document.execCommand("copy");
  }
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function useCountdown(until: string | null) {
  const [left, setLeft] = useState(() => (until ? (Date.parse(until) - Date.now()) / 1000 : 0));
  useEffect(() => {
    if (!until) return;
    const tick = () => setLeft(Math.max(0, (Date.parse(until) - Date.now()) / 1000));
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [until]);
  return left;
}

// ---------------------------------------------------------------- the register

function Register({ stays, onFound, onNew, ...rest }: { stays: Stay[]; holdSeconds: number; onFound: (s: Stay) => void; onStay: (s: Stay) => void; onMove: (s: Stay) => void; onForget: (id: string) => void; onSound: (n: Noise) => void; onBooked: () => void; onChanged: () => void; onNew: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const order = { held: 0, confirmed: 1, waiting: 2, expired: 3, cancelled: 3 };
  const sorted = useMemo(() => stays.toSorted((a, b) => order[a.status] - order[b.status] || a.checkIn.localeCompare(b.checkIn)), [stays]); // eslint-disable-line
  const find = async () => {
    const id = code.trim();
    if (!id) return setError("Please type the code from your ticket.");
    try {
      onFound(await api.get(id).catch((x) => (x instanceof ApiError && x.status === 404 ? api.get(id.toUpperCase()) : Promise.reject(x))));
      rest.onSound("paper");
      setCode("");
      setError(null);
    } catch (x) {
      setError(message(x));
    }
  };
  return (
    <div className="register">
      {sorted.length ? (
        sorted.map((s) => <Ticket key={s.id} stay={s} {...rest} />)
      ) : (
        <div className="empty">
          <p>Nobody has signed in from this browser yet.</p>
          <button type="button" className="main" onClick={onNew}>
            Look at the nights
          </button>
        </div>
      )}
      <form className="find" onSubmit={stayHere}>
        <label className="wide">
          Find a stay by its code
          <span>
            <input type="text" value={code} placeholder="DM-XXXX-XXXX" autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} onKeyDown={onEnter(() => void find())} />
            <button type="button" onClick={() => void find()}>
              Find
            </button>
          </span>
        </label>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
