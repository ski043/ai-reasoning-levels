import * as THREE from "three";

export type SuiteUniforms = {
  clock: { value: number };
  lights: { value: number };
  bloom: { value: number };
  grain: { value: THREE.Texture };
};

const vertexShader = /* glsl */ `
  attribute vec2 lightUV;
  attribute vec3 pigment;
  attribute vec4 surface;
  varying vec3 vPosition, vNormal, vPigment;
  varying vec4 vSurface;
  varying vec2 vLight, vUv;
  void main() {
    vPosition = position / 4096.;
    vNormal = normal;
    vPigment = pigment;
    vLight = lightUV;
    vUv = uv / 1024.;
    vSurface = surface / vec4(255., 255., 1., 32.);
    gl_Position = projectionMatrix * viewMatrix * vec4(vPosition, 1.);
  }
`;

export const commonShader = /* glsl */ `
  uniform float clock;
  uniform float lights;
  uniform float bloom;
  uniform sampler2D grain;
  float saturate1(float x){return clamp(x,0.,1.);}
  float sq(float x){return x*x;}
  float ripple(vec2 p) {
    vec2 q = vec2(.018,-.009)*clock;
    float a=texture2D(grain,p*.255+q).b;
    float b=texture2D(grain,p.yx*.21-q*.75).b;
    return (a+b)*.5+1.9*min(a,b);
  }
  float hash(vec2 uv){
    return fract(52.982*fract(dot(uv,vec2(.06711056,.00583715))))-.5;
  }
  vec3 film(vec3 x) {
    x = max(x,vec3(0.));
    return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vPosition, vNormal, vPigment;
  varying vec4 vSurface;
  varying vec2 vLight, vUv;
  uniform sampler2D seaLight, lampLight, details, glints;
  ${commonShader}

  float softLine(float d,float w,float aa){
    return 1.-smoothstep(w-aa,w+aa,abs(d));
  }
  float windowReflection(vec3 p, vec3 r, float roughness) {
    float t=(-3.22-p.z)/min(r.z,-.001);
    vec2 at=p.xy+r.xy*t-vec2(0.,1.865);
    vec2 d=abs(at)-vec2(2.10,.245);
    float sd=length(max(vec2(0),d))+min(0.,max(d.x,d.y))-1.17;
    float blur=.03+roughness*t*.62;
    return (1.-smoothstep(-blur,blur,sd))*smoothstep(.0,.14,-r.z)
        *(.8+.54*saturate1(.39*at.y+.52));
  }
  // Project the view ray to the cabin hull before sampling its reflection.
  // The two hemispheres of the texture are lamp-off and lamp-only lighting.
  vec3 probe(vec3 p,vec3 ray,float roughness,float warm,vec3 skyColor) {
    vec3 bounds=mix(vec3(-3.91,-.01,-3.33),vec3(3.91,3.76,4.15),step(vec3(0.),ray));
    vec3 delta=(bounds-p)/(ray+.000001);
    vec3 v=normalize(p+ray*max(.01,min(delta.x,min(delta.y,delta.z)))-vec3(.16,1.55,.44));
    vec2 uv=vec2(.5+atan(v.x,v.z)*.15915494,.25-asin(clamp(v.y,-1.,1.))*.15915494);
    uv.y=clamp(uv.y,.023,.477);
    float lod=1.+roughness*8.;
    vec3 blue=textureLod(glints,uv,lod).rgb*2.5;
    vec3 yellow=textureLod(glints,uv+vec2(0.,.5),lod).rgb*2.5;
    return blue*blue*skyColor+yellow*yellow*warm;
  }
  float bulb(vec3 dir, vec3 r, float size, float roughness){
    float t=dot(dir,dir);
    float a=1.-max(dot(dir*inversesqrt(t),r),0.);
    float lobe=.5*size*size/(t+.001)+.156*sq(roughness);
    return exp(-a/lobe)*.055/(.012+lobe*t);
  }
  void main(){
    vec3 p=vPosition;
    vec3 n=normalize(vNormal);
    vec3 eye=normalize(cameraPosition-p);
    if(dot(n,eye)<0.)n=-n;
    float rough=vSurface.x,metal=vSurface.y,emission=vSurface.w;
    int pattern=int(vSurface.z+.5);
    vec2 uv=vUv;
    vec3 base=vPigment;
    float cloth=0.;
    float grit=hash(gl_FragCoord.xy);
    vec3 textureNoise=texture2D(grain,(p.xz+p.y*vec2(.12,1.7))*.42).rgb;
    if(pattern==1||pattern==2) {
      vec2 st=(pattern==1?uv:uv.yx)*vec2(.47,1.19);
      float g=texture2D(grain,st).r-.57;
      float rings=texture2D(grain,st*vec2(.37,.26)+.46).r-.57;
      base*=1.+g*.92+rings*.52+.032*grit;
      rough+=.29*g;
      n=normalize(n+vec3(g*.063,rings*.092,g*.06));
    }else if(pattern==3||pattern==4||pattern==6) {
      cloth=pattern==3?.43:1.;
      vec2 thread=uv*(pattern==6?vec2(.7,3.54):vec2(1.));
      vec2 s=thread*991.;
      float aa=1.-smoothstep(.9,3.9,length(fwidth(s)));
      float weave=sin(s.x)*sin(s.y*.83)*aa;
      float fibers=texture2D(grain,thread*5.).g-.5;
      base*=1.+grit*.065+fibers*.16+weave*.053;
      if(pattern==6){
        float x=min(uv.x,1.-uv.x);
        float f=max(fwidth(x),.001);
        float band=softLine(x-.035,.009,f)+softLine(x-.061,.003,f)+softLine(x-.185,.008,f)+softLine(x-.205,.002,f);
        vec2 motif=vec2((x-.123)*9.,fract(uv.y*24.)-.5);
        float diamond=abs(motif.x)+abs(motif.y);
        band+=softLine(diamond-.435,.032,1.8*f*8.)+softLine(diamond,.119,f*8.);
        vec2 rib=vec2((uv.x-.5)*6.,fract(uv.y*15.)-.5);
        float scallop=sin(87.*uv.x+2.7*cos(rib.y*6.283));
        base*=1.+.046*scallop;
        base=mix(base,vec3(.92,.69,.363),.96*saturate1(band));
      }
    }else if(pattern==11){
      float radius=length(uv);
      float angle=atan(uv.y,uv.x);
      float f=clamp(fwidth(radius),.0009,.019);
      float t=abs(fract(angle*4.4563384)-.5);
      float shell=length(vec2(t*.205,radius-.835));
      float rays=pow(abs(sin(14.*angle)),8.);
      vec3 ink=vec3(.085,.244,.233);
      vec3 rust=vec3(.608,.267,.124);
      vec3 honey=vec3(.882,.621,.301);
      vec3 oat=vec3(.866,.716,.526);
      vec3 wool=mix(oat,vec3(.935,.812,.647),.5+.45*cos(angle*28.));
      wool=mix(wool,vec3(.744,.531,.321),.18*softLine(radius-.534,.169,.041));
      wool=mix(wool,ink,softLine(radius-.894,.084,f));
      wool=mix(wool,rust,softLine(radius-.984,.009,f));
      wool=mix(wool,honey,softLine(radius-.956,.007,f));
      wool=mix(wool,honey,softLine(radius-.969,.002,f));
      wool=mix(wool,honey,softLine(radius-.825,.004,f));
      wool=mix(wool,honey,softLine(radius-.844,.002,f));
      float line=softLine(shell-.105,.004,f)+softLine(shell-.077,.003,f)+softLine(shell-.054,.003,f);
      wool=mix(wool,honey,saturate1(line)*softLine(radius-.893,.047,f));
      wool=mix(wool,ink,softLine(radius-.795,.006,f));
      wool=mix(wool,rust,softLine(radius-.765,.008,f));
      wool=mix(wool,ink,softLine(radius-.739,.002,f));
      float rayLength=.17+.042*cos(angle*28.);
      wool=mix(wool,vec3(.49,.265,.198),rays*smoothstep(.08,.23,radius)*.33*(1.-smoothstep(.41,.65,radius)));
      wool=mix(wool,rust,softLine(radius-rayLength,.012,f));
      wool=mix(wool,honey,softLine(radius-.08,.057,f));
      wool=mix(wool,ink,softLine(radius-.057,.015,f));
      float fleck=texture2D(grain,uv*3.).r;
      base=wool*(.91+.149*fleck+.126*grit);
      cloth=.65;
    }else if(pattern==12){
      float across=abs(uv.x-.5);
      float rib=softLine(across,.009,min(fwidth(across),.1));
      float lateral=pow(.5+.5*cos((uv.y-.17*across-.04*across*across)*173.),9.);
      float veins=.19*lateral*(1.-smoothstep(.7,2.5,fwidth(uv.y)*173.));
      base*=.98+.073*grit+veins+.37*rib;
    }else if(pattern==5){
      rough+=textureNoise.r*.12-.06;
      base*=.985+.044*grit;
    }else if(pattern==7){
      base*=texture2D(details,uv).rgb;
    }else if(pattern==8){
      float a=texture2D(grain,uv*.51).g;
      float vein=1.-smoothstep(.005,.025,abs(sin(uv.x*3.+a*8.+uv.y*3.)));
      base*=.66+.66*a+vein*.14;
    }
    vec3 albedo=pow(clamp(base,0.,1.),vec3(2.2));
    vec3 sea=texture2D(seaLight,vLight).rgb*2.5;
    vec3 room=texture2D(lampLight,vLight).rgb*2.5;
    sea*=sea;
    room*=room;
    float caustic=ripple(vec2(p.x+p.z*.31,p.y+p.z*.55));
    float aqua=.71+.77*caustic;
    float warm=lights*(1.-.82*bloom);
    vec3 environment=mix(vec3(1.),vec3(1.96,.55,1.42),bloom);
    vec3 sun=sea*environment*aqua;
    vec3 lit=room*warm+sun;
    vec3 color=albedo*lit;
    // Sheen of woven surfaces and an analytic reflection of the window,
    // soft ceiling lights and both bedside lamps.
    vec3 r=reflect(-eye,n);
    float rim=pow(1.-saturate1(dot(n,eye)),4.);
    color+=cloth*(.038+.26*rim)*lit*sqrt(albedo);
    float pane=windowReflection(p,r,rough);
    float spots=bulb(vec3(-3.379,1.227,-2.194)-p,r,.215,rough)
               +bulb(vec3(-3.379,1.227,1.664)-p,r,.215,rough)
               +bulb(vec3(0.,3.414,.44)-p,r,.47,rough)
               +bulb(vec3(2.422,2.03,-1.797)-p,r,.30,rough);
    vec3 reflected=vec3(.14,.89,1.28)*pane*environment+
      vec3(2.5,1.41,.63)*spots*warm;
    vec3 fresnel=mix(vec3(.043),albedo,metal);
    fresnel=mix(fresnel,vec3(1.),rim*.56);
    vec3 viewLight=vec3(0.);
    if(metal>.025||rough<.45) {
      viewLight=probe(p,r,rough,warm,environment);
      viewLight*=.37+.97*metal;
      reflected*=1.-.62*metal;
    }
    color*=1.-metal*.795;
    color+=(reflected*(1.-rough*.88)+viewLight)*fresnel*
      clamp(.31+lit.g*.98,.26,1.22);
    if(emission>.001){
      color+=albedo*emission*mix(.013,1.,warm)*(.93+.14*dot(n,eye));
    }
    if(pattern==10){
      color+=vec3(.51,.003,.002);
    }
    color=film(color*.91);
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb+=grit*.009;
  }
`;

