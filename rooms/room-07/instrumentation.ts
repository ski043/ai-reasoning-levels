/** Opens the books before the first guest arrives, and settles holds that ran out meanwhile. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { bookingStore } = await import("./lib/server/store");
  bookingStore().settle();
}
