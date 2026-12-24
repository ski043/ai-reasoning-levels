import * as THREE from "three";

export const home = { x: 0.96, y: 1.606, z: 3.027, yaw: 0.238, pitch: -0.068 };
export const windowView = { x: 0.02, y: 1.55, z: -2.267, yaw: 0.077, pitch: 0.062 };
export type Pose = typeof home;
export type Seat = "bed" | "chair";
export const seats = {
  bed: {
    entry: { x: -0.286, z: 0.328 },
    view: { x: -2.39, y: 1.234, z: 0.304, yaw: -0.415, pitch: -0.036 },
  },
  chair: {
    entry: { x: 1.414, z: -1.06 },
    view: { x: 2.361, y: 1.271, z: -1.399, yaw: 1.974, pitch: -0.218 },
  },
};
const { clamp, damp, lerp } = THREE.MathUtils;

const walls = { left: -3.59, right: 3.59, front: -2.791, back: 3.574 };
const furniture = [
  // Each footprint has two opposite corners and a radius for the visitor.
  [-3.84, -1.54, -0.642, 1.01, 0.189], // bed
  [-3.82, -2.61, -2.871, -1.74, 0.197],
  [-3.83, 1.266, -2.871, 2.061, 0.184],
  [1.32, -0.113, 1.32, -0.113, 0.798],
  [2.413, -1.508, 2.413, -1.508, 0.95],
  [3.24, -1.749, 3.91, -0.044, 0.236],
  [3.26, -1.69, 3.26, -1.69, 0.518],
  [3.29, -0.614, 3.29, -0.614, 0.585],
  [2.99, -0.072, 3.9, 2.714, 0.213],
  [2.73, 1.136, 2.73, 1.136, 0.467],
  [1.53, 3.25, 3.574, 4.15, 0.19],
  [-3.9, 3.22, -1.736, 4.15, 0.194],
  [-3.402, 2.595, -3.402, 2.595, 0.577],
];
type Point = Pick<Pose, "x" | "z">;
export function onFloor({ x, z }: Point, tolerance = 0.00001) {
  if (x < walls.left || x > walls.right || z < walls.front || z > walls.back) return false;
  for (const [x1, z1, x2, z2, r] of furniture) {
    const dx = x - clamp(x, x1, x2),
      dz = z - clamp(z, z1, z2);
    if (dx * dx + dz * dz < (r - tolerance) ** 2) return false;
  }
  return true;
}
function constrain(point: Point) {
  for (let pass = 0; pass < 3; pass++) {
    for (const [x1, z1, x2, z2, r] of furniture) {
      const dx = point.x - clamp(point.x, x1, x2),
        dz = point.z - clamp(point.z, z1, z2);
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 === 0) {
        const nearest = Math.min(point.x - x1, x2 - point.x, point.z - z1, z2 - point.z);
        if (nearest === point.x - x1) point.x = x1 - r;
        else if (nearest === x2 - point.x) point.x = x2 + r;
        else if (nearest === point.z - z1) point.z = z1 - r;
        else point.z = z2 + r;
        continue;
      }
      const k = r / Math.sqrt(d2) - 1;
      point.x += dx * k;
      point.z += dz * k;
    }
    point.x = clamp(point.x, walls.left, walls.right);
    point.z = clamp(point.z, walls.front, walls.back);
  }
}
const separation = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
function lineIsClear(a: Point, b: Point) {
  const count = Math.ceil(separation(a, b) / 0.049);
  for (let i = 1; i < count; i++) {
    const k = i / count;
    const p = { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k) };
    if (!onFloor(p, 0.001)) return false;
  }
  return true;
}

