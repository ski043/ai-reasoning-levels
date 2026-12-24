import { Hotel } from "@/components/Hotel";
import { holdSeconds } from "@/lib/booking";
import { DEPTH_METRES, ROOM } from "@/lib/booking/room";

// HOLD_SECONDS is read when the app starts, not when it is built
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <main>
      <Hotel room={ROOM} depth={DEPTH_METRES} holdSeconds={holdSeconds()} />
    </main>
  );
}
