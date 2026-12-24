/** What a guest gets back when they cancel a confirmed stay. */
export function refundFor(totalPrice: number, daysUntilCheckIn: number): number {
  if (daysUntilCheckIn >= 7) return totalPrice;
  if (daysUntilCheckIn >= 2) return Math.floor(totalPrice / 2);
  return 0;
}
