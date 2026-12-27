export async function register() {
  // Create the data folder and database as soon as the app starts.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getDb } = await import("./lib/booking/db");
    getDb();
  }
}
