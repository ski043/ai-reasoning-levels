import * as THREE from "three";
import { glowTexture, rng, smooth, clamp } from "./util";
import { WINDOW } from "./interior";
import type { Sound } from "./audio";

export const PORTER_SECONDS = 33;

const VISITS = [
  { words: "SLEEP WELL", iris: [1.0, 0.62, 0.16], line: "“Sleep well,” he writes, in the only ink there is." },
  { words: "YOU ARE SAFE", iris: [0.16, 0.95, 0.82], line: "He has checked the windows. You are safe." },
  { words: "HELLO, SMALL ONE", iris: [0.72, 0.45, 1.0], line: "He has been wondering who had Room 9." },
  { words: "NO NEED TO GO UP", iris: [0.35, 0.72, 1.0], line: "He thinks you should stay another night." },
  { words: "I KEEP WATCH", iris: [1.0, 0.38, 0.42], line: "Eighty years on the night shift, and counting." },
];

export function buildPorter(sound: Sound) {
  const group = new THREE.Group();
  const r = rng(99);
  const glowTex = glowTexture();
  const time = { value: 0 };

  // ---------- the far-off body ----------
  const whale = new THREE.Group();
  {
    const profile: [number, number][] = [[0, -13], [0.35, -12], [0.7, -9], [1.6, -5], [2.7, 0], [3.1, 4], [2.9, 7.5], [2.2, 10], [1.1, 11.6], [0, 12]];
    const geo = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 48);
    geo.rotateZ(Math.PI / 2); // nose towards -x
    const swim = (mat: THREE.Material) => {
      mat.onBeforeCompile = (s) => {
        s.uniforms.uTime = time;
        s.vertexShader = "uniform float uTime;\n" + s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nfloat tl = max(0.0, position.x + 2.0); transformed.y += sin(uTime * 1.1 - position.x * 0.25) * tl * tl * 0.012;",
        );
      };
      return mat;
    };
    const col: number[] = [];
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const belly = clamp(-p.getY(i) / 3);
      const groove = belly > 0.2 ? 0.6 + 0.4 * Math.abs(Math.sin(p.getZ(i) * 5)) : 1;
      const c = new THREE.Color(0x061a2e).lerp(new THREE.Color(0x2a6d92), Math.max(belly * groove, clamp(p.getY(i) / 3) * 0.45));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    whale.add(new THREE.Mesh(geo, swim(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))));
    const fin = new THREE.Shape();
    fin.moveTo(0, 0);
    fin.quadraticCurveTo(2.5, -0.5, 6, -3);
    fin.quadraticCurveTo(3, -2.6, 1.6, -0.4);
    const finGeo = new THREE.ShapeGeometry(fin);
    const skin = new THREE.MeshBasicMaterial({ color: 0x0b2a40, side: THREE.DoubleSide, fog: false });
    const f = new THREE.Mesh(finGeo, skin);
    f.position.set(-3, -1.8, 2.4);
    whale.add(f);
    const fluke = new THREE.Shape();
    fluke.moveTo(-0.5, 0);
    fluke.quadraticCurveTo(1, 1, 3, 3.6);
    fluke.quadraticCurveTo(2, 1, 2.2, 0);
    fluke.quadraticCurveTo(2, -1, 3, -3.6);
    fluke.quadraticCurveTo(1, -1, -0.5, 0);
    const fk = new THREE.Mesh(new THREE.ShapeGeometry(fluke), skin);
    fk.position.set(12.6, 0, 0);
    fk.rotation.x = 1.1;
    fk.name = "fluke";
    whale.add(fk);
    // constellations along his flank
    const pts: number[] = [];
    for (let i = 0; i < 900; i++) {
      const x = -11 + r() * 22;
      const rad = x < -2 ? 3.0 - Math.max(0, -x - 7) * 0.32 : x < 2 ? 2.75 : 2.7 - (x - 2) * 0.22;
      const a = -0.35 + (r() < 0.55 ? Math.sin(x * 0.6) * 0.22 : r() * 1.4 - 0.4);
      pts.push(x, Math.sin(a) * rad * 1.02, Math.cos(a) * rad * 1.02);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const pm = swim(new THREE.PointsMaterial({ map: glowTex, color: 0x8ffff0, size: 0.42, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    whale.add(new THREE.Points(pg, pm));
    const small = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false }));
    small.position.set(-8.2, 0.1, 2.35);
    whale.add(small);
  }
  group.add(whale);

  // ---------- the eye at the window ----------
  const face = new THREE.Group();
  group.add(face);
  const EYE = 1.7;
  const eyePos = new THREE.Vector3(0, WINDOW.y - 0.05, -8.4);
  const skinColor = (geo: THREE.BufferGeometry, amp: number) => {
    const p = geo.attributes.position;
    const col: number[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = Math.sin(v.x * 5.3 + Math.sin(v.y * 4) * 2) * Math.sin(v.y * 7.1 + v.z * 2) + Math.sin(v.y * 16 + Math.sin(v.x * 2) * 3) * 0.4;
      const k = clamp(0.35 + n * 0.3 + (v.z / v.length()) * 0.15);
      const c = new THREE.Color(0x020812).lerp(new THREE.Color(0x1b4257), k);
      col.push(c.r, c.g, c.b);
      v.multiplyScalar(1 + n * amp);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    return geo;
  };
  const skin = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const head = new THREE.Mesh(skinColor(new THREE.SphereGeometry(6.5, 200, 140), 0.012), skin);
  head.scale.set(1.7, 1.15, 0.85);
  head.position.set(0, 1.6, eyePos.z - 6.1);
  face.add(head);
  // folds of skin around the socket
  for (let i = 0; i < 4; i++) {
    const fold = new THREE.Mesh(skinColor(new THREE.TorusGeometry(EYE * (1.08 + i * 0.22), 0.2 - i * 0.025, 16, 96), 0.02), skin);
    fold.position.copy(eyePos);
    fold.position.z += 0.25 - i * 0.28;
    fold.scale.set(1.12 + i * 0.06, 0.9, 1);
    face.add(fold);
  }
  const eyeUniforms = { uIris: { value: new THREE.Color() }, uPupil: { value: 1 }, uTime: time };
  const eyeball = new THREE.Mesh(
    new THREE.SphereGeometry(EYE, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: eyeUniforms,
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `uniform vec3 uIris; uniform float uPupil; uniform float uTime; varying vec3 vP;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 p = vP;
          float d = acos(clamp(p.z, -1.0, 1.0));
          float a = atan(p.y, p.x);
          vec2 q = vec2(cos(a), sin(a));
          float fib = n(q * 24.0 + d * 3.0) * 0.6 + n(q * 60.0 - d * 9.0) * 0.4;
          float flow = n(p.xy * 9.0 + uTime * 0.12);
          vec3 col = vec3(0.015, 0.03, 0.05) + vec3(0.04,0.09,0.11) * flow;
          float iris = smoothstep(0.66, 0.6, d);
          vec3 ic = uIris * (0.12 + fib * fib * 1.25) * (1.25 - d * 1.1);
          ic += vec3(1.0, 0.85, 0.5) * smoothstep(0.34, 0.22, d / uPupil) * 0.35;
          ic += uIris * pow(n(p.xy * 38.0), 9.0) * 2.5 * (0.6 + 0.4 * sin(uTime * 2.0 + d * 20.0));
          col = mix(col, ic, iris);
          float pupil = length(vec2(p.x * 0.72, p.y * 1.35)) / uPupil;
          col = mix(col, vec3(0.0, 0.004, 0.01), smoothstep(0.24, 0.215, pupil) * step(0.0, p.z));
          col *= smoothstep(0.72, 0.62, d) * 0.5 + 0.5;
          vec3 l = normalize(vec3(-0.35, 0.45, 0.82));
          col += vec3(0.8,0.95,1.0) * (pow(max(dot(p,l),0.0), 260.0) * 1.4 + pow(max(dot(p,normalize(vec3(0.3,-0.2,0.93))),0.0), 900.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  eyeball.position.copy(eyePos);
  face.add(eyeball);
  const lidGeo = (top: boolean) => skinColor(new THREE.SphereGeometry(EYE * 1.045, 80, 40, 0, Math.PI, top ? 0 : Math.PI / 2, Math.PI / 2), 0.006);
  const upper = new THREE.Mesh(lidGeo(true), skin);
  const lower = new THREE.Mesh(lidGeo(false), skin);
  upper.position.copy(eyePos);
  lower.position.copy(eyePos);
  face.add(upper, lower);
  // a faint line of light along each eyelid, so that a blink reads in the dark
  for (const lid of [upper, lower]) {
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(EYE * 1.052, 0.014, 6, 90, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x2b6c72, fog: false }),
    );
    rim.rotation.x = Math.PI / 2;
    lid.add(rim);
  }
  const freckles: number[] = [];
  for (let i = 0; i < 500; i++) {
    const a = r() * Math.PI * 2;
    const d = EYE * 1.25 + Math.pow(r(), 2) * 4;
    freckles.push(Math.cos(a) * d * 1.2, eyePos.y + Math.sin(a) * d * 0.8, eyePos.z + 0.55 - (d - EYE) * 0.2);
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(freckles, 3));
  const freckleMat = new THREE.PointsMaterial({ map: glowTex, color: 0x6ffff0, size: 0.1, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  face.add(new THREE.Points(fg, freckleMat));

  // ---------- writing on the glass ----------
  const writing = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uForm: { value: 0 }, uFade: { value: 0 }, uTime: time, uColor: { value: new THREE.Color(0x9ffff0) }, uScale: { value: 1 } },
    vertexShader: `attribute vec3 from; attribute float seed; uniform float uForm; uniform float uTime; uniform float uScale; varying float vA;
      void main(){
        float k = smoothstep(0.0, 1.0, clamp(uForm * 1.6 - seed * 0.6, 0.0, 1.0));
        vec3 p = mix(from, position, k);
        p.x += sin(uTime * 2.0 + seed * 40.0) * 0.008;
        p.y += cos(uTime * 1.7 + seed * 30.0) * 0.008;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = 0.5 + 0.5 * sin(uTime * 3.0 + seed * 60.0);
        gl_PointSize = (0.026 + seed * 0.012) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uFade; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uColor * (0.6 + vA * 0.5), smoothstep(0.5, 0.0, d) * uFade); }`,
  });
  const words = new THREE.Points(new THREE.BufferGeometry(), writing);
  words.frustumCulled = false;
  words.renderOrder = 10;
  group.add(words);

  function write(text: string) {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 80;
    const g = c.getContext("2d")!;
    g.font = "54px Georgia, serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#fff";
    g.fillText(text, 320, 42, 630);
    const data = g.getImageData(0, 0, 640, 80).data;
    const to: number[] = [];
    const from: number[] = [];
    const seed: number[] = [];
    for (let y = 0; y < 80; y += 3) {
      for (let x = 0; x < 640; x += 3) {
        if (data[(y * 640 + x) * 4 + 3] < 128) continue;
        to.push((x - 320) * 0.0052, WINDOW.y - 1.05 + (40 - y) * 0.0062, -4.45);
        from.push((Math.random() - 0.5) * 7, Math.random() * 5 - 0.5, -5 - Math.random() * 3);
        seed.push(Math.random());
      }
    }
    words.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(to, 3));
    geo.setAttribute("from", new THREE.Float32BufferAttribute(from, 3));
    geo.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 1));
    words.geometry = geo;
  }

  const light = new THREE.PointLight(0xffaa44, 0, 16, 1.6);
  light.position.set(0, WINDOW.y, -3.3);
  group.add(light);

  let t = -1;
  let visit = 0;
  let cue = 0;
  face.visible = whale.visible = words.visible = false;

  const state = { active: false, dark: 0, lift: 0, shake: 0 };

  function start(say: (s: string) => void, gift: () => void) {
    if (t >= 0) return false;
    t = 0;
    cue = 0;
    state.active = true;
    const v = VISITS[visit % VISITS.length];
    visit++;
    eyeUniforms.uIris.value.setRGB(v.iris[0], v.iris[1], v.iris[2]);
    light.color.setRGB(v.iris[0], v.iris[1], v.iris[2]);
    write(v.words);
    cues = [
      [0.3, () => { sound.bell(); say("You ring. Somewhere very far below, something wakes."); }],
      [2.2, () => { sound.rumble(9); say("The lanterns of the sea go out, one by one."); }],
      [4.2, () => { sound.whale(0); say("That is not a mountain."); }],
      [10.6, () => say("")],
      [11.2, () => { sound.heartbeat(); }],
      [13.4, () => { sound.whale(1); say("The Night Porter has arrived."); }],
      [18.0, () => sound.shimmer()],
      [19.0, () => say(v.line)],
      [23.0, () => { sound.whale(2); gift(); }],
      [25.5, () => say("He leaves a pearl on the window seat.")],
      [31.5, () => say("")],
    ];
    return true;
  }
  let cues: [number, () => void][] = [];

  const target = new THREE.Vector3();
  const gaze = new THREE.Vector3(0, WINDOW.y, 0);

  function update(dt: number, now: number, camera: THREE.Camera, pixelHeight: number) {
    time.value = now;
    if (t < 0) return;
    t += dt;
    while (cue < cues.length && t >= cues[cue][0]) cues[cue++][1]();

    state.dark = smooth(0.8, 3.2, t) - smooth(28, 32, t);
    state.lift = smooth(14, 18, t) - smooth(25, 29, t);
    state.shake = (smooth(3, 5, t) - smooth(8, 11, t)) * 0.6 + (smooth(12.8, 13.4, t) - smooth(13.6, 15, t));

    // the long pass
    const pass = (t - 3) / 8.4;
    whale.visible = pass > 0 && pass < 1;
    whale.position.set(34 - pass * 68, 2.8 + Math.sin(pass * 3) * 1.2, -19 + Math.sin(pass * Math.PI) * 5);
    whale.rotation.set(0, -0.12, Math.sin(pass * 4) * 0.05);
    const fk = whale.getObjectByName("fluke")!;
    fk.position.y = Math.sin(now * 1.1 - 12.6 * 0.25) * 14.6 * 14.6 * 0.012;

    // the eye
    face.visible = t > 11 && t < 30.5;
    if (face.visible) {
      const arrive = smooth(11, 13.8, t) - smooth(26.5, 30.2, t);
      face.position.z = -(1 - arrive) * 14;
      skin.color.setScalar(arrive * arrive);
      let open = smooth(13.2, 14.6, t) - smooth(26, 27.2, t);
      for (const blink of [17.4, 22.2, 22.75]) open *= 1 - (smooth(blink - 0.16, blink, t) - smooth(blink + 0.05, blink + 0.3, t));
      upper.rotation.x = -open * 1.12;
      lower.rotation.x = open * 0.95;
      freckleMat.opacity = arrive * (0.55 + Math.sin(now * 2) * 0.2);
      // he looks around, then finds you
      if (t < 16.5) target.set(Math.sin(t * 1.9) * 7, WINDOW.y + 1, 2);
      else if (t < 19.5 || t > 21) target.copy(camera.position);
      else target.set(-4.5, 1, 2);
      gaze.lerp(target, 1 - Math.exp(-dt * 4));
      eyeball.lookAt(gaze.x, gaze.y, gaze.z + 3);
      eyeUniforms.uPupil.value = 1.55 - smooth(14.4, 16.5, t) * 0.75 + Math.sin(t * 1.3) * 0.05 + smooth(19.5, 20.5, t) * 0.3;
      light.intensity = open * arrive * 2.6;
    } else light.intensity = 0;

    words.visible = t > 17.5 && t < 30;
    writing.uniforms.uForm.value = smooth(17.8, 21, t) - smooth(26.5, 29.5, t) * 0.7;
    writing.uniforms.uFade.value = smooth(17.6, 19, t) - smooth(27, 29.8, t);
    writing.uniforms.uScale.value = pixelHeight;

    if (t > PORTER_SECONDS) {
      t = -1;
      state.active = false;
      state.dark = state.lift = state.shake = 0;
      face.visible = whale.visible = words.visible = false;
    }
  }

  return { group, start, update, state };
}
