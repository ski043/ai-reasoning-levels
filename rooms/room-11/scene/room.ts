// The cabin itself: the baked model, its two layers of light, and every part
// that moves.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { canvas, glowTexture, roomTextures, SERIF, tentacle, toTexture, welcomeCard } from "./textures";

/** Uniforms that relight the whole room. */
export const light = {
  uLampTex: { value: null as THREE.Texture | null },
  uSeaTex: { value: null as THREE.Texture | null },
  uLampColor: { value: new THREE.Color(1, 1, 1) },
  uSeaColor: { value: new THREE.Color(1, 1, 1) },
  uSpec: { value: 1 },
};

/** Teaches a standard material to blend the two baked lightmaps. */
function relightable(material: THREE.MeshStandardMaterial, scales: { lamps: number; window: number }) {
  material.lightMap = light.uLampTex.value;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, {
      uLampScale: { value: scales.lamps * Math.PI },
      uSeaScale: { value: scales.window * Math.PI },
    });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform sampler2D uLampTex, uSeaTex;
         uniform vec3 uLampColor, uSeaColor;
         uniform float uLampScale, uSeaScale, uSpec;`,
      )
      .replace(
        "#include <lights_fragment_maps>",
        `vec3 lampBake = texture2D(uLampTex, vLightMapUv).rgb;
         vec3 seaBake = texture2D(uSeaTex, vLightMapUv).rgb;
         irradiance += lampBake * lampBake * uLampScale * uLampColor + seaBake * seaBake * uSeaScale * uSeaColor;
         #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
           radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * uSpec;
         #endif`,
      )
      // the lamps' diffuse light is already in the bake; keep only their shine
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directDiffuse = vec3( 0.0 );");
  };
  material.customProgramCacheKey = () => "relightable";
}

type Look = { rough: number; metal?: number; color?: string; env?: number };

const LOOKS: Record<string, Look> = {
  floor: { rough: 0.3 },
  walnut: { rough: 0.36 },
  walnut_dark: { rough: 0.3 },
  wall: { rough: 0.85 },
  ceiling: { rough: 0.7 },
  velvet_red: { rough: 0.95 },
  velvet_teal: { rough: 0.92 },
  linen: { rough: 0.95 },
  blanket: { rough: 0.98 },
  rug: { rough: 1 },
  leather: { rough: 0.5 },
  books: { rough: 0.7 },
  paper: { rough: 0.9 },
  porcelain: { rough: 0.12, color: "#e6ebe6" },
  brass: { rough: 0.27, metal: 1, color: "#ffbe68" },
  brass_dull: { rough: 0.48, metal: 1, color: "#cc9450" },
  copper: { rough: 0.34, metal: 1, color: "#d8855f" },
  iron: { rough: 0.45, metal: 1, color: "#4b5054" },
  lens: { rough: 0.05, metal: 0.7, color: "#14272c" },
  art_chart: { rough: 0.6 },
  art_porter: { rough: 0.45 },
  art_fish: { rough: 0.6 },
  art_moon: { rough: 0.45 },
  gauge: { rough: 0.18 },
  clockface: { rough: 0.18 },
  placard_bell: { rough: 0.3, metal: 0.5 },
  placard_lamps: { rough: 0.3, metal: 0.5 },
};

export type Hotspot = "lamps" | "bell" | "register" | "card" | "gramophone" | "bed" | "window" | "portrait" | "pearls";

export const HOTSPOT_LABELS: Record<Hotspot, string> = {
  lamps: "Throw the lamp switch",
  bell: "Ring for the Night Porter",
  register: "Open the hotel register",
  card: "Read the card",
  gramophone: "Wind the gramophone",
  bed: "Lie down",
  window: "Tap the glass",
  portrait: "Employee of the Century",
  pearls: "The Porter's gifts",
};

export const PEARL_DISH = new THREE.Vector3(-1.86, 0.705, -3.75);

function brass(color = "#ffbe68", rough = 0.25) {
  return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough });
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

