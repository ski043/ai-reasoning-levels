// "14:03", "yesterday 14:03", "12 Dec, 14:03": when something was saved or rendered.

const DAY = 86_400_000;

export function when(time: string | number | null | undefined, now = Date.now()): string {
  const date = new Date(time ?? NaN);
  if (!Number.isFinite(date.getTime())) return 'an unknown time';
  const clock = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (date.getTime() >= midnight) return clock;
  if (date.getTime() >= midnight - DAY) return `yesterday ${clock}`;
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year })}, ${clock}`;
}
