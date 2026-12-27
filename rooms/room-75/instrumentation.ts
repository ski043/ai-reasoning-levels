/** Creates DATA_DIR and opens the booking book as soon as the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getDb } = await import("./lib/server/db");
  getDb();
}
