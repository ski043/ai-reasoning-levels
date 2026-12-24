import * as T from "three";
import { skyArt } from "./art";
import { cabin, buttonAt, switchAt } from "./cabin";
import { Studio, vec, type XYZ } from "./studio";

function landscape(s: Studio) {
  const texture = skyArt();
  s.textures.push(texture);
  const sky = new T.Mesh(
    new T.PlaneGeometry(112, 100),
    new T.ShaderMaterial({
      uniforms: { art: { value: texture }, time: s.time, magic: s.magic },
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v;uniform float time,magic;uniform sampler2D art;
      void main(){
        vec2 uv=(v-.5)*vec2(112./36.,100./18.)+.5;
        float a=smoothstep(.48,.62,uv.y);
        float r=length((uv-vec2(.544,.625))*vec2(2.,1.));
        uv.y+=a*smoothstep(.027,.08,r)*(.003+magic*.012)*sin(uv.x*38.+time*.38);
        vec3 c=texture2D(art,uv).rgb;
        c+=magic*a*vec3(.08,.19,.14);
        gl_FragColor=vec4(c,1.);
      }`,
    }),
  );
  sky.position.set(0, 4.16, -18);
  s.scene.add(sky);
  return sky;
}

function snow(s: Studio, inside: boolean, elapsed: { value: number }) {
  const g = new T.BufferGeometry(),
    a = [];
  for (let i = 0; i < (inside ? 1500 : 1800); i++) a.push(s.rand(), s.rand(), s.rand());
  g.setAttribute("position", new T.Float32BufferAttribute(a, 3));
  const flakes = new T.Points(
    g,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: s.time, magic: s.magic, elapsed },
      defines: inside ? { INSIDE: 1 } : {},
      vertexShader: `
      uniform float time,magic,elapsed;
      varying float size,alpha;
      void main(){
        vec3 r=position;
        size=fract(r.x*371.);
        float t=time*.08;
        #ifdef INSIDE
          t=elapsed*.11;
          vec3 p=vec3((r.x-.5)*9.,fract(r.y-t*(size+.6))*4.8,(r.z-.5)*9.);
          float a=elapsed*(.65+size*.22)+r.x*23.;
          p.xz+=vec2(sin(a),cos(a))*.6;
          p=mix(vec3(-1.25,.96,-.24),p,smoothstep(0.,1.4,elapsed-r.z*.46));
          alpha=magic;
        #else
          vec3 p=vec3((r.x-.5)*13.+.32*sin(r.z*22.+t*9.),fract(r.y-t*(size+.4))*9.-2.,-5.2-r.z*6.);
          alpha=.38+.44*size;
        #endif
        vec4 eye=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((11.+size*34.)/(-eye.z),1.,69.);
      }`,
      fragmentShader: `varying float size,alpha;
      void main(){
        vec2 v=gl_PointCoord-.5;float d=length(v)*2.;
        float b=1.-smoothstep(.08,.91,d);
        vec3 color=vec3(.84,.94,1.);
        #ifdef INSIDE
          if(size>.65){
            float a=atan(v.y,v.x);
            b=max(b*.73,(1.-smoothstep(.02,.11,abs(sin(3.*a))*d))*(1.-smoothstep(.68,1.,d)));
            color=size>.81?vec3(1.,.64,.19):vec3(.61,1.,1.);
          }
        #endif
        gl_FragColor=vec4(color,b*alpha);
      }`,
    }),
  );
  flakes.frustumCulled = false;
  flakes.renderOrder = 4;
  s.scene.add(flakes);
  return flakes;
}

// A six-fold crystal assembles above the table and drifts to the centre of the window.
function crystal(s: Studio) {
  const group = new T.Group();
  const frost = new T.MeshBasicMaterial({ color: 0xd2ffff });
  const gold = new T.MeshBasicMaterial({ color: 0xffda78 });
  const gem = new T.OctahedronGeometry(1);
  function arm(x: number, y: number, z: number, w: number, h: number, turn: number, material = frost) {
    const piece = new T.Mesh(gem, material);
    piece.position.set(x, y, z);
    piece.rotation.z = turn;
    piece.scale.set(w, h, w);
    group.add(piece);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const branch = (x: number, y: number, w: number, h: number, turn: number, material = frost) => {
      arm(
        Math.cos(a) * x - Math.sin(a) * y,
        Math.sin(a) * x + Math.cos(a) * y,
        0,
        w,
        h,
        turn + a,
        material,
      );
    };
    branch(0, 0.53, 0.03, 0.53, 0);
    branch(0, 1.08, 0.041, 0.073, 0, gold);
    for (const k of [-1, 1]) {
      branch(0.106 * k, 0.755, 0.022, 0.19, -0.76 * k);
      branch(0.128 * k, 0.583, 0.022, 0.22, -0.76 * k);
      branch(0.117 * k, 0.36, 0.021, 0.171, 0.75 * k, gold);
      branch(0.117 * k, 0.116, 0.021, 0.177, -0.75 * k, gold);
      branch(0.237 * k, 0.413, 0.03, 0.058, -0.52 * k);
    }
  }
  arm(0, 0, 0, 0.09, 0.09, 0, gold);
  s.scene.add(group);
  return (t: number) => {
    group.visible = t > 0 && t < 9.8;
    if (!group.visible) return;
    const u = T.MathUtils.smoothstep(t, 0, 2.62);
    const scale = u * (1 - T.MathUtils.smoothstep(t, 7.65, 9.8));
    group.scale.setScalar(scale * (0.82 + 0.031 * Math.sin(t * 4)));
    group.rotation.set(0.21 * Math.sin(t), 0.45 * Math.cos(t * 1.7), t * 0.44 + (1 - scale) * 3);
    group.position.set(
      -1.25 * (1 - u),
      0.99 + 1.42 * u + 0.41 * Math.sin(u * Math.PI) + 0.06 * Math.sin(t * 2),
      -0.24 - u * 2.5,
    );
  };
}

function soundscape() {
  let ctx: AudioContext | undefined, volume: GainNode;
  let enabled = true;
  function init() {
    if (!enabled) return;
    if (!ctx) {
      ctx = new AudioContext();
      volume = ctx.createGain();
      volume.connect(ctx.destination);
      volume.gain.value = 0.46;
    }
    if (ctx.state === "suspended") void ctx.resume();
  }
  function tone(f: number, t: number, duration: number, gain: number) {
    if (!ctx) return;
    const when = ctx.currentTime + t;
    for (const partial of [1, 2.005, 3.012]) {
      const o = ctx.createOscillator(),
        v = ctx.createGain();
      o.frequency.value = f * partial;
      v.gain.setValueAtTime(0, when);
      v.gain.linearRampToValueAtTime(gain / (partial * partial), when + 0.014);
      v.gain.exponentialRampToValueAtTime(0.0001, when + duration / Math.sqrt(partial));
      o.connect(v);
      v.connect(volume);
      o.start(when);
      o.stop(when + duration);
    }
  }
  return {
    mute(value: boolean) {
      enabled = !value;
      init();
      if (ctx) volume.gain.setTargetAtTime(enabled ? 0.46 : 0, ctx.currentTime, 0.02);
      if (enabled) tone(880, 0, 0.4, 0.1);
    },
    click(on: boolean) {
      init();
      tone(on ? 1200 : 760, 0, 0.07, 0.2);
      tone(on ? 670 : 440, 0.04, 0.12, 0.12);
    },
    surprise() {
      init();
      [
        0, 7, 12, 16, 19, 24, 23, 19, 16, 14, 7, 11, 14, 19, 16, 12, 9, 12, 16, 21, 19, 16, 14, 7, 0, 7, 12,
        16, 19, 24,
      ].forEach((n, i) => {
        tone(329.628 * 2 ** (n / 12), i * 0.264, 2.1, i % 4 === 0 ? 0.153 : 0.082);
        if (i % 4 === 0)
          tone(164.814 * 2 ** ([0, 0, 7, 7, 5, 5, 0, 0][i / 4] / 12), i * 0.264, 2.83, 0.116);
      });
    },
    dispose() {
      void ctx?.close();
    },
  };
}

export function explore(
  canvas: HTMLCanvasElement,
  button: HTMLButtonElement,
  pull: HTMLButtonElement,
  changed: (v: boolean) => void,
) {
  const r = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  const s = new Studio();
  s.scene.background = new T.Color("#102747");
  const sky = landscape(s);
  cabin(s);
  const elapsed = { value: 15 };
  snow(s, false, elapsed);
  const inside = snow(s, true, elapsed);
  const shimmer = crystal(s);
  const cam = new T.PerspectiveCamera(52, 1, 0.035, 66);
  const sound = soundscape();
  const keys = new Set<string>();
  let yaw = 0,
    pitch = 0.019,
    lookX = 0,
    lookY = pitch,
    lit = true,
    paused = false;
  const start = vec(0, 1.64, 3.15);
  cam.position.copy(start);
  const walking = vec();
  const clamp = T.MathUtils.clamp;
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    cam.aspect = w / h;
    cam.fov = clamp(51 * Math.pow(1.73 / cam.aspect, 0.46), 49, 84);
    cam.updateProjectionMatrix();
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.65, Math.sqrt(3000000 / (w * h))));
    r.setSize(w, h, false);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  let dragging = false,
    lastX = 0,
    lastY = 0,
    magicStart = -15000;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!dragging) return;
    lookX -= (e.clientX - lastX) * 0.004;
    lookY = clamp(lookY - (e.clientY - lastY) * 0.004, -1.29, 1.32);
    lastX = e.clientX;
    lastY = e.clientY;
  };
  canvas.onlostpointercapture = () => {
    dragging = false;
  };
  const reset = () => {
    lookX = yaw = 0;
    pitch = lookY = 0.019;
    walking.set(0, 0, 0);
    cam.position.copy(start);
  };
  const toggle = () => {
    lit = !lit;
    changed(lit);
    sound.click(lit);
  };
  const surprise = () => {
    if (elapsed.value < 10) return;
    elapsed.value = 0;
    magicStart = performance.now();
    sound.surprise();
  };
  function keydown(e: KeyboardEvent) {
    if (paused || e.altKey || e.metaKey || e.ctrlKey) return;
    if (
      [
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "KeyR",
        "KeyL",
      ].includes(e.code)
    ) {
      e.preventDefault();
      keys.add(e.code);
      if (e.code === "KeyR") reset();
      if (e.code === "KeyL" && !e.repeat) toggle();
    }
  }
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => {
    keys.clear();
    dragging = false;
  };
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", blur);
  button.onclick = surprise;
  pull.onclick = toggle;
  function walk(dt: number) {
    const k = (a: string) => Number(keys.has(a));
    lookX += (k("ArrowLeft") - k("ArrowRight")) * dt * 1.64;
    lookY = clamp(lookY + (k("ArrowUp") - k("ArrowDown")) * dt * 1.2, -1.29, 1.32);
    const f = 1 - Math.exp(-dt * 17);
    yaw += (lookX - yaw) * f;
    pitch += (lookY - pitch) * f;
    cam.rotation.set(pitch, yaw, 0, "YXZ");
    const v = vec(k("KeyD") - k("KeyA"), 0, k("KeyS") - k("KeyW"))
      .normalize()
      .applyAxisAngle(vec(0, 1, 0), yaw);
    walking.lerp(v, f);
    const p = cam.position;
    const allowed = (x: number, z: number) =>
      Math.abs(x) < 4.37 &&
      z < 4.17 &&
      z > -4.12 &&
      !(x > 1.14 && z > -3.04 && z < 0.02) &&
      !(x > 3.39 && z < 1.25 && z > -0.32) &&
      !(Math.abs(x) < 1.9 && z < -3.62) &&
      !(Math.abs(x) > 1.57 && z > 3.23) &&
      !(x < -3.66 && z > -0.7 && z < 2.69) &&
      Math.hypot(x + 3.02, z + 2.59) > 1.38 &&
      Math.hypot(x + 1.25, z + 0.24) > 0.76;
    const x = p.x + walking.x * dt * 2.38,
      z = p.z + walking.z * dt * 2.38;
    if (allowed(x, p.z)) p.x = x;
    if (allowed(p.x, z)) p.z = z;
    sky.position.x = p.x * 0.7;
  }
  const anchors = [
    [button, buttonAt],
    [pull, switchAt],
  ] as [HTMLButtonElement, XYZ][];
  function markers() {
    cam.updateMatrixWorld();
    for (const [el, point] of anchors) {
      const v = vec(...point).project(cam);
      const sight = new T.Line3(cam.position, vec(...point));
      const nearTree = sight.closestPointToPoint(vec(-3.02, 1.55, -2.59), true, vec());
      const blocked = Math.hypot(nearTree.x + 3.02, nearTree.z + 2.59) < 1.28 - nearTree.y * 0.32;
      el.hidden = blocked || Math.abs(v.z) > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.1;
      if (el === button && !el.hidden) {
        const projected =
          (canvas.clientHeight * 0.33) /
          (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.position.distanceTo(vec(...point)));
        const diameter = clamp(projected, 48, 214);
        button.style.width = diameter + "px";
        button.style.height = diameter * 0.69 + "px";
      }
      if (!el.hidden)
        el.style.transform =
          "translate(-50%, -50%) translate(" +
          ((v.x + 1) * canvas.clientWidth) / 2 +
          "px," +
          ((1 - v.y) * canvas.clientHeight) / 2 +
          "px)";
    }
  }
  let last = performance.now(),
    frame = 0;
  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const dt = clamp((now - last) * 0.001, 0, 0.06);
    last = now;
    if (paused) return;
    s.time.value += dt;
    elapsed.value = Math.max(0, (now - magicStart) * 0.001);
    const t = elapsed.value;
    inside.visible = t < 10;
    shimmer(t);
    button.disabled = inside.visible;
    s.magic.value = Math.min(1, t * 2, Math.max(0, (10 - t) * 0.58));
    s.power.value += (Number(lit) - s.power.value) * (1 - Math.exp(-dt * 9));
    walk(dt);
    markers();
    r.render(s.scene, cam);
  }
  draw(last);
  return {
    reset,
    toggle,
    mute: sound.mute,
    pause(value: boolean) {
      paused = value;
      blur();
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      sound.dispose();
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      canvas.onpointerdown = canvas.onpointermove = canvas.onlostpointercapture = null;
      button.onclick = pull.onclick = null;
      s.scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
      s.textures.forEach((tex) => tex.dispose());
      r.dispose();
    },
  };
}
