"use client";

/*
 * The reservation ledger: a walnut-bound book that slides in beside the room.
 * It talks to the booking API (SPEC.md) and keeps the guest's place when shut.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { isLive } from "./api";
import { money } from "./dates";
import { Countdown, OpenContext } from "./parts";
import ReservePage from "./ReservePage";
import StaysPage from "./StaysPage";
import { useLedger, type Sound, type Tab } from "./useLedger";
import styles from "./Ledger.module.css";

const TABS: { key: Tab; title: string }[] = [
  { key: "reserve", title: "Reserve" },
  { key: "stays", title: "Your stays" },
];

export default function Ledger({
  open,
  onClose,
  onSound,
}: {
  open: boolean;
  onClose: () => void;
  onSound?: (s: Sound) => void;
}): React.ReactElement | null {
  const s = useLedger(open, onSound);
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);

  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const byKeyboard = !!before && before !== document.body && before.matches(":focus-visible");
    document.exitPointerLock?.();
    panel.current?.focus({ preventScroll: true });

    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      /* Hand the keys back to the room. */
      const inside = document.activeElement;
      if (inside instanceof HTMLElement && panel.current?.contains(inside)) inside.blur();
      if (byKeyboard && before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  /*
   * A button that is disabled or removed while it has focus drops the keyboard
   * onto the page, where the room would read it. Keep it in the book instead.
   */
  const hasKeys = useRef(false);
  useLayoutEffect(() => {
    if (!open || !hasKeys.current) return;
    const at = document.activeElement;
    if (at === document.body || (at?.matches(":disabled") && panel.current?.contains(at))) {
      panel.current?.focus({ preventScroll: true });
    }
  });
  useEffect(() => {
    if (!open) return;
    const elsewhere = (event: Event) => {
      if (!panel.current?.contains(event.target as Node)) hasKeys.current = false;
    };
    document.addEventListener("pointerdown", elsewhere, true);
    return () => document.removeEventListener("pointerdown", elsewhere, true);
  }, [open]);

  /* Nothing at all until the guest first asks for the book. */
  if (!opened) return null;

  const holds = s.entries
    .map((e) => s.books[e.id])
    .filter((b) => b?.status === "held" && b.holdExpiresAt)
    .map((b) => b!.holdExpiresAt as string)
    .sort();
  const openStays = s.entries.filter((e) => {
    const b = s.books[e.id];
    return b && isLive(b, s.today);
  }).length;

  /* "Room 14 — The Neighbour’s Window" is set as a number over a title. */
  const [, number = "Room 14", title = s.room?.name] = s.room?.name.match(/^(Room\s+\w+)\s*[—–:|]\s*(.+)$/i) ?? [];

  /* The second click of a double-click must never act on whatever has appeared
     under it. Buttons that are meant to be clicked repeatedly say so. */
  const onceOnly = (event: MouseEvent) => {
    if (event.detail > 1 && (event.target as Element).closest("button:not([data-repeat])")) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: Tab = s.tab === "reserve" ? "stays" : "reserve";
    s.showTab(next);
    document.getElementById(`ledger-tab-${next}`)?.focus();
  };

  return (
    <OpenContext.Provider value={open}>
      <aside
        ref={panel}
        className={styles.root}
        data-ui="true"
        data-open={open}
        inert={!open}
        tabIndex={-1}
        role="dialog"
        aria-labelledby="ledger-title"
        onFocus={() => (hasKeys.current = true)}
        onClickCapture={onceOnly}
        onKeyDown={(event) => {
          /* The room must never act on what is typed into the book. Key releases
             still reach it, so a key held while opening cannot stick. */
          event.stopPropagation();
          /* Nor may a held-down Enter press its way through the book. */
          if (event.key === "Enter" && event.repeat && (event.target as Element).closest("button:not([data-repeat])")) {
            event.preventDefault();
          }
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onClose();
        }}
        /* Scrolling the pages must not zoom the room behind them. */
        onWheel={(event) => event.stopPropagation()}
      >
        <header className={styles.cover}>
          <Porthole />
          <div className={styles.titles}>
            <p className={styles.eyebrow}>{title ? `${number} · ` : ""}Reservation ledger</p>
            <h2 id="ledger-title">{title ?? number}</h2>
            <p className={styles.price}>
              {s.room ? (
                <>
                  <strong>{money(s.room.pricePerNight)}</strong> a night
                </>
              ) : s.roomError ? (
                "The desk is not answering"
              ) : (
                "Opening the book…"
              )}
            </p>
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close the ledger (Escape)">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Pages of the ledger" onKeyDown={onTabKey}>
          {TABS.map(({ key, title }) => (
            <button
              key={key}
              id={`ledger-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={s.tab === key}
              aria-controls={`ledger-page-${key}`}
              tabIndex={s.tab === key ? 0 : -1}
              onClick={() => s.showTab(key)}
            >
              {title}
              {key === "stays" && openStays > 0 && <span className={styles.count}>{openStays}</span>}
              {key === "stays" && holds.length > 0 && (
                <span className={styles.tabClock}>
                  <Countdown until={holds[0]} />
                </span>
              )}
            </button>
          ))}
        </div>

        <div className={styles.paper}>
          {(s.trouble || s.news.length > 0) && (
            <div className={styles.bulletins}>
              {s.trouble && (
                <div className={styles.bulletin} data-tone="bad" role="alert">
                  <p>
                    {s.trouble} <span>We keep trying.</span>
                  </p>
                  <button type="button" className={styles.textButton} onClick={() => void s.refresh()}>
                    Try now
                  </button>
                </div>
              )}
              {s.news.map((n) => (
                <div key={n.key} className={styles.bulletin} data-tone={n.tone} role="status">
                  <p>{n.text}</p>
                  <button type="button" className={styles.textButton} onClick={() => s.dismissNews(n.key)}>
                    Dismiss
                  </button>
                </div>
              ))}
            </div>
          )}
          {TABS.map(({ key }) => (
            <div
              key={key}
              id={`ledger-page-${key}`}
              className={styles.page}
              role="tabpanel"
              aria-labelledby={`ledger-tab-${key}`}
              aria-busy={s.busy !== null}
              data-scroll
              hidden={s.tab !== key}
            >
              {key === "reserve" ? <ReservePage s={s} /> : <StaysPage s={s} active={s.tab === key} />}
            </div>
          ))}
        </div>
      </aside>
    </OpenContext.Provider>
  );
}

/** A small brass porthole. Something on the other side is looking back. */
function Porthole() {
  return (
    <svg className={styles.porthole} width="62" height="62" viewBox="0 0 62 62" aria-hidden="true">
      <defs>
        <linearGradient id="ledger-brass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6df9c" />
          <stop offset="0.45" stopColor="#b88a3e" />
          <stop offset="0.7" stopColor="#7a5522" />
          <stop offset="1" stopColor="#d9b266" />
        </linearGradient>
        <radialGradient id="ledger-sea" cx="0.45" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#124052" />
          <stop offset="0.55" stopColor="#071c2b" />
          <stop offset="1" stopColor="#02080f" />
        </radialGradient>
      </defs>
      <circle cx="31" cy="31" r="30" fill="url(#ledger-brass)" />
      <circle cx="31" cy="31" r="23.5" fill="#3a2510" />
      <circle cx="31" cy="31" r="21.5" fill="url(#ledger-sea)" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        return (
          <circle
            key={i}
            cx={(31 + Math.cos(a) * 26.7).toFixed(2)}
            cy={(31 + Math.sin(a) * 26.7).toFixed(2)}
            r="1.7"
            fill="#f3dc99"
            stroke="#6b4a1d"
            strokeWidth="0.7"
          />
        );
      })}
      <g className={styles.eye}>
        <path d="M17 35c4.5-6.5 10-8.5 14-8.5S40.5 28.500 45 35c-4.500 5-9 6.500-14 6.500S21.5 40 17 35Z" fill="#c98a1e" />
        <ellipse cx="31" cy="34.2" rx="6.6" ry="6.9" fill="#f0b93a" />
        <ellipse cx="31" cy="34.2" rx="1.8" ry="6.2" fill="#0a0602" />
        <circle cx="28.400" cy="31.400" r="1.200" fill="#fff6d8" />
      </g>
      <circle cx="22" cy="21" r="1.1" fill="#7ff5e0" />
      <circle cx="39" cy="17" r="0.7" fill="#7ff5e0" />
      <circle cx="44" cy="25" r="0.9" fill="#8fd8ff" />
      <path d="M15 24a18 18 0 0 1 13-13" fill="none" stroke="#dff6ff" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
