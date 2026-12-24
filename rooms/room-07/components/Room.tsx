"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { longDate, monthEnd, monthOf, shift } from "../lib/client/calendar.ts";
import { Desk } from "../lib/client/desk.ts";
import { PAGE_FONTS, paintPages } from "../lib/client/pages.ts";
import type { Engine, Phase, Status, View } from "../lib/room/engine.ts";
import type { SpotId } from "../lib/room/spots.ts";
import { Logbook, type Noise } from "./Logbook.tsx";
import { Title } from "./Title.tsx";

const LETTER = [
  "If you are reading this you have the watch.",
  "The rock went down on the 7th of November 1911, all in one piece, like a man sitting down. The lamp did not so much as flicker.",
  "I have kept it lit since. It is not for me to say who may be out there.",
  "In thick water I sounded the horn, from habit. Something answered, in the same key.",
  "She came right up to the glass. I think she has been alone a long while, and took the horn for one of her own. I had not the heart to correct her.",
  "The bed is good. Mind the cat.",
  "E. Marrow, keeper",
];

const HINTS: Record<View, string> = {
  log: "",
  letter: "The scroll wheel brings the page closer.",
  telescope: "Drag to look around. The scroll wheel, or + and −, changes the zoom.",
  bed: "Drag to look around. Try it with the great lamp out.",
  armchair: "Drag to look around.",
  helmet: "",
};

const AT_FIRST: Status = { lamp: true, music: false, view: null, horn: false };

const TROUBLE = {
  graphics: "This browser cannot draw the room: it needs WebGL 2, with graphics acceleration switched on. The logbook works all the same.",
  lost: "The picture has gone out. That happens when the computer needs its graphics chip for something else, or when too many rooms are open at the same time.",
  loading: "The room could not be fetched. Please check the connection. The logbook may work all the same.",
};

