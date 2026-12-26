import { useEffect, useState } from "react";
type Stay = {
  id: string;
  guestName: string;
  status: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  refundAmount: number;
  holdExpiresAt: string | null;
};
const day = (n: number) =>
  new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
export default function Booking({ close }: { close: () => void }) {
  const [a, A] = useState(day(1)),
    [b, B] = useState(day(3)),
    [name, N] = useState(""),
    [rows, R] = useState<Stay[]>([]),
    [msg, M] = useState(""),
    [busy, P] = useState(false),
    [avail, V] = useState(""),
    [price, F] = useState(0);
  async function refresh() {
    const data = await fetch("/api/bookings").then((r) => r.json());
    R(data.bookings.reverse());
  }
  useEffect(() => {
    fetch("/api/room")
      .then((r) => r.json())
      .then((r) => F(r.pricePerNight / 100));
    refresh();
    const t = setInterval(refresh, 3000);
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", escape);
    return () => {
      clearInterval(t);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  const nights = (Date.parse(b) - Date.parse(a)) / 86400000;
  const valid = a >= day(0) && nights >= 1 && nights <= 30;
  useEffect(() => {
    let live = true;
    if (valid)
      fetch("/api/availability?from=" + a + "&to=" + b)
        .then((r) => r.json())
        .then((d) => {
          if (live) {
            const taken = d.nights.filter(
              (n: { available: boolean }) => !n.available,
            );
            V(
              taken.length
                ? "Reserved on " +
                    taken.map((n: { date: string }) => n.date).join(", ")
                : "All nights available",
            );
          }
        });
    return () => {
      live = false;
    };
  }, [a, b, rows, valid]);
  async function send(path = "", method = "POST", body?: object) {
    P(true);
    M("");
    try {
      const r = await fetch("/api/bookings" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      M(
        d.error ||
          d.guestName +
            " · " +
            d.status +
            (d.status === "cancelled"
              ? " · $" + d.refundAmount / 100 + " refunded"
              : ""),
      );
      await refresh();
    } catch {
      M("Could not reach reception. Please try again.");
    } finally {
      P(false);
    }
  }
  const dates = { checkIn: a, checkOut: b };
  return (
    <aside
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section role="dialog" aria-label="Book a stay">
        <button className="close" onClick={close}>
          ×
        </button>
        <small>MOONRISE / 58</small>
        <h2>Book a stay</h2>
        <label>
          Guest name
          <input
            value={name}
            maxLength={100}
            placeholder="Your full name"
            onChange={(e) => N(e.target.value)}
          />
        </label>
        <nav>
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
        </nav>
        <p>
          {valid
            ? avail +
              " · $" +
              price +
              " / night · $" +
              nights * price +
              " total"
            : "Select 1–30 nights starting today or later."}
        </p>
        <nav>
          <button
            disabled={busy || !valid}
            className="primary"
            onClick={() => send("", "POST", { ...dates, guestName: name })}
          >
            Book
          </button>
          <button
            disabled={busy || !valid}
            onClick={() =>
              send("", "POST", { ...dates, guestName: name, hold: true })
            }
          >
            Hold
          </button>
          <button
            disabled={busy || !valid}
            onClick={() =>
              send("", "POST", { ...dates, guestName: name, waitlist: true })
            }
          >
            Join waitlist
          </button>
        </nav>
        <p>
          Waitlist requests book immediately if available. To move a stay,
          select new dates above and choose Move below.
        </p>
        <strong role="status">{msg}</strong>
        <h3>Reservations</h3>
        {!rows.length && "No stays yet."}
        {rows.map((s) => (
          <article key={s.id}>
            <strong>
              {s.guestName} · {s.status}
            </strong>
            <p>
              {s.checkIn} → {s.checkOut} · ${s.totalPrice / 100}
              {s.holdExpiresAt &&
                " · Held until " +
                  new Date(s.holdExpiresAt).toLocaleTimeString()}
              {s.status === "cancelled" &&
                " · $" + s.refundAmount / 100 + " refunded"}
            </p>
            <nav>
              {s.status === "held" && (
                <button
                  disabled={busy}
                  onClick={() => send("/" + s.id + "/confirm")}
                >
                  Confirm
                </button>
              )}
              {s.status === "confirmed" && (
                <button
                  disabled={busy || !valid}
                  onClick={() => send("/" + s.id, "PATCH", dates)}
                >
                  Move
                </button>
              )}
              {["confirmed", "held", "waiting"].includes(s.status) && (
                <button
                  disabled={busy}
                  onClick={() => send("/" + s.id, "DELETE")}
                >
                  Cancel
                </button>
              )}
            </nav>
          </article>
        ))}
      </section>
    </aside>
  );
}
