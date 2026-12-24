import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import * as tex from "./textures";
import { buildOcean, OCEAN, oceanUniforms } from "./ocean";
import { buildLeviathan } from "./leviathan";
import { createAudio, type RoomAudio } from "./audio";

export type Board = { tonight: boolean; next: string | null };
export type Hooks = {
  hover(label: string | null, x: number, y: number): void;
  caption(text: string): void;
  book(): void;
  scope(on: boolean): void;
  posture(on: boolean): void;
  progress(p: number): void;
};
const rad = THREE.MathUtils.degToRad, ss = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
/** Same polar layout as the Blender script: angle from +x, 90° is the front window (-z here). */
const place = (o: THREE.Object3D, a: number, r: number, y = 0) => { o.position.set(r * Math.cos(rad(a)), y, -r * Math.sin(rad(a))); o.rotation.y = rad(a - 90); return o; };
const next = () => new Promise((r) => setTimeout(r));

export async function createScene(canvas: HTMLCanvasElement, hooks: Hooks) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.05, 420);
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target), bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.6, 1.0);
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());

  let audio: RoomAudio | undefined, disposed = false;
  hooks.progress(0.05); await next();

  // ── baked room
  const [gltf, lampMap, restMap, scales] = await Promise.all([
    new GLTFLoader().loadAsync("/room/room.glb"), new THREE.TextureLoader().loadAsync("/room/light-lamp.webp"), new THREE.TextureLoader().loadAsync("/room/light-rest.webp"),
    fetch("/room/light.json").then((r) => r.json()) as Promise<Record<string, number>>,
  ]);
  hooks.progress(0.35); await next();
  for (const t of [lampMap, restMap]) { t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; }
  const L = {
    uLampMap: { value: lampMap }, uRestMap: { value: restMap }, uScale: { value: new THREE.Vector4(scales.lamp, scales.sea, scales.eye, scales.ember) }, uLamp: { value: 1 },
    uSea: { value: new THREE.Color() }, uEye: { value: new THREE.Color(0, 0, 0) }, uEmber: { value: new THREE.Color() }, uBeamDir: oceanUniforms.uBeamA,
  };
  /** Baked light replaces diffuse lighting; reflections come from the captured room and dim with the baked light. */
  const baked = (m: THREE.MeshStandardMaterial) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, L);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 lmuv;varying vec2 vLm;varying vec3 vWp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLm=lmuv;vWp=(modelMatrix*vec4(position,1.)).xyz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vLm;varying vec3 vWp;uniform sampler2D uLampMap,uRestMap;uniform vec4 uScale;uniform float uLamp,uBeamDir;uniform vec3 uSea,uEye,uEmber;")
        .replace("#include <lights_fragment_end>", `
          vec3 lA=texture2D(uLampMap,vLm).rgb;lA*=lA*uScale.x;vec3 lB=texture2D(uRestMap,vLm).rgb;lB*=lB*uScale.yzw;
          vec2 bd=normalize(vWp.xz);float bs=dot(bd,vec2(-sin(uBeamDir),cos(uBeamDir)));float sweep=exp(-bs*bs*60.)*exp(-pow((vWp.y-3.7)*1.1,2.))*smoothstep(3.,5.,length(vWp.xz));
          vec3 lE=lA*uLamp*(1.+sweep*1.6)+lB.x*uSea+lB.y*uEye+lB.z*uEmber;vec3 lR=lA+lB.x*vec3(.03,.09,.12)+.015;
          float occ=smoothstep(0.,.22,dot(lA,vec3(.33))+lB.x*.25);vec3 tint=clamp(lE/lR,vec3(0.),vec3(1.6));
          irradiance=vec3(0.);radiance*=mix(vec3(dot(tint,vec3(.33))),tint,.65)*mix(.22,1.,occ);
          #include <lights_fragment_end>
          reflectedLight.directDiffuse=vec3(0.);reflectedLight.directSpecular*=uLamp*occ;reflectedLight.indirectDiffuse=lE*material.diffuseContribution;`);
    };
    return m;
  };
  const T: Record<string, () => Partial<THREE.MeshStandardMaterialParameters>> = {
    floor: tex.floor, walnut: tex.walnut, paint: tex.paint, iron: () => ({ ...tex.iron(), metalness: 0.35 }), brass: () => ({ ...tex.brass(), metalness: 1 }), copper: () => ({ ...tex.copper(), metalness: 1 }),
    linen: tex.linen, velvet: tex.velvet, leather: tex.leather, canvas: tex.canvasCloth, rug: () => ({ map: tex.rug(), roughness: 0.95 }), paper: () => ({ color: "#d9c79f", roughness: 0.9 }), books: () => ({ color: "#ffffff", roughness: 0.55 }),
    rubber: () => ({ color: "#0a0d0e", roughness: 0.12, metalness: 0.2 }), enamel: () => ({ color: "#dcd6c4", roughness: 0.25 }), picture: () => ({ map: tex.picture(), roughness: 0.5 }),
    dome: () => { const d = tex.dome(); return { map: d.map, emissiveMap: d.glow, emissive: new THREE.Color("#ffd9a0"), roughness: 0.75 }; },
    bulb: () => ({ color: "#332a1c", emissive: new THREE.Color("#ffc47a"), roughness: 0.4 }), ember: () => ({ color: "#100502", emissive: new THREE.Color("#ff5a14") }),
  };
  const mats: Record<string, THREE.MeshStandardMaterial> = {}; const names = Object.keys(T);
  for (let i = 0; i < names.length; i++) { mats[names[i]] = new THREE.MeshStandardMaterial({ ...T[names[i]](), vertexColors: true }); hooks.progress(0.35 + (0.4 * i) / names.length); await next(); }
  if (disposed) return;
  const swap = new Map<string, THREE.MeshStandardMaterial>(); let helmet!: THREE.Object3D; const roomMeshes: THREE.Mesh[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.name === "helmet") helmet = o; if (!(o instanceof THREE.Mesh)) return;
    const name = (o.material as THREE.Material).name; let inHelmet = false; o.traverseAncestors((a) => void (inHelmet ||= a.name === "helmet")); inHelmet ||= o.name === "helmet";
    if (o.geometry.attributes.color_1) { o.geometry.setAttribute("color", o.geometry.attributes.color_1); o.geometry.deleteAttribute("color_1"); }
    if (inHelmet) { o.material = mats[name].clone(); return; }
    o.geometry.setAttribute("lmuv", o.geometry.attributes.uv1); o.geometry.deleteAttribute("uv1"); if (!swap.has(name)) swap.set(name, baked(mats[name])); o.material = swap.get(name)!; o.frustumCulled = false; roomMeshes.push(o);
  });
  scene.add(gltf.scene);

  const ocean = buildOcean(), beast = buildLeviathan(); scene.add(ocean.root, beast.root); hooks.progress(0.8); await next();

  // ── lights for the few things that move
  const lampLight = new THREE.PointLight("#ffc07a", 20, 0, 2); lampLight.position.set(0, 3.7, 0); const hemi = new THREE.HemisphereLight("#8fd8ea", "#5a3a22", 0.4); scene.add(lampLight, hemi);
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p), brassM = std({ ...tex.brass(), metalness: 1 }), ironM = std({ color: "#0b1212", roughness: 0.45, metalness: 0.4 });
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
  const cyl = (r: number, h: number, s = 32, r2 = r) => new THREE.CylinderGeometry(r2, r, h, s);

  // the great lens
  const lens = new THREE.Group(); lens.position.y = 3.75; scene.add(lens);
  const glassU = { uK: { value: 1 }, uEnv: { value: null as THREE.Texture | null }, uDim: { value: 1 } };
  const lensGlass = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: glassU, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec3 vN,vP,vL;void main(){vL=position;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `uniform float uK,uDim;uniform samplerCube uEnv;varying vec3 vN,vP,vL;void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);if(dot(N,V)<0.)N=-N;float f=.05+.95*pow(1.-dot(N,V),4.);vec3 R=reflect(-V,N),Q=refract(-V,N,.68);
      vec3 r=textureCube(uEnv,vec3(-R.x,R.yz)).rgb,q=textureCube(uEnv,vec3(-Q.x,Q.yz)).rgb;vec3 toL=normalize(vec3(0.,3.75,0.)-vP);float g=pow(max(dot(Q,toL),0.),9.);
      vec3 c=(r*f+q*.38*vec3(.86,1.,.94))*uDim+vec3(1.,.66,.30)*uK*(g*1.25+.05)+vec3(.02,.07,.08)*(f+.2);gl_FragColor=vec4(c,.36+.5*f);}` });
  const prisms: THREE.Vector2[] = []; for (let i = 0; i < 17; i++) { const t = i / 16 - 0.5, y = t * 1.5, r = 0.56 - 0.62 * t * t, h = 0.043; if (Math.abs(t) < 0.13) continue; prisms.push(new THREE.Vector2(r - 0.05, y - h), new THREE.Vector2(r + 0.035, y - h * 0.2 * Math.sign(t)), new THREE.Vector2(r - 0.05, y + h)); }
  for (let i = 0; i < prisms.length; i += 3) lens.add(mesh(new THREE.LatheGeometry(prisms.slice(i, i + 3), 64).toNonIndexed(), lensGlass));
  lens.children.forEach((c) => (c as THREE.Mesh).geometry.computeVertexNormals());
  for (const s of [0, 1, 2, 3]) { // bull's-eyes: two throw the beams
    const g = new THREE.Group(); g.rotation.y = (s * Math.PI) / 2; const pr: THREE.Vector2[] = [new THREE.Vector2(0, 0.09)]; for (let k = 1; k <= 7; k++) { const r = k * 0.028; pr.push(new THREE.Vector2(r, 0.09 - k * 0.004), new THREE.Vector2(r + 0.002, 0.055)); }
    const e = mesh(new THREE.LatheGeometry(pr, 40), lensGlass, 0.5); e.rotation.z = -Math.PI / 2; const rim = mesh(new THREE.TorusGeometry(0.205, 0.014, 8, 40), brassM, 0.55); rim.rotation.y = Math.PI / 2; g.add(e, rim); lens.add(g);
  }
  for (let i = 0; i < 8; i++) { const pts = []; for (let k = 0; k <= 16; k++) { const t = k / 16 - 0.5; pts.push(new THREE.Vector3(0.60 - 0.62 * t * t, t * 1.58, 0)); } const b = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.013, 6), brassM); b.rotation.y = (i / 8) * Math.PI * 2 + Math.PI / 8; lens.add(b); }
  for (const s of [-1, 1]) { lens.add(mesh(cyl(s > 0 ? 0.47 : 0.36, 0.07, 48, s > 0 ? 0.36 : 0.47), brassM, 0, s * 0.80), mesh(new THREE.TorusGeometry(0.46, 0.02, 8, 48).rotateX(Math.PI / 2), brassM, 0, s * 0.77)); }
  lens.add(mesh(new THREE.ConeGeometry(0.14, 0.26, 24).rotateX(Math.PI), brassM, 0, -0.95), mesh(new THREE.SphereGeometry(0.04, 16, 12), brassM, 0, -1.09), mesh(cyl(0.05, 0.6, 16), brassM, 0, 1.05));
  const flameM = new THREE.MeshBasicMaterial({ color: "#ffb765" }), flame = mesh(new THREE.SphereGeometry(0.11, 24, 16), flameM); flame.scale.y = 1.7; lens.add(flame);

  // window glass: one thin cylinder of reflections
  const pane = mesh(new THREE.CylinderGeometry(5.60, 5.60, 3.75, 16, 1, true, 0, Math.PI * 2).rotateY(rad(11.25)), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: glassU,
    vertexShader: `varying vec3 vP;void main(){vP=position+vec3(0.,2.56,0.);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    fragmentShader: `uniform float uDim;uniform samplerCube uEnv;varying vec3 vP;void main(){vec3 N=-normalize(vec3(vP.x,0.,vP.z)),V=normalize(cameraPosition-vP);float f=.035+.9*pow(1.-max(dot(N,V),0.),5.);vec3 R=reflect(-V,N);vec3 h=vP+R*5.-vec3(0.,1.8,0.);gl_FragColor=vec4(min(textureCube(uEnv,vec3(-h.x,h.yz)).rgb,vec3(1.2))*f*uDim*.55,1.);}` }), 0, 2.56);
  (pane.material as THREE.ShaderMaterial).vertexShader = `varying vec3 vP;void main(){vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`; scene.add(pane);

  // jellyfish lamps
  const jellies: THREE.Group[] = []; const jm = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: oceanUniforms.uTime },
    vertexShader: `uniform float uTime;varying vec3 vN,vP;varying float vH;void main(){vec3 p=position;float b=sin(uTime*2.+p.y*14.);p.xz*=1.+b*.13;vH=p.y;vec4 w=modelMatrix*vec4(p,1.);vP=w.xyz;vN=mat3(modelMatrix)*normal;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader: `varying vec3 vN,vP;varying float vH;void main(){float f=pow(1.-abs(dot(normalize(vN),normalize(cameraPosition-vP))),1.4);gl_FragColor=vec4(vec3(.16,.75,1.)*(f*1.5+.3)*(vH<-.005?.8:1.),1.);}` });
  const globeM = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms: glassU, vertexShader: lensGlass.vertexShader, fragmentShader: `uniform float uDim;uniform samplerCube uEnv;varying vec3 vN,vP;void main(){vec3 N=normalize(vN),V=normalize(cameraPosition-vP);float f=.04+.8*pow(1.-max(dot(N,V),0.),3.5);vec3 R=reflect(-V,N);gl_FragColor=vec4(textureCube(uEnv,vec3(-R.x,R.yz)).rgb*f*uDim+vec3(.02,.10,.13)*f,1.);}` });
  for (const x of [-1.5, 1.5]) {
    const g = new THREE.Group(); g.position.set(x, 0.835, 0.02); g.add(mesh(new THREE.SphereGeometry(0.165, 32, 24), globeM)); const j = new THREE.Group(); const p = []; for (let i = 0; i <= 10; i++) { const t = (i / 10) * 1.7; p.push(new THREE.Vector2(Math.sin(t) * 0.062, Math.cos(t) * 0.052)); } j.add(mesh(new THREE.LatheGeometry(p, 24), jm));
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28, c = new THREE.CatmullRomCurve3([0, 1, 2, 3].map((k) => new THREE.Vector3(Math.cos(a + k * 0.3) * (0.045 - k * 0.006), -0.01 - k * 0.028, Math.sin(a + k * 0.3) * (0.045 - k * 0.006)))); j.add(mesh(new THREE.TubeGeometry(c, 10, 0.0022, 4), jm)); }
    g.add(j); scene.add(g); jellies.push(j);
  }

  // light switch
  const sw = place(new THREE.Group(), 281.25, 5.6, 1.4); const lever = new THREE.Group(); lever.position.z = 0.085; for (const x of [-0.03, 0.03]) lever.add(mesh(new THREE.BoxGeometry(0.012, 0.15, 0.02), brassM, x, 0.06, 0.02)); lever.add(mesh(new THREE.CapsuleGeometry(0.017, 0.085, 6, 14).rotateZ(Math.PI / 2), std({ color: "#7a0f0a", roughness: 0.25 }), 0, 0.14, 0.025)); sw.add(lever); scene.add(sw);
  const label = (w: number, h: number, pw: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => { const t = tex.canvasTex(pw, Math.round((pw * h) / w), draw); t.flipY = true; t.needsUpdate = true; return mesh(new THREE.PlaneGeometry(w, h), std({ map: t, roughness: 0.4, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.05 })); };
  const swl = label(0.12, 0.035, 256, (g, w, h) => { g.fillStyle = "#dcd6c4"; g.fillRect(0, 0, w, h); g.fillStyle = "#231a12"; g.font = `600 44px ${tex.SERIF}`; g.textAlign = "center"; g.fillText("THE LIGHT", w / 2, h * 0.7); }); swl.position.set(0, -0.135, 0.068); sw.add(swl);

  // red button
  const bt = place(new THREE.Group(), 62, 4.35, 1.0); const cap = mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.05, 40), std({ color: "#c40a05", roughness: 0.18, emissive: "#ff1200", emissiveIntensity: 0.35 }), 0, 0.045); bt.add(mesh(cyl(0.10, 0.04, 40, 0.088), ironM, 0, 0.01), cap);
  const plate = label(0.25, 0.115, 512, (g, w, h) => { g.fillStyle = "#e4dcc6"; g.fillRect(0, 0, w, h); g.strokeStyle = "#8c1208"; g.lineWidth = 8; g.strokeRect(12, 12, w - 24, h - 24); g.textAlign = "center"; g.fillStyle = "#8c1208"; g.font = `700 82px ${tex.SERIF}`; g.fillText("FOG HORN", w / 2, h * 0.5); g.fillStyle = "#2b2118"; g.font = `italic 44px ${tex.SERIF}`; g.fillText("Please do not sound.", w / 2, h * 0.79); }); plate.position.set(0, -0.10, 0.215); plate.rotation.x = -0.5; bt.add(plate); scene.add(bt);

  // log book pages
  const desk = place(new THREE.Group(), 202.5, 4.95, 0.79); scene.add(desk);
  const pageG = (s: number) => { const pos: number[] = [], uv: number[] = [], ix: number[] = []; for (let i = 0; i <= 12; i++) { const u = i / 12, y = 0.0145 + 0.034 * Math.sin(Math.min(1, u * 1.5 + 0.12) * Math.PI * 0.5) * (1 - 0.75 * u * u); for (const z of [-0.205, 0.205]) { pos.push(s * (0.007 + 0.298 * u), y, 0.10 + z); uv.push(s > 0 ? u : 1 - u, z < 0 ? 1 : 0); } if (i < 12) { const a = i * 2; ix.push(...(s > 0 ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3])); } } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  const pageM = () => std({ color: "#cfc3a4", roughness: 0.9, emissive: "#ffffff", emissiveIntensity: 0.04 }), left = pageM(), right = pageM(); desk.add(mesh(pageG(-1), left), mesh(pageG(1), right));
  // board over the hatch
  const board = place(new THREE.Group(), 270, 5.42, 2.62); const boardM = std({ roughness: 0.3, color: "#000000", emissive: "#ffffff", emissiveIntensity: 0.9 }); board.add(mesh(new THREE.BoxGeometry(1.62, 0.46, 0.06), brassM, 0, 0, -0.035), mesh(new THREE.PlaneGeometry(1.54, 0.38), boardM)); scene.add(board);
  const setBoard = (b: Board | null) => {
    const paint = (m: THREE.MeshStandardMaterial, w: number, h: number, map: boolean, f: (g: CanvasRenderingContext2D, w: number, h: number) => void) => { const t = tex.canvasTex(w, h, f); t.flipY = true; m.emissiveMap?.dispose(); m.emissiveMap = t; if (map) m.map = t; m.needsUpdate = true; };
    paint(boardM, 1024, 252, false, (g, w, h) => { g.fillStyle = "#060b0c"; g.fillRect(0, 0, w, h); g.textAlign = "center"; g.shadowBlur = 16; const free = b?.tonight; g.fillStyle = g.shadowColor = !b ? "#7d7768" : free ? "#ffc777" : "#ff6a4a"; g.font = `600 92px ${tex.SERIF}`; g.fillText(!b ? "THE DROWNED LIGHT" : free ? "TONIGHT · VACANT" : "TONIGHT · OCCUPIED", w / 2, 118); g.shadowBlur = 0; g.fillStyle = "#a9c9c6"; g.font = `italic 50px ${tex.SERIF}`; g.fillText(!b ? "" : free ? "write your name in the log book" : b.next ? `next free night: ${b.next}` : "every night this season is taken", w / 2, 196); });
    const lines = (g: CanvasRenderingContext2D, w: number, h: number) => { g.fillStyle = "#e9ddbf"; g.fillRect(0, 0, w, h); g.strokeStyle = "rgba(70,100,120,.35)"; g.lineWidth = 2; for (let y = 190; y < h - 40; y += 54) { g.beginPath(); g.moveTo(40, y); g.lineTo(w - 40, y); g.stroke(); } g.fillStyle = "#2a2018"; g.textAlign = "center"; };
    paint(left, 600, 820, true, (g, w, h) => { lines(g, w, h); g.font = `600 58px ${tex.SERIF}`; g.fillText("The Log", w / 2, 110); g.font = `italic 38px ${tex.SERIF}`; g.textAlign = "left"; ["4 Nov 1911. The sea came", "up over the gallery at dusk.", "", "5 Nov. Lamp still burning.", "Do not know why.", "", "6 Nov. Something out there", "keeps answering the horn.", "", "7 Nov. I shall take guests."].forEach((l, i) => g.fillText(l, 60, 236 + i * 54)); });
    paint(right, 600, 820, true, (g, w, h) => { lines(g, w, h); g.font = `600 58px ${tex.SERIF}`; g.fillText("Guests", w / 2, 110); g.font = `italic 40px ${tex.SERIF}`; g.fillText("Tonight:", w / 2, 290); g.fillStyle = b && !b.tonight ? "#8c1208" : "#1e5a50"; g.font = `600 70px ${tex.SERIF}`; g.fillText(!b ? "…" : b.tonight ? "vacant" : "occupied", w / 2, 398); g.fillStyle = "#2a2018"; g.font = `italic 40px ${tex.SERIF}`; g.fillText("Open this page to stay,", w / 2, 614); g.fillText("to change, or to leave.", w / 2, 668); });
  };
  setBoard(null);

  // gramophone record
  const gr = place(new THREE.Group(), 157.5, 4.98, 0.967); const disc = mesh(cyl(0.165, 0.008, 48), std({ map: (() => { const t = tex.canvasTex(256, 256, (g) => { g.fillStyle = "#070707"; g.fillRect(0, 0, 256, 256); for (let r = 50; r < 126; r += 3) { g.strokeStyle = r % 2 ? "#1c1c1c" : "#0f0f0f"; g.beginPath(); g.arc(128, 128, r, 0, 7); g.stroke(); } g.fillStyle = "#8c2a14"; g.beginPath(); g.arc(128, 128, 42, 0, 7); g.fill(); g.fillStyle = "#e8cf98"; g.font = `16px ${tex.SERIF}`; g.textAlign = "center"; g.fillText("Valse", 128, 112); g.fillText("Noyée", 128, 158); }); return t; })(), roughness: 0.25 })); const arm = new THREE.Group(); arm.position.set(0, 0.04, -0.17); arm.add(mesh(new THREE.BoxGeometry(0.014, 0.014, 0.2), brassM, 0, 0, 0.10), mesh(cyl(0.022, 0.02, 16).rotateZ(Math.PI / 2), brassM, 0, -0.008, 0.2)); gr.add(disc, arm); scene.add(gr);

  // a souvenir of the surface: a tiny sunny day under a bell jar
  const jar = place(new THREE.Group(), 23, 4.55, 0.768); const bas = (c: string) => new THREE.MeshBasicMaterial({ color: c });
  { const isl = new THREE.IcosahedronGeometry(0.1, 3); const p = isl.attributes.position; for (let i = 0; i < p.count; i++) { const n = 1 + 0.18 * Math.sin(p.getX(i) * 60) * Math.cos(p.getZ(i) * 50); p.setXYZ(i, p.getX(i) * n, Math.max(0, p.getY(i)) * 0.62 * n, p.getZ(i) * n); } isl.computeVertexNormals();
    const c = new Float32Array(p.count * 3), nn = isl.attributes.normal; for (let i = 0; i < p.count; i++) { const l = 0.55 + 0.6 * Math.max(0, nn.getX(i) * 0.5 + nn.getY(i) * 0.8), q = p.getY(i) < 0.012 ? [0.85, 0.72, 0.45] : p.getY(i) > 0.05 ? [0.32, 0.5, 0.14] : [0.2, 0.42, 0.12]; c.set(q.map((v) => v * l), i * 3); } isl.setAttribute("color", new THREE.BufferAttribute(c, 3));
    jar.add(mesh(cyl(0.178, 0.012, 48), bas("#1c86a8"), 0, 0.004), mesh(isl, new THREE.MeshBasicMaterial({ vertexColors: true }), -0.015, 0.008), mesh(cyl(0.013, 0.085, 14, 0.009), bas("#f4ead2"), 0.01, 0.105), mesh(cyl(0.0125, 0.014, 14, 0.0118), bas("#b5301c"), 0.01, 0.095), mesh(cyl(0.0112, 0.014, 14, 0.0105), bas("#b5301c"), 0.01, 0.125), mesh(new THREE.ConeGeometry(0.013, 0.014, 14), bas("#5c1a12"), 0.01, 0.166), mesh(new THREE.SphereGeometry(0.0075, 10, 8), bas("#fff3b0"), 0.01, 0.154));
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.035 + (i % 3) * 0.018; jar.add(mesh(new THREE.ConeGeometry(0.008, 0.028, 7), bas(i % 2 ? "#2f6420" : "#3f7d28"), Math.cos(a) * r - 0.03, 0.065 - r * 0.35, Math.sin(a) * r)); } }
  const clouds = new THREE.Group(); for (let i = 0; i < 4; i++) { const c = new THREE.Group(); c.rotation.y = i * 1.7; for (let k = 0; k < 4; k++) { const b = mesh(new THREE.SphereGeometry(0.016 - k * 0.002, 12, 8), bas("#f3f6f4"), 0.11, 0.21 + (i % 2) * 0.03, (k - 1.5) * 0.018); b.scale.y = 0.6; c.add(b); } clouds.add(c); } jar.add(clouds, mesh(new THREE.SphereGeometry(0.018, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1) }), -0.10, 0.27, -0.05));
  jar.add(mesh(new THREE.LatheGeometry([[0.182, 0], [0.182, 0.2], [0.17, 0.265], [0.13, 0.32], [0.07, 0.35], [0.02, 0.36], [0.022, 0.385], [0, 0.40]].map(([a, b]) => new THREE.Vector2(a, b)), 40), globeM)); scene.add(jar);

  // dust in the lamplight
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: 540 }, () => Math.random()), 3));
  const dustU = { ...oceanUniforms, uK: glassU.uK }; const dust = new THREE.Points(dg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: dustU,
    vertexShader: OCEAN + `uniform float uK;varying float vA;void main(){vec3 p=mod(position*vec3(9.,4.4,9.)+vec3(sin(uTime*.05+position.y*40.),uTime*.018,cos(uTime*.04+position.x*40.)),vec3(9.,4.4,9.))-vec3(4.5,0.,4.5);vec4 v=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*v;gl_PointSize=clamp(7./-v.z,1.,4.);vA=uK*(.10+.12*sin(uTime+position.x*60.))*smoothstep(4.9,4.2,length(p.xz))*smoothstep(.2,1.,-v.z);}`,
    fragmentShader: `varying float vA;void main(){gl_FragColor=vec4(vec3(1.,.75,.45)*vA*smoothstep(.5,.0,length(gl_PointCoord-.5)),1.);}` })); dust.frustumCulled = false; scene.add(dust);
  hooks.progress(0.9); await next();

  // ── state
  let lamp = true, k = 1, power = 1, surprise = -1, time = 0, beamSpeed = 0.2, playing = false, entered = false, uiOpen = false, helmetNod = 0, pressed = 0, stepAcc = 0, stepN = 0, zoom = 62;
  const pos = new THREE.Vector3(2.75, 1.65, 3.55), vel = new THREE.Vector3(), saved = new THREE.Vector3(); let yaw = 0.52, pitch = -0.02, tYaw = yaw, tPitch = pitch, glide: THREE.Vector3 | null = null, walkTo: THREE.Vector3 | null = null, seat: string | null = null;
  const fired = new Set<string>(); const at = (id: string, t: number, f: () => void) => { if (surprise >= t && !fired.has(id)) { fired.add(id); f(); } };
  const sit = (id: string, p: THREE.Vector3Tuple, look: THREE.Vector3Tuple, text: string, fov = 62) => { if (seat === id) return stand(); if (!seat) saved.copy(pos); if (seat === "scope") hooks.scope(false); seat = id; walkTo = null; glide = new THREE.Vector3(...p); lookAt(look, p); zoom = fov; hooks.posture(true); if (text) hooks.caption(text); if (id === "scope") hooks.scope(true); };
  const stand = () => { if (!seat) return; if (seat === "scope") hooks.scope(false); seat = null; glide = saved.clone(); zoom = 62; hooks.posture(false); };
  const lookAt = (l: THREE.Vector3Tuple, from: THREE.Vector3Tuple) => { const dx = l[0] - from[0], dy = l[1] - from[1], dz = l[2] - from[2]; let y = Math.atan2(-dx, -dz); y += Math.round((yaw - y) / (2 * Math.PI)) * 2 * Math.PI; tYaw = y; tPitch = Math.atan2(dy, Math.hypot(dx, dz)); };

  // ── things you can touch
  type Thing = { m: THREE.Mesh; label: () => string; act: () => void }; const things: Thing[] = [];
  const hit = (a: number, r: number, y: number, s: THREE.Vector3Tuple, label: () => string, act: () => void) => { const m = mesh(new THREE.BoxGeometry(...s), new THREE.MeshBasicMaterial()); place(m, a, r, y); m.updateMatrixWorld(); things.push({ m, label, act }); };
  hit(281.25, 5.5, 1.42, [0.42, 0.55, 0.3], () => (lamp ? "Put out the light" : "Light the lamp"), () => { lamp = !lamp; audio?.lamp(lamp); if (surprise >= 0) hooks.caption("The switch is dead in your hand."); else hooks.caption(lamp ? "The great lens turns again." : "Let your eyes adjust. The sea has its own lights."); });
  hit(62, 4.35, 0.98, [0.42, 0.42, 0.42], () => "Sound the fog horn", () => { if (surprise >= 0) return hooks.caption("It has already heard you."); pressed = 1; surprise = 0; fired.clear(); audio?.foghorn(); });
  hit(202.5, 4.85, 0.92, [1.3, 0.5, 0.8], () => "Open the log book: stays & bookings", () => { audio?.page(); hooks.book(); });
  hit(270, 5.35, 2.62, [1.6, 0.46, 0.2], () => "Vacancies: open the log book", () => { audio?.page(); hooks.book(); });
  hit(157.5, 4.9, 1.25, [0.8, 1.0, 0.7], () => (playing ? "Lift the needle" : "Play the record"), () => { playing = !playing; audio?.gramophone(playing); if (playing) hooks.caption("“Valse Noyée”. The keeper owned one record."); });
  hit(300.5, 4.72, 1.05, [0.8, 2.0, 0.6], () => "Knock on the helmet", () => { audio?.knock(); helmetNod = 1; setTimeout(() => audio?.bubbles(), 900); hooks.caption(lamp ? "Hollow. Probably." : "Something inside breathes out."); });
  hit(23, 4.55, 0.95, [0.45, 0.5, 0.45], () => "A souvenir of the surface", () => sit("jar", [3.45, 1.17, -1.28], [4.19, 0.92, -1.78], "One sunny afternoon, kept under glass. It has been 3 o’clock in there since 1911.", 48));
  hit(118, 4.35, 1.35, [0.5, 0.8, 1.0], () => "Look through the telescope", () => sit("scope", [-1.72, 1.62, -3.3], [-9, -9.5, -40], "The village went down with us. The lamps are lit. Nobody has the heart to ask by whom.", 13));
  hit(3, 3.95, 0.62, [0.95, 1.0, 0.9], () => "Sit by the stove", () => sit("chair", [3.72, 1.12, -0.25], [-1.2, 1.35, -4.6], ""));
  hit(334, 4.55, 1.02, [0.6, 0.6, 0.6], () => "The kettle", () => { audio?.bubbles(); hooks.caption("Salt tea. An acquired taste."); });
  hit(292.5, 5.4, 1.95, [1.2, 0.85, 0.1], () => "“Home, 1910”", () => hooks.caption("The last painting of the light in open air. The painter could not swim."));
  hit(270, 5.4, 1.2, [1.9, 1.9, 0.25], () => "The hatch to the hotel", () => { audio?.knock(); hooks.caption("Beyond it: the corridor, the other rooms, nine atmospheres of sea. Stay a little."); });
  const bed = mesh(new THREE.BoxGeometry(2, 0.8, 2.2), new THREE.MeshBasicMaterial(), 0, 0.5, -0.9); bed.updateMatrixWorld(); things.push({ m: bed, label: () => (seat === "bed" ? "Get up" : "Lie down"), act: () => sit("bed", [0, 1.12, 0.02], [0, 2.05, -6], "") });

  // ── movement
  const blocks: [number, number, number][] = []; const block = (a: number, r: number, s: number) => blocks.push([r * Math.cos(rad(a)), -r * Math.sin(rad(a)), s + 0.22]);
  block(202.5, 5.0, 0.75); block(193, 5.0, 0.6); block(212, 5.0, 0.6); block(208, 4.0, 0.3); block(157.5, 4.98, 0.45); block(334, 4.55, 0.4); block(3, 3.95, 0.52); block(23, 4.55, 0.34); block(62, 4.35, 0.26); block(118, 4.35, 0.4); block(300.5, 4.72, 0.36); for (const a of [225, 247.5, 315]) { block(a, 5.5, 0.62); block(a + 7, 5.5, 0.55); block(a - 7, 5.5, 0.55); } blocks.push([-1.5, 0.02, 0.46], [1.5, 0.02, 0.46]);
  const collide = (p: THREE.Vector3) => { for (let n = 0; n < 2; n++) { for (const [x, z, r] of blocks) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || 1e-3; if (d < r) { p.x = x + (dx / d) * r; p.z = z + (dz / d) * r; } } for (const [hx, z0, z1] of [[1.3, -2.32, 0.55], [0.78, -2.98, -2.2]]) if (Math.abs(p.x) < hx && p.z > z0 && p.z < z1) { const c = [[hx - Math.abs(p.x), 0], [p.z - z0, 1], [z1 - p.z, 2]].sort((a, b) => a[0] - b[0])[0][1]; if (c === 0) p.x = Math.sign(p.x || 1) * hx; else p.z = c === 1 ? z0 : z1; } const r = Math.hypot(p.x, p.z); if (r > 5.0) { p.x *= 5.0 / r; p.z *= 5.0 / r; } } };
  const keys = new Set<string>(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2(2, 2), mouse = { x: 0, y: 0 }; let hovered: Thing | null = null, drag: { x: number; y: number; m: number } | null = null; const objs = things.map((t) => t.m);
  const aim = (x: number, y: number) => { const b = canvas.getBoundingClientRect(); mouse.x = x; mouse.y = y; ndc.set(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1); };
  const pick = () => { ray.setFromCamera(ndc, camera); const h = ray.intersectObjects(objs, false)[0]; return h ? things[objs.indexOf(h.object as THREE.Mesh)] : null; };
  const on = <K extends keyof WindowEventMap>(t: EventTarget, e: K, f: (e: WindowEventMap[K]) => void) => { t.addEventListener(e, f as EventListener); offs.push(() => t.removeEventListener(e, f as EventListener)); }; const offs: (() => void)[] = [];
  on(canvas, "pointerdown", (e) => { if (!entered) return; drag = { x: e.clientX, y: e.clientY, m: 0 }; canvas.setPointerCapture(e.pointerId); aim(e.clientX, e.clientY); });
  on(canvas, "pointermove", (e) => { aim(e.clientX, e.clientY); if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; const s = (0.0042 * zoom) / 62; tYaw += dx * s; tPitch = THREE.MathUtils.clamp(tPitch + dy * s, -1.35, 1.45); });
  on(canvas, "pointerup", (e) => {
    const d = drag; drag = null; if (!d || d.m > 6 || !entered) return; aim(e.clientX, e.clientY); const t = pick(); if (t) return t.act(); if (seat) return;
    const r = ray.ray; if (r.direction.y < -0.05) { const q = r.at(-r.origin.y / r.direction.y, new THREE.Vector3()); if (Math.hypot(q.x, q.z) < 5.6) { q.y = 1.65; collide(q); walkTo = q; } }
  });
  on(canvas, "pointercancel", () => void (drag = null)); on(canvas, "pointerleave", () => ndc.set(2, 2)); on(window, "blur", () => keys.clear());
  const MOVE = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  on(window, "keydown", (e) => { if (!entered || uiOpen || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.("button,input")) return; if (MOVE.includes(e.code)) { e.preventDefault(); if (seat) stand(); keys.add(e.code); walkTo = null; } if (e.code === "Escape") stand(); if (e.code === "KeyE" && !e.repeat) hovered?.act(); if (e.code === "KeyL" && !e.repeat) things[0].act(); });
  on(window, "keyup", (e) => void keys.delete(e.code));

  // ── the surprise
  const cam = new THREE.Vector3(); let shake = 0;
  function runSurprise(dt: number) {
    const s = (surprise += dt), U = oceanUniforms; beast.root.visible = s > 5 && s < 37;
    U.uScare.value = ss(s, 3.2, 6.5) * (1 - ss(s, 33, 40)); shake = 0.004 * ss(s, 0, 0.3) * (1 - ss(s, 2.8, 3.5));
    if (s > 3.5 && s < 5.6) { const f = Math.sin(s * 41) * Math.sin(s * 23 + 1) > -0.1 * (s - 2.5) ? 1 : 0.12; if (f !== power && f < 0.5) audio?.spark(); power = f * (1 - ss(s, 4.9, 5.5)); }
    else if (s >= 5.6 && s < 34) power = 0; else if (s >= 34 && s < 36) power = Math.sin(s * 37) * Math.sin(s * 19) > 0.35 - (s - 34) * 0.7 ? 1 : 0.06; else if (s >= 36) power = 1;
    at("hush", 3.9, () => { audio?.ambience(0.25); audio?.gramophone(false); playing = false; audio?.dread(29); hooks.caption("…"); });
    at("fish", 6.2, () => hooks.caption("The fish have gone."));
    for (let i = 0; i < 9; i++) at("h" + i, 8 + i * 1.75, () => audio?.heart(0.6 + i * 0.06));
    // head travels a circle around the tower, waits at the front window, then leaves upwards
    const p = s < 14 ? -6 + 6 * (1 - Math.pow(1 - ss(s, 5, 14) * 1, 1.0)) : s < 23.5 ? 0.02 * Math.sin((s - 14) * 0.8) : 8.6 * Math.pow((s - 23.5) / 13, 1.7) + 0.02 * Math.sin(7.6);
    at("lid", 13.6, () => audio?.lid());
    const blink = (c: number) => 1 - Math.exp(-(((s - c) / 0.13) ** 2)), open = ss(s, 13.6, 15.4) * (1 - ss(s, 22.2, 23.4)) * blink(17.6) * blink(20.9) * (0.88 + 0.12 * ss(s, 18, 18.8));
    at("see", 15.6, () => hooks.caption("It heard you.")); at("blink", 17.45, () => audio?.lid()); at("call", 18.6, () => audio?.call()); if (s > 18.6 && s < 23) shake = 0.011 * ss(s, 18.6, 19.6) * (1 - ss(s, 21.5, 23));
    at("alone", 21.2, () => hooks.caption("A hundred years, and somebody finally answered.")); at("bye", 26, () => audio?.call());
    const phos = 0.10 * ss(s, 6, 9) + 0.35 * ss(s, 18.6, 19.4) + 1.0 * ss(s, 22.8, 24.5); beast.set(p, open, 0.32 + 0.55 * ss(s, 15.4, 16.6) - 0.35 * ss(s, 18.5, 18.9) + 0.25 * ss(s, 19.6, 21), phos, camera.position, time);
    L.uEye.value.setRGB(1.0, 0.50, 0.12).multiplyScalar(open * 1.15); const g = 0.28 * phos * ss(s, 18, 25) * (1 - ss(s, 31, 34)) * (0.7 + 0.3 * Math.sin(s * 2.6)); L.uEye.value.r += 0.03 * g; L.uEye.value.g += g; L.uEye.value.b += g * 1.25; seaBoost = 1 + phos * 0.9 * (1 - ss(s, 31, 35));
    at("back", 34.2, () => { audio?.ambience(1); audio?.spark(); }); at("on", 36, () => { audio?.power(lamp ? 1 : 0); hooks.caption(lamp ? "The lamp comes back. Far off, very faintly, a second horn." : "Quiet again. Far off, very faintly, a second horn."); audio?.whale(); });
    if (s > 40.5) { surprise = -1; power = 1; L.uEye.value.setRGB(0, 0, 0); U.uScare.value = 0; seaBoost = 1; beast.root.visible = false; }
  }
  let seaBoost = 1;

  // ── frame
  const fwd = new THREE.Vector3(), mv = new THREE.Vector3();
  function apply() {
    const K = k * power, U = oceanUniforms; U.uBeam.value = K; U.uRoom.value = K; U.uGlow.value = lerp(1, 0.28, K); U.uDeep.value = lerp(0.62, 1, K) * (1 - 0.62 * U.uScare.value); L.uLamp.value = K; glassU.uK.value = K; glassU.uDim.value = lerp(0.16, 1, K);
    L.uSea.value.setRGB(0.07, 0.30, 0.42).multiplyScalar(lerp(1.25, 0.5, K) * seaBoost); L.uEmber.value.setRGB(1, 0.34, 0.09).multiplyScalar((3.2 + 0.5 * Math.sin(time * 7) * Math.sin(time * 3.1)) * lerp(1, 0.9, K));
    mats.bulb.emissiveIntensity = K * 5; mats.ember.emissiveIntensity = 3.2 + 0.9 * Math.sin(time * 5.3) * Math.sin(time * 2.2); mats.dome.emissiveIntensity = lerp(0.55, 0.12, K); flameM.color.setRGB(4.2 * K + 0.02, 2.5 * K + 0.02, 1.0 * K + 0.02);
    lampLight.intensity = 26 * K; hemi.intensity = lerp(0.34, 0.5, K); scene.environmentIntensity = lerp(0.12, 0.85, K); boardM.emissiveIntensity = 0.35 + 0.55 * power; renderer.toneMappingExposure = lerp(1.45, 1.05, K);
  }
  function frame(dt: number) {
    time += dt; oceanUniforms.uTime.value = time; shake = 0; if (surprise >= 0) runSurprise(dt);
    k += ((lamp ? 1 : 0) - k) * (1 - Math.exp(-dt * (lamp ? 3.2 : 5))); if (Math.abs(k - (lamp ? 1 : 0)) < 0.001) k = lamp ? 1 : 0;
    beamSpeed += ((lamp ? 0.2 * power : 0.0) - beamSpeed) * (1 - Math.exp(-dt * 1.2)); oceanUniforms.uBeamA.value += beamSpeed * dt; lens.rotation.y = -oceanUniforms.uBeamA.value; apply(); ocean.update(time);
    lever.rotation.x += ((lamp ? -0.35 : 2.35 - 0.0) - lever.rotation.x) * (1 - Math.exp(-dt * 22));
    pressed = Math.max(0, pressed - dt * 1.4); cap.position.y = 0.045 - 0.026 * Math.min(1, pressed * 2); (cap.material as THREE.MeshStandardMaterial).emissiveIntensity = surprise >= 0 ? 0.08 : 0.45 + 0.25 * Math.sin(time * 1.8);
    if (playing) disc.rotation.y -= dt * 4.2; arm.rotation.y += ((playing ? 0.42 : -0.35) - arm.rotation.y) * (1 - Math.exp(-dt * 5)); clouds.rotation.y += dt * 0.07; jellies.forEach((j, i) => { j.position.y = Math.sin(time * 0.8 + i * 2) * 0.03 + 0.015; j.rotation.y = time * 0.2; });
    // the diver only moves in the dark
    if (helmet) { const wx = helmet.position.x, wz = helmet.position.z, want = Math.atan2(camera.position.x - wx, camera.position.z - wz); if (helmetBase === null) helmetBase = helmet.rotation.y; let d = want - helmetBase; d = Math.atan2(Math.sin(d), Math.cos(d)); const go = k * power < 0.3 || helmetNod > 0; if (go) helmetYaw += (THREE.MathUtils.clamp(d, -1.1, 1.1) - helmetYaw) * (1 - Math.exp(-dt * 0.9)); helmetNod = Math.max(0, helmetNod - dt * 0.5); helmet.rotation.y = helmetBase + helmetYaw; }

    // movement
    if (!entered) { tYaw = 0.52 + Math.sin(time * 0.10) * 0.16; tPitch = 0.02 + Math.sin(time * 0.13) * 0.03; }
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0), r = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0), turn = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0); tYaw += turn * dt * 1.7;
    yaw += (tYaw - yaw) * (1 - Math.exp(-dt * 11)); pitch += (tPitch - pitch) * (1 - Math.exp(-dt * 11)); mv.set(0, 0, 0);
    if (glide) { pos.lerp(glide, 1 - Math.exp(-dt * 3.6)); if (!seat && pos.distanceTo(glide) < 0.02) { pos.y = 1.65; glide = null; } }
    else { if (f || r) mv.set(-Math.sin(yaw) * f + Math.cos(yaw) * r, 0, -Math.cos(yaw) * f - Math.sin(yaw) * r).normalize().multiplyScalar(2.3); else if (walkTo) { mv.copy(walkTo).sub(pos).setY(0); const d = mv.length(); if (d < 0.08) { walkTo = null; mv.set(0, 0, 0); } else mv.multiplyScalar(Math.min(2.3, d * 3) / d); }
      vel.lerp(mv, 1 - Math.exp(-dt * 9)); const bx = pos.x, bz = pos.z; pos.addScaledVector(vel, dt); collide(pos); const m = Math.hypot(pos.x - bx, pos.z - bz); if (walkTo && m < dt * 0.12 && vel.length() > 0.5) walkTo = null; stepAcc += m; if (stepAcc > 0.72) { stepAcc = 0; audio?.step(stepN++); } }
    const bob = seat ? Math.sin(time * 0.9) * 0.004 : Math.sin(stepAcc * 8.7) * 0.012 * Math.min(1, vel.length()); camera.position.copy(pos); camera.position.y += bob; if (shake) camera.position.add(cam.set(Math.sin(time * 71) * shake, Math.sin(time * 87 + 1) * shake, Math.sin(time * 63 + 2) * shake));
    camera.rotation.set(pitch, yaw, shake ? Math.sin(time * 57) * shake * 0.35 : 0, "YXZ"); if (Math.abs(camera.fov - zoom) > 0.02) { camera.fov += (zoom - camera.fov) * (1 - Math.exp(-dt * 4)); camera.updateProjectionMatrix(); } camera.getWorldDirection(fwd);
    camera.updateMatrixWorld();
    const h = entered && !drag && !uiOpen && ndc.x <= 1 ? pick() : null; hovered = h; const l = h && !(seat === "scope") ? h.label() : null; if (l !== lastLabel || l) hooks.hover(l, mouse.x, mouse.y); lastLabel = l; canvas.style.cursor = drag ? "grabbing" : h ? "pointer" : "grab";
  }
  let lastLabel: string | null = null, helmetBase: number | null = null, helmetYaw = 0;

  // ── capture the lit room for reflections (twice, so brass reflects brass)
  frame(0.001); k = 1; apply();
  const cubeT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cube = new THREE.CubeCamera(0.1, 300, cubeT), pm = new THREE.PMREMGenerator(renderer); cube.position.set(0.9, 1.9, 1.2); scene.add(cube);
  pane.visible = false; lens.visible = false; const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; for (let i = 0; i < 2; i++) { cube.update(renderer, scene); const env = pm.fromCubemap(cubeT.texture).texture; scene.environment = env; for (const m of swap.values()) { m.envMap = env; m.needsUpdate = true; } } renderer.toneMapping = tm; pane.visible = lens.visible = true; glassU.uEnv.value = cubeT.texture; pm.dispose(); scene.remove(cube);
  beast.root.visible = true; renderer.compile(scene, camera); // no hitch when it arrives
  hooks.progress(0.97); await next();

  // ── size, quality, loop
  let ratio = Math.min(window.devicePixelRatio || 1, 1.5); const maxRatio = ratio;
  const resize = () => { const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight); renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); composer.setPixelRatio(ratio); composer.setSize(w, h); bloom.setSize((w * ratio) / 2, (h * ratio) / 2); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  resize(); composer.render(); beast.root.visible = false; const ro = new ResizeObserver(resize); ro.observe(canvas);
  let last = 0, acc = 0, n = 0, good = 0; const stats = { fps: 0, ratio };
  renderer.setAnimationLoop((now) => {
    const raw = (now - last) / 1000; last = now; const dt = Math.min(raw, 0.05); frame(dt); composer.render();
    if (raw < 0.25) { acc += raw; if (++n === 45) { const f = n / acc; stats.fps = f; stats.ratio = ratio; n = acc = 0; if (f < 48 && ratio > 0.6) { ratio = Math.max(0.6, ratio * 0.85); good = -20; resize(); } else if (f > 57 && ratio < maxRatio && ++good > 12) { ratio = Math.min(maxRatio, ratio * 1.1); good = 0; resize(); } } }
  });
  hooks.progress(1);
  const api = {
    enter() { entered = true; tYaw = 0.52; tPitch = -0.02; try { audio ??= createAudio(); audio.start(); audio.power(lamp ? 1 : 0); } catch { /* the room also works in silence */ } },
    setBoard, stand, mute: (m: boolean) => audio?.mute(m), setUi: (o: boolean) => { uiOpen = o; keys.clear(); }, bell: () => audio?.bell(), page: () => audio?.page(),
    /** For automated checks. */
    debug: { stats, renderer, view(p: THREE.Vector3Tuple, l: THREE.Vector3Tuple, fov = 62) { seat = "debug"; glide = new THREE.Vector3(...p); pos.set(...p); lookAt(l, p); yaw = tYaw; pitch = tPitch; zoom = camera.fov = fov; camera.updateProjectionMatrix(); }, act(i: number) { things[i].act(); }, labels: () => things.map((t) => t.label()), skip(s: number) { surprise = s; }, step: frame, project(i: number) { const v = things[i].m.getWorldPosition(new THREE.Vector3()).project(camera); return [v.x, v.y, v.z]; }, pos },
    dispose() { disposed = true; renderer.setAnimationLoop(null); ro.disconnect(); offs.forEach((f) => f()); audio?.dispose(); composer.dispose(); scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); renderer.dispose(); },
  };
  return api;
}
export type RoomScene = NonNullable<Awaited<ReturnType<typeof createScene>>>;
