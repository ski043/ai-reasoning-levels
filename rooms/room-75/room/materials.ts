/** Shared materials for the whole suite and its balcony. */
import * as THREE from "three";
import * as tex from "./textures";

const std = (params: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(params);

export function createMaterials() {
  const floorTex = tex.floorBoards();
  const brickTex = tex.brickWork();
  const paperTex = tex.wallpaper();
  const walnutTex = tex.timber([84, 51, 31], 13);
  const panelTex = tex.timber([70, 42, 27], 17, 4);
  const ceilingTex = tex.timber([92, 62, 40], 19, 6);
  const oakTex = tex.timber([150, 108, 68], 29);
  const oxblood = tex.leather([102, 34, 30]);
  const cloth = tex.weave();
  const stoneTex = tex.stone();
  const snowTex = tex.snow();

  const linenNormal = cloth.clone();
  linenNormal.repeat.set(5, 5);

  return {
    floor: std({ ...floorTex, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.7, 0.7) }),
    brick: std({ ...brickTex, roughness: 0.92 }),
    wallpaper: std({ ...paperTex, roughness: 1, metalness: 0.06 }),
    walnut: std({ ...walnutTex, roughness: 0.42 }),
    walnutDark: std({ ...walnutTex, color: 0x8a7468, roughness: 0.5 }),
    panel: std({ ...panelTex, roughness: 0.5 }),
    ceiling: std({ ...ceilingTex, roughness: 0.72 }),
    beam: std({ ...walnutTex, color: 0x6e5a4e, roughness: 0.66 }),
    oak: std({ ...oakTex, roughness: 0.55 }),
    stone: std({ ...stoneTex, roughness: 0.85 }),
    stoneDark: std({ ...stoneTex, color: 0x6a6d78, roughness: 0.9 }),
    snow: std({ ...snowTex, roughness: 0.62, emissive: 0x0b1220, normalScale: new THREE.Vector2(0.6, 0.6) }),
    brass: std({ color: 0xc9a25a, metalness: 1, roughness: 0.27 }),
    brassAged: std({ color: 0x8f7240, metalness: 1, roughness: 0.46 }),
    gold: std({ color: 0xffd27a, metalness: 1, roughness: 0.16 }),
    silver: std({ color: 0xd9dde4, metalness: 1, roughness: 0.18 }),
    iron: std({ color: 0x23242a, metalness: 0.8, roughness: 0.48 }),
    ironGilt: std({ color: 0x17161a, metalness: 0.7, roughness: 0.34 }),
    copper: std({ color: 0xb06a47, metalness: 1, roughness: 0.34 }),
    leather: std({ ...oxblood, roughness: 0.46, metalness: 0.05 }),
    velvet: new THREE.MeshPhysicalMaterial({
      color: 0x0f3b31,
      roughness: 0.92,
      sheen: 1,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color(0x4fbf9a),
      normalMap: cloth,
      normalScale: new THREE.Vector2(0.35, 0.35),
    }),
    velvetRed: new THREE.MeshPhysicalMaterial({
      color: 0x5b0f1b,
      roughness: 0.9,
      sheen: 1,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color(0xd9576a),
      normalMap: cloth,
      normalScale: new THREE.Vector2(0.35, 0.35),
    }),
    linen: std({ color: 0xe9dfca, roughness: 0.95, normalMap: linenNormal, normalScale: new THREE.Vector2(0.5, 0.5) }),
    duvet: std({ color: 0xf1ead9, roughness: 0.9, normalMap: linenNormal, normalScale: new THREE.Vector2(0.4, 0.4) }),
    wool: std({ color: 0x8c2b33, roughness: 1, normalMap: linenNormal }),
    rug: std({ map: tex.clockRug(), roughness: 1, normalMap: linenNormal, normalScale: new THREE.Vector2(0.9, 0.9) }),
    ceramic: std({ color: 0xede6d8, roughness: 0.22, metalness: 0.05 }),
    paper: std({ color: 0xf0e3c4, roughness: 0.92 }),
    wax: std({ color: 0xf1e2c0, roughness: 0.55, emissive: 0x2a1604 }),
    soot: std({ color: 0x0c0a09, roughness: 1 }),
    bottle: std({ color: 0x14301c, roughness: 0.08, metalness: 0.4 }),
    crystal: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      specularIntensity: 1,
      envMapIntensity: 2.2,
    }),
    champagne: new THREE.MeshPhysicalMaterial({
      color: 0xffc257,
      roughness: 0.08,
      transparent: true,
      opacity: 0.72,
      emissive: 0x3a2200,
    }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;
