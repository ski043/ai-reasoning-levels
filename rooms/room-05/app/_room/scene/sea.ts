import * as THREE from "three";
import { NOISE, SEA, GLASS_Z, WINDOW } from "./glsl";
import type { RoomUniforms } from "./interior";

/** Everything beyond the glass. All of it obeys one number: uW, the height of the sea. */

const OBJ_VERT = /* glsl */ `
uniform float uTime, uW;
varying vec3 vP, vN, vO;
#ifdef KELP
attribute vec4 aKelp; // height, phase, lean x, lean z
#endif
#ifdef WHALE
uniform float uBeat;
#endif
void main(){
  vec3 p = position, n = normal; vO = position;
  #ifdef WHALE
    float tail = clamp((7.5 - p.z) / 15., 0., 1.);
    p.y += sin(uBeat - tail * 2.6) * 1.15 * tail * tail;
    float side = max(abs(p.x) - 1.45, 0.) * step(0., p.z);
    p.y += sin(uBeat * .5 + .6) * side * .28; p.z -= side * .1 * cos(uBeat * .5);
  #endif
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = m * instanceMatrix;
  #endif
  vec4 w = m * vec4(p, 1.);
  n = mat3(m) * n;
  #ifdef KELP
    // A stalk stands as high as the water lets it, then lies down on whatever is there.
    vec3 base = (m * vec4(0., 0., 0., 1.)).xyz;
    float s = position.y * aKelp.x, stand = clamp(uW - base.y, .04, 100.), up = min(s, stand), lie = max(s - stand, 0.);
    float sway = up / aKelp.x;
    vec2 cur = vec2(sin(uTime * .55 + aKelp.y + s * .55), cos(uTime * .43 + aKelp.y * 1.7 + s * .45)) * (.12 + .5 * sway) * sway * 1.5;
    vec3 off = m[0].xyz * position.x + m[2].xyz * position.z;
    w.xyz = base + vec3(cur.x + aKelp.z * (sway * sway * 1.2 + lie), up + .03 * sin(s * 9. + aKelp.y) , cur.y + aKelp.w * (sway * sway * 1.2 + lie)) + off;
    n = normalize(mat3(m) * normal + vec3(0., .5 * step(.01, lie), 0.));
  #endif
  vP = w.xyz; vN = normalize(n);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const OBJ_FRAG = /* glsl */ `
