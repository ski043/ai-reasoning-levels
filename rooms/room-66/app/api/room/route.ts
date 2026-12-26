import { respond } from "@/lib/http";
import { ROOM } from "@/lib/room";

export const dynamic = "force-dynamic";

export const GET = () => respond(() => ROOM);
