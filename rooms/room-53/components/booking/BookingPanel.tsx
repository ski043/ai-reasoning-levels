"use client";

// The hotel's guest ledger for Room 53: a leather drawer on the right of the
// screen with the calendar, the register and the guest's own stays.

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type SyntheticEvent,
} from "react";
import { MAX_STAY_NIGHTS } from "../../lib/booking/room.ts";
import { api, serverNow, type Status } from "./api.ts";
import { Calendar, monthOf, type Month, type Range } from "./Calendar.tsx";
import {
  addDays,
  dayMonth,
  dayOfInstant,
  formatDay,
  money,
  monthStart,
  nightsBetween,
  normaliseReference,
  plural,
  shortDate,
  toDay,
} from "./format.ts";
import { Corner, Holly, Icon, SnowGlobe, Snowflake } from "./ornaments.tsx";
import { Button, Note } from "./parts.tsx";
import { Receipt, type ReceiptKind } from "./Receipt.tsx";
import { StayCard } from "./StayCard.tsx";
import { useLedger } from "./useLedger.ts";
import s from "./booking.module.css";

type Sound = "page" | "stamp" | "sparkle" | "deny";

type Props = {
  open: boolean;
  onClose(): void;
  onSound?(kind: Sound): void;
  onBookingsChanged?(): void;
};

type Tab = "reserve" | "stays";
type Notice = { scope: string; tone: "error" | "info" | "good"; text: string };

const NO_RANGE: Range = { checkIn: null, checkOut: null };
const ORDER: Record<Status, number> = { held: 0, confirmed: 1, waiting: 2, cancelled: 3, expired: 4 };

const todayNow = () => formatDay(dayOfInstant(serverNow()));

/** What a click on a day does to the current choice. */
function choose(range: Range, date: string): { range: Range; hint?: string } {
  const fresh = { range: { checkIn: date, checkOut: null } };
  if (!range.checkIn || range.checkOut) return fresh;
  const nights = nightsBetween(range.checkIn, date);
  if (nights === 0) return { range: NO_RANGE };
  if (nights < 0) return fresh;
  if (nights > MAX_STAY_NIGHTS) {
    return {
      ...fresh,
      hint: `A stay can be at most ${MAX_STAY_NIGHTS} nights, so we’ve started again from ${shortDate(date)}.`,
    };
  }
  return { range: { checkIn: range.checkIn, checkOut: date } };
}

export default function BookingPanel(props: Props): React.ReactNode {
  // Nothing is drawn until the ledger is first opened. After that it stays
  // mounted, hidden and inert, so that it keeps its place.
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  return opened || props.open ? <Ledger {...props} /> : null;
}

