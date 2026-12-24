/** Creates DATA_DIR and opens the booking database as soon as the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getDb } = await import("./lib/booking/db");
    getDb();
  }
}