/** A point on the vaulted ceiling: u across (-1..1), z along the room. */
function onCeiling(u: number, z: number, inset = 0.012) {
  const t = Math.PI / 2 - u * 1.32;
  return new THREE.Vector3(Math.cos(t) * (3.6 - inset), 2.55 + Math.sin(t) * (1.3 - inset), z);
}

/** The winter sky, painted on the ceiling in something that glows. */
function constellations(glow: THREE.Texture) {
  // [name, stars as (across, along), lines]
  const figures: [[number, number][], [number, number][]][] = [
    [ // Orion
      [[-0.62, -1.7], [-0.3, -1.85], [-0.5, -1.05], [-0.45, -0.95], [-0.4, -0.85], [-0.66, -0.2], [-0.24, -0.3]],
      [[0, 2], [1, 4], [2, 3], [3, 4], [2, 5], [4, 6], [0, 1]],
    ],
    [ // the Plough
      [[0.2, -3.2], [0.34, -2.75], [0.42, -2.35], [0.44, -1.9], [0.66, -1.75], [0.68, -1.15], [0.45, -1.3]],
      [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]],
    ],
    [ // Cassiopeia
      [[-0.55, 0.7], [-0.38, 1.05], [-0.48, 1.45], [-0.25, 1.7], [-0.4, 2.15]],
      [[0, 1], [1, 2], [2, 3], [3, 4]],
    ],
    [ // Cygnus
      [[0.45, 0.5], [0.45, 1.15], [0.45, 1.75], [0.45, 2.6], [0.12, 1.2], [0.75, 1.1]],
      [[0, 1], [1, 2], [2, 3], [1, 4], [1, 5]],
    ],
    [ // and one that is not in any atlas: eight arms
      [[0, -0.1], [-0.16, 0.3], [-0.06, 0.55], [0.1, 0.5], [0.18, 0.25], [-0.2, 2.9], [0.02, 3.1], [0.2, 2.85], [0, 2.5]],
      [[8, 5], [8, 6], [8, 7], [0, 1], [1, 2], [0, 4], [4, 3]],
    ],
  ];
  const group = new THREE.Group();
  const stars: number[] = [];
  const lines: number[] = [];
  for (const [points, links] of figures) {
    const at = points.map(([u, z]) => onCeiling(u, z));
    at.forEach((p) => stars.push(p.x, p.y, p.z));
    for (const [a, b] of links) {
      for (let i = 0; i < 8; i++) {
        const [p0, p1] = [i, i + 1].map((k) => {
          const f = 0.08 + (k / 8) * 0.84;
          return onCeiling(points[a][0] + (points[b][0] - points[a][0]) * f, points[a][1] + (points[b][1] - points[a][1]) * f);
        });
        lines.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
  }
  let s = 77;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const faint: number[] = [];
  for (let i = 0; i < 520; i++) {
    const p = onCeiling(rnd() * 2 - 1, rnd() * 7.8 - 3.8);
    faint.push(p.x, p.y, p.z);
  }
  const points = (data: number[], size: number, color: string) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ map: glow, color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  };
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: "#2f8f86", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const big = points(stars, 0.13, "#d8fff0");
  const small = points(faint, 0.035, "#8fd8c8");
  group.add(new THREE.LineSegments(lg, lineMat), big, small);
  return {
    group,
    set(k: number) {
      group.visible = k > 0.01;
      lineMat.opacity = k * 0.5;
      (big.material as THREE.PointsMaterial).opacity = k;
      (small.material as THREE.PointsMaterial).opacity = k * 0.8;
    },
  };
}

/** Faint sucker marks left on the glass, fading over a minute or so. */
function suckerPrints() {
  const [c, g] = canvas(1024, 1024);
  const texture = toTexture(c, { flipY: true });
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1), material);
  plane.position.set(0, 1.85, -4.372);
  plane.visible = false;
  let age = Infinity;
  return {
    mesh: plane,
    /** Marks are given in window coordinates (metres from its centre). */
    stamp(marks: { x: number; y: number; r: number }[]) {
      g.clearRect(0, 0, 1024, 1024);
      g.shadowColor = "rgba(150,235,225,0.5)";
      g.shadowBlur = 10;
      const k = 1024 / 3.1;
      for (const m of marks) {
        const x = 512 + m.x * k;
        const y = 512 - m.y * k;
        const r = m.r * k;
        if (Math.hypot(m.x, m.y) > 1.5) continue;
        g.strokeStyle = "rgba(150,235,225,0.55)";
        g.lineWidth = Math.max(2, r * 0.22);
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = "rgba(150,235,225,0.14)";
        g.beginPath();
        g.arc(x, y, r * 0.55, 0, Math.PI * 2);
        g.fill();
      }
      texture.needsUpdate = true;
      age = 0;
    },
    update(dt: number) {
      age += dt;
      material.opacity = Math.max(0, 0.75 * (1 - age / 75));
      plane.visible = material.opacity > 0.001;
    },
  };
}

