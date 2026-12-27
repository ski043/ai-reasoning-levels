/**
 * Opens the booking database as soon as the server starts, so that an unusable DATA_DIR shows up in the log
 * at once. The room itself stays open; the booking API tries again with each request.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { bookingSystem } = await import("./lib/booking/server");
  try {
    bookingSystem();
  } catch (error) {
    console.error("The booking database cannot be opened. Please check DATA_DIR.", error);
  }
}
