// Dev page: the whole room without the page around it. window.room is the Experience.
import { Experience } from "../../lib/room/experience";

const canvas = document.createElement("canvas");
canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;outline:none";
canvas.tabIndex = 0;
document.body.append(canvas);
const log: string[] = [];
const quality = new URLSearchParams(location.search).get("quality") as "low" | "medium" | "high" | null;
const room = await Experience.create({
  canvas,
  quality: quality ?? undefined,
  onReservations: () => log.push("reservations"),
  onPicture: (n) => log.push(`picture ${n}`),
}).catch((e) => {
  console.error(e.stack);
  throw e;
});
room.enter();
room.skip(2);
Object.assign(window, { room, log, look: (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov = 62) => {
  room.player.position.set(x, y, z);
  room.player.fov = fov;
  (room.player as unknown as { wantedFov: number }).wantedFov = fov;
  room.player.face(tx, ty, tz);
  room.skip(0.02);
}, __ready: true });