function glassPane() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTime: { value: 0 },
      uLamp: { value: 1 },
      uKnock: { value: 0 },
      uKnockAt: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: `varying vec2 vP; varying vec3 vPos; void main(){ vP = position.xy; vPos = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vPos,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLamp, uKnock;
      uniform vec2 uKnockAt;
      varying vec2 vP; varying vec3 vPos;
      void main() {
        vec3 v = normalize(cameraPosition - vPos);
        float r = length(vP) / 1.55;
        float fresnel = pow(1.0 - abs(v.z), 3.0);
        // two soft bands of reflected lamplight sliding with the viewer
        float u = vP.x * 0.62 + vP.y * 0.42 + v.x * 0.9 - v.y * 0.4;
        float band = smoothstep(0.16, 0.0, abs(u - 0.55)) * 0.6 + smoothstep(0.06, 0.0, abs(u - 0.86)) * 0.4;
        vec3 glint = mix(vec3(0.25, 0.55, 0.75), vec3(0.95, 0.72, 0.45), uLamp);
        vec3 col = glint * (band * 0.016 * (0.25 + uLamp) + fresnel * 0.07);
        // thick glass darkens and greens towards the rim
        col += vec3(0.0, 0.035, 0.04) * smoothstep(0.82, 1.0, r);
        float d = distance(vP, uKnockAt);
        float ring = sin(d * 26.0 - (1.0 - uKnock) * 34.0) * exp(-d * 1.6) * uKnock;
        col += vec3(0.25, 0.7, 0.75) * max(ring, 0.0) * 0.35;
        gl_FragColor = vec4(col, smoothstep(0.86, 1.0, r) * 0.28);
      }`,
  });
  const pane = new THREE.Mesh(new THREE.CircleGeometry(1.55, 96), material);
  pane.position.set(0, 1.85, -4.38);
  pane.renderOrder = 5;
  return { mesh: pane, material };
}

function dust(glow: THREE.Texture) {
  const count = 420;
  const home = new Float32Array(count * 3);
  let s = 5;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) home.set([rnd() * 6.6 - 3.3, rnd() * 3.2 + 0.2, rnd() * 7.6 - 3.7], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(home.slice(), 3));
  const material = new THREE.PointsMaterial({ map: glow, color: "#ffd9a0", size: 0.014, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
  const points = new THREE.Points(geo, material);
  const fall = new Float32Array(count);
  return {
    points,
    material,
    /** A knock shakes grit loose from the ceiling. */
    shake() {
      for (let i = 0; i < count; i += 2) fall[i] = 0.5 + Math.random();
    },
    update(t: number, dt: number) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        let y = pos.getY(i);
        if (fall[i] > 0) {
          y -= fall[i] * dt * 0.9;
          fall[i] = Math.max(0, fall[i] - dt * 0.35);
          if (y < 0.05) {
            y = 3.3;
            fall[i] = 0;
          }
        }
        pos.setXYZ(i, home[i * 3] + Math.sin(t * 0.11 + i) * 0.12, y + Math.sin(t * 0.17 + i * 1.7) * 0.002, home[i * 3 + 2] + Math.cos(t * 0.09 + i * 0.7) * 0.12);
      }
      pos.needsUpdate = true;
    },
  };
}

