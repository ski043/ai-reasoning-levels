// The booking rules of SPEC.md in the plainest possible form: no database, no speed, nothing clever.

const DAY = 24 * 60 * 60 * 1000;

export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

export function nightsOf({ checkIn, checkOut }) {
  const nights = [];
  for (let night = checkIn; night < checkOut; night = addDays(night, 1)) nights.push(night);
  return nights;
}

export class SpecModel {
  bookings = [];
  /** How many waiting guests got their nights, by what had freed them. */
  served = { expiry: 0, move: 0, cancellation: 0 };

  constructor(pricePerNight, holdMs, now) {
    Object.assign(this, { pricePerNight, holdMs, now });
  }

  get today() {
    return new Date(this.now).toISOString().slice(0, 10);
  }

  /** Goes from one end of a hold to the next, each at its own time. */
  passTime(until) {
    for (;;) {
      const ends = this.bookings.filter((booking) => booking.status === "held").map((booking) => Date.parse(booking.holdExpiresAt));
      const next = Math.min(...ends);
      if (next > until) break;
      this.now = next;
      for (const booking of this.bookings) {
        if (booking.status === "held" && Date.parse(booking.holdExpiresAt) === next) Object.assign(booking, { status: "expired", holdExpiresAt: null });
      }
      this.serveWaitingList("expiry");
    }
    this.now = until;
  }

  isFree(stay, except) {
    const wanted = nightsOf(stay);
    return !this.bookings.some((booking) =>
      booking !== except && ["held", "confirmed"].includes(booking.status) && nightsOf(booking).some((night) => wanted.includes(night)));
  }

  freeNights(count) {
    return nightsOf({ checkIn: this.today, checkOut: addDays(this.today, count) }).filter((night) => this.isFree({ checkIn: night, checkOut: addDays(night, 1) }));
  }

  serveWaitingList(cause) {
    for (const booking of this.bookings) {
      if (booking.status !== "waiting" || booking.checkIn < this.today || !this.isFree(booking)) continue;
      booking.status = "confirmed";
      this.served[cause]++;
    }
  }

  /** The status, and the booking if there is one, that the request must get. A new booking gets the given id. */
  answer(method, path, body, newId) {
    if (path === "/bookings") return this.create(body, newId);
    const booking = this.bookings.find((candidate) => path.startsWith(`/bookings/${candidate.id}`));
    if (method === "PATCH" && booking) return this.move(booking, body);
    if (!booking) return { status: 404 };
    return method === "DELETE" ? this.cancel(booking) : this.confirm(booking);
  }

  isValidStay({ checkIn, checkOut }) {
    return checkIn >= this.today && checkOut > checkIn && nightsOf({ checkIn, checkOut }).length <= 30;
  }

  priceOf(stay) {
    return nightsOf(stay).length * this.pricePerNight;
  }

  create({ guestName, checkIn, checkOut, hold, waitlist }, id) {
    const stay = { checkIn, checkOut };
    if (!this.isValidStay(stay)) return { status: 400 };
    const isFree = this.isFree(stay);
    if (!isFree && !waitlist) return { status: 409 };
    const booking = {
      id, guestName, ...stay, totalPrice: this.priceOf(stay),
      status: !isFree ? "waiting" : hold ? "held" : "confirmed",
      holdExpiresAt: hold ? new Date(this.now + this.holdMs).toISOString() : null,
      refundAmount: 0,
    };
    this.bookings.push(booking);
    return { status: 201, booking };
  }

  confirm(booking) {
    if (booking.status !== "held" && booking.status !== "confirmed") return { status: 409 };
    return { status: 200, booking: Object.assign(booking, { status: "confirmed", holdExpiresAt: null }) };
  }

  move(booking, stay) {
    if (!this.isValidStay(stay)) return { status: 400 };
    if (booking.status !== "confirmed" || !this.isFree(stay, booking)) return { status: 409 };
    Object.assign(booking, stay, { totalPrice: this.priceOf(stay) });
    this.serveWaitingList("move");
    return { status: 200, booking };
  }

  cancel(booking) {
    if (booking.status === "expired") return { status: 409 };
    if (booking.status === "cancelled") return { status: 200, booking };
    if (booking.status === "confirmed") {
      const days = (Date.parse(booking.checkIn) - Date.parse(this.today)) / DAY;
      booking.refundAmount = days >= 7 ? booking.totalPrice : days >= 2 ? Math.floor(booking.totalPrice / 2) : 0;
    }
    Object.assign(booking, { status: "cancelled", holdExpiresAt: null });
    this.serveWaitingList("cancellation");
    return { status: 200, booking };
  }
}
