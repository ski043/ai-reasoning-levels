import { frameKey } from "../lib/booking/frame-key.ts";
import RoomView from "./room-view.tsx";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <>
      <meta name="room53-frame" content={frameKey()} />
      <RoomView />
    </>
  );
}
