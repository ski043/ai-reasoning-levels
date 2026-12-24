import { connection } from "next/server";
import Room from "../components/Room.tsx";
import { readHoldSeconds } from "../lib/server/settings.ts";

export default async function Page() {
  // HOLD_SECONDS belongs to the running app, not to the build.
  await connection();
  return <Room holdSeconds={readHoldSeconds()} />;
}