/** The open ledger on the desk, showing the coming fortnight. */
function ledger() {
  const [c, g] = canvas(1024, 700);
  const texture = toTexture(c, { flipY: true });
  const draw = (nights: { date: string; available: boolean }[]) => {
    g.fillStyle = "#eadbb4";
    g.fillRect(0, 0, 1024, 700);
    const shadow = g.createLinearGradient(432, 0, 592, 0);
    shadow.addColorStop(0, "rgba(90,60,20,0)");
    shadow.addColorStop(0.5, "rgba(90,60,20,0.45)");
    shadow.addColorStop(1, "rgba(90,60,20,0)");
    g.fillStyle = shadow;
    g.fillRect(432, 0, 160, 700);
    g.fillStyle = "#2b1d0e";
    g.textAlign = "center";
    g.font = `bold 52px ${SERIF}`;
    g.fillText("Register", 256, 100);
    g.font = `italic 30px ${SERIF}`;
    g.fillText("Room XI", 256, 145);
    g.fillStyle = "#7a2b20";
    for (let i = 0; i < 8; i++) tentacle(g, 256 + Math.cos(i * 0.785) * 20, 350 + Math.sin(i * 0.785) * 20, i * 0.785, 140, 14, i % 2 ? 2 : -2);
    g.beginPath();
    g.arc(256, 350, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2b1d0e";
    g.font = `italic 34px ${SERIF}`;
    g.fillText("open me to book", 256, 610);
    g.textAlign = "left";
    g.font = `bold 30px ${SERIF}`;
    g.fillText("The next fortnight", 576, 62);
    g.font = `27px ${SERIF}`;
    nights.slice(0, 14).forEach((n, i) => {
      const y = 108 + i * 41;
      g.strokeStyle = "rgba(80,110,130,0.45)";
      g.beginPath();
      g.moveTo(560, y + 9);
      g.lineTo(975, y + 9);
      g.stroke();
      g.fillStyle = "#2b1d0e";
      g.fillText(new Date(n.date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), 576, y);
      g.fillStyle = n.available ? "#2f6a4a" : "#8c1f1f";
      g.fillText(n.available ? "vacant" : "taken", 868, y);
    });
    texture.needsUpdate = true;
  };
  draw([]);

  const group = new THREE.Group();
  const page = new THREE.PlaneGeometry(0.62, 0.42, 32, 1);
  const pos = page.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)) / 0.31;
    pos.setZ(i, Math.sin(Math.min(1, x * 1.6) * Math.PI * 0.62) * 0.022);
  }
  page.computeVertexNormals();
  page.rotateX(-Math.PI / 2);
  const pages = new THREE.Mesh(page, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: 0.05 }));
  pages.position.y = 0.014;
  const cover = mesh(new THREE.BoxGeometry(0.66, 0.018, 0.46), new THREE.MeshStandardMaterial({ color: "#4a1a16", roughness: 0.55 }), 0, 0.006, 0);
  const ribbon = mesh(new THREE.BoxGeometry(0.018, 0.004, 0.2), new THREE.MeshStandardMaterial({ color: "#a5202c", roughness: 0.6 }), 0, 0.02, 0.29);
  group.add(cover, pages, ribbon);
  // lies on the desk, read from the chair (facing +x)
  group.rotation.y = -Math.PI / 2;
  group.position.set(3.02, 0.81, -0.22);
  return { group, draw };
}

/** The enamel sign that says whether tonight is taken. */
function vacancySign() {
  const [c, g] = canvas(512, 190);
  const texture = toTexture(c, { flipY: true });
  const draw = (vacant: boolean | null) => {
    g.fillStyle = vacant === false ? "#5a1214" : "#0f3a33";
    g.fillRect(0, 0, 512, 190);
    g.strokeStyle = "#e6d8b0";
    g.lineWidth = 6;
    g.strokeRect(14, 14, 484, 162);
    g.fillStyle = "#f2e6c4";
    g.textAlign = "center";
    g.font = `italic 34px ${SERIF}`;
    g.fillText("tonight", 256, 62);
    g.font = `bold 72px ${SERIF}`;
    g.fillText(vacant === null ? "· · ·" : vacant ? "VACANT" : "OCCUPIED", 256, 140);
    texture.needsUpdate = true;
  };
  draw(null);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.25, emissive: "#ffffff", emissiveMap: texture, emissiveIntensity: 0.12 });
  const sign = mesh(new THREE.BoxGeometry(0.46, 0.17, 0.02), material, 2.42, 1.58, -3.975);
  return { mesh: sign, draw };
}

