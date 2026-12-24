/** Open the ledger when the server starts, so holds that ran out while it was off are settled at once. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { bookings } = await import("./lib/booking/server");
  bookings().settle();
}
