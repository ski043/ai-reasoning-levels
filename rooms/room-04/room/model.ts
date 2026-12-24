import * as THREE from "three";
import { LAMP_Y, NOISE, SEA, U } from "./shared";

type Part = { node: string; mat: string; baked: boolean; verts: number; tris: number; lo: number[]; ex: number[]; m: number[]; p: number; n: number; u: number; l: number; c: number; i: number };
export type Model = { group: THREE.Group; nodes: Record<string, THREE.Group>; glowLevel: THREE.IUniform<number>; domeGlow: THREE.MeshStandardMaterial };

/** Loads the room that art/room.py modelled and art/bake.py lit. */
export async function loadModel(boards: Record<string, THREE.Texture>, onProgress: (f: number) => void): Promise<Model> {
  const loader = new THREE.TextureLoader(), base = "/room/";
  const names = ["wood", "wood_n", "wood_r", "metal", "metal_n", "metal_r", "cloth", "cloth_n", "leather", "leather_n", "leather_r", "rug", "dome", "dome_e", "light"];
  let done = 0; const total = names.length + 2, tick = () => onProgress(++done / total);
  const load = async (n: string) => { const t = await loader.loadAsync(`${base}${n}.jpg`); t.anisotropy = 8; if (["wood", "metal", "cloth", "leather", "rug", "dome", "dome_e"].includes(n)) t.colorSpace = THREE.SRGBColorSpace; if (n !== "light") t.wrapS = t.wrapT = THREE.RepeatWrapping; tick(); return [n, t] as const; };
  const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };
  const [head, bin, ...list] = await Promise.all([get(base + "room.json").then((r) => r.json()).then((j) => (tick(), j as { light: number[]; parts: Part[] })), get(base + "room.bin").then((r) => r.arrayBuffer()).then((b) => (tick(), b)), ...names.map(load)]);
  const tex = Object.fromEntries(list) as Record<string, THREE.Texture>;
  const scaled = (n: string, s: number) => { const t = tex[n].clone(); t.repeat.set(s, s); t.needsUpdate = true; return t; };
  const range = new THREE.Vector3(...(head.light as [number, number, number]));

  /** A standard material whose diffuse light comes from the path-traced atlas, mixed live. */
  const lit = (o: THREE.MeshStandardMaterialParameters, fuzz = 0) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, ...o });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, { uLight: { value: tex.light }, uRange: { value: range } });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 lm; varying vec2 vLm; varying vec3 vW;").replace("#include <project_vertex>", "#include <project_vertex>\nvLm=lm; vW=(modelMatrix*vec4(transformed,1.)).xyz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform sampler2D uLight; uniform vec3 uRange,uSmallCol,uSeaCol,uLampCol; uniform float uLamp,uSmall,uSea,uAng; varying vec2 vLm; varying vec3 vW;
          float beamAt(float a,float k){ float d=abs(mod(a-uAng+.7853982,1.5707963)-.7853982); return exp(-d*d*k); }`)
        .replace("#include <color_fragment>", "diffuseColor.rgb*=vColor.rgb*vColor.rgb;")
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          { vec3 L=texture2D(uLight,vLm).rgb; L=L*L*uRange; L.b*=.75;
            float r=length(vW.xz), hy=(vW.y-${LAMP_Y.toFixed(2)})/.75;
            float sweep=beamAt(atan(vW.z,vW.x),60.)*exp(-hy*hy)*smoothstep(3.4,4.9,r);
            float slow=1.+.10*cos((atan(vW.z,vW.x)-uAng)*4.)*smoothstep(1.,4.,r);
            vec3 E=(L.r*slow+sweep*1.6)*uLamp*uLampCol*vec3(2.1,2.2,2.35)+L.g*uSmall*uSmallCol*1.7+L.b*uSea*uSeaCol;
            irradiance+=E*3.14159; iblIrradiance=vec3(0.);
            #ifdef RE_IndirectSpecular
              radiance*=clamp(dot(E,vec3(.34))*1.8+.25,.0,1.4);
            #endif
            ${fuzz ? `irradiance+=E*3.14159*${fuzz.toFixed(2)}*pow(1.-saturate(dot(normal,normalize(vViewPosition))),2.5);` : ""}
          }`);
    };
    m.customProgramCacheKey = () => `lit${fuzz}`;
    return m;
  };
  const wood = (r: number) => ({ map: scaled("wood", 1.1), normalMap: scaled("wood_n", 1.1), roughnessMap: scaled("wood_r", 1.1), roughness: r, normalScale: new THREE.Vector2(0.45, 0.45) });
  const metal = (r: number, s = 1.2) => ({ map: scaled("metal", s), normalMap: scaled("metal_n", s), roughnessMap: scaled("metal_r", s), roughness: r, normalScale: new THREE.Vector2(0.25, 0.25), metalness: 1 });
  const cloth = (s: number, n = 0.7) => ({ map: scaled("cloth", s), normalMap: scaled("cloth_n", s), roughness: 1, normalScale: new THREE.Vector2(n, n), envMapIntensity: 0.15 });
  const glow = { value: 1 };
  const emissive = (r: number, g: number, b: number, extra = "") => new THREE.ShaderMaterial({ uniforms: { ...U, uGlow: glow, c: { value: new THREE.Vector3(r, g, b) } }, vertexShader: `varying vec3 vO; void main(){ vO=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: `uniform float uTime,uGlow,uBio,uSmall; uniform vec3 c; varying vec3 vO; void main(){ vec3 q=c; float k=uGlow; ${extra} gl_FragColor=vec4(q*k,1.); }` });
  const glassy = (o: number) => new THREE.MeshStandardMaterial({ color: 0x9fc4bd, roughness: 0.04, metalness: 0, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });

  const dome = lit({ map: tex.dome, emissiveMap: tex.dome_e, emissive: new THREE.Color(0.25, 0.95, 0.72), emissiveIntensity: 0, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.4 });
  const M: Record<string, THREE.Material> = {
    floor: lit({ ...wood(0.75), envMapIntensity: 0.9 }), wood: lit(wood(0.8)), paint: lit({ normalMap: scaled("metal_n", 0.9), roughnessMap: scaled("metal_r", 0.9), roughness: 1.0, normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 0.8 }),
    brass: lit(metal(0.62)), copper: lit({ ...metal(0.62), side: THREE.FrontSide }), iron: lit({ normalMap: scaled("metal_n", 1.5), roughnessMap: scaled("metal_r", 1.5), roughness: 1.0, metalness: 0.35, normalScale: new THREE.Vector2(0.4, 0.4) }),
    linen: lit({ ...cloth(5, 0.22), side: THREE.DoubleSide }, 0.12), cloth: lit(cloth(5), 0.15), velvet: lit({ ...cloth(9, 0.12), side: THREE.DoubleSide }, 1.4), leather: lit({ map: scaled("leather", 2.4), normalMap: scaled("leather_n", 2.4), roughnessMap: scaled("leather_r", 2.4), roughness: 1.0, normalScale: new THREE.Vector2(0.5, 0.5) }),
    rug: lit({ map: tex.rug, normalMap: scaled("cloth_n", 26), roughness: 1, envMapIntensity: 0.05 }, 0.35), dome, book: lit({ roughness: 0.62, normalMap: scaled("cloth_n", 9), normalScale: new THREE.Vector2(0.25, 0.25) }), gilt: lit({ metalness: 1, roughness: 0.35 }), paper: lit({ roughness: 1 }),
    page_l: lit({ map: boards.page_l, color: 0x9c9c9c, roughness: 0.95, envMapIntensity: 0.2 }), page_r: lit({ map: boards.page_r, color: 0x9c9c9c, roughness: 0.95, envMapIntensity: 0.2 }), slate: lit({ map: boards.slate, roughness: 0.9, envMapIntensity: 0.3 }), dial: lit({ map: boards.dial, roughness: 0.35, alphaTest: 0.5 }), gauge: lit({ map: boards.gauge, roughness: 0.3, alphaTest: 0.5 }), plate: lit({ map: boards.plate, roughness: 0.45, metalness: 0.35 }),
    handle: lit({ roughness: 0.22 }), button: lit({ roughness: 0.16, emissive: new THREE.Color(0.9, 0.02, 0.01), emissiveIntensity: 0.28 }), enamel: lit({ roughness: 0.16 }), vinyl: lit({ roughness: 0.3 }), label: lit({ roughness: 0.7 }), soap: lit({ roughness: 0.5 }), wax: lit({ roughness: 0.6, emissive: new THREE.Color(0.35, 0.12, 0.02), emissiveIntensity: 0.6 }), oilskin: lit({ roughness: 0.3, side: THREE.DoubleSide }), rubber: lit({ roughness: 0.35 }), shell: lit({ roughness: 0.35 }), globe: lit({ roughness: 0.4 }), dark: lit({ roughness: 0.05 }), porthole: lit({ roughness: 0.04, color: 0x05090b }), amber: lit({ roughness: 0.1, emissive: new THREE.Color(0.5, 0.16, 0.01), emissiveIntensity: 0.5 }),
    glow: emissive(5.5, 2.7, 0.95, "k*=uSmall*(.96+.04*sin(uTime*11.+vO.x*5.));"), glowred: emissive(3.2, 0.10, 0.05, "k=.55+.45*sin(uTime*2.4);"), flame: emissive(9, 4.2, 1.2, "k*=uSmall*(.8+.2*sin(uTime*17.)*sin(uTime*7.3));"), jellyglow: emissive(0.15, 1.1, 1.0, "k=(.35+uBio)*(.75+.25*sin(uTime*1.8));"),
    glassy: glassy(0.28), cup: glassy(0.3),
    glass: new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vP,vN; varying vec2 vUv; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE} ${SEA} uniform float uSmall; uniform vec3 uSmallCol; varying vec3 vP,vN; varying vec2 vUv;
        void main(){ vec3 V=normalize(cameraPosition-vP); vec3 N=normalize(vN); float f=.02+.98*pow(1.-abs(dot(N,V)),5.);
        vec3 R=reflect(-V,N); // the room, mirrored faintly: the lamp's column and two warm pools
        vec3 tl=vec3(0.,${LAMP_Y.toFixed(2)},0.)-vP; vec3 h=vP+R*dot(tl,R)-vec3(0.,${LAMP_Y.toFixed(2)},0.); float hr=dot(h.xz,h.xz); float col=(exp(-hr*2.2)*.35+exp(-hr*14.))*exp(-pow(abs(h.y)/.85,4.))*(.7+.3*sin(h.y*44.))*step(0.,dot(tl,R));
        vec3 a=vec3(-1.5,1.49,-2.03)-vP; float d1=length(vP+R*dot(a,R)-vec3(-1.5,1.49,-2.03)); vec3 b=vec3(2.1,.78,3.09)-vP; float d2=length(vP+R*dot(b,R)-vec3(2.1,.78,3.09));
        vec3 c=uLampCol*uLamp*col*.8+uSmallCol*uSmall*(exp(-d1*d1*420.)*9.*step(0.,dot(a,R))+exp(-d2*d2*420.)*9.*step(0.,dot(b,R)));
        float smear=smoothstep(.45,.85,fbm(vP.xy*2.+vP.z*2.)); float edge=smoothstep(.10,.0,min(min(vUv.x,1.-vUv.x)*2.6,min(vUv.y,1.-vUv.y)*4.3));
        float ba=beamAt(atan(vP.z,vP.x),40.)*exp(-pow((vP.y-${LAMP_Y.toFixed(2)})/.9,2.));
        gl_FragColor=vec4(c*(f*2.+.03)+uLampCol*uLamp*(.007*ba*smear+smear*.003)+vec3(.02,.05,.055)*edge*(.12+.5*uLamp*.3)+vec3(.006,.018,.02)*f*uSea,1.); }` }),
    lens: new THREE.ShaderMaterial({ uniforms: U, transparent: true, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vP,vN; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE} uniform float uLamp,uSmall,uSea,uBio,uTime; uniform vec3 uLampCol,uSmallCol,uSeaCol; varying vec3 vP,vN;
        // bend the view ray through the prism, one bend per colour, and see how near it passes to the flame
        float flame(vec3 r,float w){ vec3 c=vec3(0.,${LAMP_Y.toFixed(2)},0.)-vP; vec3 d=c-r*dot(c,r); d.y*=.8; float q=dot(d,d); return exp(-q*w)+.35*exp(-q*2.2); }
        void main(){ vec3 V=normalize(vP-cameraPosition),N=normalize(vN); if(dot(N,V)>0.) N=-N; float f=.04+.96*pow(1.-abs(dot(N,V)),5.);
        vec3 b=vec3(flame(refract(V,N,1./1.46),13.),flame(refract(V,N,1./1.53),13.),flame(refract(V,N,1./1.60),13.));
        vec3 R=reflect(V,N); float w=smoothstep(.25,1.,abs(sin(atan(R.z,R.x)*6.)))*smoothstep(.7,.1,abs(R.y)); 
        vec3 c=b*uLampCol*vec3(1.,1.08,1.3)*uLamp*2.5; c+=uLampCol*uLamp*.16;
        c+=(f+.05)*(uSeaCol*uSea*w*1.6+uSmallCol*uSmall*.30*smoothstep(.2,-.8,R.y)); c+=vec3(.05,.12,.11)*.10*(uSmall+uSea);
        c+=vec3(.02,.35,.28)*uBio*b*.35;
        gl_FragColor=vec4(c,clamp(.34+f*.5+dot(b,vec3(.33))*uLamp*.6,0.,.96)); }` }),
    water: new THREE.ShaderMaterial({ uniforms: U, transparent: true,
      vertexShader: `varying vec3 vP,vO; void main(){ vO=position; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE} uniform float uTime,uLamp,uSmall,uSea,uPush,uBio; uniform vec3 uLampCol,uSmallCol,uSeaCol; varying vec3 vP,vO;
        float hgt(vec2 p){ float r=length(p); return vn(p*5.+uTime*.35)*.5+vn(p*9.-uTime*.5)*.25+uPush*sin(r*70.-uTime*34.)*.5; }
        void main(){ vec2 p=vO.xz; float e=.02; float h=hgt(p); vec3 N=normalize(vec3(h-hgt(p+vec2(e,0.)),.32,h-hgt(p+vec2(0.,e)))); vec3 V=normalize(cameraPosition-vP); float f=.04+.96*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N);
        float pane=step(.12,abs(fract(atan(R.z,R.x)*1.9099)-.5))*smoothstep(.02,.1,R.y)*smoothstep(.75,.5,R.y); vec3 L=normalize(vec3(0.,${LAMP_Y.toFixed(2)},0.)-vP); vec3 C=normalize(vec3(-3.40,.885,.92)-vP);
        vec3 c=vec3(.020,.050,.052)*(uLamp*1.2+uSmall*.35)+uSeaCol*.10*uSea; c+=f*(uSeaCol*uSea*pane*1.4+uLampCol*uLamp*.18)+uLampCol*uLamp*pow(max(dot(R,L),0.),90.)*3.+uSmallCol*uSmall*pow(max(dot(R,C),0.),220.)*5.;
        c+=vec3(.05,.7,.6)*uBio*pow(vn(p*26.+uTime*.3),9.)*1.3; gl_FragColor=vec4(c,.80+f*.2); }` }),
  };
  M.brass.name = "brass";

  const group = new THREE.Group(), nodes: Record<string, THREE.Group> = {};
  for (const p of head.parts) {
    const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Uint16Array(bin, p.p, p.verts * 4), 4, true);
    // positions stay quantised; undo it with real numbers here, once, so raycasts and bounds just work
    const xyz = new Float32Array(p.verts * 3); for (let i = 0; i < p.verts; i++) for (let k = 0; k < 3; k++) xyz[i * 3 + k] = p.lo[k] + pos.getComponent(i, k) * p.ex[k];
    g.setAttribute("position", new THREE.BufferAttribute(xyz, 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(bin, p.n, p.verts * 4), 4, true)); g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(bin, p.u, p.verts * 2), 2));
    g.setAttribute("lm", new THREE.BufferAttribute(new Uint16Array(bin, p.l, p.verts * 2), 2, true)); g.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(bin, p.c, p.verts * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, p.i, p.tris * 3), 1));
    const mesh = new THREE.Mesh(g, M[p.mat] ?? M.paper); if (!M[p.mat]) console.warn("no material for", p.mat);
    if (!nodes[p.node]) { const n = new THREE.Group(); n.matrixAutoUpdate = true; new THREE.Matrix4().fromArray(p.m).decompose(n.position, n.quaternion, n.scale); nodes[p.node] = n; group.add(n); }
    mesh.renderOrder = p.mat === "glass" ? 8 : p.mat === "lens" ? 6 : 0; nodes[p.node].add(mesh);
  }
  return { group, nodes, glowLevel: glow, domeGlow: dome };
}
