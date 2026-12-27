import Room from "@/components/room/Room";
import { parseHoldSeconds } from "@/lib/booking/server";

/** HOLD_SECONDS is only known once the hotel is open, so the page must not be made during the build. */
export const dynamic = "force-dynamic";

export default function Page() {
  return <Room holdSeconds={parseHoldSeconds(process.env.HOLD_SECONDS)} />;
}
