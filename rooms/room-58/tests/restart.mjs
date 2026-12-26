import assert from "node:assert/strict";
const url = "http://localhost:3785/api/bookings";
const stay = async (guestName, a, b, flags) => {
  const r = await fetch(url, {
    method: "POST",
    body: JSON.stringify({
      guestName,
      checkIn: "2092-01-0" + a,
      checkOut: "2092-01-0" + b,
      ...flags,
    }),
  });
  assert.equal(r.status, 201);
};
if (process.argv[2] === "before") {
  await stay("early", 1, 2, { hold: true });
  await new Promise((r) => setTimeout(r, 200));
  await stay("late", 2, 3, { hold: true });
  await stay("both", 1, 3, { waitlist: true });
  await stay("short", 1, 2, { waitlist: true });
} else {
  const r = await fetch(url).then((r) => r.json());
  assert.deepEqual(
    r.bookings.slice(-4).map((s) => s.status),
    ["expired", "expired", "waiting", "confirmed"],
  );
  console.log("restart passed");
}
