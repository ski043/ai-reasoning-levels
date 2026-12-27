/** Everything in the room that answers when it is clicked. */
import type { Engine } from "./engine";
import type { Place } from "./ground";
import { LARGER, Vector3 } from "./space";

export type Spot = {
  id: string;
  name: string;
  /** What a click does, written as a short invitation. */
  does: string | ((room: Engine) => string);
  /** The middle and half the size of the box that can be clicked. */
  at: Vector3;
  size: [number, number, number];
  /** Seen from inside, from the balcony, or from both. */
  from?: "room" | "balcony" | "both";
  act: (room: Engine) => void;
};

const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
const DESK: Place = { x: 2.62, z: 0.62 };
const TABLE: Place = { x: 0, z: 0.45 };

/** Walks to a print and bends down to read it. */
const read = (stand: Place, eye: Vector3, target: Vector3, fov: number, then?: (room: Engine) => void) => (room: Engine) =>
  room.visitor.go(stand, target, () => {
    room.visitor.take("leaning", eye, fov, target);
    room.sound.play("paper", { at: target });
    then?.(room);
  });
const say = (words: string) => (room: Engine) => room.say(words);

/** Walks to something and touches it. */
const touch = (stand: Place, point: Vector3, then: (room: Engine) => void, along?: Vector3) => (room: Engine) =>
  room.visitor.go(stand, point, () => room.visitor.touch(point, () => then(room), along));

/** Bends over the open guest register, where the visitor's own name may stand by now. */
const register = (then?: (room: Engine) => void) => read(DESK, at(2.99, 1.27, 1.02), at(3.24, 0.78, 1.02), 40, then);
export const readRegister = register();

const giant = at(0, 0, 0);

