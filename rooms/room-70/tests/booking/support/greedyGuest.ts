// Run as its own process: tries to book 20 stays in March 2027 and reports how many it got.
import { addDays } from "../../../lib/booking/dates.ts";
import { BookingError } from "../../../lib/booking/errors.ts";
import { TestHotel } from "./testHotel.ts";

const [file, guestName] = process.argv.slice(2);
const hotel = new TestHotel("2027-03-01T12:00:00.000Z", file);
let wins = 0;
for (let stay = 0; stay < 20; stay++) {
  const checkIn = addDays("2027-03-02", stay * 2);
  try {
    hotel.book(guestName, checkIn, addDays(checkIn, 2));
    wins++;
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
  }
}
process.send!(wins);
