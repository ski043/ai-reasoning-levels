import * as THREE from "three";

type Rect = [number, number, number, number];
type Files = { tree: string; fire: string; night: string };

export interface LobbyInfo {
  center: [number, number, number];
  lon: [number, number];
  lat: [number, number];
  scale: { tree: number; fire: number; night: number };
  /** The night porter by the fire. */
  cat: { uv: Rect; scale: number; clean: { asleep: string; awake: string } };
  /** Presents and a bauble right in front of the window. They have shapes and pictures of their own, `clean` is what they hide. */
  near: { uv: Rect; clean: Files; layer: Files };
}

type Layers = [tree: THREE.Texture, fire: THREE.Texture, night: THREE.Texture];

export interface LobbyMaps {
  far: Layers;
  clean: Layers;
  near: Layers;
  asleep: THREE.Texture;
  awake: THREE.Texture;
}

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const COMMON = /* glsl */ `
  uniform vec3 uCentre, uScale, uLevel;
  uniform vec4 uLonLat, uNearRect;
  uniform float uTime;
  varying vec3 vWorld;
  vec2 lonLatOf(vec3 p) {
    vec3 d = normalize(p - uCentre);
    return vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0)));
  }
  vec2 inside(vec2 uv, vec4 rect) { return (uv - rect.xy) / (rect.zw - rect.xy); }
  bool within(vec2 c) { return c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0; }
  float flame() { return 0.90 + 0.10 * sin(uTime * 7.3) * sin(uTime * 3.1 + 1.0) + 0.06 * sin(uTime * 17.0); }
  vec3 blend(vec3 tree, vec3 fire, vec3 night) { return tree * uScale.x * uLevel.x + fire * uScale.y * uLevel.y * flame() + night * uScale.z * uLevel.z; }
`;

const FAR = /* glsl */ `
  uniform sampler2D uTree, uFire, uNight, uCleanTree, uCleanFire, uCleanNight, uAsleep, uAwake;
  uniform vec4 uCatRect;
  uniform vec3 uCat; // asleep, awake, scale
  ${COMMON}
  void main() {
    if (vWorld.z > -3.68) discard; // the floor of the lobby ends at our wall
    vec2 lonLat = lonLatOf(vWorld);
    vec2 uv = (lonLat - uLonLat.xz) / (uLonLat.yw - uLonLat.xz);
    vec3 tree = texture2D(uTree, uv).rgb, fire = texture2D(uFire, uv).rgb, night = texture2D(uNight, uv).rgb;
    vec2 n = inside(uv, uNearRect);
    vec3 cleanTree = texture2D(uCleanTree, n).rgb, cleanFire = texture2D(uCleanFire, n).rgb, cleanNight = texture2D(uCleanNight, n).rgb;
    if (within(n)) { tree = cleanTree; fire = cleanFire; night = cleanNight; }
    // Each fairy light breathes in its own rhythm. Dark parts of the tree stay still.
    // Small and brighter than its surroundings: a light. Shiny balls are large, so they stay still too.
    vec3 around = texture2D(uTree, uv, 4.5).rgb;
    float bright = smoothstep(0.25, 1.2, (max(tree.r, max(tree.g, tree.b)) - max(around.r, max(around.g, around.b))) * uScale.x);
    float beat = sin(uTime * 1.13 + 5.0 * sin(lonLat.x * 31.0 + 1.3) + 5.0 * sin(lonLat.y * 37.0)) + sin(uTime * 1.87 + 5.0 * sin(lonLat.x * 23.0 - lonLat.y * 29.0 + 4.0));
    vec3 colour = blend(tree * mix(1.0, 0.78 + 0.27 * beat, bright), fire, night);
    vec2 c = inside(uv, uCatRect);
    vec4 asleep = texture2D(uAsleep, c), awake = texture2D(uAwake, c);
    if (within(c)) {
      float light = dot(uLevel, vec3(0.34, 0.5, 0.16));
      colour = mix(colour, asleep.rgb * uCat.z * light, asleep.a * uCat.x);
      // His eyes keep shining when everything else is dark.
      vec3 eyes = awake.rgb * uCat.z;
      float glow = smoothstep(0.8, 2.2, eyes.g) * smoothstep(0.0, 0.5, eyes.g - eyes.b);
      colour = mix(colour, eyes * max(light, glow), awake.a * uCat.y);
    }
    gl_FragColor = vec4(colour, 1.0);
  }
`;

const NEAR = /* glsl */ `
  uniform sampler2D uTree, uFire, uNight;
  ${COMMON}
  void main() {
    vec2 uv = inside((lonLatOf(vWorld) - uLonLat.xz) / (uLonLat.yw - uLonLat.xz), uNearRect);
    vec4 tree = texture2D(uTree, uv);
    if (!within(uv) || tree.a < 0.004) discard;
    gl_FragColor = vec4(blend(tree.rgb, texture2D(uFire, uv).rgb, texture2D(uNight, uv).rgb), tree.a);
  }
`;

/** The view from the mouse hole: a path-traced picture of the lobby, projected onto simple shapes so that it moves with real perspective. */
export class Lobby {
  readonly group = new THREE.Group();
  /** Tree lights, fire, night. */
  readonly level = new THREE.Vector3(1, 1, 1);
  /** How much of the sleeping and the waking porter is there, and the brightness of his picture. */
  readonly cat: THREE.Vector3;
  readonly #time = { value: 0 };

  constructor(proxy: THREE.Object3D, info: LobbyInfo, maps: LobbyMaps) {
    const rad = THREE.MathUtils.degToRad;
    const [bx, by, bz] = info.center;
    this.cat = new THREE.Vector3(1, 0, info.cat.scale);
    const shared = {
      uCentre: { value: new THREE.Vector3(bx, bz, -by) },
      uScale: { value: new THREE.Vector3(info.scale.tree, info.scale.fire, info.scale.night) },
      uLevel: { value: this.level },
      uLonLat: { value: new THREE.Vector4(rad(info.lon[0]), rad(info.lon[1]), rad(info.lat[0]), rad(info.lat[1])) },
      uNearRect: { value: new THREE.Vector4(...info.near.uv) },
      uTime: this.#time,
    };
    const layers = ([tree, fire, night]: Layers) => ({ uTree: { value: tree }, uFire: { value: fire }, uNight: { value: night } });
    const far = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FAR,
      side: THREE.DoubleSide,
      uniforms: {
        ...shared,
        ...layers(maps.far),
        uCleanTree: { value: maps.clean[0] },
        uCleanFire: { value: maps.clean[1] },
        uCleanNight: { value: maps.clean[2] },
        uAsleep: { value: maps.asleep },
        uAwake: { value: maps.awake },
        uCatRect: { value: new THREE.Vector4(...info.cat.uv) },
        uCat: { value: this.cat },
      },
    });
    const near = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: NEAR, transparent: true, uniforms: { ...shared, ...layers(maps.near) } });
    proxy.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const isNear = o.name.startsWith("near");
      o.material = isNear ? near : far;
      if (isNear) o.renderOrder = -1;
    });
    this.group.add(proxy);
  }

  update(time: number) {
    this.#time.value = time;
  }
}
