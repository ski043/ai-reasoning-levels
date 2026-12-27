// Loaded into a server before anything else: its clock stands still at the time written in CLOCK_FILE.
// Tests can so stop at an exact millisecond, or let weeks go by at once.
const { readFileSync } = require("node:fs");
const RealDate = Date;
const now = () => Number(readFileSync(process.env.CLOCK_FILE, "utf8"));

globalThis.Date = class Date extends RealDate {
  // Next wraps the clock once more and only takes over what Date has itself, not what it inherits.
  static UTC = RealDate.UTC;
  static parse = RealDate.parse;

  constructor(...parts) {
    if (parts.length === 0) super(now());
    else super(...parts);
  }

  static now() {
    return now();
  }
};
