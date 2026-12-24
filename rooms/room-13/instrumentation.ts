// Runs once when the server starts: create DATA_DIR and the database right away.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { database } = await import("./lib/booking/db");
    database();
  }
}
