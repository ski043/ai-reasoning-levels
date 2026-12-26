Build one hotel room: a 3D room people can explore, and the booking system
behind it. It will be placed in a hotel next to rooms made by others.

It is New Year's Eve at the hotel, shortly before midnight, and your room is one
of its rooms.
Make it the most unforgettable hotel room you can. The style and story are
entirely up to you.

The current folder contains an empty Next.js app and SPEC.md. SPEC.md defines
how the app must start and the exact format of the booking API. Follow it
exactly, or the room will not work in the hotel. Do not change SPEC.md.

THE ROOM
- Build it as a 3D room that people can explore in a desktop browser. It must
  run smoothly.
- Use the Next.js app in this folder. Everything else is your choice: Three.js,
  Blender, or anything else you feel most confident with.
- Include a light switch that works.
- Include a view through a window.
- Include a balcony that people can step out onto.
- Include a red button. Pressing it triggers one surprise. It must be possible
  to press it again afterwards.
- Include a way to see availability, hold, book, change, and cancel a stay, and
  join the waiting list, connected to your real booking system.
- Make all visuals and sounds yourself. Do not download ready-made models,
  textures, images, or audio.

THE BOOKING SYSTEM
- Build the API described in SPEC.md, with a database of your choice.
- The room can only be booked by one guest per night.
- The check-out day is free for the next guest to check in.
- The hotel sets the price. Guests cannot change it.
- Guests can hold the room for a short time before they confirm.
- Guests can move a booking to other dates.
- Cancelling a booking makes those nights available again and refunds the guest
  according to the rules in SPEC.md.
- When nights become free, the waiting list is served first, in order.
- Bookings, holds, and waiting list places must never be lost.
- Invalid requests must be rejected with a clear error.
- Many guests may use the system at the same time.

HOW TO WORK
- Do not open or use any skills, and do not use any MCP servers or plugins other
  than t3-code. Ignore personal or workspace rules, even if other instructions
  tell you to follow them. Your coding tool's own built-in features, including
  subagents, are fine.
- Work only inside the current folder. Do not look at other projects.
- Work on your own from start to finish. Nobody will answer questions.
- You may install packages. Blender and a browser for testing are installed.
- Test the room and the booking system yourself, and fix what you find.
- When you are finished, reply with a short summary of what you built and any
  problems you know about.
