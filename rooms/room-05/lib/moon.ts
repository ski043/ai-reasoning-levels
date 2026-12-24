/** Age of the real moon at 22:00 UTC on a given night: 0 new, 0.5 full, 1 new again. */
export function moonPhase(date: string): number {
  const days = (Date.parse(`${date}T22:00:00Z`) - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000;
  const age = (days / 29.530588853) % 1;
  return age < 0 ? age + 1 : age;
}

export function moonName(p: number): string {
  if (p < 0.03 || p > 0.97) return "New moon";
  if (p < 0.22) return "Waxing crescent";
  if (p < 0.28) return "First quarter";
  if (p < 0.47) return "Waxing gibbous";
  if (p < 0.53) return "Full moon";
  if (p < 0.72) return "Waning gibbous";
  if (p < 0.78) return "Last quarter";
  return "Waning crescent";
}
