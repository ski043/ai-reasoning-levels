import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  addMonths,
  countNights,
  covers,
  daysBetween,
  daysOfMonth,
  MAX_NIGHTS,
  monthOf,
  takesUpNights,
  weekdayOf,
} from "@/lib/client/bookings";
import { CARD_ID, goTo, useMediaQuery } from "./hooks";
import { NightWindow, WindowDrawing, WindowPaint, type NightLook } from "./NightWindow";
import { stayBetween, type FrontDesk } from "./useFrontDesk";
import { fullDate, monthTitle, money, nightCount, otherDayAtHotel, SHORT_WEEKDAYS, stayDates, weekdayAndDay } from "./wording";
import paper from "./Paper.module.css";
import styles from "./HotelFront.module.css";

const LOOK_IN_WORDS: Record<NightLook, string> = {
  past: "past",
  unknown: "not known yet",
  free: "free",
  taken: "taken",
  yours: "taken by your own stay",
};

/** The calendar. It is the front of the hotel, and every night is a window. */
export default function HotelFront({ desk, id }: { desk: FrontDesk; id: string }) {
  const { store, today, moving, stay, start } = desk;
  const showsTwoMonths = useMediaQuery("(min-width: 900px)");
  const months = showsTwoMonths ? [desk.month, addMonths(desk.month, 1)] : [desk.month];
  const otherDay = otherDayAtHotel(today);
  const weekRows = Math.max(...months.map((month) => weeksOf(month).length));

  const [pointed, setPointed] = useState<string | null>(null);
  const [pointsWithKeys, setPointsWithKeys] = useState(false);
  const [focusNight, setFocusNight] = useState<string | null>(null);
  const front = useRef<HTMLDivElement>(null);
  const focusWanted = useRef(false);

  const ownStays = useMemo(() => desk.mine.filter(takesUpNights), [desk.mine]);

  function lookOf(night: string): NightLook {
    if (night < today) return "past";
    if (moving && covers(moving, night)) return "free";
    const available = store.isAvailable(night);
    if (available === undefined) return "unknown";
    if (available) return "free";
    return ownStays.some((booking) => covers(booking, night)) ? "yours" : "taken";
  }

  const canPreview = pointed !== null && pointed >= today && lookOf(pointed) !== "unknown";
  // Moving the keyboard focus over a window must not look as if that night were chosen already.
  const preview = canPreview && (start || !pointsWithKeys) ? stayBetween(start ?? pointed, pointed) : null;
  const outlined = start && preview ? preview : stay;

  // The one window that the Tab key reaches.
  const isVisible = (night: string) => months.includes(monthOf(night)) && night >= today;
  const firstVisible = `${desk.month}-01` > today ? `${desk.month}-01` : today;
  const tabStop = [focusNight, stay?.checkIn].find((night) => night && isVisible(night)) ?? firstVisible;

  function moveFocus(night: string) {
    const target = night < today ? today : night;
    setFocusNight(target);
    focusWanted.current = true;
    const offset = months.includes(monthOf(target)) ? 0 : target < `${desk.month}-01` ? -1 : 1;
    if (offset) desk.turnPage(offset);
  }

  useEffect(() => {
    if (!focusWanted.current) return;
    focusWanted.current = false;
    front.current?.querySelector<HTMLElement>(`[data-date="${tabStop}"]`)?.focus();
  });

  function handleKey(event: React.KeyboardEvent) {
    const night = nightOf(event);
    if (!night || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = {
      ArrowLeft: () => addDays(night, -1),
      ArrowRight: () => addDays(night, 1),
      ArrowUp: () => addDays(night, -7),
      ArrowDown: () => addDays(night, 7),
      Home: () => addDays(night, -weekdayOf(night)),
      End: () => addDays(night, 6 - weekdayOf(night)),
      PageUp: () => sameDayIn(addMonths(monthOf(night), -1), night),
      PageDown: () => sameDayIn(addMonths(monthOf(night), 1), night),
    }[event.key];
    if (!target) return;
    event.preventDefault();
    moveFocus(target());
  }

  function handleClick(event: React.MouseEvent) {
    const night = nightOf(event);
    if (!night || night < today || lookOf(night) === "unknown") return;
    setFocusNight(night);
    desk.chooseNight(night);
  }

  function windowFor(night: string) {
    const look = lookOf(night);
    const chosen = stay !== null && covers(stay, night) && look !== "past";
    return (
      <NightWindow
        key={night}
        date={night}
        look={look}
        label={`${fullDate(night)}, ${LOOK_IN_WORDS[look]}`}
        chosen={chosen}
        previewed={preview !== null && covers(preview, night)}
        isToday={night === today}
        isOldNight={moving !== undefined && covers(moving, night) && look !== "past"}
        tag={outlined?.checkIn === night ? "arrive" : outlined?.checkOut === night ? "leave" : undefined}
        tabbable={night === tabStop}
      />
    );
  }

  return (
    <section className={styles.front} aria-labelledby={id}>
      <h3 id={id} className={paper.hidden}>
        Choose your nights
      </h3>
      <WindowPaint />
      <div
        ref={front}
        className={styles.scene}
        onClick={handleClick}
        onKeyDown={handleKey}
        onPointerOver={(event) => {
          setPointed(nightOf(event));
          setPointsWithKeys(false);
        }}
        onPointerLeave={() => setPointed(null)}
        onFocus={(event) => {
          if (!event.target.matches(":focus-visible")) return;
          setPointed(nightOf(event));
          setPointsWithKeys(true);
        }}
        onBlur={() => setPointed(null)}
      >
        {showsTwoMonths && <Mountain />}
        {months.map((month, i) => (
          <div key={i} className={styles.wing}>
            <div className={styles.roofSign}>
              {i === 0 && (
                <PageButton direction={-1} month={addMonths(month, -1)} disabled={month === monthOf(today)} onTurn={desk.turnPage} />
              )}
              <h4 className={styles.month} id={`${id}-${i}`} aria-live="polite">
                {monthTitle(month)}
              </h4>
              {i === months.length - 1 && <PageButton direction={1} month={addMonths(month, 1)} onTurn={desk.turnPage} />}
            </div>
            <Roof />
            <div className={styles.wall} role="grid" aria-labelledby={`${id}-${i}`}>
              <div className={styles.week} role="row">
                {SHORT_WEEKDAYS.map((weekday) => (
                  <span key={weekday} className={styles.weekday} role="columnheader">
                    {weekday}
                  </span>
                ))}
              </div>
              {weeksOf(month).map((week, row) => (
                <div key={row} className={styles.week} role="row">
                  {week.map((night, column) => (
                    <div key={column} className={styles.cell} role="gridcell" aria-selected={night !== null && stay !== null && covers(stay, night)}>
                      {night && windowFor(night)}
                    </div>
                  ))}
                </div>
              ))}
              {/* Both wings are equally high, whatever the calendar says. */}
              {Array.from({ length: weekRows - weeksOf(month).length }, (_, row) => (
                <div key={`blank-${row}`} className={`${styles.week} ${styles.blankWeek}`} aria-hidden="true" />
              ))}
            </div>
          </div>
        ))}
        <Trees place="left" />
        {showsTwoMonths && <Trees place="middle" />}
        <Trees place="right" />
        <SnowBank />
      </div>
      <p className={styles.caption}>{caption()}</p>
      {!showsTwoMonths && stay && (
        <button type="button" className={styles.toCard} onClick={() => goTo(CARD_ID)}>
          On to the card
        </button>
      )}
      <ul className={styles.legend}>
        <LegendItem look="free">Free</LegendItem>
        <LegendItem look="taken">Taken</LegendItem>
        <LegendItem look="free" chosen>
          {moving ? "New nights" : "Chosen"}
        </LegendItem>
        {moving ? (
          <LegendItem look="free" old>
            Old nights
          </LegendItem>
        ) : (
          <LegendItem look="yours">Yours</LegendItem>
        )}
      </ul>
      {otherDay && <p className={styles.otherDay}>{otherDay}</p>}
    </section>
  );

  /** One quiet line under the hotel that says what the pointer or the choice means. */
  function caption(): string {
    if (store.getConnectionError() && store.isAvailable(firstVisible) === undefined) {
      return "The lamps cannot be seen from here: the front desk is not answering. We keep trying.";
    }
    if (start && preview) {
      const price = store.getRoom()?.pricePerNight;
      const nights = countNights(preview);
      const limit = pointed && daysBetween(start, pointed) >= MAX_NIGHTS ? ", the longest stay we can offer" : "";
      return `${stayDates(preview)}: ${nightCount(nights)}${limit}${price ? `, ${money(nights * price)}` : ""}.`;
    }
    if (start) return `Arriving on ${weekdayAndDay(start)}. Choose your last night, or leave it at one.`;
    if (canPreview && !stay) {
      const look = lookOf(pointed);
      if (look === "taken") {
        const advice = moving ? "" : " You can still choose it and join the waiting list.";
        return `The night of ${weekdayAndDay(pointed)} is taken.${advice}`;
      }
      const hint = pointsWithKeys ? " Arrow keys move, Enter chooses." : "";
      return `The night of ${weekdayAndDay(pointed)} is ${LOOK_IN_WORDS[look]}.${hint}`;
    }
    if (store.getConnectionError()) return "The front desk is not answering, so this may be out of date. We keep trying.";
    if (stay) return `${stayDates(stay)}${desk.cut ? ", the longest stay we can offer" : ""}. Choose any window to start again.`;
    return "Choose your first night, then your last.";
  }
}

/** The night whose window an event came from. */
const nightOf = (event: React.SyntheticEvent): string | null =>
  (event.target as Element).closest<HTMLElement>("[data-date]")?.dataset.date ?? null;

/** Weeks from Monday to Sunday; days of other months are null. */
function weeksOf(month: string): (string | null)[][] {
  const days: (string | null)[] = daysOfMonth(month);
  const cells = [...Array<null>(weekdayOf(`${month}-01`)).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/** 31 January plus one month is 28 February. */
function sameDayIn(month: string, night: string): string {
  const last = daysOfMonth(month).at(-1)!;
  const wanted = `${month}-${night.slice(8)}`;
  return wanted < last ? wanted : last;
}

function LegendItem({ look, chosen, old, children }: { look: NightLook; chosen?: boolean; old?: boolean; children: React.ReactNode }) {
  return (
    <li>
      <span className={styles.legendWindow} data-look={look} data-chosen={chosen || undefined} data-old={old || undefined}>
        <WindowDrawing look={look} />
      </span>
      {children}
    </li>
  );
}

function PageButton(props: { direction: -1 | 1; month: string; disabled?: boolean; onTurn(months: number): void }) {
  return (
    <button
      type="button"
      className={styles.pageButton}
      data-direction={props.direction}
      aria-label={`Show ${monthTitle(props.month)}`}
      aria-disabled={props.disabled}
      onClick={() => !props.disabled && props.onTurn(props.direction)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={props.direction < 0 ? "M14.5 6L8.5 12L14.5 18" : "M9.5 6L15.5 12L9.5 18"} />
      </svg>
    </button>
  );
}

function Roof() {
  return (
    <div className={styles.roof} aria-hidden="true">
      <span className={styles.chimney} />
      <svg viewBox="0 0 400 34" preserveAspectRatio="none">
        <path className={styles.slates} d="M0 34L24 4H376L400 34Z" />
        <path
          className={styles.roofSnow}
          d="M22 5C60 -1 90 3 130 1.5C180 -0.5 220 3 262 1.5C310 -0.5 350 2 378 5L388 19C380 23 372 15 360 18C348 22 340 13 322 16C300 20 296 12 270 15C248 18 240 23 222 17C204 11 190 16 168 15C146 14 140 22 122 18C104 13 96 14 78 16C62 18 58 22 44 17C34 14 22 25 11 19Z"
        />
      </svg>
    </div>
  );
}

/** The Mitzihorn (dormant), far behind the two wings. */
function Mountain() {
  return (
    <svg className={styles.mountain} viewBox="0 0 260 600" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <path className={styles.rock} d="M0 104C34 92 60 66 78 40L92 5L112 25C122 29 138 29 148 25L168 5L182 40C200 66 226 92 260 104V600H0Z" />
      <path className={styles.peakSnow} d="M83 27L92 5L107 20L101 27L96 21L90 31ZM177 27L168 5L153 20L159 27L164 21L170 31Z" />
    </svg>
  );
}

/** A few firs at the foot of the walls. */
function Trees({ place }: { place: "left" | "middle" | "right" }) {
  return (
    <svg className={styles.trees} data-place={place} viewBox="0 0 50 80" aria-hidden="true">
      <path className={styles.fir} d="M25 4L35 24H31L41 44H36L47 68H28V80H22V68H3L14 44H9L19 24H15Z" />
      <path className={styles.firSnow} d="M25 4L31.5 17C28 14.5 27 18 24.5 16.5C22 15 20.5 18.5 18.5 17ZM15 31L19 24H31L36 34C31 30 29 35 25 32.5C21 30 18 35 13 35.4ZM9.5 53.5L14 44H36L40.6 54C35 50 31 56 25.5 52.5C20 49.5 15 56 9.5 53.5Z" />
    </svg>
  );
}

function SnowBank() {
  return (
    <svg className={styles.snowBank} viewBox="0 0 800 30" preserveAspectRatio="none" aria-hidden="true">
      <path className={styles.snowBehind} d="M0 30V9C60 2 110 14 190 7C270 1 330 13 400 5C480 -1 560 12 640 6C710 1 760 9 800 6V30Z" />
      <path className={styles.snowInFront} d="M0 30V17C50 9 96 17 150 14C230 9 280 20 352 15C396 11 424 11 462 16C540 23 590 9 660 13C720 16 752 10 800 17V30Z" />
    </svg>
  );
}