// Short sight lines across the aisle and around the furniture make the
// guided move to the window usable from either end of the suite.
export function route(a: Point, b: Point) {
  if (lineIsClear(a, b)) return [a, b];
  const nodes = [
    a,
    b,
    ...[
      [0, 2.55],
      [0, 0.863],
      [0, -1.47],
      [0, -2.52],
      [-0.29, -1.948],
      [-2.5, -2.55],
      [-0.294, 1.452],
      [-2.42, 2.591],
      [1.95, 2.796],
      [1.97, 1.091],
      [1.51, 0.88],
      [1.307, -2.649],
      [2.53, -2.648],
      [2.52, 0.366],
      [2.54, -0.352],
      [0.784, -1.26],
      [3.579, -2.663],
      [3.065, -2.712],
      [2.34, 2.984],
    ].map(([x, z]) => ({ x, z })),
  ];
  const cost = nodes.map((_, i) => (i === 0 ? 0 : Infinity)),
    visited = new Set<number>();
  const from = nodes.map(() => -1);
  while (visited.size < nodes.length) {
    let next = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (!visited.has(i) && cost[i] < (next < 0 ? Infinity : cost[next])) next = i;
    }
    if (next === 1 || next < 0) break;
    visited.add(next);
    for (let j = 1; j < nodes.length; j++) {
      const total = cost[next] + separation(nodes[next], nodes[j]);
      if (visited.has(j) || total >= cost[j] || !lineIsClear(nodes[next], nodes[j])) continue;
      cost[j] = total;
      from[j] = next;
    }
  }
  if (from[1] < 0) return [a, b];
  const points = [b];
  for (let j = from[1]; j >= 0; j = from[j]) points.unshift(nodes[j]);
  return points;
}
const shortestAngle = (theta: number) => Math.atan2(Math.sin(theta), Math.cos(theta));

