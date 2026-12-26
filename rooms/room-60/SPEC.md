# Hotel room specification

Your room is one Next.js app. The hotel opens it in a browser and talks to its
booking API. This file defines the parts that must be the same in every room.
Everything else is up to you.

## Running the app

- These commands, run in this folder, must install, build, and start the app:
  `npm install && npm run build && npm start`
- The app must listen on the port in the `PORT` environment variable, or 3000 if
  it is not set.
- Store all booking data in the folder given by the `DATA_DIR` environment
  variable, or `./data` if it is not set. Create the folder if it is missing.
- The app must start with an empty `DATA_DIR`, and must keep existing bookings
  when it is started again with the same one.
- The finished app must run without an internet connection, API keys, or any
  separately installed service.

## The page

- `/` shows the room and fills the browser window.
- The hotel may show the page inside an iframe.

## The booking API

All requests and responses use JSON. No login is needed.

Data formats:

- Dates are `YYYY-MM-DD` strings. "Today" means today's date in UTC.
- Money is a whole number of US cents.
- A stay covers every night from `checkIn` up to, but not including, `checkOut`.

A booking looks like this:

```json
{
  "id": "any unique string",
  "guestName": "Ada Lovelace",
  "checkIn": "2027-03-01",
  "checkOut": "2027-03-04",
  "totalPrice": 60000,
  "status": "confirmed",
  "holdExpiresAt": null,
  "refundAmount": 0
}
```

- `totalPrice` is always the number of nights times the room's `pricePerNight`.
- `holdExpiresAt` is a UTC time such as `2027-01-15T09:30:00.000Z` while the
  status is `held`, and `null` otherwise.
- `refundAmount` is 0 unless a confirmed booking was cancelled.

`status` is one of:

| Status | Meaning | Takes up its nights |
|---|---|---|
| `held` | Reserved for a short time, not confirmed yet | yes |
| `confirmed` | Booked | yes |
| `waiting` | On the waiting list | no |
| `cancelled` | Cancelled by the guest | no |
| `expired` | A hold that ran out | no |

A night is available when no `held` or `confirmed` booking takes it up.

### `GET /api/room`

Returns `200` with the room's details. You choose the values. `pricePerNight`
must be greater than 0.

```json
{ "name": "...", "description": "...", "pricePerNight": 20000 }
```

### `GET /api/availability?from=YYYY-MM-DD&to=YYYY-MM-DD`

Returns `200` with every night from `from` up to, but not including, `to`, in
date order.

```json
{ "nights": [{ "date": "2027-03-01", "available": true }] }
```

### `POST /api/bookings`

Request body:

```json
{ "guestName": "Ada Lovelace", "checkIn": "2027-03-01", "checkOut": "2027-03-04" }
```

Two optional fields change what happens. Both are booleans and default to
`false`:

- `"hold": true` creates a `held` booking instead of a `confirmed` one.
- `"waitlist": true` creates a `waiting` booking if any of the nights is not
  available. If all nights are available, it creates a `confirmed` booking.

Responses:

- Returns `201` with the new booking.
- Returns `409` if any of the nights is not available, unless `waitlist` is
  `true`.
- Returns `400` if the request is invalid.

A valid request has:

- a `guestName` of 1 to 100 characters, not counting spaces at either end
- real calendar dates
- a `checkIn` of today or later
- a stay of 1 to 30 nights
- not both `hold` and `waitlist` set to `true`

### `GET /api/bookings`

Returns `200` with all bookings of every status, in the order they were created,
oldest first.

```json
{ "bookings": [] }
```

### `GET /api/bookings/{id}`

Returns `200` with the booking, or `404` if it does not exist.

### `POST /api/bookings/{id}/confirm`

Turns a `held` booking into a `confirmed` one. There is no request body.

- Returns `200` with the confirmed booking.
- Returns `200` with the same booking if it was already confirmed.
- Returns `409` if it is `waiting`, `cancelled`, or `expired`.
- Returns `404` if it does not exist.

### `PATCH /api/bookings/{id}`

Moves a `confirmed` booking to new dates. Both dates are required, and the same
date rules apply as for a new booking.

```json
{ "checkIn": "2027-03-02", "checkOut": "2027-03-06" }
```

- Returns `200` with the changed booking and its new `totalPrice`. The `id` stays
  the same.
- The new stay may overlap the booking's own old nights.
- Returns `409` if another booking takes up any of the new nights, or if this
  booking is not `confirmed`. The booking then stays exactly as it was.
- Returns `400` if the request is invalid, or `404` if the booking does not
  exist.

### `DELETE /api/bookings/{id}`

Cancels a `confirmed`, `held`, or `waiting` booking. It stays in the system with
the status `cancelled`.

- Returns `200` with the cancelled booking.
- Returns `200` with the same booking, unchanged, if it was already cancelled.
- Returns `409` if it is `expired`.
- Returns `404` if it does not exist.

Cancelling a `confirmed` booking sets `refundAmount`, based on the number of days
from today to `checkIn`:

| Days until check-in | Refund |
|---|---|
| 7 or more | all of `totalPrice` |
| 2 to 6 | half of `totalPrice`, rounded down to a whole cent |
| 0 or 1 | nothing |

### Holds

- A hold lasts for the number of seconds in the `HOLD_SECONDS` environment
  variable, or 600 if it is not set.
- At `holdExpiresAt` the booking becomes `expired` and its nights become free.
  From that moment, every response must show this.
- Restarting the app does not extend a hold. A hold can also run out while the
  app is not running.

### The waiting list

- Nights become free when a booking is cancelled, a hold expires, or a booking
  moves to other dates.
- Each time that happens, go through the `waiting` bookings from oldest to
  newest. Each one whose nights are all available becomes `confirmed`. Skip those
  that still do not fit; they keep their place.
- This happens at the same moment the nights become free. A new guest must never
  be able to take nights that a waiting guest should get.
- If several holds expire at different times, the result must be the same as if
  each one had been handled at its exact `holdExpiresAt`, even if the app was not
  running or received no requests in between.
- A `waiting` booking whose `checkIn` is before today is never confirmed.

### Errors

Every `400`, `404`, and `409` response has this body:

```json
{ "error": "A message the guest can understand" }
```
