import type { BookingSystem, Change } from "./bookingSystem.ts";
import { BookingError } from "./errors.ts";
import type { Booking } from "./types.ts";

interface QueuedChange {
  change: Change;
  resolve: (booking: Booking) => void;
  reject: (reason: unknown) => void;
}

/**
 * Collects the changes that arrive at practically the same moment and stores them with a single flush to the
 * disk. A flush takes longer than everything else together, so in a rush nobody waits for a hundred of them.
 */
export class ChangeQueue {
  private readonly bookings: BookingSystem;
  private queued: QueuedChange[] = [];

  constructor(bookings: BookingSystem) {
    this.bookings = bookings;
  }

  /** Resolves when the change is safely on the disk, rejects if it is refused. */
  add(change: Change): Promise<Booking> {
    return new Promise((resolve, reject) => {
      // Runs after all requests that have already come in over the network were read.
      if (this.queued.length === 0) setImmediate(() => this.flush());
      this.queued.push({ change, resolve, reject });
    });
  }

  private flush(): void {
    const batch = this.queued;
    this.queued = [];
    try {
      const outcomes = this.bookings.changeTogether(batch.map(({ change }) => change));
      batch.forEach(({ resolve, reject }, index) => {
        const outcome = outcomes[index];
        if (outcome instanceof BookingError) reject(outcome);
        else resolve(outcome);
      });
    } catch (error) {
      for (const { reject } of batch) reject(error);
    }
  }
}
