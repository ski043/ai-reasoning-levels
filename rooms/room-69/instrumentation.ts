/** Runs once before the server takes requests: a broken data folder should fail loudly here. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { bookingDesk } = await import("./lib/booking/server.ts");
  bookingDesk();
}
