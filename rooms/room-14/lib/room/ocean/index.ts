/*
 * Everything outside the window.
 *
 * The parts own their geometry and shaders; this file owns the shared clock,
 * the adapting eye, the knocks on the glass and the arrival of the neighbour.
 */
import * as THREE from "three";
import type { Ocean } from "../types";
import { createAngler } from "./angler";
import { createBackdrop } from "./backdrop";
import { createShared, type FrameState, type Part, type Quality } from "./common";
import { createFish } from "./fish";
import { createFlora } from "./flora";
import { createHotel } from "./hotel";
import { createJellyfish } from "./jellyfish";
import { createLayout } from "./layout";
import { createOctopus } from "./octopus";
import { createParticles } from "./particles";
import { createSeabed } from "./seabed";
import { createShuttle } from "./shuttle";
import { createSiphonophore } from "./siphonophore";

export function createOcean(options: { quality: Quality }): Ocean {
  const { quality } = options;
  const shared = createShared();
  const layout = createLayout(quality);

  const parts: Part[] = [
    createBackdrop(shared, quality),
    createSeabed(shared, layout, quality),
    createFlora(shared, layout, quality),
    createHotel(shared),
    createFish(shared, quality),
    createJellyfish(shared, quality),
    createSiphonophore(shared, quality),
    createAngler(shared),
    createOctopus(shared),
    createShuttle(shared),
    createParticles(shared, quality),
  ];

  const group = new THREE.Group();
  group.name = "ocean";
  for (const part of parts) group.add(...part.objects);

  let targetDark = 0;
  let targetPresence = 0;
  const state: FrameState = { dark: 0, lamp: 1, presence: 0 };
  let nextTap = 0;
  const knock = new THREE.Vector3();

  const approach = (value: number, target: number, rate: number, dt: number) => {
    const next = value + (target - value) * (1 - Math.exp(-rate * dt));
    return Math.abs(next - target) < 0.0005 ? target : next;
  };

  return {
    group,

    update(dt, elapsed) {
      // a negative or NaN dt freezes a frame instead of poisoning the state
      const step = dt > 0 ? Math.min(dt, 0.1) : 0;
      // eyes open slowly to the dark and are dazzled quickly by the lamps
      state.dark = approach(state.dark, targetDark, targetDark > state.dark ? 1.6 : 3.5, step);
      state.lamp = approach(state.lamp, 1 - targetDark, 6, step);
      state.presence = approach(state.presence, targetPresence, 2.2, step);

      shared.uTime.value = elapsed;
      shared.uDark.value = state.dark;
      shared.uLamp.value = state.lamp;
      shared.uPresence.value = state.presence;
      shared.uSwirl.value += step * state.presence * 0.85;
      const taps = shared.uTaps.value;
      for (let i = 0; i < taps.length; i++) taps[i].w = Math.min(1000, taps[i].w + step);

      for (let i = 0; i < parts.length; i++) parts[i].update?.(step, elapsed, state);
    },

    setDarkness(darkness) {
      targetDark = THREE.MathUtils.clamp(darkness, 0, 1);
    },

    tap(worldPoint) {
      // the knock is felt just outside the glass
      const z = Math.min(worldPoint.z, -4.55);
      shared.uTaps.value[nextTap].set(worldPoint.x, worldPoint.y, z, 0);
      nextTap = (nextTap + 1) % shared.uTaps.value.length;
      knock.set(worldPoint.x, worldPoint.y, z);
      for (const part of parts) part.tap?.(knock);
    },

    setPresence(presence) {
      targetPresence = THREE.MathUtils.clamp(presence, 0, 1);
    },

    dispose() {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      group.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        materials.add(object.material as THREE.Material);
      });
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      group.clear();
      group.removeFromParent();
    },
  };
}
