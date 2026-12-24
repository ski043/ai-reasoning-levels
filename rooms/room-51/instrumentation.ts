/** Opens the database when the server starts, so a bad DATA_DIR fails at once and not on the first booking. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { bookingStore } = await import("./lib/booking/store");
    try {
      bookingStore();
    } catch (error) {
      // Better no hotel room than one that answers every guest with an error.
      console.error(`Cannot open the bookings in DATA_DIR (${process.env.DATA_DIR || "./data"}):`, error);
      process.exit(1);
    }
  }
}
