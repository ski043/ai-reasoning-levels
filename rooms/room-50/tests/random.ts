import assert from "node:assert/strict";
import { test } from "node:test";
import { type Booking, BookingError } from "../lib/booking/store.ts";
import { DAY, hotel, PRICE } from "./helpers.ts";

/** The rules of SPEC.md written as plainly as possible, with no database and no cleverness. */
class Reference {
  list: (Omit<Booking, "id" | "holdExpiresAt"> & { until: number | null })[] = [];

  day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  nights(from: string, to: string) {
    const out: string[] = [];
    for (let t = Date.parse(from); t < Date.parse(to); t += DAY) out.push(this.day(t));
    return out;
  }
  taken(except = -1) {
    return new Set(this.list.flatMap((b, i) =>
      i !== except && (b.status === "held" || b.status === "confirmed") ? this.nights(b.checkIn, b.checkOut) : []));
  }
  fits(from: string, to: string, except = -1) {
    const taken = this.taken(except);
    return this.nights(from, to).every((n) => !taken.has(n));
  }
  promote(at: number) {
    for (const b of this.list) {
      if (b.status === "waiting" && b.checkIn >= this.day(at) && this.fits(b.checkIn, b.checkOut)) b.status = "confirmed";
    }
  }
  /** Lives through every single millisecond in which something happens. */
  advance(to: number) {
    const moments = [...new Set(this.list.flatMap((b) => (b.until !== null && b.until <= to ? [b.until] : [])))].sort((a, b) => a - b);
    for (const m of moments) {
      for (const b of this.list) if (b.until === m) { b.status = "expired"; b.until = null; }
      this.promote(m);
    }
  }
}

export function checkRandomUse(seeds: number[]) {
  for (const seed of seeds) {
    test(`matches the plain rules, awake or asleep (seed ${seed})`, () => {
      let s = seed * 7919;
      const rand = () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const int = (n: number) => Math.floor(rand() * n);

      const start = Date.parse("2027-03-01T20:00:00Z");
      const awake = hotel({ holdSeconds: 3600, start });
      const asleep = hotel({ holdSeconds: 3600, start });
      const plain = new Reference();
      const outcome = (work: () => Booking) => {
        try { const { id: _, ...rest } = work(); return rest; }
        catch (error) { if (!(error instanceof BookingError)) throw error; return error.status; }
      };

      for (let step = 0; step < 260; step++) {
        const jump = [0, 1, int(900_000), int(3_600_000), int(5 * 3_600_000), int(DAY)][int(6)];
        const target = awake.clock.at + jump;
        // One hotel lives through every expiry as it happens, the other sleeps.
        for (const b of awake.store.list()) {
          const until = b.holdExpiresAt ? Date.parse(b.holdExpiresAt) : Infinity;
          if (until <= target) { awake.clock.at = Math.max(awake.clock.at, until); awake.store.settle(); }
        }
        awake.clock.at = asleep.clock.at = target;
        if (int(12) === 0) asleep.restart();
        plain.advance(target);

        const today = Date.parse(plain.day(target));
        const checkIn = plain.day(today + (int(14) - 1) * DAY);
        const checkOut = plain.day(Date.parse(checkIn) + (int(5)) * DAY);
        const valid = checkIn >= plain.day(target) && checkOut > checkIn;
        const n = plain.nights(checkIn, checkOut).length;
        const pick = int(Math.max(1, plain.list.length));
        const target_ = plain.list[pick];
        const ids = [awake, asleep].map((h) => h.store.list()[pick]?.id ?? "nobody");
        let results: unknown[];

        switch (int(8)) {
          case 0: case 1: case 2: case 3: {
            const kind = [{}, { hold: true }, { waitlist: true }, { waitlist: true }][int(4)] as { hold?: boolean; waitlist?: boolean };
            const input = { guestName: `G${step}`, checkIn, checkOut, ...kind };
            results = [awake, asleep].map((h) => outcome(() => h.store.create(input)));
            const fits = valid && plain.fits(checkIn, checkOut);
            const expected = !valid ? 400 : !fits && !kind.waitlist ? 409 : 201;
            if (expected === 201) {
              const status = !fits ? "waiting" : kind.hold ? "held" : "confirmed";
              plain.list.push({ guestName: input.guestName, checkIn, checkOut, totalPrice: n * PRICE, status, refundAmount: 0, until: status === "held" ? target + 3_600_000 : null });
            } else assert.equal(results[0], expected);
            break;
          }
          case 4: {
            results = [awake, asleep].map((h, i) => outcome(() => h.store.confirm(ids[i])));
            if (!target_) assert.equal(results[0], 404);
            else if (target_.status === "held") { target_.status = "confirmed"; target_.until = null; }
            else if (target_.status !== "confirmed") assert.equal(results[0], 409);
            break;
          }
          case 5: case 6: {
            results = [awake, asleep].map((h, i) => outcome(() => h.store.cancel(ids[i])));
            if (!target_) assert.equal(results[0], 404);
            else if (target_.status === "expired") assert.equal(results[0], 409);
            else if (target_.status !== "cancelled") {
              const days = Math.round((Date.parse(target_.checkIn) - today) / DAY);
              if (target_.status === "confirmed") target_.refundAmount = days >= 7 ? target_.totalPrice : days >= 2 ? Math.floor(target_.totalPrice / 2) : 0;
              target_.status = "cancelled"; target_.until = null;
              plain.promote(target);
            }
            break;
          }
          default: {
            results = [awake, asleep].map((h, i) => outcome(() => h.store.move(ids[i], { checkIn, checkOut })));
            if (!valid) assert.equal(results[0], 400);
            else if (!target_) assert.equal(results[0], 404);
            else if (target_.status !== "confirmed" || !plain.fits(checkIn, checkOut, pick)) assert.equal(results[0], 409);
            else { Object.assign(target_, { checkIn, checkOut, totalPrice: n * PRICE }); plain.promote(target); }
          }
        }

        assert.deepEqual(results[0], results[1], `step ${step}`);
        const seen = [awake, asleep].map((h) => h.store.list().map(({ id: _, ...b }) => b));
        const want = plain.list.map(({ until, ...b }) => ({ ...b, holdExpiresAt: until === null ? null : new Date(until).toISOString() }));
        assert.deepEqual(seen[0], want, `step ${step}`);
        assert.deepEqual(seen[1], want, `step ${step}`);
        const taken = plain.taken();
        const from = plain.day(today);
        const to = plain.day(today + 21 * DAY);
        assert.deepEqual(asleep.store.availability(from, to), plain.nights(from, to).map((date) => ({ date, available: !taken.has(date) })));
      }
      const all = plain.list.map((b) => b.status);
      for (const status of ["confirmed", "waiting", "cancelled", "expired"]) assert.ok(all.includes(status as never), `${status} never happened`);
    });
  }
}
