// Sentences about listening that more than one place shows.

/** "about 4 min left". */
export function timeLeft(seconds: number): string {
  if (seconds < 50) return 'less than a minute left';
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? `about ${minutes} min left` : `about ${Math.floor(minutes / 60)} h ${Math.round((minutes % 60) / 5) * 5} min left`;
}
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** Length of a pause, in one piece: "1.4 s". */
export const pauseLength = (seconds: number): string => `${seconds < 9.95 ? seconds.toFixed(1) : Math.round(seconds)}\u00a0s`;