export async function createRoom(onProgress: (fraction: number) => void) {
  const textureLoader = new THREE.TextureLoader();
  let loaded = 0;
  const bytes = { glb: 0 };
  const done = () => onProgress(Math.min(1, (++loaded + bytes.glb) / 5));
  const lightmap = async (url: string) => {
    const t = await textureLoader.loadAsync(url);
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.channel = 1;
    t.anisotropy = 4;
    done();
    return t;
  };
  const [gltf, lamps, seaMap, scales] = await Promise.all([
    new GLTFLoader().loadAsync("/room/room.glb", (e) => {
      bytes.glb = e.total ? e.loaded / e.total : 0;
      onProgress(Math.min(1, (loaded + bytes.glb) / 5));
    }),
    lightmap("/room/lm_lamps.webp"),
    lightmap("/room/lm_window.webp"),
    fetch("/room/lm.json").then((r) => r.json() as Promise<{ lamps: number; window: number }>),
  ]);
  light.uLampTex.value = lamps;
  light.uSeaTex.value = seaMap;

  const tex = roomTextures() as Record<string, THREE.Texture>;
  const glow = glowTexture();
  const group = new THREE.Group();
  group.add(gltf.scene);

  const cache = new Map<string, THREE.Material>();
  const glows: { material: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial; color: THREE.Color; on: number; off: number }[] = [];
  const hits: THREE.Object3D[] = [];

  const materialFor = (name: string, lightmapped: boolean): THREE.Material => {
    const key = `${name}:${lightmapped}`;
    let m = cache.get(key);
    if (m) return m;
    if (name === "globe" || name === "shade_cream" || name === "shade_green") {
      const color = new THREE.Color(name === "globe" ? "#ffc27c" : name === "shade_cream" ? "#ffbd78" : "#1d8a5a");
      const basic = new THREE.MeshBasicMaterial({ color: color.clone(), side: THREE.DoubleSide });
      // brighter face-on than at the rim, so a lit shade still reads as round
      basic.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying float vFacing;")
          .replace("#include <project_vertex>", "#include <project_vertex>\nvFacing = abs( dot( normalize( normalMatrix * normal ), normalize( -mvPosition.xyz ) ) );");
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vFacing;")
          .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= 0.36 + 0.8 * vFacing * vFacing;");
      };
      glows.push({ material: basic, color, on: name === "globe" ? 1.5 : name === "shade_cream" ? 1.0 : 0.7, off: 0.035 });
      m = basic;
    } else if (name === "bottle") {
      m = new THREE.MeshStandardMaterial({ color: "#9fd8d0", roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false });
    } else {
      const look = LOOKS[name] ?? { rough: 0.8 };
      const standard = new THREE.MeshStandardMaterial({
        roughness: look.rough,
        metalness: look.metal ?? 0,
        color: look.color ?? "#ffffff",
        map: tex[name] ?? null,
        vertexColors: name === "books",
      });
      if (name.startsWith("brass") || name === "copper") standard.roughnessMap = tex.scratches;
      if (standard.roughnessMap) standard.roughness = look.rough * 1.7;
      if (lightmapped) relightable(standard, scales);
      else standard.side = THREE.DoubleSide;
      m = standard;
    }
    cache.set(key, m);
    return m;
  };

  let chandelier: THREE.Object3D | null = null;
  const chandelierParts: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = (m.material as THREE.Material).name;
    m.material = materialFor(name, !!m.geometry.attributes.uv1);
    const owner = m.parent && m.parent !== gltf.scene ? m.parent : m;
    if (owner.name.startsWith("chandelier")) chandelierParts.push(m);
  });
  // gather the chandelier under one pivot so that it can swing
  gltf.scene.updateMatrixWorld(true);
  const pivot = new THREE.Group();
  pivot.position.set(0, 3.83, -0.7);
  group.add(pivot);
  for (const part of chandelierParts) pivot.attach(part);
  chandelier = pivot;

  // ---- the lamp switch: a knife lever ----
  const lever = new THREE.Group();
  lever.position.set(-2.2, 1.38, -3.925);
  const arm = new THREE.Group();
  arm.add(
    mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.2, 12), brass(), 0, 0.1, 0),
    mesh(new THREE.SphereGeometry(0.052, 24, 16), new THREE.MeshStandardMaterial({ color: "#8e1420", roughness: 0.18, emissive: "#3a0508" }), 0, 0.22, 0),
  );
  const hub = mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.11, 24).rotateZ(Math.PI / 2), brass("#c9a058", 0.35));
  const pilot = mesh(new THREE.SphereGeometry(0.014, 12, 8), new THREE.MeshBasicMaterial({ color: "#2fffc0" }), 0.1, -0.185, 0.015);
  lever.add(arm, hub, pilot);
  group.add(lever);

  // ---- the red button ----
  const button = new THREE.Group();
  button.position.set(2.2, 0.962, -3.12);
  const domeMat = new THREE.MeshStandardMaterial({ color: "#d3121b", roughness: 0.16, metalness: 0.1, emissive: "#ff1a10", emissiveIntensity: 0.35 });
  const dome = mesh(new THREE.SphereGeometry(0.105, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.72, 1), domeMat, 0, 0.035, 0);
  const skirt = mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.035, 40), domeMat, 0, 0.018, 0);
  const cap = new THREE.Group();
  cap.add(dome, skirt);
  const collar = mesh(new THREE.TorusGeometry(0.128, 0.022, 12, 48).rotateX(Math.PI / 2), brass(), 0, 0.012, 0);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#ff2a1a", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3 }));
  halo.scale.set(0.55, 0.45, 1);
  halo.position.y = 0.07;
  button.add(cap, collar, halo);
  group.add(button);

  // ---- clock hands and gauge needle ----
  const hand = (length: number, width: number, color: string) => {
    const g = new THREE.BoxGeometry(width, length, 0.006).translate(0, length * 0.38, 0);
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.6 }));
  };
  const clock = new THREE.Group();
  clock.position.set(2.42, 2.05, -3.925);
  const hourHand = hand(0.14, 0.018, "#1c140c");
  const minuteHand = hand(0.21, 0.011, "#1c140c");
  minuteHand.position.z = 0.008;
  clock.add(hourHand, minuteHand, mesh(new THREE.SphereGeometry(0.018, 12, 8), brass(), 0, 0, 0.012));
  const needle = hand(0.2, 0.012, "#9c1c1c");
  needle.position.set(-2.42, 2.05, -3.925);
  group.add(clock, needle, mesh(new THREE.SphereGeometry(0.018, 12, 8), brass(), -2.42, 2.05, -3.915));

  // ---- gramophone record ----
  const record = new THREE.Group();
  record.position.set(-3.2, 0.874, -1.32);
  const label = canvas(256, 256);
  label[1].fillStyle = "#0c0b0d";
  label[1].fillRect(0, 0, 256, 256);
  label[1].strokeStyle = "rgba(255,255,255,0.09)";
  for (let r = 52; r < 126; r += 4) {
    label[1].beginPath();
    label[1].arc(128, 128, r, 0, Math.PI * 2);
    label[1].stroke();
  }
  label[1].fillStyle = "#b08a44";
  label[1].beginPath();
  label[1].arc(128, 128, 46, 0, Math.PI * 2);
  label[1].fill();
  label[1].fillStyle = "#2b1606";
  label[1].textAlign = "center";
  label[1].font = `bold 17px ${SERIF}`;
  label[1].fillText("THE PORTER'S", 128, 112);
  label[1].fillText("WALTZ", 128, 158);
  record.add(mesh(new THREE.CircleGeometry(0.16, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: toTexture(label[0], { flipY: true }), roughness: 0.3 })));
  record.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 8), brass()));
  group.add(record);

  // ---- ledger, card, vacancy sign ----
  const register = ledger();
  group.add(register.group);

  const card = new THREE.Group();
  const cardMat = new THREE.MeshStandardMaterial({ map: toTexture(welcomeCard(), { flipY: true }), roughness: 0.85, side: THREE.DoubleSide, emissive: "#40382a", emissiveIntensity: 0.12 });
  const front = mesh(new THREE.PlaneGeometry(0.24, 0.162), cardMat, 0, 0.076, 0.028);
  front.rotation.x = -0.34;
  const back = mesh(new THREE.PlaneGeometry(0.24, 0.162), new THREE.MeshStandardMaterial({ color: "#cdbb90", side: THREE.DoubleSide }), 0, 0.076, -0.028);
  back.rotation.x = 0.34;
  card.add(front, back);
  card.position.set(2.86, 0.803, 0.3);
  card.rotation.y = -Math.PI / 2 + 0.25;
  group.add(card);

  const sign = vacancySign();
  group.add(sign.mesh);

  // ---- pearls in the post dish, and the glow that runs down the pipe ----
  const pearlMat = new THREE.MeshStandardMaterial({ color: "#f4efe6", roughness: 0.12, metalness: 0.35, emissive: "#8fe8e0", emissiveIntensity: 0.3 });
  const pearls: THREE.Mesh[] = [];
  const slots: [number, number, number][] = [[0, 0, 0], [0.062, 0, 0.01], [-0.06, 0.002, 0.02], [0.02, 0, 0.062], [-0.035, 0, -0.055], [0.04, 0, -0.052], [0.008, 0.052, 0.008]];
  for (const [x, y, z] of slots) {
    const p = mesh(new THREE.SphereGeometry(0.033, 24, 16), pearlMat, PEARL_DISH.x + x, PEARL_DISH.y + y + 0.008, PEARL_DISH.z + z);
    p.visible = false;
    pearls.push(p);
    group.add(p);
  }
  const pearlGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#8ff0e4", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  pearlGlow.position.copy(PEARL_DISH).y += 0.05;
  pearlGlow.scale.setScalar(0.45);
  const pipeGlow = new THREE.Sprite(pearlGlow.material.clone());
  pipeGlow.scale.setScalar(0.5);
  group.add(pearlGlow, pipeGlow);
  const pipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.86, 2.8, -3.9),
    new THREE.Vector3(-1.86, 2.3, -3.82),
    new THREE.Vector3(-1.86, 1.2, -3.82),
    new THREE.Vector3(-1.86, 0.86, -3.75),
    new THREE.Vector3(-1.86, 0.74, -3.73),
  ]);

  // Unshadowed lamps whose only job is the glint on brass and polish.
  const glints = (
    [
      [0, 3.05, -0.7, 5.5],
      [-3.3, 1.99, -2.95, 2.4],
      [3.3, 1.99, -2.55, 2.4],
      [3.0, 1.15, -0.83, 0.9],
    ] as const
  ).map(([x, y, z, power]) => {
    const l = new THREE.PointLight("#ffb466", power, 0, 2);
    l.position.set(x, y, z);
    group.add(l);
    return { light: l, power };
  });

  const stars = constellations(glow);
  const prints = suckerPrints();
  const pane = glassPane();
  const motes = dust(glow);
  group.add(stars.group, prints.mesh, pane.mesh, motes.points);

  // ---- invisible volumes the guest can click ----
  const hit = (id: Hotspot, size: [number, number, number], at: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ visible: false }));
    m.position.set(...at);
    m.userData.hotspot = id;
    group.add(m);
    hits.push(m);
    return m;
  };
  hit("lamps", [0.42, 0.62, 0.3], [-2.2, 1.45, -3.85]);
  hit("bell", [0.46, 0.5, 0.46], [2.2, 0.95, -3.12]);
  hit("register", [0.52, 0.16, 0.74], [3.02, 0.86, -0.22]);
  hit("card", [0.22, 0.22, 0.28], [2.86, 0.9, 0.3]);
  hit("gramophone", [0.75, 1.3, 0.75], [-3.18, 0.75, -1.3]);
  hit("bed", [1.7, 0.5, 2.3], [-2.07, 0.5, 0.43]);
  hit("portrait", [0.08, 0.95, 0.8], [3.55, 1.8, -0.52]);
  hit("pearls", [0.36, 0.3, 0.36], [PEARL_DISH.x, PEARL_DISH.y, PEARL_DISH.z]);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32), new THREE.MeshBasicMaterial({ visible: false }));
  disc.position.set(0, 1.85, -4.3);
  disc.userData.hotspot = "window" satisfies Hotspot;
  group.add(disc);
  hits.push(disc);

  // ---- state ----
  let leverAngle = 0;
  let press = 0;
  let swing = 0;
  let swingPhase = 0;
  let jolt = 0;
  let pearlShine = 0;
  let pipeT = -1;

  return {
    group,
    hits,
    pane,
    prints,
    register,
    sign,
    showStars: stars.set,
    setPearls(n: number) {
      pearls.forEach((p, i) => (p.visible = i < n));
    },
    /** A pearl rattles down the pneumatic post; returns after ~1.3 s. */
    sendPearl() {
      pipeT = 0;
    },
    pressButton() {
      press = 1;
    },
    knock(strength: number) {
      swing = Math.min(1, swing + 0.55 * strength);
      jolt = strength;
      motes.shake();
    },
    update(t: number, dt: number, state: { lampsOn: boolean; lampLevel: number; busy: boolean; musicOn: boolean }) {
      const goal = state.lampsOn ? -0.55 : -2.6;
      leverAngle += (goal - leverAngle) * Math.min(1, dt * 16);
      // up and out when lit, hanging down when dark
      arm.rotation.x = -leverAngle;
      (pilot.material as THREE.MeshBasicMaterial).color.set(state.lampsOn ? "#ffb347" : "#2fffc0").multiplyScalar(state.lampsOn ? 1.2 : 3);

      for (const g of glints) g.light.intensity = g.power * state.lampLevel;
      for (const g of glows) g.material.color.copy(g.color).multiplyScalar(g.off + (g.on - g.off) * state.lampLevel);

      press = Math.max(0, press - dt * 2.4);
      cap.position.y = -0.04 * Math.sin(Math.min(1, press) * Math.PI);
      const ready = state.busy ? 0.08 : 0.3 + Math.sin(t * 2.4) * 0.16;
      domeMat.emissiveIntensity = ready + press * 1.5;
      (halo.material as THREE.SpriteMaterial).opacity = ready * 0.7 + press * 0.6;

      swing *= Math.exp(-dt * 0.45);
      swingPhase += dt * 3.3;
      chandelier!.rotation.z = Math.sin(swingPhase) * swing * 0.16 + Math.sin(t * 0.5) * 0.004;
      chandelier!.rotation.x = Math.cos(swingPhase * 0.8) * swing * 0.07;

      jolt *= Math.exp(-dt * 3);
      needle.rotation.z = -0.9 + Math.sin(t * 0.7) * 0.02 + Math.sin(t * 43) * jolt * 0.5;
      const now = new Date();
      minuteHand.rotation.z = -((now.getMinutes() + now.getSeconds() / 60) / 60) * Math.PI * 2;
      hourHand.rotation.z = -(((now.getHours() % 12) + now.getMinutes() / 60) / 12) * Math.PI * 2;
      if (state.musicOn) record.rotation.y -= dt * 3.5;

      if (pipeT >= 0) {
        pipeT += dt / 1.3;
        const k = Math.min(1, pipeT);
        pipe.getPoint(k * k, pipeGlow.position);
        pipeGlow.material.opacity = 0.9;
        if (pipeT >= 1) {
          pipeT = -1;
          pipeGlow.material.opacity = 0;
          pearlShine = 1;
        }
      }
      pearlShine = Math.max(0, pearlShine - dt * 0.25);
      pearlGlow.material.opacity = pearlShine * 0.85 + (pearls[0].visible ? 0.1 + 0.25 * (1 - state.lampLevel) : 0);
      pearlMat.emissiveIntensity = 0.12 + (1 - state.lampLevel) * 0.55 + pearlShine;

      prints.update(dt);
      motes.material.opacity = 0.06 + state.lampLevel * 0.3;
      motes.update(t, dt);
    },
  };
}


export type Room = Awaited<ReturnType<typeof createRoom>>;
