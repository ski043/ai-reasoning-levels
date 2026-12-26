export const room = {
  name: 'The Koi Suite',
  description:
    'A moonlit lakeside retreat with a private cedar balcony and a midnight secret.',
  pricePerNight: 32000,
}
export type Booking = {
  id: string
  guestName: string
  checkIn: string
  checkOut: string
  totalPrice: number
  status: 'held' | 'waiting' | 'confirmed' | 'cancelled' | 'expired'
  holdExpiresAt: string | null
  refundAmount: number
}
export const day = 86400000
export const date = (time: number) => new Date(time).toISOString().slice(0, 10)
export const nights = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / day
