// Everything outside the suite: sky, aurora, the winter city, the clock tower,
// the hotel's own tower, snow and fireworks. See docs/DESIGN.md.
import * as THREE from 'three';
import type { Exterior, LaunchOptions, WorldContext } from '../types';
import { createAurora } from './aurora';
import { createCity } from './city';
import { makeGlowMap, planCity, type LightDot } from './cityLayout';
import { createClockTower } from './clockTower';
import { MOON_DIR } from './constants';
import { createFireworks } from './fireworks';
import { createGroundAndHills } from './ground';
import { createHotel } from './hotel';
import { createLandmarks, sunburstTiers } from './landmarks';
import { createLife } from './life';
import { createCityLights } from './lights';
import { createShared } from './shared';
import { createSky } from './sky';
import { createSnow } from './snow';
import { bakeMoon, makeNoiseTexture } from './textures';

export interface ExteriorExtras {
  /** Centre of the clock dial that faces the hotel (for the telescope). */
  clockTowerPosition: THREE.Vector3;
  /** A point in the direction of the moon, 1000 m out (for the telescope). */
  moonPosition: THREE.Vector3;
}

export function createExterior(ctx: WorldContext, opts: { year: number }): Exterior & ExteriorExtras {
  const group = new THREE.Group();
  group.name = 'exterior';
  const noise = makeNoiseTexture();
  const shared = createShared(noise);
  const moonTarget = bakeMoon(ctx.renderer);

  const plan = planCity();
  plan.tiers.unshift(...sunburstTiers());
  const extra: LightDot[] = [];
  const clock = createClockTower(shared);
  const landmarks = createLandmarks(shared, extra, opts.year);
  const hotel = createHotel(shared, extra);
  const glow = makeGlowMap(plan);
  const aurora = createAurora(shared);
  const snow = createSnow(shared);
  const life = createLife(shared, opts.year);
  const fireworks = createFireworks(shared);

  group.add(
    ...createSky(shared, moonTarget.texture),
    ...aurora.meshes,
    ...createCity(plan, shared),
    clock.group,
    ...landmarks.objects,
    ...hotel.objects,
    ...createGroundAndHills(shared, glow),
    ...createCityLights(plan, shared, extra),
    ...life.objects,
    ...snow.points,
    fireworks.group,
  );
  return {
    group,
    flash: fireworks.flash,
    clockTowerPosition: clock.facePosition,
    moonPosition: MOON_DIR.clone().multiplyScalar(1000),
    update(s) {
      shared.uTime.value = s.t;
      shared.uUnwrap.value = s.unwrap;
      shared.uGravity.value = s.gravity;
      shared.uLamps.value = s.lamps;
      shared.uStory.value = s.storySeconds;
      shared.uCelebrate.value = THREE.MathUtils.smoothstep(s.storySeconds, 0, 6) * (1 - THREE.MathUtils.smoothstep(s.storySeconds, 150, 220));
      ctx.renderer.getDrawingBufferSize(shared.uViewport.value);
      aurora.update(s.unwrap);
      snow.update(s.dt, s.t, s.gravity);
      clock.update(s.storySeconds, s.t);
      landmarks.update(s.t, s.storySeconds);
      life.update(s.t, s.storySeconds);
      fireworks.update(s.dt, s.playerPosition);
    },
    setFireworks: (level) => fireworks.setFireworks(level),
    launch: (o?: LaunchOptions) => fireworks.launch(o),
    spell: (text, position, color, size) => fireworks.spell(text, position, color, size),
    onLaunch: (cb) => fireworks.onLaunch(cb),
    onBurst: (cb) => fireworks.onBurst(cb),
    setClock: (h, m, s) => clock.setClock(h, m, s),
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) geometries.add(mesh.geometry);
        if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      noise.dispose();
      glow.dispose();
      moonTarget.dispose();
      clock.disposeExtra();
      for (const t of [...hotel.textures, ...life.textures]) t.dispose();
      group.removeFromParent();
      group.clear();
    },
  };
}
