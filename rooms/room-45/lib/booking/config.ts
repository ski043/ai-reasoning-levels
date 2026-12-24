import path from "node:path";

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export const ROOM_INFO: RoomInfo = {
  name: "Suite 45 — The Bathysphere Observatory",
  description:
    "An Art Deco teak-and-brass abyssal sanctuary anchored 3,842 meters beneath the ocean surface, featuring a four-meter panoramic viewport overlooking a luminous hydrothermal trench.",
  pricePerNight: 42500,
};

export function getDataDir(): string {
  const raw = process.env.DATA_DIR;
  const dir = raw && raw.trim().length > 0 ? raw.trim() : "./data";
  return path.resolve(dir);
}

export function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw.trim() === "") {
    return 600;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 600;
  }
  return parsed;
}