export async function geometry(name: "suite" | "garden") {
  const response = await fetch("/art/" + name + ".bin");
  if (!response.ok || !response.body) throw new Error("Could not load cabin geometry");
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  const binary = await new Response(stream).arrayBuffer();
  const [vertices, faces] = new Uint32Array(binary, 0, 2);
  const geometry = new THREE.BufferGeometry();
  let offset = 8;
  const indices = new Uint32Array(binary, offset, faces * 3);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  offset += indices.byteLength;
  function add(
    key: string,
    type: Int16ArrayConstructor | Int8ArrayConstructor | Uint16ArrayConstructor | Uint8ArrayConstructor,
    count: number,
    normalized = false,
  ) {
    const data = new type(binary, offset, vertices * count);
    geometry.setAttribute(key, new THREE.BufferAttribute(data, count, normalized));
    offset += data.byteLength;
  }
  add("position", Int16Array, 3);
  if (name === "suite") {
    add("uv", Int16Array, 2);
    add("lightUV", Uint16Array, 2, true);
  }
  add("normal", Int8Array, 3, true);
  add("pigment", Uint8Array, 3, true);
  add("surface", Uint8Array, name === "suite" ? 4 : 3);
  return geometry;
}

export async function loadInterior() {
  const loader = new THREE.TextureLoader();
  const [mesh, garden, grain, seaLight, lampLight, details, glints] = await Promise.all([
    geometry("suite"),
    geometry("garden"),
    ...["grain.webp", "reef.webp", "lamps.webp", "details.png", "glints.webp"].map((name) =>
      loader.loadAsync("/art/" + name),
    ),
  ]);
  glints.wrapS = THREE.RepeatWrapping;
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  for (const map of [seaLight, lampLight, details, glints]) {
    map.flipY = false;
    map.needsUpdate = true;
  }
  for (const map of [seaLight, lampLight]) {
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
  }
  const uniforms = {
    clock: { value: 0 },
    lights: { value: 1 },
    bloom: { value: 0 },
    grain: { value: grain },
    seaLight: { value: seaLight },
    lampLight: { value: lampLight },
    details: { value: details },
    glints: { value: glints },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    side: THREE.DoubleSide,
  });
  const cabin = new THREE.Mesh(mesh, material);
  cabin.frustumCulled = false;
  return { cabin, garden, uniforms };
}
