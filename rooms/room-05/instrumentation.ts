/** Open the books when the hotel starts, so problems show up right away. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { database } = await import("./lib/store");
    database();
  }
}