export const SPOTS: Spot[] = [
  {
    id: "button", name: "The red button", does: (room) => (room.storm.running ? "Still winding itself up" : "Press it"),
    at: at(0, 0.806, 1.12), size: [0.034, 0.034, 0.03], from: "room",
    act: (room) => {
      if (room.storm.running) return room.say("The button is still down. It comes back up when the clock has changed its mind.");
      room.visitor.go(TABLE, at(0, 0.82, 1.13), () => room.visitor.touch(at(0, 0.808, 1.108), () => room.storm.press(), at(0, -0.12, 1), 0.2));
    },
  },
  {
    id: "switch", name: "Light switch", does: (room) => (room.lampOn ? "Turn off the lamps" : "Turn on the lamps"),
    at: at(3.56, 1.24, -1.14), size: [0.06, 0.11, 0.08], from: "room",
    act: touch({ x: 2.98, z: -1.14 }, at(3.535, 1.24, -1.14), (room) => {
      room.switchLamps();
      // two steps back, to see what that did to the room; the switch stays in sight
      room.after(0.6, () => room.visitor.idle && room.visitor.go({ x: 2.2, z: -2.2 }, at(3.0, 2.1, 1.2)));
    }, at(1, 0, 0)),
  },
  {
    id: "globe", name: "The snow globe", does: "Step inside",
    at: at(0, 0.93, 1.35), size: [0.21, 0.2, 0.21], from: "room",
    act: (room) => {
      const { x, z } = room.visitor.at;
      const a = Math.atan2(x, z - 1.35);
      room.visitor.go({ x: Math.sin(a) * 0.92, z: 1.35 + Math.cos(a) * 0.92 }, at(0, 0.93, 1.35), () => room.dive(true));
    },
  },
  {
    id: "giant", name: "Somebody very large", does: "It is you. Go back up", at: giant, size: [15, 15, 15], from: "both",
    act: (room) => room.dive(false),
  },
  {
    id: "balcony", name: "The balcony", does: "Step out", at: at(0, 1.2, 3.12), size: [0.85, 1.2, 0.12], from: "room",
    act: (room) => room.visitor.go({ x: 0, z: 4.4 }, at(-0.6, room.storm.festive ? 3.3 : 0.4, 9)),
  },
  {
    id: "inside", name: "The room", does: "Go back inside", at: at(0, 1.2, 3.2), size: [0.85, 1.2, 0.12], from: "balcony",
    act: (room) => room.visitor.go({ x: 0.95, z: 2.1 }, at(-0.5, 1.3, -2.5)),
  },
  {
    id: "register", name: "Guest register", does: "Book this room", at: at(3.23, 0.8, 1.02), size: [0.17, 0.04, 0.24], from: "room",
    act: register((room) => room.openDesk("book")),
  },
  {
    id: "bell", name: "Reception bell", does: "Ring", at: at(3.15, 0.81, 1.39), size: [0.05, 0.045, 0.05], from: "room",
    act: touch({ x: 2.62, z: 1.64 }, at(3.15, 0.846, 1.39), (room) => {
      room.sound.play("bell", { at: at(3.15, 0.81, 1.39) });
      room.things.hop("bell", 0.008);
      room.say("Reception is always open. It is also always this book.");
      room.after(0.9, () => room.openDesk("book"));
    }, at(0.45, -1, -0.25)),
  },
  {
    id: "telephone", name: "Telephone", does: "Change or cancel a stay", at: at(3.34, 0.86, 0.58), size: [0.11, 0.09, 0.11], from: "room",
    act: touch(DESK, at(3.32, 0.92, 0.58), (room) => { room.sound.play("telephone", { at: at(3.34, 0.86, 0.58) }); room.after(0.5, () => room.openDesk("stays")); }),
  },
  {
    id: "letter", name: "A letter", does: "Read it", at: at(3.4, 0.79, 1.5), size: [0.12, 0.03, 0.17], from: "room",
    act: read({ x: 2.62, z: 1.64 }, at(3.21, 1.17, 1.362), at(3.352, 0.78, 1.365), 38),
  },
  {
    id: "calendar", name: "Calendar", does: "See which nights are free", at: at(3.58, 1.44, 1.03), size: [0.05, 0.12, 0.1], from: "room",
    act: (room) => room.visitor.go(DESK, at(3.6, 1.44, 1.03), () => room.openDesk("book")),
  },
  {
    id: "notice", name: "In case of shaking", does: "Read it", at: at(3.55, 1.29, -2), size: [0.05, 0.16, 0.13], from: "room",
    act: read({ x: 2.9, z: -2 }, at(3.03, 1.3, -2), at(3.56, 1.285, -2), 36),
  },
  {
    id: "corridor", name: "Door to the corridor", does: "Knock", at: at(3.58, 1.0, -2), size: [0.06, 1.0, 0.45], from: "room",
    act: touch({ x: 2.98, z: -2.05 }, at(3.55, 1.5, -2.12), (room) => {
      room.sound.play("knock", { at: at(3.6, 1.4, -2) });
      room.after(1.9, () => room.sound.play("knock", { far: true }));
      room.say("Locked. Behind it there is only a small step and two storeys of fresh air. Somebody knocks back, though.");
    }, at(1, 0, 0)),
  },
  {
    id: "hanger", name: "A sign on the globe", does: "Read it", at: at(0.0616, 0.8, 1.115), size: [0.022, 0.04, 0.02], from: "room",
    act: read(TABLE, at(0.075, 0.885, 0.86), at(0.0625, 0.799, 1.115), 21),
  },
  {
    id: "plaque", name: "A brass plate", does: "Read it", at: at(-0.088, 0.806, 1.14), size: [0.05, 0.016, 0.03], from: "room",
    act: read(TABLE, at(-0.17, 0.87, 0.9), at(-0.088, 0.806, 1.145), 24),
  },
  {
    id: "pig", name: "A lucky pig", does: "Rub its nose", at: at(0.345, 0.807, 1.135), size: [0.06, 0.06, 0.07], from: "room",
    act: touch(TABLE, at(0.31, 0.83, 1.05), (room) => {
      room.things.hop("pig", 0.05, 0.5);
      room.sound.play("squeak", { at: at(0.345, 0.807, 1.135) });
      room.say("Marzipan, freshly made in 1888. You have a little more luck now.");
    }),
  },
  {
    id: "coupes", name: "Champagne", does: "Clink", at: at(-0.405, 0.81, 1.29), size: [0.08, 0.07, 0.16], from: "room",
    act: touch(TABLE, at(-0.37, 0.84, 1.14), (room) => {
      room.sound.play("clink", { at: at(-0.4, 0.84, 1.25) });
      room.things.hop("coupe1", 0.02, 0.1);
      room.after(0.75, () => room.sound.play("clink", { far: true }));
      room.say("To the ones above and the ones below.");
    }),
  },
  {
    id: "key", name: "Your key", does: "See your stays", at: at(0.0675, 0.75, 0.93), size: [0.08, 0.02, 0.05], from: "room",
    act: touch(TABLE, at(0.07, 0.75, 0.92), (room) => { room.sound.play("keys", { at: at(0.07, 0.75, 0.93) }); room.openDesk("stays"); }),
  },
  {
    id: "clock", name: "The moon", does: "Ask what time it is", at: at(0, 2.55, -2.95), size: [0.42, 0.42, 0.06], from: "room",
    act: (room) => {
      room.visitor.stop();
      room.visitor.face(at(0, 2.55, -2.95));
      room.sound.play("chime", { at: at(0, 2.55, -2.9) });
      room.say(room.storm.running ? "Midnight, for once." : "Five to twelve. It is nearly always five to twelve in here, until somebody shakes the globe.");
    },
  },
  {
    id: "gramophone", name: "Gramophone", does: (room) => (room.things.playing ? "Lift the needle" : "Play the waltz"), at: at(-3.2, 1.0, 2.28), size: [0.32, 0.45, 0.32], from: "room",
    act: touch({ x: -2.66, z: 1.84 }, at(-3.08, 0.95, 2.18), (room) => room.playRecord()),
  },
  {
    id: "fire", name: "The fire", does: "Stir it", at: at(-3.55, 0.45, -0.6), size: [0.2, 0.45, 0.5], from: "room",
    act: touch({ x: -2.86, z: -0.86 }, at(-3.34, 0.5, -0.62), (room) => room.stirFire()),
  },
  {
    id: "photo", name: "A photograph", does: "Look closer", at: at(-3.49, 1.135, -0.96), size: [0.05, 0.1, 0.09], from: "room",
    act: read({ x: -2.86, z: -0.95 }, at(-3.14, 1.2, -0.915), at(-3.5, 1.13, -0.962), 32),
  },
  {
    id: "armchair", name: "Armchair", does: "Sit by the fire", at: at(-1.98, 0.6, 0.62), size: [0.42, 0.6, 0.42], from: "room",
    act: (room) => room.visitor.go({ x: -2.28, z: 0.04 }, null, () => {
      room.visitor.take("sitting", at(-1.96, 1.17, 0.64), 66, at(-3.6, 0.75, -0.6));
      room.sound.play("rustle", { at: at(-1.98, 0.5, 0.62) });
    }),
  },
  {
    id: "bed", name: "The bed", does: "Lie down", at: at(0, 0.65, -1.85), size: [1.05, 0.3, 1.1], from: "room",
    act: (room) => room.visitor.go({ x: room.visitor.at.x < 0 ? -1.34 : 1.34, z: -1.3 }, null, () => {
      room.visitor.take("lying", at(0, 1.03, -2.2), 78, { yaw: Math.PI, pitch: 0.86 });
      room.sound.play("rustle", { at: at(0, 0.6, -2) });
      if (room.lampOn) room.say("With the lamps off, you could see the stars from here.");
    }),
  },
  {
    id: "suitcase", name: "A suitcase", does: "Look closer", at: at(3.44, 0.24, -0.42), size: [0.12, 0.25, 0.34], from: "room",
    act: read({ x: 2.72, z: -0.42 }, at(2.86, 0.62, -0.42), at(3.36, 0.2, -0.42), 36),
  },
  {
    id: "balloons", name: "Balloons", does: "Give them a push", at: at(2.54, 2.12, 2.3), size: [0.5, 0.5, 0.4], from: "room",
    act: (room) => room.visitor.go({ x: 1.95, z: 1.92 }, at(2.5, 1.95, 2.3), () => room.visitor.touch(at(2.3, 1.85, 2.3), () => {
      room.things.nudge("balloons", 0.12, -0.35);
      room.sound.play("rubber", { at: at(2.5, 2, 2.3) });
    })),
  },
  {
    id: "wardrobe", name: "Wardrobe", does: "Knock on wood", at: at(-3.3, 1.0, -2.23), size: [0.32, 1.0, 0.6], from: "room",
    act: touch({ x: -2.62, z: -2.23 }, at(-3.06, 1.35, -2.2), (room) => {
      room.sound.play("knock", { at: at(-3.2, 1.2, -2.2) });
      room.say("Full of winter coats. There used to be a way through at the back, but the management has had it papered over.");
    }, at(-1, 0, 0)),
  },
  {
    id: "books", name: "Books", does: "Look closer", at: at(-2.95, 0.64, 1.14), size: [0.12, 0.12, 0.14], from: "room",
    act: read({ x: -2.42, z: 1.36 }, at(-2.66, 1.0, 1.2), at(-2.94, 0.63, 1.143), 40, say("Gulliver’s Travels, and The Snow Queen underneath. Somebody chose these with care.")),
  },
  {
    id: "snowman", name: "The snowman", does: "Wave", at: at(3.35, -1.6, 6.35), size: [0.5, 1.1, 0.5], from: "balcony",
    act: (room) => room.visitor.go({ x: 1.9, z: 4.42 }, at(3.35, -1.45, 6.35), () => {
      room.visitor.take("leaning", at(1.95, 1.42, 4.98), 52, at(3.33, -1.35, 6.33));
      room.after(0.9, () => room.wave());
      room.after(2.1, () => {
        room.things.hop("snowman_hat", 0.22, 0.6);
        room.sound.play("rubber", { at: at(3.35, -0.6, 6.35) });
      });
    }),
  },
  {
    id: "cold bottle", name: "A bottle in the snow", does: "Look closer", at: at(-1.25, 0.2, 4.54), size: [0.25, 0.2, 0.14], from: "balcony",
    act: read({ x: -1.25, z: 4.0 }, at(-1.2, 0.85, 4.12), at(-1.27, 0.2, 4.55), 40, say("“Lawine”. The label says: do not shake.")),
  },
];

/** Moves the box of the giant to wherever its head is. */
export function placeGiant(eye: Vector3) {
  giant.copy(eye).applyMatrix4(LARGER);
}

/** The first thing a line of sight hits. Far away things are a little easier to hit than they look. */
export function pick(eye: Vector3, ray: Vector3, outside: boolean): { spot: Spot; far: number } | null {
  let found: { spot: Spot; far: number } | null = null;
  for (const spot of SPOTS) {
    if (spot.from !== "both" && (spot.from === "balcony") !== outside) continue;
    const extra = 0.006 + 0.010 * eye.distanceTo(spot.at) * (spot.id === "giant" ? 0 : 1);
    let near = 0, far = Infinity;
    for (const [axis, half] of [["x", 0], ["y", 1], ["z", 2]] as const) {
      const a = (spot.at[axis] - spot.size[half] - extra - eye[axis]) / ray[axis], b = (spot.at[axis] + spot.size[half] + extra - eye[axis]) / ray[axis];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    }
    if (near > far || near <= 0) continue;
    if (!found || near < found.far) found = { spot, far: near };
  }
  return found;
}
