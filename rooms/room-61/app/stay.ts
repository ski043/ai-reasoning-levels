export const room = {
  name: "The Starlight Suite",
  description:
    "A private Art Deco retreat above the clouds, with a panoramic balcony overlooking the midnight airship parade.",
  pricePerNight: 32000,
}

export type Booking = {
  id: string
  guestName: string
  checkIn: string
  checkOut: string
  totalPrice: number
  status: "held" | "confirmed" | "waiting" | "cancelled" | "expired"
  holdExpiresAt: string | null
  refundAmount: number
}
export type Night = { date: string; available: boolean }
export const DAY = 86400000
export const utcDate = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10)
export const nightsBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY
export const plusDays = (a: string, days: number) => utcDate(Date.parse(a) + days * DAY)
export function refund(total: number, days: number) {
  return days >= 7 ? total : days >= 2 ? Math.floor(total / 2) : 0
}