/** The room, and everything that lies on top of it. */
export default function Room({ holdSeconds }: { holdSeconds: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [desk] = useState(() => new Desk());
  const state = useSyncExternalStore(desk.subscribe, desk.read, desk.read);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<"loading" | Phase>("loading");
  const [trouble, setTrouble] = useState<"none" | keyof typeof TROUBLE>("none");
  // Every attempt gets a canvas of its own, because one that has lost its picture may stay empty.
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState(AT_FIRST);
  const [said, setSaid] = useState<{ text: string; id: number; over?: boolean } | null>(null);
  const [book, setBook] = useState(false);
  const [help, setHelp] = useState(false);
  const [muted, setMuted] = useState(false);
  const [moved, setMoved] = useState(false);
  const [idle, setIdle] = useState(false);
  const [tabbing, setTabbing] = useState(false);

  // ---------------------------------------------------------------- the room itself

  const been = useRef(false);
  // `muted` only matters at the beginning, afterwards the engine is told about every change.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let gone = false;
    let count = 0;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const say = (text: string) => setSaid({ text, id: ++count });
    const watch = new ResizeObserver(() => engine.current?.resize());
    void (async () => {
      let started: Engine | null = null;
      let fetched = false;
      try {
        const { Engine } = await import("../lib/room/engine.ts");
        fetched = true;
        if (gone) return;
        started = new Engine(el, {
          onProgress: setProgress,
          onReady: () => { document.documentElement.dataset.ready = "yes"; },
          onPhase: (p) => {
            been.current ||= p === "inside";
            setPhase(p);
          },
          onHover: (label, x, y) => {
            const t = tag.current;
            if (!t) return;
            t.dataset.on = label ? "yes" : "no";
            if (!label) return;
            if (t.textContent !== label) t.textContent = label;
            const w = t.offsetWidth;
            t.style.transform = `translate(${Math.min(x + 16, window.innerWidth - w - 8)}px, ${Math.max(8, y - 38)}px)`;
          },
          onSay: say,
          onStatus: setStatus,
          onMove: () => setMoved(true),
          onLost: () => {
            started?.dispose();
            engine.current = null;
            if (tag.current) tag.current.dataset.on = "no";
            setTrouble("lost");
          },
        });
        engine.current = started;
        watch.observe(el);
        // "?inside" skips the way in, "?test" hands the engine to test scripts.
        const asked = new URLSearchParams(location.search);
        if (asked.has("test")) Object.assign(window, { room: started, desk });
        // Who has already been in the room does not have to find the way again.
        await started.start({ calm, inside: asked.has("inside") || been.current, muted });
      } catch (e) {
        if (gone) return;
        console.error(e);
        started?.dispose();
        engine.current = null;
        setTrouble(fetched && !started ? "graphics" : "loading");
      }
    })();
    return () => {
      gone = true;
      watch.disconnect();
      engine.current?.dispose();
      engine.current = null;
    };
  }, [desk, attempt]);

  const again = () => {
    delete document.documentElement.dataset.ready;
    setTrouble("none");
    setPhase("loading");
    setProgress(0);
    setStatus(AT_FIRST);
    setAttempt(attempt + 1);
  };

  const act = useCallback((id: SpotId) => {
    const e = engine.current;
    if (!e || trouble !== "none") {
      if (id === "log") setBook(true);
      return;
    }
    e.act(id);
  }, [trouble]);

  // The guest bends over the desk, and the book on it comes up to meet them.
  useEffect(() => {
    if (status.view !== "log") {
      setBook(false);
      return;
    }
    const t = setTimeout(() => setBook(true), 1050);
    return () => clearTimeout(t);
  }, [status.view]);
  const closeBook = useCallback(() => {
    setBook(false);
    engine.current?.leave();
  }, []);
  // Nothing behind an open dialog can take the focus, so the room gets it back only once the book is gone.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !book) canvas.current?.focus({ preventScroll: true });
    wasOpen.current = book;
  }, [book]);

  // ---------------------------------------------------------------- the desk

  useEffect(() => {
    const ask = () => { if (!document.hidden) void desk.refresh(); };
    ask();
    const t = setInterval(ask, book ? 5000 : 20000);
    window.addEventListener("focus", ask);
    document.addEventListener("visibilitychange", ask);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", ask);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [desk, book]);

  // A hold ends by the clock of the hotel. Ask for the truth right after that moment.
  const held = state.stays.filter((s) => s.status === "held" && s.holdExpiresAt).sort((a, b) => Date.parse(a.holdExpiresAt ?? "") - Date.parse(b.holdExpiresAt ?? ""))[0];
  const until = held?.holdExpiresAt ? Date.parse(held.holdExpiresAt) : null;
  useEffect(() => {
    engine.current?.setHold(until === null ? null : { from: until - holdSeconds * 1000, until, now: () => desk.now() });
    if (until === null) return;
    const wait = until - desk.now();
    if (wait > 2 ** 31 - 1) return;
    const t = setTimeout(() => void desk.refresh(), Math.max(0, wait) + 150);
    return () => clearTimeout(t);
  }, [desk, until, holdSeconds, phase]);

  // Two things happen without the guest: a place on the waiting list becomes a stay, and a hold runs out.
  const known = useRef(new Map<string, string>());
  useEffect(() => {
    const was = known.current;
    for (const s of state.stays) {
      const before = was.get(s.id);
      if (before === "waiting" && s.status === "confirmed") {
        engine.current?.sound?.bell();
        setSaid({ text: `The bell on the desk rings. The nights are free now, and your stay from ${longDate(s.checkIn, false)} is booked.`, id: Date.now() });
      } else if (before === "held" && s.status === "expired") {
        setSaid({ text: "The candle on the desk has burnt down. The nights are free for others again.", id: Date.now() });
      }
    }
    known.current = new Map(state.stays.map((s) => [s.id, s.status]));
  }, [state.stays]);

  // The book on the desk shows the same calendar. It is only written again when something in it has changed.
  const today = desk.today();
  const twoMonths = Object.entries(state.nights).filter(([d]) => d < monthEnd(shift(monthOf(today), 1)));
  const ink = phase === "loading" ? "" : JSON.stringify([today, twoMonths.filter(([, free]) => !free), twoMonths.length > 0, state.stays]);
  const sheet = useRef<HTMLCanvasElement | null>(null);
  // `ink` stands for everything that is painted, so nothing else has to be watched.
  useEffect(() => {
    if (!ink) return;
    let old = false;
    void Promise.allSettled(PAGE_FONTS.map((f) => document.fonts.load(f))).then(() => {
      const e = engine.current;
      if (old || !e) return;
      sheet.current ??= document.createElement("canvas");
      paintPages(sheet.current, state, today, e.paper);
      e.setPages(sheet.current);
    });
    return () => { old = true; };
  }, [ink]);

  // ---------------------------------------------------------------- small things

  // The words stay where they are until they have faded.
  useEffect(() => {
    if (!said || said.over) return;
    const t = setTimeout(() => setSaid({ ...said, over: true }), 2400 + said.text.length * 58);
    return () => clearTimeout(t);
  }, [said]);
  const saying = said !== null && !said.over;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (help) setHelp(false);
      else engine.current?.leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help]);

  // The signs step back when nobody needs them, but not before the guest has moved for the first time, or has a visitor.
  useEffect(() => {
    let t = 0;
    const wake = (e?: Event) => {
      if (e instanceof KeyboardEvent) setTabbing(e.key === "Tab");
      setIdle(false);
      clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 6000);
    };
    wake();
    const signals = ["pointermove", "pointerdown", "keydown"];
    for (const s of signals) window.addEventListener(s, wake);
    return () => {
      clearTimeout(t);
      for (const s of signals) window.removeEventListener(s, wake);
    };
  }, []);

  const noise = useCallback((n: Noise) => engine.current?.sound?.[n](), []);
  const { view } = status;
  const inside = phase === "inside" && trouble === "none";

  return (
    <main className="room" data-phase={phase} data-idle={(idle && (moved || status.horn) && !help && trouble === "none") || undefined} data-tabbing={tabbing || undefined}>
      <canvas key={attempt} ref={canvas} tabIndex={0} aria-label="The lantern room of a sunken lighthouse. Drag to look around, walk with W A S D or the arrow keys. All important things can also be reached with the buttons below." />
      {trouble === "none" && <Title progress={progress} phase={phase} onEnter={() => engine.current?.begin()} />}
      {trouble !== "none" && (
        <div className="trouble">
          <h1>The Drowned Light</h1>
          <p>{TROUBLE[trouble]}</p>
          <div className="signs">
            {trouble !== "graphics" && <button type="button" className="plate first" onClick={again}>{trouble === "lost" ? "Light the lamp again" : "Try again"}</button>}
            <button type="button" className="plate" onClick={() => setBook(true)}>Open the logbook</button>
          </div>
        </div>
      )}
      <div className="tag" ref={tag} data-on="no" aria-hidden="true" />

      <div className="foot">
        <p className="say" aria-live="polite" data-on={saying ? "yes" : "no"}>{said?.text}</p>
        {inside && !moved && !saying && !view && !help && !status.horn && <p className="say" data-on="yes">Drag to look around. Walk with W A S D, or click where you want to go. Almost everything here can be touched.</p>}

        {inside && view && view !== "log" && (
          <div className="signs back">
            {HINTS[view] && <span className="hint">{HINTS[view]}</span>}
            <button type="button" className="plate" onClick={() => engine.current?.leave()}>Step back</button>
          </div>
        )}

        {inside && !view && (
          <nav className="signs" aria-label="In this room">
            <button type="button" className="plate first" onClick={() => act("log")}>Logbook <small>book a stay</small></button>
            <button type="button" className="plate" aria-pressed={status.lamp} onClick={() => act("lever")}>Great lamp</button>
            <button type="button" className="plate alarm" onClick={() => act("button")}>Fog horn</button>
            <button type="button" className="plate" onClick={() => act("telescope")}>Telescope</button>
            <button type="button" className="plate" aria-pressed={status.music} onClick={() => act("gramophone")}>Gramophone</button>
            <button type="button" className="plate" onClick={() => act("bed")}>Bed</button>
            <button type="button" className="plate" aria-pressed={!muted} onClick={() => { const m = !muted; setMuted(m); if (engine.current) engine.current.mute = m; }}>Sound</button>
            <button type="button" className="plate" aria-expanded={help} onClick={() => setHelp(!help)}>Help</button>
          </nav>
        )}
        {inside && help && !view && (
          <aside className="help" aria-label="Help">
            <dl>
              <div><dt>Look</dt><dd>Drag with the mouse</dd></div>
              <div><dt>Walk</dt><dd>W A S D, the arrow keys, or click the floor or a window</dd></div>
              <div><dt>Touch</dt><dd>Click it. Twenty-one things in this room answer.</dd></div>
              <div><dt>Step back</dt><dd>Escape, or start walking</dd></div>
              <div><dt>Book</dt><dd>The logbook lies on the desk, to the right as you come in</dd></div>
            </dl>
          </aside>
        )}
      </div>
      {view === "letter" && <div className="unseen">{LETTER.map((l) => <p key={l}>{l}</p>)}</div>}

      {book && <Logbook desk={desk} state={state} holdSeconds={holdSeconds} onClose={closeBook} onNoise={noise} />}
      <noscript><p className="trouble">This room is drawn by your browser and needs JavaScript.</p></noscript>
    </main>
  );
}