${NOISE}${SEA}
varying vec3 vP, vN, vO; uniform vec3 uColor; uniform float uGlow, uGloss;
void main(){
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 alb = uColor * (.72 + .5 * nz(vO.xz * .6 + vO.y * .5).r);
  #ifdef WHALE
    float edge = vO.y + .32 + .22 * sin(vO.z * 1.1) + .35 * (nz(vO.zy * .22).r - .5);
    float belly = smoothstep(.06, -.1, edge) * smoothstep(-3.2, -1.6, vO.z);
    alb = mix(vec3(.052, .075, .1), vec3(.55, .58, .56), belly * step(abs(vO.x), 2.));
    alb *= .8 + .4 * nz(vO.zy * .5 + vO.x * .2).g; alb = mix(alb, uColor * 1.0, DETAIL);
    N = normalize(N + (nz(vO.zy * .35).rgb - .5) * .16);
  #endif
  #ifdef ROCK
    alb = mix(alb, vec3(.28, .23, .17), smoothstep(.35, .9, N.y) * .7 * nz(vP.xz * .7).g * 1.4);
    alb = mix(alb, vec3(.24, .1, .13), smoothstep(.62, .75, nz(vP.xz * .23 + vP.y * .2).r) * .7);
    N = normalize(N + (nz(vP.xz * .9 + vP.y).rgb - .5) * .7);
  #endif
  #ifdef TIPS
    alb = mix(alb, alb * 1.5 + .1, smoothstep(.45, 1.1, vO.y));
  #endif
  vec3 col = lightSea(alb, N, vP, cameraPosition, uGloss);
  col = medium(col, vP, cameraPosition);
  if (uGlow > 0.) col = beacon(uColor * uGlow, vP, cameraPosition);
  gl_FragColor = vec4(col, 1.);
}`;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the sea bed. The same function places everything that stands on it. */
export function bed(x: number, z: number) {
  const d = Math.hypot(x, z + 6);
  const dunes = 0.32 * Math.sin(x * 0.31 + z * 0.13 + 1.2 * Math.sin(z * 0.11)) + 0.24 * Math.sin(z * 0.37 - x * 0.09) + 0.5 * Math.sin(x * 0.07 + 2) * Math.cos(z * 0.06);
  const rise = 7 * smooth(26, 78, Math.abs(x)) + 5.5 * smooth(70, 130, -z);
  return -0.75 + dunes * smooth(1, 14, d) + rise * (0.75 + 0.25 * Math.sin(x * 0.13 + z * 0.09));
}

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

export interface Sea {
  group: THREE.Group;
  uniforms: RoomUniforms;
  update(dt: number, time: number): void;
  /** Aim the whale so that it passes the window `seconds` from now. */
  callWhale(seconds: number): void;
  whaleDistance(): number;
  setFront(z: number | null, height: number): void;
  burst(): void;
  /** Many triangles; left out of the reflection on the floor, where nobody can tell. */
  heavy: THREE.Object3D[];
}

export function buildSea(models: THREE.Group, noise: RoomUniforms, moonTexture: THREE.Texture): Sea {
  const group = new THREE.Group();
  const moonDir = new THREE.Vector3(Math.sin(0.056) * Math.cos(0.176), Math.sin(0.176), -Math.cos(0.056) * Math.cos(0.176)).normalize();
  const uniforms: RoomUniforms = {
    ...noise,
    uW: { value: 60 }, uSpill: { value: 1 }, uSea: { value: 1 }, uAir: { value: 0 }, uMoonDir: { value: moonDir },
  };
  const material = (color: string, defines: Record<string, unknown> = {}, extra: RoomUniforms = {}, opts: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uColor: { value: new THREE.Color(color) }, uGlow: { value: 0 }, uGloss: { value: 0.12 }, ...extra },
      defines: defines as Record<string, string>, vertexShader: OBJ_VERT, fragmentShader: OBJ_FRAG, ...opts,
    });

  /* ---- sky, or deep water ---- */
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(400, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { ...uniforms, uMoonMap: { value: moonTexture } },
      vertexShader: "varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; gl_Position.z = gl_Position.w * .99999; }",
      fragmentShader: /* glsl */ `${NOISE}${SEA}
        uniform sampler2D uMoonMap; varying vec3 vP;
        float star(vec3 d, float n, float cut){ vec2 g = vec2(atan(d.x, -d.z), asin(d.y)) * n; g.x *= cos(floor(g.y) / n); vec2 id = floor(g), f = fract(g) - .5; float h = hash(id + n);
          vec2 o = vec2(hash(id + 1.3), hash(id + 4.7)) - .5; return smoothstep(.13, .0, length(f - o * .7)) * smoothstep(cut, 1., h) * (.75 + .25 * sin(uTime * (1.5 + h * 3.) + h * 40.)); }
        void main(){
          vec3 d = normalize(vP - cameraPosition);
          vec3 sky = mix(vec3(.022, .036, .078), vec3(.0035, .006, .02), smoothstep(-.02, .55, d.y));
          float band = exp(-pow(dot(d, normalize(vec3(.62, .5, .35))) * 3.2, 2.));
          vec4 cl = nz(vec2(atan(d.x, -d.z), d.y) * .55); sky += band * vec3(.035, .036, .055) * (.35 + 1.3 * cl.r * cl.g);
          sky += (star(d, 70., .93) * 1.3 + star(d, 150., .9) * (.35 + band)) * vec3(.9, .95, 1.) * smoothstep(-.01, .12, d.y);
          float md = acos(clamp(dot(d, uMoonDir), -1., 1.)), R = .064;
          vec3 mc = vec3(0.);
          if (md < R) {
            vec3 rt = normalize(cross(uMoonDir, vec3(0., 1., 0.))), up = cross(rt, uMoonDir);
            vec2 q = vec2(dot(d, rt), dot(d, up)) / sin(R); float zz = sqrt(max(0., 1. - dot(q, q)));
            vec3 s = vec3(q, zz); vec2 uvm = vec2(atan(s.x, s.z) / 6.28318 + .56, .5 + asin(clamp(s.y, -1., 1.)) / 3.14159);
            vec3 t = texture2D(uMoonMap, uvm).rgb; t *= t;
            float e = smoothstep(R, R * .985, md);
            sky = mix(sky, t * vec3(3.1, 3., 2.75) * (.7 + .3 * zz), e);
          }
          sky += vec3(.55, .6, .72) * (.075 * exp(-max(md - R, 0.) * 16.) + .026 * exp(-md * 3.));
          vec3 col = sky * uAir;
          // slow shafts of light, high above
          float ray = nz(vec2(atan(d.x, -d.z) * .9 + d.y * .12, uTime * .008)).g * nz(vec2(atan(d.x, -d.z) * 1.7 - d.y * .2, uTime * .011 + .3)).g;
          vec3 far = cameraPosition + d * 400.;
          col = medium(col, far, cameraPosition);
          col += waterColor(vec3(0., 1., 0.)) * ray * smoothstep(-.05, .6, d.y) * .55 * smoothstep(2., 8., uW);
          gl_FragColor = vec4(col, 1.);
        }`,
    }),
  );
  dome.renderOrder = 5; dome.frustumCulled = false;
  group.add(dome);

  /* ---- sand ---- */
  const N = 190, ground = new THREE.PlaneGeometry(1, 1, N, N);
  const gp = ground.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const u = gp.getX(i) * 2, v = 0.5 - gp.getY(i);
    const x = Math.sign(u) * (Math.abs(u) * 22 + 150 * Math.abs(u) ** 3.2), z = GLASS_Z - 0.35 - v * 26 - 190 * v ** 3.2;
    gp.setXYZ(i, x, bed(x, z), z);
  }
  ground.computeVertexNormals();
  const sand = new THREE.Mesh(ground, new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide,
    vertexShader: "varying vec3 vP, vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }",
    fragmentShader: /* glsl */ `${NOISE}${SEA} varying vec3 vP, vN;
      void main(){
        vec2 p = vP.xz; float w = nz(p * .035).r * 5. + nz(p * .16).g * .7;
        float ph = p.y * 7.5 + p.x * 1.6 + w * 6., rip = sin(ph) * .5 + .5; rip = pow(rip, .7);
        float fade = exp(-length(vP - cameraPosition) * .045);
        vec3 N = normalize(vN + vec3(.12, 0., .55) * cos(ph) * .42 * fade + vec3(nz(p * .7).g - .5, 0., nz(p * .7 + .5).g - .5) * .45);
        vec3 alb = mix(vec3(.4, .33, .25), vec3(.62, .54, .42), rip * fade + .5 * (1. - fade)) * (.72 + .5 * nz(p * .09).r);
        alb = mix(alb, vec3(.2, .17, .15), smoothstep(.62, .8, nz(p * .5 + .3).g) * .5);
        alb *= .9 + .25 * nz(p * 3.).a;
        // what the sea leaves behind: wet sand and small pools
        float low = smoothstep(.4, -1.2, uW - vP.y + .4);
        float pool = smoothstep(.55, .72, nz(p * .055 + .21).r + .25 * nz(p * .2).g - vN.x * .3) * low;
        vec3 V = normalize(cameraPosition - vP); vec3 col = lightSea(alb * mix(1., .6, low), N, vP, cameraPosition, .25 + low);
        vec3 pn = normalize(vec3((nz(p * .4 + uTime * .02).r - .5) * .05, 1., (nz(p * .4 - uTime * .017).g - .5) * .05)), R = reflect(-V, pn);
        float md = acos(clamp(dot(R, uMoonDir), -1., 1.)), fr = .06 + .94 * pow(1. - max(dot(pn, V), 0.), 4.);
        vec3 refl = mix(vec3(.026, .04, .085), vec3(.006, .01, .028), clamp(R.y * 2., 0., 1.)) + vec3(2.4, 2.3, 2.) * smoothstep(.09, .05, md) + vec3(.3, .34, .45) * exp(-md * 7.);
        col = mix(col, refl * uAir, pool * fr);
        gl_FragColor = vec4(medium(col, vP, cameraPosition), 1.);
      }`,
  }));
  sand.frustumCulled = false; sand.renderOrder = 3;
  group.add(sand);

  /* ---- the surface of the sea, from below and from above ---- */
  const surf = new THREE.PlaneGeometry(1, 1, 170, 170), sp = surf.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const u = sp.getX(i) * 2, v = 0.5 - sp.getY(i);
    sp.setXYZ(i, Math.sign(u) * (Math.abs(u) * 40 + 220 * Math.abs(u) ** 3), 0, GLASS_Z - 0.03 - v * 60 - 300 * v ** 3);
  }
  const front: RoomUniforms = { uFront: { value: -1000 }, uFrontH: { value: 0 }, uLow: { value: 0 } };
  const surface = new THREE.Mesh(surf, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...uniforms, ...front },
    vertexShader: /* glsl */ `${NOISE} uniform float uW, uFront, uFrontH; varying vec3 vP, vG; varying float vF, vH;
      // the returning tide: a wall at uFront, moving towards the glass
      vec3 tide(float x, float d){
        float wob = sin(x * .031 + 1.) * 2.6 + sin(x * .083 - uTime * .3) * .9 + sin(x * .21 + uTime * .5) * .3;
        float s = smoothstep(-1.5, 5., d), crest = exp(-pow((d - 4.) / 3.2, 2.));
        float n = .5 + .28 * sin(x * .057 + uTime * .4) + .16 * sin(x * .16 - uTime * .7) + .08 * sin(x * .47 + uTime * 1.3);
        return vec3(x, uW + uFrontH * (s * .8 + crest * (.16 + .3 * n)) + .12 * sin(x * .9 + d * 1.3 + uTime * 2.), min(uFront + wob - d + crest * uFrontH * .26, ${(GLASS_Z - 0.03).toFixed(3)}));
      }
      void main(){
        vec3 p = position; float w = sin(p.x * .5 + uTime * 1.3) * .05 + sin(p.z * .7 - uTime * 1.6 + p.x * .2) * .06 + sin(p.x * .13 - p.z * .17 + uTime * .7) * .14;
        p.y = uW + w * min(1., .25 + .1 * abs(p.z + 6.)); vF = 0.; vH = 0.; vG = vec3(0., 1., 0.);
        if (uFront > -900.) {
          // most of the rows go where the wall is
          float v = 1. - uv.y, d = v < .08 ? mix(-8., -2., v / .08) : v < .7 ? mix(-2., 11., (v - .08) / .62) : 11. + 220. * pow((v - .7) / .3, 2.);
          p = tide(p.x, d); vG = cross(tide(p.x, d - .15) - p, tide(p.x + .3, d) - p); if (vG.y < 0.) vG = -vG;
          vF = 1.; vH = clamp((p.y - uW) / (uFrontH * 1.05), 0., 1.) + step(6., d);
        }
        vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `${NOISE}${SEA} varying vec3 vP, vG; varying float vF, vH;
      void main(){
        vec2 p = vP.xz; vec3 g = normalize(vG);
        vec2 n = (nz(p * .06 + uTime * .012).rg + nz(p * .13 - uTime * .021).gr + nz(p * .5 + uTime * .05).rg * .5 - 1.25) * .5;
        vec3 N = normalize(g + vec3(n.x, 0., n.y)); vec3 V = normalize(cameraPosition - vP); vec3 col;
        if (cameraPosition.y < uW && uFront0()) {
          float c = abs(dot(V, N)); float win = smoothstep(.5, .78, c + n.x * .25);
          vec3 rfr = refract(-V, -N, 1.33); float md = acos(clamp(dot(normalize(rfr + vec3(0., .001, 0.)), uMoonDir), -1., 1.));
          col = mix(waterColor(vec3(0., -.3, 0.)) * 1.2, waterColor(vec3(0., 1., 0.)) * 1.4 + vec3(.25, .42, .6) * .5, win);
          col += vec3(.75, .9, 1.) * 1.1 * smoothstep(.62, .9, nz(p * .16 + n * .3 + uTime * .02).g + win * .12) ;
          col += vec3(1.) * 2.5 * exp(-md * 5.) * win;
        } else {
          vec3 R = reflect(-V, N); float md = acos(clamp(dot(R, uMoonDir), -1., 1.)), fr = .03 + .97 * pow(1. - max(dot(N, V), 0.), 5.);
          col = vec3(.004, .018, .03) + mix(vec3(.02, .032, .07), vec3(.006, .01, .028), clamp(R.y, 0., 1.)) * fr + vec3(2., 2., 1.8) * smoothstep(.16, .03, md) * (fr + .1);
          if (vF > .5) {
            // dark at the foot, moonlight through the thin water at the top, foam in torn threads
            float h = min(vH, 1.), big = nz(vec2(p.x * .012, vP.y * .02 - uTime * .06)).r;
            float th = nz(vec2(p.x * .055 + big * .12, vP.y * .018 - uTime * .22)).g * .55 + nz(vec2(p.x * .19, vP.y * .07 - uTime * .5)).r * .45;
            col = mix(vec3(.002, .012, .022), vec3(.012, .095, .115), pow(h, 2.2)) * (.65 + .7 * big) + col * .35 * (1. - h * .5);
            float need = mix(.62, .78, smoothstep(0., .2, h)) - .5 * smoothstep(.72, 1., h) - .3 * smoothstep(.12, .0, h);
            float fo = smoothstep(need, need + .2, th + .1 * nz(p * .5 + vec2(0., vP.y * .3)).g);
            col = mix(col, vec3(.42, .52, .62) * (.3 + .5 * h + .35 * max(dot(N, uMoonDir), 0.)), fo * .9);
          }
          col *= uAir;
        }
        gl_FragColor = vec4(medium(col, vP + vec3(0., .02, 0.), cameraPosition), 1.);
      }`.replace("uFront0()", "vF < .001"),
  }));
  surface.frustumCulled = false; surface.renderOrder = 4;
  group.add(surface);

  /* ---- models ---- */
  const geo = (name: string) => {
    const out: { geometry: THREE.BufferGeometry; name: string; matrix: THREE.Matrix4 }[] = [];
    const root = models.getObjectByName(name);
    if (!root) throw new Error(`missing model ${name}`);
    root.updateMatrix();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const matrix = m === root ? m.matrix.clone() : root.matrix.clone().multiply(m.matrix);
      const g = m.geometry.clone(), pos = g.attributes.position, nor = g.attributes.normal;
      // Undo quantisation, so that shaders can work in metres.
      const P = new Float32Array(pos.count * 3), Q = new Float32Array(pos.count * 3), v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(matrix);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matrix).toArray(P, i * 3);
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize().toArray(Q, i * 3);
      }
      const h = new THREE.BufferGeometry();
      h.setAttribute("position", new THREE.BufferAttribute(P, 3)); h.setAttribute("normal", new THREE.BufferAttribute(Q, 3)); h.setIndex(g.index);
      out.push({ geometry: h, name: (m.material as THREE.Material).name, matrix });
    });
    return out;
  };
  const glows: THREE.ShaderMaterial[] = [];
  const place = (name: string, colors: Record<string, string>, defines: Record<string, unknown>, spots: THREE.Matrix4[], opts: THREE.ShaderMaterialParameters = {}) =>
    geo(name).map(({ geometry, name: mat }) => {
      const m = material(colors[mat] ?? "#888888", defines, {}, opts);
      if (mat === "podwin") { m.uniforms.uGlow.value = 1.9; glows.push(m); }
      const mesh = new THREE.InstancedMesh(geometry, m, spots.length);
      spots.forEach((s, i) => mesh.setMatrixAt(i, s));
      mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.name = name;
      group.add(mesh);
      return mesh;
    });
  const at = (x: number, z: number, s = 1, yaw = 0, sink = 0, tilt = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, bed(x, z) - sink, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, "YXZ")), new THREE.Vector3(s, s, s));

  place("wreck", { hull: "#3b2f29", wood: "#54402f" }, { ROCK: 1 }, [at(-6.5, -37, 1, 2.05, 0.3, 0.05)], { side: THREE.DoubleSide });
  place("pod", { podwall: "#cbbfae", podtrim: "#8a5a3a", podwin: "#ffb765" }, {}, [at(19, -40, 1, 0.3), at(27, -52, 1.15, 1), at(9.5, -62, 1.05, 0.5), at(-25, -50, 1.1, 0.9), at(-34, -34, 1, 0.2), at(34, -30, 1.1, 0.6)]);
  place("corridor", { podwall: "#cbbfae", podtrim: "#8a5a3a", podwin: "#ffb765" }, {}, [
    new THREE.Matrix4().compose(new THREE.Vector3(23, bed(23, -46) + 1, -46), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.6, 0)), new THREE.Vector3(1, 1, 0.75)),
    new THREE.Matrix4().compose(new THREE.Vector3(18.4, bed(18, -57) + 1, -57), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 1.05, 0)), new THREE.Vector3(1, 1, 1)),
  ]);
  const r = rng(77);
  const scatter = (list: [number, number, number][], sink = 0) => list.map(([x, z, s]) => at(x, z, s, r() * 6.28, sink * s, (r() - 0.5) * 0.2));
  const rocks: [number, number, number][][] = [
    [[-3.6, -9.6, 0.8], [5.6, -12.2, 1.5], [-9, -17, 2.3], [14, -22, 2.6], [-20, -24, 3.2]],
    [[3.9, -8.8, 0.6], [-6.4, -12.4, 1.3], [9.5, -15.5, 1.9], [-14, -29, 2.6], [2.5, -27, 1.2]],
    [[-2.2, -8.4, 0.35], [4.6, -10.2, 0.75], [-5, -10.6, 0.7], [7, -20, 1.4], [22, -29, 3.4], [-28, -20, 3.5]],
  ];
  rocks.forEach((list, i) => place(`rock_${i}`, { rock: "#4d5058" }, { ROCK: 1 }, scatter(list, 0.25)));
  const reef = (n: number, near: [number, number, number][], s0: number, s1: number, seed: number) => {
    const q = rng(seed), out = [...near];
    while (out.length < n) {
      const side = q() < 0.5 ? -1 : 1, z = -8.6 - q() * 15, x = side * (2.6 + q() * 7 + (-z - 8) * 0.35);
      out.push([x, z, s0 + q() * (s1 - s0)]);
    }
    return scatter(out);
  };
  place("coral_stag", { c_red: "#c8473a" }, { TIPS: 1 }, reef(16, [[-2.7, -7.7, 0.95], [3.4, -8.1, 1.1]], 0.7, 1.7, 5));
  place("coral_fan", { c_violet: "#8a63ad" }, {}, reef(12, [[2.5, -7.5, 1.0], [-3.7, -8.5, 1.4]], 0.9, 1.9, 91).map((m) => {
    const p = new THREE.Vector3().setFromMatrixPosition(m), s = new THREE.Vector3().setFromMatrixScale(m).x;
    return at(p.x, p.z, s, (r() - 0.5) * 1.1);
  }), { side: THREE.DoubleSide });
  place("coral_brain", { c_gold: "#cf9a43" }, {}, reef(14, [[-1.5, -7.6, 0.6], [1.35, -7.9, 0.45], [4.3, -7.9, 0.9]], 0.5, 1.7, 23));
  place("coral_tube", { c_pink: "#de8794" }, { TIPS: 1 }, reef(11, [[-3.2, -7.2, 0.8], [1.9, -8.3, 0.7]], 0.7, 1.5, 41));
  place("coral_table", { c_bone: "#d8ccb6" }, {}, reef(9, [[3.3, -7.2, 0.7], [-4.6, -8.0, 1.2]], 0.8, 1.9, 67), { side: THREE.DoubleSide });

  /* ---- kelp ---- */
  {
    const seg = 34, pos: number[] = [], nor: number[] = [], idx: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], n: number[]) => {
      const k = pos.length / 3; pos.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) nor.push(...n); idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    for (let i = 0; i < seg; i++) { const y0 = i / seg, y1 = (i + 1) / seg; quad([-0.012, y0, 0], [0.012, y0, 0], [0.012, y1, 0], [-0.012, y1, 0], [0, 0, 1]); }
    for (let i = 2; i < 30; i++) {
      const y = i / 30, a = i * 2.4, L = 0.42 * (1 - 0.35 * y), c = Math.cos(a), s = Math.sin(a), w = 0.014;
      quad([0, y - w, 0], [c * L * 0.5, y - w * 1.5, s * L * 0.5], [c * L * 0.5, y + w * 1.4, s * L * 0.5], [0, y + w * 0.5, 0], [-s, 0.35, c]);
      quad([c * L * 0.5, y - w * 1.5, s * L * 0.5], [c * L, y + w * 1.2, s * L], [c * L, y + w * 1.8, s * L], [c * L * 0.5, y + w * 1.4, s * L * 0.5], [-s, 0.35, c]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const q = rng(1234), n = 74, data = new Float32Array(n * 4), mesh = new THREE.InstancedMesh(g, material("#566b2a", { KELP: 1 }, { uGloss: { value: 0.5 } }, { side: THREE.DoubleSide }), n);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, z = -9.5 - q() * 21, x = side * (3.6 + (-z - 9) * 0.42 + q() * 6), a = q() * 6.28;
      data.set([4 + q() * 6.5, q() * 6.28, Math.cos(a) * 0.8, Math.sin(a) * 0.8], i * 4);
      mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(q() * 6).setPosition(x, bed(x, z) - 0.05, z));
    }
    g.setAttribute("aKelp", new THREE.InstancedBufferAttribute(data, 4));
    mesh.frustumCulled = false; mesh.renderOrder = 2;
    mesh.name = "kelp"; group.add(mesh);
  }

  /* ---- fish: a few hundred, each one a line of arithmetic ---- */
  {
    const f = geo("fish")[0].geometry, n = 330, a = new Float32Array(n * 4), b = new Float32Array(n * 4), q = rng(9);
    for (let i = 0; i < n; i++) {
      const school = i < 170 ? 0 : i < 280 ? 1 : 2;
      a.set([(q() + q() + q() - 1.5) * 2.6, (q() + q() - 1) * 1.1, (q() + q() - 1) * 1.7, q()], i * 4);
      b.set([school, 0.16 + q() * 0.12 + (school === 2 ? 0.14 : 0), q() * 6.28, q()], i * 4);
    }
    f.setAttribute("aA", new THREE.InstancedBufferAttribute(a, 4)); f.setAttribute("aB", new THREE.InstancedBufferAttribute(b, 4));
    const m = new THREE.ShaderMaterial({
      uniforms, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `uniform float uTime; attribute vec4 aA, aB; varying vec3 vP, vN; varying float vS, vY;
        vec3 path(float t){
          float s = aB.x; vec3 c = s < .5 ? vec3(0., 3.1, -13.5) : s < 1.5 ? vec3(2., 4.6, -20.) : vec3(-1., 1.25, -12.6);
          vec2 rr = s < .5 ? vec2(9.5, 4.6) : s < 1.5 ? vec2(-15., 8.) : vec2(-7.5, 3.);
          float sp = s < .5 ? .135 : s < 1.5 ? .085 : .11, an = t * sp + s * 2.1 + aA.x * .11;
          vec3 p = c + vec3(cos(an) * rr.x, sin(an * 2. + s) * .7, sin(an) * rr.y);
          return p + vec3(aA.x * .3, aA.y, aA.z) * (1. + .22 * sin(t * .5 + s * 2.)) + .1 * vec3(sin(t * .9 + aB.z), sin(t * 1.3 + aB.z * 2.), cos(t * .8 + aB.z));
        }
        void main(){
          vec3 c = path(uTime), d = normalize(path(uTime + .08) - c), r = normalize(cross(vec3(0., 1., 0.), d)), u = cross(d, r);
          vec3 p = position * aB.y; float beat = uTime * (9. + aB.w * 4.) + aB.z; p.x += sin(beat + position.z * 5.) * .07 * aB.y * (.35 - position.z);
          vP = c + r * p.x + u * p.y + d * p.z; vN = normalize(r * normal.x + u * normal.y + d * normal.z); vS = aB.w + aB.x * 2.; vY = position.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
        }`,
      fragmentShader: /* glsl */ `${NOISE}${SEA} varying vec3 vP, vN; varying float vS, vY;
        void main(){ vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; vec3 V = normalize(cameraPosition - vP);
          vec3 alb = mix(vec3(.6, .68, .72), vec3(.12, .2, .28), smoothstep(.0, .12, vY)); if (vS > 4.) alb = mix(vec3(.95, .6, .2), vec3(.85, .25, .12), smoothstep(-.02, .08, vY));
          vec3 col = lightSea(alb, N, vP, cameraPosition, .9);
          float gl = pow(max(dot(reflect(-V, N), normalize(vec3(.1, 1., .25))), 0.), 5.); col += gl * vec3(.35, .7, .85) * uSea * .5 * smoothstep(-.3, .3, uW - vP.y) + gl * vec3(.4, .5, .7) * uAir * .7;
          gl_FragColor = vec4(medium(col, vP, cameraPosition), 1.); }`,
    });
    const mesh = new THREE.InstancedMesh(f, m, n);
    mesh.frustumCulled = false; mesh.renderOrder = 2;
    group.add(mesh);
  }

  /* ---- jellyfish: the lanterns of the neighbourhood ---- */
  {
    const pos: number[] = [], idx: number[] = [], S = 28, R = 12;
    for (let j = 0; j <= R; j++) for (let i = 0; i <= S; i++) {
      const v = j / R, a = (i / S) * Math.PI * 2, rad = Math.sin(v * 1.75) * 0.5 * (1 + 0.05 * v * Math.cos(a * 8));
      pos.push(Math.cos(a) * rad, Math.cos(v * 1.75) * 0.42 + 0.05, Math.sin(a) * rad);
    }
    for (let j = 0; j < R; j++) for (let i = 0; i < S; i++) { const k = j * (S + 1) + i; idx.push(k, k + 1, k + S + 1, k + 1, k + S + 2, k + S + 1); }
    for (let t = 0; t < 11; t++) {
      const a = (t / 11) * 6.283, arm = t % 3 === 0, rad = arm ? 0.12 : 0.44, L = arm ? 1.1 : 1.9, w = arm ? 0.05 : 0.009, k0 = pos.length / 3;
      for (let j = 0; j <= 14; j++) for (const s of [-1, 1]) pos.push(Math.cos(a) * rad - Math.sin(a) * w * s * (1 - j / 16), -0.02 - (j / 14) * L, Math.sin(a) * rad + Math.cos(a) * w * s * (1 - j / 16));
      for (let j = 0; j < 14; j++) { const k = k0 + j * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const q = rng(55), n = 14, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    const near = [[-2.9, 3.5, -11.5, 0.6], [3.9, 4.3, -14, 0.75], [-1.6, 7.4, -19, 0.8], [-6.4, 5.6, -18, 1.1], [7.5, 6.8, -20, 1.2]];
    for (let i = 0; i < n; i++) {
      const p = near[i] ?? [(i % 2 ? 1 : -1) * (5 + q() * 15), 3 + q() * 9, -19 - q() * 24, 0.6 + q() * 1.1];
      a.set(p, i * 4); b.set([q() * 6.28, 0.7 + q() * 0.5, q(), q()], i * 4);
    }
    g.setAttribute("aA", new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute("aB", new THREE.InstancedBufferAttribute(b, 4));
    const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `uniform float uTime; attribute vec4 aA, aB; varying vec3 vP, vN, vO; varying float vC;
        void main(){ float t = uTime * aB.y + aB.x, pu = pow(.5 + .5 * sin(t * 1.6), 2.); vec3 p = position; float low = max(-p.y, 0.);
          p.xz *= 1. + (.22 * pu - .08) * smoothstep(.35, -.05, p.y) * step(-.03, p.y); p.y += .06 * pu * step(-.03, p.y);
          p.x += sin(t * .8 + low * 3.2 + p.z * 4.) * .11 * low; p.z += cos(t * .7 + low * 2.7 + p.x * 4.) * .11 * low;
          vO = p; vec3 c = aA.xyz + vec3(sin(uTime * .05 + aB.x) * 1.6, sin(uTime * .11 + aB.x * 2.) * .7 + pu * .1, cos(uTime * .043 + aB.x) * 1.3);
          vP = c + p * aA.w; vN = normal; vC = aB.z; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
      fragmentShader: /* glsl */ `${NOISE}${SEA} varying vec3 vP, vN, vO; varying float vC;
        void main(){ vec3 V = normalize(cameraPosition - vP); float rim = pow(1. - abs(dot(normalize(vN), V)), 1.7);
          vec3 c = vC < .45 ? vec3(.25, .75, 1.) : vC < .75 ? vec3(1., .42, .62) : vec3(.65, .5, 1.);
          float bell = step(-.03, vO.y); float rad = .55 + .45 * cos(atan(vO.z, vO.x) * 8.);
          vec3 col = c * (bell * (.05 + .55 * rim + .12 * rad * smoothstep(.5, .1, vO.y)) + (1. - bell) * .22 * smoothstep(-2., 0., vO.y));
          float d = length(cameraPosition - vP); gl_FragColor = vec4(col * exp(-d * mix(.022, .006, uAir)) * (1. + uAir * .5), 1.); }`,
    }), n);
    mesh.frustumCulled = false; mesh.renderOrder = 6;
    group.add(mesh);
  }

  /* ---- drifting specks, and bubbles when the sea comes home ---- */
  const bubble = { uBurst: { value: -100 } };
  {
    const n = 1300, p = new Float32Array(n * 3), q = rng(3), s = new Float32Array(n);
    for (let i = 0; i < n; i++) { p.set([(q() - 0.5) * 22, q() * 10 - 1, GLASS_Z - 0.4 - q() ** 1.4 * 20], i * 3); s[i] = q(); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("aS", new THREE.BufferAttribute(s, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...uniforms, ...bubble },
      vertexShader: /* glsl */ `uniform float uTime, uW, uBurst; attribute float aS; varying float vA;
        void main(){ vec3 p = position; float b = uTime - uBurst, on = step(0., b) * smoothstep(9., 5., b) * step(.35, aS);
          p.y = mod(p.y + 1. - uTime * (.05 + aS * .06) + sin(uTime * .2 + aS * 40.) * .2, 10.) - 1.; p.x += sin(uTime * .13 + aS * 50.) * .4;
          vec3 u = position; u.x *= .35; u.z = ${GLASS_Z.toFixed(2)} - .1 + (u.z - ${GLASS_Z.toFixed(2)}) * .16; u.y = mod(position.y + b * (1.6 + aS * 2.4), 10.) - 1.; u.x += sin(b * 5. + aS * 60.) * .06; p = mix(p, u, step(.5, on) * step(0., b) * step(b, 9.));
          vec4 v = viewMatrix * vec4(p, 1.); float d = -v.z; vA = (on > 0. ? on * .8 : .32) * smoothstep(uW, uW - .2, p.y) * exp(-d * .07) * smoothstep(1., 2., d);
          gl_PointSize = (on > 0. ? 26. + 46. * aS * aS : 7. + 9. * aS) * projectionMatrix[1][1] / d * 1.; gl_Position = projectionMatrix * v; }`,
      fragmentShader: "varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.45, .7, .8) * vA * smoothstep(1., .1, d), 1.); }",
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 7;
    group.add(pts);
  }

  /* ---- the whale ---- */
  const beat = { uBeat: { value: 0 } }, whale = new THREE.Group();
  for (const { geometry, name } of geo("whale")) {
    const plain = name === "whale" || name === "whalebelly";
    whale.add(new THREE.Mesh(geometry, material(name === "eye" ? "#050507" : "#6b7f90", { WHALE: 1, DETAIL: plain ? "0." : "1." }, { ...beat, uGloss: { value: name === "eye" ? 2 : 0.5 } })));
  }
  whale.children.forEach((c) => { c.frustumCulled = false; c.renderOrder = 2; });
  group.add(whale);
  let angle = -2.2, rate = 0.075, hurry = 1;
  const FRONT = Math.PI / 2;
  const where = (a: number, v: THREE.Vector3) => v.set(-33 * Math.cos(a), 6.2 + 1.3 * Math.sin(a * 2 + 0.5) - 0.9 * Math.sin(a), -52 + 31 * Math.sin(a));
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();

  void WINDOW;
  return {
    group, uniforms,
    heavy: group.children.filter((o) => o.name === "kelp" || o.name.startsWith("coral")),
    callWhale(seconds) {
      let gap = (FRONT - 0.12 - angle) % (Math.PI * 2);
      if (gap < 0) gap += Math.PI * 2;
      // If it is out of sight in the dark, it may as well start closer.
      if (gap > seconds * rate * 1.6 && Math.sin(angle) < 0.1) { angle = FRONT - 0.12 - seconds * rate; hurry = 1; }
      else hurry = Math.min(2.4, Math.max(0.45, gap / (seconds * rate)));
    },
    whaleDistance: () => whale.position.distanceTo(p1.set(0, 2.3, -6)),
    setFront(z, height) {
      front.uFront.value = z ?? -1000;
      front.uFrontH.value = z === null ? 0 : height;
    },
    burst() { bubble.uBurst.value = noise.uTime.value; },
    update(dt) {
      const before = Math.sin(angle);
      angle += dt * rate * hurry;
      if (before > 0.2 && Math.sin(angle) <= 0.2) hurry = 1;
      where(angle, p0); where(angle + 0.02, p1);
      whale.position.copy(p0);
      whale.lookAt(p1);
      whale.rotateZ(0.1 * Math.sin(angle * 3));
      beat.uBeat.value += dt * 1.25 * Math.max(0.8, hurry);
      const w = uniforms.uW.value as number;
      surface.visible = w > -1.6 || front.uFront.value > -900;
    },
  };
}
