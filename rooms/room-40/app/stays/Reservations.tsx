import { useCallback, useEffect, useRef, useState } from "react";
import { type Booking, dayOf, isoDate, refund, ROOM } from "@/lib/stays";
import { Crest, Icon } from "../icons";
import Calendar from "./Calendar";
import {
  asDay,
  dateLabel,
  duration,
  money,
  plural,
  readable,
  reference,
  remember,
  remembered,
  service,
} from "./requests";
import "./reservations.css";

const labels: Record<Booking["status"], string> = {
  confirmed: "Confirmed",
  held: "On hold",
  waiting: "Waiting list",
  cancelled: "Cancelled",
  expired: "Expired",
};
const headings: Record<Booking["status"], string> = {
  confirmed: "Your stay is confirmed",
  held: "The room is on hold",
  waiting: "You’re on the waiting list",
  cancelled: "Stay cancelled",
  expired: "This hold has expired",
};
const cancelText = {
  confirmed: "Cancel stay",
  held: "Release hold",
  waiting: "Leave waiting list",
  cancelled: "",
  expired: "",
};
function Status({ stay }: { stay: Booking }) {
  return <span className={"status " + stay.status}>{labels[stay.status]}</span>;
}

function Timer({ date, onExpire }: { date: string; onExpire: () => void }) {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(date) - time) / 1000));
  useEffect(() => {
    if (!seconds) onExpire();
  }, [seconds, onExpire]);
  return (
    <p className="time-left">
      <Icon name="time" size={17} /> {seconds > 0 ? "Confirm within" : "Checking hold…"}
      {seconds > 0 && (
        <strong>
          {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
        </strong>
      )}
    </p>
  );
}

function CopyReference({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const copy = async () => {
    field.current?.select();
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      try {
        setCopied(document.execCommand("copy"));
      } catch {
        /* The text remains selected. */
      }
    }
  };
  return (
    <label className="reference">
      <span>{copied ? "Reference copied" : "Booking reference"}</span>
      <span>
        <input ref={field} readOnly value={id} onFocus={(e) => e.target.select()} />
        <button type="button" aria-label="Copy booking reference" onClick={copy}>
          <Icon name={copied ? "check" : "copy"} size={17} />
        </button>
      </span>
    </label>
  );
}

function MyStays({
  ids,
  version,
  open,
  loading,
  error,
}: {
  ids: string[];
  version: number;
  open: (id: string) => void;
  loading: boolean;
  error: string;
}) {
  const [lookup, setLookup] = useState("");
  const [history, setHistory] = useState<Booking[]>([]);
  const [listError, setListError] = useState("");
  const [limit, setLimit] = useState(6);
  useEffect(() => {
    const controller = new AbortController();
    let working = false;
    async function refresh() {
      if (working || document.hidden) return;
      working = true;
      const results = await Promise.allSettled(
        ids
          .slice(0, limit)
          .map((id) => service<Booking>(reference(id), "GET", undefined, controller.signal)),
      );
      if (!controller.signal.aborted) {
        setHistory(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
        setListError(
          results.some((r) => r.status === "rejected" && r.reason?.status !== 404)
            ? "Some stays couldn’t be refreshed."
            : "",
        );
      }
      working = false;
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [version, ids, limit]);
  return (
    <div className="my-stays">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (lookup.trim()) open(lookup.trim());
        }}
      >
        <label className="field-label" htmlFor="reference">
          Find a stay by booking reference
        </label>
        <div className="search">
          <input
            id="reference"
            autoComplete="off"
            placeholder="Enter your reference"
            required
            value={lookup}
            onChange={(e) => setLookup(e.target.value)}
          />
          <button type="submit" className="primary" disabled={!lookup.trim() || loading}>
            Find
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="issue">
          {error}
        </p>
      )}
      <h3>Saved on this device</h3>
      {listError && <p className="issue">{listError}</p>}
      {!history.length ? (
        <div className="empty-list">
          <Icon name="ticket" size={32} />
          <p>Stays booked or opened here will appear on this device.</p>
        </div>
      ) : (
        history.map((stay) => (
          <button
            type="button"
            className="saved"
            key={stay.id}
            onClick={() => open(stay.id)}
            disabled={loading}
          >
            <span>
              <strong>{stay.guestName}</strong>
              <Status stay={stay} />
            </span>
            <span>
              {dateLabel(asDay(stay.checkIn))} · {plural(duration(stay))}
            </span>
            <Icon name="right" size={16} />
          </button>
        ))
      )}
      {ids.length > limit && (
        <button type="button" className="link" onClick={() => setLimit((n) => n + 6)}>
          Show more
        </button>
      )}
    </div>
  );
}