function Ledger({ open, onClose, onSound, onBookingsChanged }: Props) {
  const id = useId();
  const callbacks = useRef({ onClose, onSound, onBookingsChanged });
  useEffect(() => {
    callbacks.current = { onClose, onSound, onBookingsChanged };
  });
  const sound = useCallback((kind: Sound) => callbacks.current.onSound?.(kind), []);
  const bookingsChanged = useCallback(() => callbacks.current.onBookingsChanged?.(), []);

  const [tab, setTab] = useState<Tab>("reserve");
  const [view, setView] = useState<Month>(() => monthOf(todayNow()));
  const [picked, setPicked] = useState<Range>(NO_RANGE);
  const [change, setChange] = useState<{ id: string; range: Range } | null>(null);
  const [name, setName] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; kind: ReceiptKind; signature: string } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [reference, setReference] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [found, setFound] = useState<string | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  const range = change ? change.range : picked;

  // The stretch of nights to read: the month on show, the one after it, and
  // whatever has been chosen.
  const first = monthStart(view.year, view.month);
  const from = formatDay(Math.min(first, range.checkIn ? toDay(range.checkIn) : first));
  const to = formatDay(
    Math.max(first + 62, range.checkIn ? toDay(range.checkOut ?? addDays(range.checkIn, 31)) : first),
  );

  const ledger = useLedger({ open, from, to, onChanged: bookingsChanged });
  const { nights, stays, bookings, busy, now, act } = ledger;
  const today = formatDay(dayOfInstant(now));
  const price = ledger.room?.pricePerNight ?? null;
  const [roomName, suiteName] = (ledger.room?.name ?? "Room 53: The Snow Globe Suite").split(/:\s*/);

  const changing = change ? (bookings.get(change.id) ?? null) : null;
  const own = changing ? { checkIn: changing.checkIn, checkOut: changing.checkOut } : null;

  const complete = range.checkIn !== null && range.checkOut !== null;
  const count = range.checkIn && range.checkOut ? nightsBetween(range.checkIn, range.checkOut) : 0;
  let takenCount = 0;
  let unreadCount = 0;
  for (let i = 0; i < count; i++) {
    const date = addDays(range.checkIn!, i);
    if (own && date >= own.checkIn && date < own.checkOut) continue;
    const free = nights.get(date);
    if (free === false) takenCount++;
    else if (free === undefined) unreadCount++;
  }

  const scrollTop = () => scroller.current?.scrollTo({ top: 0 });
  const noticeFor = (scope: string) => (notice?.scope === scope ? notice : null);
  const fail = (scope: string, text: string) => {
    setNotice({ scope, tone: "error", text });
    sound("deny");
  };

  // --- opening and closing ---------------------------------------------------

  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) sound("page");
    wasOpen.current = open;
  }, [open, sound]);

  const returnFocus = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    const panel = root.current;
    if (!panel?.contains(document.activeElement)) returnFocus.current = document.activeElement;
    // A walker may hold the pointer; the guest needs it back to write.
    document.exitPointerLock?.();
    panel?.focus({ preventScroll: true });

    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") callbacks.current.onClose();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      const active = document.activeElement;
      if (active === document.body || panel?.contains(active)) {
        const back = returnFocus.current;
        if (back instanceof HTMLElement && back !== document.body && back.isConnected) {
          back.focus({ preventScroll: true });
        } else if (active instanceof HTMLElement) {
          active.blur();
        }
      }
    };
  }, [open]);

  // --- keeping the choice honest ---------------------------------------------

  useEffect(() => {
    if (picked.checkIn && picked.checkIn < today) setPicked(NO_RANGE);
  }, [picked.checkIn, today]);

  useEffect(() => {
    if (change && changing?.status !== "confirmed") {
      setChange(null);
      setNotice({
        scope: "calendar",
        tone: "info",
        text: "That booking is no longer confirmed, so its dates cannot be changed.",
      });
    }
  }, [change, changing]);

  // Bring the bill, the buttons and any reply to them into view.
  const reply = notice?.scope === "sign" ? notice.text : null;
  useEffect(() => {
    if (range.checkOut) summary.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [range.checkOut, reply, takenCount]);

  // A button that was pressed may have vanished or been disabled, which drops
  // focus on the page. Take it back, so keys do not reach the room behind.
  useEffect(() => {
    if (open && document.activeElement === document.body) root.current?.focus({ preventScroll: true });
  }, [open, busy, asking, tab, receipt, change]);

  useEffect(() => {
    if (!found) return;
    const t = setTimeout(() => setFound(null), 3500);
    return () => clearTimeout(t);
  }, [found]);

  // --- actions ---------------------------------------------------------------

  const pick = (date: string) => {
    const next = choose(range, date);
    if (change) setChange({ ...change, range: next.range });
    else setPicked(next.range);
    setNotice(next.hint ? { scope: "calendar", tone: "info", text: next.hint } : null);
  };

  const turn = (month: Month) => {
    setView(month);
    sound("page");
  };

  const go = (next: Tab) => {
    // A receipt is read once; the stay itself is listed under "Your stays".
    if (next === "stays") setReceipt(null);
    setTab(next);
    setNotice(null);
    setAsking(null);
    scrollTop();
  };

  const reserve = async (how: "book" | "hold" | "waitlist") => {
    const { checkIn, checkOut } = picked;
    if (!checkIn || !checkOut || busy) return;
    const guestName = name.trim();
    if (!guestName) {
      fail("sign", "Please sign the register with your name first.");
      nameInput.current?.focus();
      return;
    }
    setNotice(null);
    const outcome = await act(
      how,
      () =>
        api.create({
          guestName,
          checkIn,
          checkOut,
          hold: how === "hold",
          waitlist: how === "waitlist",
        }),
      { mine: true },
    );
    if (!outcome) return;
    if ("error" in outcome) return fail("sign", outcome.error);
    const { booking } = outcome;
    const kind: ReceiptKind =
      booking.status === "confirmed" ? "booked" : booking.status === "waiting" ? "waiting" : "held";
    setReceipt({ id: booking.id, kind, signature: booking.guestName });
    setPicked(NO_RANGE);
    sound(kind === "booked" ? "stamp" : "sparkle");
    bookingsChanged();
    scrollTop();
  };

  const move = async () => {
    if (!change?.range.checkIn || !change.range.checkOut) return;
    const { checkIn, checkOut } = change.range;
    setNotice(null);
    const outcome = await act("move", () => api.move(change.id, checkIn, checkOut));
    if (!outcome) return;
    if ("error" in outcome) return fail("sign", outcome.error);
    setReceipt({ id: outcome.booking.id, kind: "moved", signature: "" });
    setChange(null);
    sound("stamp");
    bookingsChanged();
    scrollTop();
  };

  const confirm = async (bookingId: string) => {
    setNotice(null);
    const outcome = await act(`confirm:${bookingId}`, () => api.confirm(bookingId));
    if (!outcome) return;
    if ("error" in outcome) return fail(bookingId, outcome.error);
    setReceipt((r) => (r?.id === bookingId ? { ...r, kind: "booked" } : r));
    sound("stamp");
    bookingsChanged();
  };

  const cancel = async (bookingId: string) => {
    setNotice(null);
    const outcome = await act(`cancel:${bookingId}`, () => api.cancel(bookingId));
    if (!outcome) return;
    if ("error" in outcome) return fail(bookingId, outcome.error);
    setAsking(null);
    setReceipt((r) => (r?.id === bookingId ? null : r));
    setChange((c) => (c?.id === bookingId ? null : c));
    sound("sparkle");
    bookingsChanged();
  };

  const find = async () => {
    const wanted = normaliseReference(reference);
    if (!wanted || wanted === "." || wanted === "..") {
      return fail("find", "Type the reference from your confirmation, such as XMAS-ABCD-2345.");
    }
    setNotice(null);
    const outcome = await act("find", () => api.get(wanted), { mine: false });
    if (!outcome) return;
    if ("error" in outcome) return fail("find", outcome.error);
    setReference("");
    setFound(outcome.booking.id);
    setNotice({ scope: "find", tone: "good", text: "Found it. It is now among your stays." });
  };

  const startChange = (bookingId: string) => {
    const booking = bookings.get(bookingId);
    if (!booking) return;
    setChange({ id: bookingId, range: NO_RANGE });
    setReceipt(null);
    setView(monthOf(booking.checkIn > today ? booking.checkIn : today));
    go("reserve");
    sound("page");
  };

  const rebook = (checkIn: string, checkOut: string) => {
    setChange(null);
    setReceipt(null);
    setPicked({ checkIn, checkOut });
    setView(monthOf(checkIn));
    go("reserve");
    sound("page");
  };

  // --- keys and pointers stay in the ledger ----------------------------------

  const keyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onClose();
    }
  };
  const contain = (e: SyntheticEvent) => e.stopPropagation();

  const tabKeys = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next: Tab = tab === "reserve" ? "stays" : "reserve";
    go(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };

  // --- pages -----------------------------------------------------------------

  const active = stays.filter((x) => ORDER[x.booking.status] < 3).length;
  const sorted = [...stays].sort(
    (a, b) =>
      ORDER[a.booking.status] - ORDER[b.booking.status] ||
      a.booking.checkIn.localeCompare(b.booking.checkIn),
  );

  const receiptBooking = receipt && !change ? bookings.get(receipt.id) : undefined;

  const hint = !range.checkIn
    ? "First, choose the day you arrive."
    : !range.checkOut
      ? nights.get(range.checkIn) === false && !(own && range.checkIn >= own.checkIn && range.checkIn < own.checkOut)
        ? change
          ? "That night is taken by another guest. Please choose a different arrival."
          : "That night is taken. Choose your departure anyway to join the waiting list."
        : "Now choose the morning you leave."
      : "";

  const same = own !== null && range.checkIn === own.checkIn && range.checkOut === own.checkOut;
  const difference = changing && price !== null && complete ? count * price - changing.totalPrice : 0;

  const refundTerms = (checkIn: string) => {
    const days = toDay(checkIn) - toDay(today);
    if (days >= 7) {
      return `Free to cancel until ${dayMonth(addDays(checkIn, -7))}; half back until ${dayMonth(addDays(checkIn, -2))}.`;
    }
    if (days >= 2) return `Half back if cancelled by ${dayMonth(addDays(checkIn, -2))}; no refund after that.`;
    return "So close to arrival, a confirmed stay cannot be refunded.";
  };

  const bill = (
    <div className={s.bill}>
      <div className={s.billEnds}>
        <div>
          <span className={s.smallCaps}>Arrive</span>
          <b data-testid="arrive">{range.checkIn ? shortDate(range.checkIn) : "–"}</b>
        </div>
        <span className={s.arrow} aria-hidden="true">
          →
        </span>
        <div>
          <span className={s.smallCaps}>Leave</span>
          <b data-testid="leave">{range.checkOut ? shortDate(range.checkOut) : "–"}</b>
        </div>
        {range.checkIn && (
          <Button tone="link" onClick={() => (change ? setChange({ ...change, range: NO_RANGE }) : setPicked(NO_RANGE))}>
            Clear
          </Button>
        )}
      </div>
      <div className={s.billLine} data-testid="total">
        <span>
          {complete && price !== null ? `${plural(count, "night")} × ${money(price)}` : "Total"}
        </span>
        <i aria-hidden="true" />
        <strong data-empty={!(complete && price !== null) || undefined}>
          {complete && price !== null ? money(count * price) : "–"}
        </strong>
      </div>
      {complete && changing && price !== null && (
        <p className={s.fine}>
          {difference === 0
            ? "The same total as before."
            : difference > 0
              ? `${money(difference)} more than your present ${money(changing.totalPrice)}.`
              : `${money(-difference)} less than your present ${money(changing.totalPrice)}.`}
        </p>
      )}
      {complete && !change && takenCount === 0 && <p className={s.fine}>{refundTerms(range.checkIn!)}</p>}
    </div>
  );

  const reservePage =
    receipt && receiptBooking && receiptBooking.status !== "cancelled" ? (
      <Receipt
        key={receipt.id + receipt.kind}
        booking={receiptBooking}
        kind={receipt.kind}
        signature={receipt.signature}
        terms={refundTerms(bookings.get(receipt.id)!.checkIn)}
        now={now}
        busy={busy}
        error={noticeFor(receipt.id)?.text ?? null}
        onConfirm={() => void confirm(receipt.id)}
        onStays={() => go("stays")}
        onDone={() => {
          setReceipt(null);
          scrollTop();
        }}
      />
    ) : (
      <>
        {changing && (
          <div className={s.changeBanner} role="status" data-testid="change-banner">
            <Icon name="quill" size={22} />
            <div>
              <strong>Changing your dates</strong>
              <span>
                Now {shortDate(changing.checkIn)} to {shortDate(changing.checkOut)} · {money(changing.totalPrice)}
              </span>
              <code>{changing.id}</code>
            </div>
          </div>
        )}
        <div className={s.headingRow}>
          <h3 className={s.heading}>{change ? "Choose new nights" : "Choose your nights"}</h3>
          <p className={s.rate}>
            <strong data-testid="price">{price === null ? "…" : money(price)}</strong> a night
          </p>
        </div>
        <p className={s.hint} aria-live="polite">
          {hint || `${plural(count, "night")} chosen. ${change ? "Check the new total below." : "Sign below to finish."}`}
        </p>
        <Calendar
          view={view}
          today={today}
          nights={nights}
          selection={range}
          own={own}
          onPick={pick}
          onView={turn}
        />
        {noticeFor("calendar") && <Note tone={noticeFor("calendar")!.tone}>{noticeFor("calendar")!.text}</Note>}

        <div ref={summary} className={s.summary}>
          {bill}
          {change ? (
            <div className={s.stack}>
              {complete && takenCount > 0 && (
                <Note tone="info">
                  {takenCount === 1 ? "One of those nights belongs" : `${takenCount} of those nights belong`} to
                  another guest. Please choose different ones.
                </Note>
              )}
              {same && <Note tone="info">Those are the dates you have now.</Note>}
              {noticeFor("sign") && <Note>{noticeFor("sign")!.text}</Note>}
              <Button
                tone="wax"
                disabled={busy !== null || !complete || takenCount > 0 || unreadCount > 0 || same}
                busy={busy === "move"}
                onClick={() => void move()}
              >
                Move my stay
              </Button>
              <Button
                tone="plain"
                disabled={busy !== null}
                onClick={() => {
                  setChange(null);
                  setNotice(null);
                  go("stays");
                }}
              >
                Keep my present dates
              </Button>
            </div>
          ) : (
            // Not a <form>: a sandboxed iframe without allow-forms would silently drop it.
            <div className={s.stack}>
              <div className={s.sign}>
                <label htmlFor={`${id}-name`}>Sign the register</label>
                <input
                  id={`${id}-name`}
                  ref={nameInput}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (notice?.scope === "sign") setNotice(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    if (complete && busy === null && unreadCount === 0) {
                      void reserve(takenCount > 0 ? "waitlist" : "book");
                    }
                  }}
                  placeholder="Your full name"
                  autoComplete="name"
                  maxLength={100}
                />
              </div>
              {complete && takenCount > 0 && (
                <Note tone="info">
                  {takenCount === count
                    ? count === 1
                      ? "That night is already taken."
                      : "Those nights are already taken."
                    : `${takenCount} of those ${count} nights ${takenCount === 1 ? "is" : "are"} already taken.`}{" "}
                  Join the waiting list and we’ll confirm you if they come free.
                </Note>
              )}
              {noticeFor("sign") && <Note>{noticeFor("sign")!.text}</Note>}
              {complete && takenCount > 0 ? (
                <Button
                  tone="moon"
                  onClick={() => void reserve("waitlist")}
                  disabled={busy !== null || unreadCount > 0}
                  busy={busy === "waitlist"}
                  icon={<Icon name="moon" />}
                >
                  Join the waiting list
                </Button>
              ) : (
                <div className={s.choices}>
                  <Button
                    tone="wax"
                    onClick={() => void reserve("book")}
                    disabled={busy !== null || !complete || unreadCount > 0}
                    busy={busy === "book"}
                  >
                    Book now
                  </Button>
                  <Button
                    tone="pine"
                    disabled={busy !== null || !complete || unreadCount > 0}
                    busy={busy === "hold"}
                    icon={<Icon name="hourglass" />}
                    onClick={() => void reserve("hold")}
                  >
                    Hold for a few minutes
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </>
    );

  const staysPage = (
    <>
      <div className={s.find}>
        <label htmlFor={`${id}-ref`}>Find a booking by its reference</label>
        <div>
          <input
            id={`${id}-ref`}
            value={reference}
            onChange={(e) => {
              setReference(e.target.value);
              if (notice?.scope === "find") setNotice(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (busy === null && reference.trim()) void find();
            }}
            placeholder="XMAS-ABCD-2345"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={60}
          />
          <Button
            tone="pine"
            onClick={() => void find()}
            disabled={busy !== null || !reference.trim()}
            busy={busy === "find"}
            icon={<Icon name="search" />}
          >
            Look up
          </Button>
        </div>
      </div>
      {noticeFor("find") && <Note tone={noticeFor("find")!.tone}>{noticeFor("find")!.text}</Note>}

      {sorted.length > 0 ? (
        <ul className={s.stays}>
          {sorted.map((stay) => (
            <StayCard
              key={stay.id}
              stay={stay}
              today={today}
              now={now}
              busy={busy}
              error={noticeFor(stay.id)?.text ?? null}
              asking={asking === stay.id}
              highlighted={found === stay.id}
              onConfirm={(x) => void confirm(x)}
              onChangeDates={startChange}
              onAskCancel={(x) => {
                setNotice(null);
                setAsking(x);
              }}
              onCancel={(x) => void cancel(x)}
              onRebook={rebook}
              onForget={ledger.forget}
            />
          ))}
        </ul>
      ) : (
        <div className={s.empty}>
          <SnowGlobe />
          {ledger.loaded ? (
            <>
              <p>No stays yet. Your bookings will be written here.</p>
              <Button tone="wax" onClick={() => go("reserve")}>
                Choose your nights
              </Button>
            </>
          ) : (
            <p>Reading the ledger…</p>
          )}
        </div>
      )}
    </>
  );

  return (
    <div
      ref={root}
      className={`${s.drawer} ${open ? s.opening : s.closing}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${id}-title`}
      aria-hidden={!open || undefined}
      inert={!open}
      tabIndex={-1}
      onKeyDown={keyDown}
      onKeyUp={contain}
      onPointerDown={contain}
      onMouseDown={contain}
      onClick={contain}
      onWheel={contain}
      onTouchStart={contain}
      onTouchMove={contain}
    >
      <div className={s.cover}>
        <Corner className={s.cornerTop} />
        <Corner className={s.cornerBottom} />

        <header className={s.masthead}>
          <Holly />
          <Holly flip />
          <button type="button" className={s.close} onClick={onClose} aria-label="Close the ledger" title="Close (Esc)">
            <Icon name="close" size={16} />
          </button>
          <p className={s.eyebrow}>The Guest Ledger</p>
          <h2 id={`${id}-title`} className={s.title}>
            {roomName}
          </h2>
          {suiteName && (
            <p className={s.suite}>
              <Snowflake size={10} />
              <span>{suiteName}</span>
              <Snowflake size={10} />
            </p>
          )}
        </header>

        <div className={s.tabs} role="tablist" aria-label="Pages of the ledger">
          {(["reserve", "stays"] as const).map((key) => (
            <button
              key={key}
              id={`${id}-${key}`}
              type="button"
              role="tab"
              className={s.tab}
              aria-selected={tab === key}
              aria-controls={`${id}-page`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => go(key)}
              onKeyDown={tabKeys}
            >
              {key === "reserve" ? (change ? "Change dates" : "Reserve") : "Your stays"}
              {key === "stays" && active > 0 && (
                <span className={s.badge} aria-label={`${active} active`}>
                  {active}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className={s.page}>
          <div
            className={s.scroll}
            ref={scroller}
            id={`${id}-page`}
            role="tabpanel"
            aria-labelledby={`${id}-${tab}`}
          >
            {ledger.trouble && ledger.trouble !== notice?.text && (
              <Note>
                {ledger.trouble}{" "}
                <Button tone="link" onClick={() => void ledger.refresh()}>
                  Try again
                </Button>
              </Note>
            )}
            {tab === "reserve" ? reservePage : staysPage}
          </div>
        </div>
      </div>
    </div>
  );
}
