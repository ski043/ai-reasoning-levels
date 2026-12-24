// The chapters of a video as its viewers get them: as a list for the description, and inside the exported file.
export interface Chapter { /** seconds */ t: number; name: string }

/** YouTube and players begin with a chapter at 0:00, so what comes before the first one gets a name of its own. */
export function withIntro<T extends Chapter>(chapters: T[]): (T | Chapter)[] {
  return chapters.length && Math.floor(chapters[0].t + 1e-3) > 0 ? [{ t: 0, name: 'Intro' }, ...chapters] : chapters;
}
