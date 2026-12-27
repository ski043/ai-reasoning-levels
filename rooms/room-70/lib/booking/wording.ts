import { addDays } from "./dates.ts";
import type { IsoDate } from "./types.ts";

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const LIST_FORMAT = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** "2 March 2027" */
export function readableDate(date: IsoDate): string {
  return DATE_FORMAT.format(new Date(date));
}

/** "the night of 2 March 2027" or "the nights of 2 March 2027 to 4 March 2027 and 9 March 2027" */
export function readableNights(sortedNights: readonly IsoDate[]): string {
  const runs: { first: IsoDate; last: IsoDate }[] = [];
  for (const night of sortedNights) {
    const run = runs.at(-1);
    if (run && addDays(run.last, 1) === night) run.last = night;
    else runs.push({ first: night, last: night });
  }
  const parts = runs.map(({ first, last }) =>
    first === last ? readableDate(first) : `${readableDate(first)} to ${readableDate(last)}`,
  );
  return `the ${sortedNights.length === 1 ? "night" : "nights"} of ${LIST_FORMAT.format(parts)}`;
}
