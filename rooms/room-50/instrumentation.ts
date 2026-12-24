/** Runs once when the server starts, before it answers its first request. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { bookings } = await import("./lib/booking/index.ts");
  bookings().settle();

  // Requests always settle the hotel first, so this changes no answer. It only
  // means a hold runs out on time even when nobody is asking.
  setInterval(() => {
    try {
      bookings().settle();
    } catch (error) {
      console.error(error);
    }
  }, 1000).unref();
}