type Props = {
  close: () => void;
  initialStay?: Booking;
  syncPass: (stay: Booking) => void;
  showPass?: (stay: Booking) => void;
};
export default function Reservations({ close, initialStay, syncPass, showPass }: Props) {
  const [today, setToday] = useState(() => dayOf(Date.now()));
  const [ids, setIds] = useState(remembered);
  const [price, setPrice] = useState(ROOM.pricePerNight);
  const [page, setPage] = useState<"calendar" | "list" | "ticket" | "move" | "cancel">(
    initialStay ? "ticket" : "calendar",
  );
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [stay, setStay] = useState<Booking | undefined>(initialStay);
  const [version, update] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const operation = useRef(0);
  const running = useRef(false);
  const refresh = () => update((n) => n + 1);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const controller = new AbortController();
    service<typeof ROOM>("/room", "GET", undefined, controller.signal)
      .then((room) => setPrice(room.pricePerNight))
      .catch(() => {});
    const tick = setInterval(() => setToday(dayOf(Date.now())), 1000);
    return () => {
      clearInterval(tick);
      controller.abort();
      modal.close();
    };
  }, []);
  useEffect(() => {
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [page]);
  useEffect(() => {
    if (stay) syncPass(stay);
  }, [stay, syncPass]);
  function navigate(next: typeof page) {
    if (running.current) return;
    operation.current++;
    setError("");
    setPage(next);
  }
  async function change(action: string, path: string, method = "GET", payload?: object) {
    if (running.current) return;
    running.current = true;
    operation.current++;
    setError("");
    setPending(action);
    try {
      const result = await service<Booking>(path, method, payload);
      setStay(result);
      setIds(remember(result.id));
      setPage("ticket");
      refresh();
    } catch (reason) {
      setError(readable(reason));
      refresh();
    } finally {
      running.current = false;
      setPending("");
    }
  }
  const id = stay?.id;
  const recheck = useCallback(async () => {
    if (!id || running.current || document.hidden) return;
    const revision = operation.current;
    try {
      const current = await service<Booking>(reference(id));
      if (operation.current === revision) {
        setStay(current);
        if (page === "cancel" && current.status !== stay?.status) setPage("ticket");
        if (page === "move" && current.status !== "confirmed") setPage("ticket");
      }
    } catch {
      /* Keep the existing ticket visible if a background refresh fails. */
    }
  }, [id, page, stay?.status]);
  useEffect(() => {
    if (
      !id ||
      page === "list" ||
      page === "calendar" ||
      !stay?.status ||
      ["cancelled", "expired"].includes(stay.status)
    )
      return;
    if (initialStay?.id === id && page === "ticket") void recheck();
    const timer = setInterval(recheck, stay.status === "waiting" ? 2350 : 5400);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [id, stay?.status, recheck, page, version, initialStay?.id]);

  const cancel = page === "cancel";
  const onCalendar = page === "calendar";
  const move = page === "move";
  const fullRefund =
    stay && stay.status === "confirmed" ? refund(stay.totalPrice, asDay(stay.checkIn) - today) : 0;
  return (
    <dialog
      className="reservation"
      ref={dialog}
      aria-label="Northstar reservations"
      onCancel={(e) => {
        e.preventDefault();
        if (!running.current) close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !running.current) close();
      }}
    >
      <section className="paper">
        <header className="panel-head">
          <Crest />
          <h2>Reservations</h2>
          <button
            type="button"
            autoFocus
            aria-label="Close reservations"
            className="close"
            onClick={close}
            disabled={!!pending}
          >
            <Icon name="close" size={19} />
          </button>
        </header>
        <div className="tabs">
          <button
            type="button"
            aria-pressed={onCalendar}
            disabled={!!pending}
            onClick={() => navigate("calendar")}
          >
            Book a stay
          </button>
          <button
            type="button"
            aria-pressed={!onCalendar}
            disabled={!!pending}
            onClick={() => navigate("list")}
          >
            My stays
          </button>
        </div>
        {(onCalendar || move) && (
          <Calendar
            key={move ? id : "new"}
            today={today}
            price={price}
            pending={pending}
            error={error}
            version={version}
            retry={refresh}
            stay={move ? stay : undefined}
            cancel={() => navigate("ticket")}
            clear={() => setError("")}
            submit={(action, start, end, name) => {
              const dates = { checkIn: isoDate(start), checkOut: isoDate(end) };
              if (move && id) void change("move", reference(id), "PATCH", dates);
              else
                void change(action, "/bookings", "POST", {
                  ...dates,
                  guestName: name,
                  hold: action === "hold",
                  waitlist: action === "wait",
                });
            }}
          />
        )}
        {page === "list" && (
          <MyStays
            ids={ids}
            version={version}
            open={(id) => change("lookup", reference(id))}
            error={error}
            loading={!!pending}
          />
        )}
        {(page === "ticket" || cancel) && stay && (
          <div className="receipt">
            <h3 aria-live="polite">{cancel ? cancelText[stay.status] + "?" : headings[stay.status]}</h3>
            {stay.status === "held" && stay.holdExpiresAt && (
              <Timer date={stay.holdExpiresAt} onExpire={recheck} />
            )}
            {stay.status === "waiting" && !cancel && (
              <p>
                Your stay will be confirmed automatically if all the nights open up. You can check back here
                any time.
              </p>
            )}
            <article className="ticket">
              <div>
                <span className="field-label">The Northstar · Nº 40</span>
                <Status stay={stay} />
              </div>
              <strong>{stay.guestName}</strong>
              <div className="ticket-dates">
                <span>
                  <small>Check-in</small>
                  {dateLabel(asDay(stay.checkIn))}
                </span>
                <Icon name="next" size={17} />
                <span>
                  <small>Check-out</small>
                  {dateLabel(asDay(stay.checkOut))}
                </span>
              </div>
              <div className="ticket-fare">
                <span>{plural(duration(stay))} · Total</span>
                <b>{money(stay.totalPrice)} USD</b>
              </div>
              {(stay.status === "cancelled" || cancel) && (
                <div className="refund">
                  <span>{cancel ? "Your refund" : "Refunded"}</span>
                  <b>{money(cancel ? fullRefund : stay.refundAmount)} USD</b>
                </div>
              )}
            </article>
            {!cancel && <CopyReference key={stay.id} id={stay.id} />}
            {cancel && (
              <p>
                {stay.status === "confirmed"
                  ? "Full refund 7 or more days before check-in, half at 2–6 days, and none later. Dates use UTC."
                  : "You’ll give up your " +
                    (stay.status === "held" ? "hold" : "place on the waiting list") +
                    ". No payment was taken."}
              </p>
            )}
            {error && (
              <p className="issue" role="alert">
                {error}
              </p>
            )}
            {cancel ? (
              <div className="actions">
                <button
                  className="outline"
                  type="button"
                  disabled={!!pending}
                  onClick={() => navigate("ticket")}
                >
                  Go back
                </button>
                <button
                  className="primary danger"
                  type="button"
                  disabled={!!pending}
                  onClick={() => change("cancel", reference(stay.id), "DELETE")}
                >
                  {pending ? "Cancelling…" : cancelText[stay.status]}
                </button>
              </div>
            ) : (
              <>
                {stay.status === "held" && (
                  <button
                    type="button"
                    disabled={!!pending}
                    className="primary"
                    onClick={() => change("confirm", reference(stay.id) + "/confirm", "POST")}
                  >
                    <Icon name="check" size={17} />
                    {pending ? "Confirming…" : "Confirm stay"}
                  </button>
                )}
                {stay.status === "confirmed" && (
                  <div className="actions manage">
                    <button
                      type="button"
                      className={showPass ? "outline" : "primary"}
                      onClick={() => navigate("move")}
                    >
                      <Icon name="date" size={17} />
                      Change dates
                    </button>
                    {showPass && (
                      <button type="button" className="primary" onClick={() => showPass(stay)}>
                        <Icon name="ticket" size={17} />
                        View ticket
                      </button>
                    )}
                  </div>
                )}
                {stay.status === "waiting" && (
                  <button type="button" className="primary" onClick={close}>
                    Back to suite
                  </button>
                )}
                {cancelText[stay.status] ? (
                  <button
                    type="button"
                    className="link destructive"
                    disabled={!!pending}
                    onClick={() => navigate("cancel")}
                  >
                    {cancelText[stay.status]}
                  </button>
                ) : (
                  <button type="button" className="primary" onClick={() => navigate("calendar")}>
                    Book another stay
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </section>
    </dialog>
  );
}