export function walking(camera: THREE.PerspectiveCamera) {
  const keys = new Set<string>();
  const taps = new Map<string, number>();
  const pose = { ...home };
  let yaw = pose.yaw,
    pitch = pose.pitch;
  let zoom = 0,
    targetZoom = 0;
  let velocityX = 0,
    velocityZ = 0;
  let pitchOffset = 0;
  let seat: Seat | null = null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  camera.rotation.order = "YXZ";
  let flight:
    | {
        start: Pose;
        target: Pose;
        points: Point[];
        total: number;
        elapsed: number;
        duration: number;
        zoom: number;
        departure: Seat | null;
        arrival: Seat | null;
        freeLook: boolean;
      }
    | undefined;

  function press(code: string) {
    // Even a down/up pair between two animation frames should take a step.
    if (!keys.has(code)) taps.set(code, 0.062);
    keys.add(code);
  }
  function release() {
    keys.clear();
    taps.clear();
    velocityX = velocityZ = 0;
  }
  function go(target: Pose, arrival: Seat | null = null, keepKeys = false) {
    if (!keepKeys) release();
    const start = { ...pose };
    // A seated view is reached via the open floor at the edge of the seat.
    // Only the short final segment may enter the furniture footprint.
    const points =
      seat && seat === arrival
        ? [start, target]
        : [
            ...(seat ? [start] : []),
            ...route(seat ? seats[seat].entry : start, arrival ? seats[arrival].entry : target),
            ...(arrival ? [target] : []),
          ];
    const total = points.slice(1).reduce((sum, p, i) => sum + separation(points[i], p), 0);
    flight = {
      start,
      target,
      points,
      total,
      elapsed: 0,
      zoom,
      arrival,
      departure: seat,
      freeLook: false,
      duration: reduce.matches ? 0.001 : Math.min(2.16, 0.81 + total * 0.17),
    };
    targetZoom = 0;
  }
  function cancel() {
    if (!flight) return;
    if (seat) {
      flight.freeLook = true;
      return;
    }
    flight = undefined;
    yaw = pose.yaw;
    pitch = pose.pitch;
  }
  function activeSeat() {
    return flight ? flight.arrival : seat;
  }
  function stand() {
    if (seat) go({ ...pose, ...seats[seat].entry, y: home.y }, null, true);
    else if (flight?.arrival) cancel();
  }
  function look(dx: number, dy: number) {
    cancel();
    yaw += dx;
    pitch = clamp(pitch + dy, -1.36, 1.37);
  }
  function move(dt: number) {
    const motion = (code: string) => Number(keys.has(code) || taps.has(code));
    const turn = motion("ArrowLeft") - motion("ArrowRight");
    const tilt = motion("ArrowUp") - motion("ArrowDown");
    const z = motion("KeyW") - motion("KeyS");
    const x = motion("KeyD") - motion("KeyA");
    for (const [code, left] of taps) {
      if (left <= dt) taps.delete(code);
      else taps.set(code, left - dt);
    }
    if ((x || z) && activeSeat()) stand();
    if (turn || tilt || ((x || z) && !seat)) look(turn * dt * 1.46, tilt * dt * 1.11);
    if (flight) {
      const { target, start, points, total, duration } = flight;
      flight.elapsed += dt;
      const u = clamp(flight.elapsed / duration, 0, 1),
        t = u * u * (3 - 2 * u);
      let along = t * total;
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1],
          b = points[j],
          span = separation(a, b);
        if (along > span && j < points.length - 1) {
          along -= span;
          continue;
        }
        const f = span > 0 ? clamp(along / span, 0, 1) : 1;
        seat =
          j === points.length - 1 && flight.arrival ? flight.arrival : j === 1 ? flight.departure : null;
        pose.x = lerp(a.x, b.x, f);
        pose.z = lerp(a.z, b.z, f);
        pose.y =
          flight.arrival || flight.departure
            ? lerp(j === 1 ? start.y : home.y, j === points.length - 1 ? target.y : home.y, f)
            : lerp(start.y, target.y, t);
        break;
      }
      if (!flight.freeLook) {
        pose.yaw = yaw = start.yaw + shortestAngle(target.yaw - start.yaw) * t;
        pose.pitch = pitch = lerp(start.pitch, target.pitch, t);
      } else {
        pose.yaw = damp(pose.yaw, yaw, 21, dt);
        pose.pitch = damp(pose.pitch, pitch, 21, dt);
      }
      zoom = lerp(flight.zoom, 0, t);
      if (u >= 1) {
        seat = flight.arrival;
        flight = undefined;
      }
    } else {
      if (!seat && (x || z)) pose.y = damp(pose.y, home.y, 7, dt);
      const speed =
        (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 2.78 : 1.64) / Math.max(1, Math.hypot(x, z));
      pose.yaw = damp(pose.yaw, yaw, 21, dt);
      pose.pitch = damp(pose.pitch, pitch, 21, dt);
      zoom = damp(zoom, targetZoom, 12, dt);
      const s = Math.sin(pose.yaw),
        c = Math.cos(pose.yaw);
      velocityX = damp(velocityX, (x * c - z * s) * speed, 13, dt);
      velocityZ = damp(velocityZ, (-z * c - x * s) * speed, 13, dt);
      // Integrate in short steps so a slow frame cannot jump a collision.
      const count = Math.max(1, Math.ceil((Math.hypot(velocityX, velocityZ) * dt) / 0.055));
      for (let i = 0; !seat && i < count; i++) {
        const x = pose.x,
          z = pose.z;
        pose.x += (velocityX * dt) / count;
        pose.z += (velocityZ * dt) / count;
        constrain(pose);
        // In a tight corner, sliding off one object can push into another.
        // Keep a clear axis of movement or stay on the last safe point.
        if (!onFloor(pose)) {
          const nextZ = pose.z;
          pose.z = z;
          if (onFloor(pose)) continue;
          pose.x = x;
          pose.z = nextZ;
          if (!onFloor(pose)) pose.z = z;
        }
      }
    }
    // A wider vertical field of view by the glass makes the reef visible
    // below the sill without changing the user's pitch.
    const near = 1 - THREE.MathUtils.smoothstep(pose.z, -2.3, 0.37);
    const fov = clamp(54 + (1.6 - camera.aspect) * 16, 51, 79) + near * 9 + zoom;
    pitchOffset = damp(pitchOffset, Math.hypot(velocityX, velocityZ) > 0.18 ? 0.003 : 0, 9, dt);
    camera.position.set(
      pose.x,
      pose.y + (reduce.matches ? 0 : pitchOffset * Math.sin(performance.now() * 0.009)),
      pose.z,
    );
    camera.rotation.set(pose.pitch, pose.yaw, 0);
    if (Math.abs(camera.fov - fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
  move(0);
  return {
    move,
    press,
    lift: (code: string) => keys.delete(code),
    release,
    look,
    go,
    activeSeat,
    stand,
    sit(where: Seat) {
      go(seats[where].view, where);
    },
    zoom(delta: number) {
      cancel();
      targetZoom = clamp(targetZoom + delta, -19, 9);
    },
    atGlass() {
      return (flight?.target.z ?? pose.z) < -1.54;
    },
    aimAtWindow() {
      if (flight?.target === windowView) return;
      const target = flight?.target ?? pose;
      const a = Math.atan2(target.x + 0.17, target.z + 4.637);
      if (Math.abs(shortestAngle(target.yaw - a)) > 0.41 || Math.abs(target.pitch) > 0.269) {
        go({ ...target, yaw: a, pitch: 0.046 }, activeSeat());
      }
    },
  };
}
