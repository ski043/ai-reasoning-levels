import Room from "@/components/Room";
import { ROOM } from "@/lib/room";

export default function Page() {
  return <Room name={ROOM.name} description={ROOM.description} price={ROOM.pricePerNight} />;
}
