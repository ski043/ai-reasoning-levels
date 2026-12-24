// Creates the data folder and database as soon as the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { openDatabase } = await import("./lib/booking/db");
    openDatabase();
  }
}
