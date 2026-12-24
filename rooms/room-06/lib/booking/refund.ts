/** What a guest gets back for a booked stay, by the days left until check-in. The page shows this before they decide. */
export function refundFor(totalPrice: number, daysLeft: number): number {
  if (daysLeft >= 7) return totalPrice;
  return daysLeft >= 2 ? Math.floor(totalPrice / 2) : 0;
}
