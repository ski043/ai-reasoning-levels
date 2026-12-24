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
  "status": "confirmed"
}
```

`status` is `confirmed` or `cancelled`. `totalPrice` is the number of nights
times the room's `pricePerNight`.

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

- Returns `201` with the new booking.
- Returns `409` if any of the nights is already booked.
- Returns `400` if the request is invalid.

A valid request has:

- a `guestName` of 1 to 100 characters, not counting spaces at either end
- real calendar dates
- a `checkIn` of today or later
- a stay of 1 to 30 nights

### `GET /api/bookings`

Returns `200` with all bookings, including cancelled ones.

```json
{ "bookings": [] }
```

### `GET /api/bookings/{id}`

Returns `200` with the booking, or `404` if it does not exist.

### `DELETE /api/bookings/{id}`

Cancels the booking. The booking stays in the system with the status
`cancelled`.

- Returns `200` with the cancelled booking.
- Returns `200` with the same booking if it was already cancelled.
- Returns `404` if it does not exist.

### Errors

Every `400`, `404`, and `409` response has this body:

```json
{ "error": "A message the guest can understand" }
```
