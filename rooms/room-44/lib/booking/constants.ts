export const ROOM_INFO = {
  name: "Suite 44 — The Bathysphere Conservatory",
  description:
    "An Art Deco deep-sea observation chamber bolted to the abyssal cliff at 3,840 meters, featuring a hemispherical brass viewport, living bioluminescent trench views, warm mahogany and brass cabin controls, and an enigmatic red sonar lure button.",
  pricePerNight: 44000,
} as const;

export function getDataDir(): string {
  return process.env.DATA_DIR && process.env.DATA_DIR.trim() !== ""
    ? process.env.DATA_DIR
    : "./data";
}

export function getHoldSeconds(): number {
  const raw = process.env.HOLD_SECONDS;
  if (raw === undefined || raw.trim() === "") {
    return 600;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 600;
  }
  return parsed;
}
