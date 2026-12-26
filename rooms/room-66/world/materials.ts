import * as THREE from "three";

export interface MaterialSpec {
  tex: string | null;
  color: [number, number, number];
  rough: number;
  metal: number;
  normal: number;
}

/** Baked light comes in layers that are mixed live: sky, warm (fire and fairy lights), lamps. */
export interface LightRig {
  maps: { value: THREE.Texture }[];
  tints: { value: THREE.Color }[];
  peaks: number[];
  env: { value: number };
}

/** Colours of things that glow by themselves. The world fades them. */
export const glow = {
  bulb: new THREE.Color(1.0, 0.55, 0.2),
  lampbulb: new THREE.Color(1.0, 0.72, 0.42),
  shade: new THREE.Color(1.0, 0.6, 0.28),
  flame: new THREE.Color(1.0, 0.55, 0.18),
  window: new THREE.Color(1.0, 0.5, 0.16),
  lampglow: new THREE.Color(1.0, 0.6, 0.26),
  treelight: new THREE.Color(1.0, 0.5, 0.2),
};
const GLOW_POWER: Record<keyof typeof glow, number> = {
  bulb: 5, lampbulb: 5, shade: 1.1, flame: 7, window: 1.7, lampglow: 4, treelight: 4.5,
};

export class MaterialLibrary {
  private made = new Map<string, THREE.Material>();
  private textures = new Map<string, THREE.Texture>();
  readonly time = { value: 0 };
  readonly level = Object.fromEntries(Object.keys(glow).map((k) => [k, { value: 1 }])) as Record<
    keyof typeof glow,
    { value: number }
  >;

  constructor(
    private specs: Record<string, MaterialSpec>,
    private loader: THREE.TextureLoader,
    private anisotropy: number,
  ) {}

  private texture(name: string, srgb: boolean) {
    let t = this.textures.get(name);
    if (!t) {
      t = this.loader.load(`/room/tex/${name}.webp`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = this.anisotropy;
      t.flipY = false;
      this.textures.set(name, t);
    }
    return t;
  }

  get(name: string, rig: LightRig, key: string): THREE.Material {
    const id = `${key}:${name}`;
    let m = this.made.get(id);
    if (!m) this.made.set(id, (m = this.create(name, rig)));
    return m;
  }

  all() {
    return [...this.made.values()];
  }

  dispose() {
    this.made.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }

  private create(name: string, rig: LightRig): THREE.Material {
    if (name === "glass") {
      const g = new THREE.MeshStandardMaterial({
        color: 0x9fb4c8, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.09,
        envMapIntensity: 1.1, depthWrite: false, side: THREE.DoubleSide,
      });
      // Clear when looked through, brighter towards the rim.
      g.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          "diffuseColor.a = mix(diffuseColor.a, .62, pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.));\n#include <opaque_fragment>",
        );
      };
      return g;
    }
    if (name === "champagne")
      return new THREE.MeshBasicMaterial({ color: 0xc98a2e, transparent: true, opacity: 0.7 });
    if (name in glow && name !== "shade") return this.emissive(name as keyof typeof glow);

    const s = this.specs[name];
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(...s.color),
      roughness: s.rough,
      metalness: s.metal,
      side: name === "fir" || name === "shade" ? THREE.DoubleSide : THREE.FrontSide,
    });
    m.name = name;
    if (s.tex) {
      m.map = this.texture(s.tex, true);
      if (s.normal) {
        m.normalMap = this.texture(`${s.tex}_n`, false);
        m.normalScale.setScalar(s.normal);
      }
      if (s.tex === "floor" || s.tex === "paper") m.roughnessMap = this.texture(`${s.tex}_r`, false);
    }
    if (name === "shade") {
      m.emissive = glow.shade.clone();
      m.emissiveMap = m.map;
    }
    // Fir needles are far too fine for a lightmap; they take an even share of each layer.
    const needles = name === "fir";
    m.lightMap = rig.maps[0].value;
    m.lightMap.channel = 1;
    m.customProgramCacheKey = () => `lit${rig.maps.length}${name === "shade"}${needles}`;
    m.onBeforeCompile = (shader) => {
      rig.maps.forEach((map, i) => {
        shader.uniforms[`uLight${i}`] = map;
        shader.uniforms[`uTint${i}`] = rig.tints[i];
      });
      shader.uniforms.uPeaks = { value: new THREE.Vector3(...[...rig.peaks, 0, 0].slice(0, 3)) };
      shader.uniforms.uEnv = rig.env;
      shader.uniforms.uShade = this.level.shade;
      const layers = rig.maps
        .map((_, i) => needles ? `baked += ${["vec3(.05,.07,.11)", "vec3(.13,.085,.045)", "vec3(.11,.08,.05)"][i]} * uTint${i} * (.55 + .45 * normal.y);` : `{ vec3 t = texture2D(uLight${i}, vLightMapUv).rgb; baked += t * t * uPeaks[${i}] * uTint${i}; }`)
        .join("\n");
      shader.fragmentShader =
        rig.maps.map((_, i) => `uniform sampler2D uLight${i}; uniform vec3 uTint${i};`).join("\n") +
        "\nuniform vec3 uPeaks; uniform float uEnv; uniform float uShade;\n" +
        shader.fragmentShader
          .replace(
            "#include <lights_fragment_maps>",
            /* glsl */ `
            vec3 baked = vec3(0.);
            ${layers}
            // Relief: baked light has no direction, so lean it on the normal map.
            #ifdef USE_NORMALMAP
              baked *= clamp(1. + 1.3 * dot(normal - nonPerturbedNormal, normalize(vec3(.35, .8, .5))), .35, 1.7);
            #endif
            irradiance += baked * PI;
            #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
              // Reflections fade where little light arrives.
              radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )
                * uEnv * mix(clamp(dot(baked, vec3(.4)) * 9., .06, 1.), 1., metalnessFactor * .75);
            #endif`,
          )
          .replace(
            "#include <emissivemap_fragment>",
            "#include <emissivemap_fragment>\n totalEmissiveRadiance *= uShade;",
          );
    };
    return m;
  }

  /** Small lights: they twinkle a little, each at its own pace. */
  private emissive(name: keyof typeof glow) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: glow[name].clone().multiplyScalar(GLOW_POWER[name]) },
        uLevel: this.level[name],
        uTime: this.time,
        uTwinkle: { value: name === "bulb" || name === "treelight" ? 0.35 : name === "flame" ? 0.25 : name === "window" ? 0.12 : 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vP; varying float vF;
        void main(){ vec4 w = modelMatrix * vec4(position,1.); vP = w.xyz; vec4 v = viewMatrix * w;
          vF = abs(normalize(normalMatrix * normal).z); gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uLevel, uTime, uTwinkle; varying vec3 vP; varying float vF;
        void main(){
          vec3 c = floor(vP * ${name === "window" ? "0.4" : "12."} + .01);
          float h = fract(sin(dot(c, vec3(12.99,78.23,37.72))) * 43758.5453);
          float tw = 1. - uTwinkle * (.5 + .5 * sin(uTime * (1.2 + h * 3.) + h * 40.));
          // At low levels single lights go out one by one instead of all dimming.
          float on = smoothstep(h * .8, h * .8 + .2, uLevel);
          gl_FragColor = vec4(uColor * tw * (on * .97 + .03) * max(uLevel, on) * (.7 + .3 * vF), 1.);
        }`,
    });
  }
}
