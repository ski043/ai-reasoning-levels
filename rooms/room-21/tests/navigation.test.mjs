import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera } from "three";
import { onFloor, home, route, seats, walking, windowView } from "../app/suite/walk.ts";

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

const free = (point) => onFloor(point, 0.003);
test("all four guided views are reachable from the open floor", () => {
  let checked = 0;
  const targets = [home, windowView, seats.bed.entry, seats.chair.entry];
  for (let x = -3.58; x < 3.59; x += 0.095) {
    for (let z = -2.78; z < 3.57; z += 0.095) {
      const start = { x, z };
      if (!onFloor(start)) continue;
      for (const end of targets) {
        const path = route(start, end);
        assert.equal(path[0], start);
        assert.equal(path.at(-1), end);
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          const steps = Math.ceil(distance(a, b) / 0.024);
          for (let j = 1; j <= steps; j++) {
            const p = { x: a.x + ((b.x - a.x) * j) / steps, z: a.z + ((b.z - a.z) * j) / steps };
            if (!free(p)) assert.fail("Obstructed route " + JSON.stringify({ path, p }));
          }
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 10000);
});

function visit(t, reduced = false) {
  t.mock.method(globalThis, "matchMedia", () => ({ matches: reduced }));
  const camera = new PerspectiveCamera(54, 1.6, 0.035, 130);
  const walk = walking(camera);
  function advance(seconds) {
    for (let i = 0; i < seconds * 60; i++) {
      walk.move(1 / 60);
      assert.ok(camera.matrixWorld.elements.every(Number.isFinite));
      assert.ok(camera.position.y > 1.15 && camera.position.y < 1.63);
    }
  }
  function at(target) {
    assert.ok(distance(camera.position, target) < 0.0001);
    assert.ok(Math.abs(camera.position.y - target.y) < 0.006);
  }
  return { camera, walk, advance, at };
}

globalThis.matchMedia = () => ({ matches: false });

test("short taps, seated navigation and returning to the aisle", (t) => {
  const { camera, walk, advance, at } = visit(t);
  at(home);
  walk.press("KeyW");
  walk.lift("KeyW");
  advance(0.5);
  assert.ok(distance(home, camera.position) > 0.08);
  for (const place of ["bed", "chair", "bed"]) {
    walk.sit(place);
    advance(2.3);
    at(seats[place].view);
    walk.look(1.43, -0.7);
    advance(0.5);
    walk.aimAtWindow();
    advance(1);
    at(seats[place].view);
    assert.equal(walk.activeSeat(), place);
  }
  walk.press("KeyW");
  walk.lift("KeyW");
  advance(2);
  assert.equal(walk.activeSeat(), null);
  assert.ok(free(camera.position));
  walk.go(windowView);
  advance(2.3);
  at(windowView);
  assert.ok(walk.atGlass());
  walk.go(home);
  advance(2.3);
  at(home);
});

test("interrupted approaches do not strand a guest inside furniture", (t) => {
  const { camera, walk, advance, at } = visit(t);
  for (const place of ["bed", "chair"]) {
    for (const fraction of [0.2, 0.48, 0.77, 0.96, 1.25, 1.6, 2.1]) {
      walk.sit(place);
      advance(fraction);
      walk.look(0.5, 0.25);
      walk.stand();
      advance(2.3);
      assert.equal(walk.activeSeat(), null);
      assert.ok(free(camera.position));
      walk.sit(place);
      advance(fraction);
      walk.go(windowView);
      advance(2.3);
      at(windowView);
    }
  }
  for (const key of ["KeyD", "KeyW", "KeyA", "KeyS"]) {
    walk.press(key);
    walk.press("ShiftLeft");
    for (let i = 0; i < 100; i++) {
      walk.move(0.08);
      assert.ok(free(camera.position));
    }
    walk.release();
  }
});

test("tight corners along the desk, bar and lamp keep a clear way out", (t) => {
  const { walk, camera, advance } = visit(t);
  const corners = [
    { x: 3.59, z: -2.091 },
    { x: 3.59, z: 2.935 },
    { x: 3.09, z: -2.194 },
  ];
  for (const p of corners) {
    assert.ok(onFloor(p));
    for (const end of [home, windowView, seats.bed.entry, seats.chair.entry]) {
      const path = route(p, end);
      for (let j = 1; j < path.length; j++) {
        const a = path[j - 1],
          b = path[j];
        for (let k = 0; k <= 300; k++)
          assert.ok(free({ x: a.x + ((b.x - a.x) * k) / 300, z: a.z + ((b.z - a.z) * k) / 300 }));
      }
    }
  }
  let seed = 731;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let j = 0; j < 360; j++) {
    walk.press("KeyW");
    if (rand() < 0.66) walk.press("ShiftLeft");
    walk.look((rand() - 0.5) * 6.28, (rand() - 0.5) * 2);
    for (let i = 0; i < 93; i++) {
      walk.move(0.01 + rand() * 0.07);
      assert.ok(free(camera.position));
    }
    walk.release();
    if (j % 26 === 25) {
      walk.go(rand() < 0.5 ? home : windowView);
      advance(2.3);
    }
  }
});

test("reduced motion visits the window and seats without an animated glide", (t) => {
  const { walk, at } = visit(t, true);
  walk.go(windowView);
  walk.move(0.016);
  at(windowView);
  walk.sit("chair");
  walk.move(0.016);
  at(seats.chair.view);
});
