import * as T from "three";

const scale = [
  4096, 4096, 4096, 32767, 32767, 32767, 1024, 1024, 32767, 32767, 4096, 4096, 4096, 1024, 1024, 1024,
];

// The model is grouped by textile / finish, with shared, quantized vertex buffers.
// The browser decodes only geometry, without running the modelling or baking tools.
async function readGeometry(lowPower: boolean) {
  const file = await fetch(lowPower ? "/art/suite-small.bin.gz" : "/art/suite.bin.gz");
  if (!file.ok || !file.body) throw Error("Unable to load the room.");
  const buffer = await new Response(file.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const headerSize = new DataView(buffer).getUint32(0, true);
  const summary = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerSize))) as [
    string,
    number,
    number,
  ][];
  let offset = Math.ceil((headerSize + 4) / 4) * 4;
  return summary.map(([name, vertices, indices]) => {
    const packed = new Int16Array(buffer, offset, vertices * 16);
    const values = new Float32Array(packed.length);
    for (let i = 0; i < values.length; i++) values[i] = packed[i] / scale[i % 16];
    offset += packed.byteLength;
    const index = new Uint32Array(buffer, offset, indices);
    offset += index.byteLength;
    const data = new T.InterleavedBuffer(values, 16);
    const g = new T.BufferGeometry();
    g.setIndex(new T.BufferAttribute(index, 1));
    g.setAttribute("position", new T.InterleavedBufferAttribute(data, 3, 0));
    g.setAttribute("normal", new T.InterleavedBufferAttribute(data, 3, 3));
    g.setAttribute("uv", new T.InterleavedBufferAttribute(data, 2, 6));
    g.setAttribute("chart", new T.InterleavedBufferAttribute(data, 2, 8));
    g.setAttribute("tint", new T.InterleavedBufferAttribute(data, 3, 10));
    g.setAttribute("finish", new T.InterleavedBufferAttribute(data, 3, 13));
    return { name, geometry: g };
  });
}

export function loadAssets(lowPower: boolean) {
  const loader = new T.TextureLoader();
  const maps = new Map<string, Promise<T.Texture>>();
  function texture(name: string) {
    if (!maps.has(name))
      maps.set(
        name,
        loader.loadAsync("/art/" + name + ".webp").then((tex) => {
          if (name === "light") {
            tex.flipY = false;
            tex.generateMipmaps = false;
            tex.minFilter = T.LinearFilter;
          } else if (name === "panorama") {
            tex.wrapS = T.RepeatWrapping;
          } else {
            tex.wrapS = tex.wrapT = T.RepeatWrapping;
            tex.anisotropy = lowPower ? 1 : 4;
          }
          return tex;
        })
      );
    return maps.get(name)!;
  }
  return Promise.all([
    readGeometry(lowPower).then((items) =>
      Promise.all(
        items.map(async (item) => ({
          ...item,
          map: item.name === "solid" ? null : await texture(item.name),
        }))
      )
    ),
    texture("light"),
    texture("panorama"),
  ]).then(([batches, light, sky]) => ({ batches, light, sky }));
}
export type Assets = Awaited<ReturnType<typeof loadAssets>>;

export type RoomUniforms = {
  lamps: { value: number };
  festival: { value: number };
  clock: { value: number };
  flash: { value: T.Vector3 };
  floorReflection: { value: T.Texture | null };
  dimensions: { value: T.Vector2 };
};

const vertex = /* glsl */ `
  attribute vec2 chart;
  attribute vec3 tint;
  attribute vec3 finish;
  varying vec3 vPosition, vNormal, vColor, vFinish;
  varying vec2 vUv, vChart;
  void main() {
    vUv=uv;
    vChart=chart;
    vPosition=position;
    vNormal=normal;
    vColor=tint;
    vFinish=finish;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;
const fragment = /* glsl */ `
  uniform sampler2D lighting;
  uniform sampler2D surface;
  uniform sampler2D floorReflection;
  uniform vec2 dimensions;
  uniform float lamps,festival,clock;
  uniform vec3 flash;
  varying vec3 vPosition, vNormal, vColor, vFinish;
  varying vec2 vUv, vChart;
  vec3 film(vec3 x) {
    x = max(x,vec3(0.));
    vec3 y = x*(2.51*x+.03)/(x*(2.43*x+.59)+.14);
    return pow(clamp(y,0.,1.),vec3(.45455));
  }
  float glint(vec3 point,vec3 reflected,float smoothness) {
    vec3 toLight=point-vPosition;
    float strength=clamp(dot(normalize(toLight),reflected),0.,1.);
    return pow(strength,5.+smoothness*smoothness*110.)/(.6+dot(toLight,toLight)*.13);
  }
  void main() {
    vec3 tex=vColor;
    #ifdef USE_SURFACE
      tex*=texture2D(surface,vUv).rgb;
    #endif
    vec3 base=pow(max(tex,vec3(.001)),vec3(2.1));
    vec3 info=texture2D(lighting,vChart).rgb;
    float warm=pow(info.r,2.5641)*9.;
    float sky=info.g*info.g*1.45;
    float ao=info.b;
    float gloss=vFinish.x,metal=vFinish.y, emission=vFinish.z;
    vec3 n=normalize(vNormal);
    vec3 view=normalize(cameraPosition-vPosition);
    vec3 reflected=reflect(-view,n);
    float fresnel=pow(clamp(1.-dot(n,view),0.,1.),4.);
    float ambient=ao*(.13+.10*lamps);
    vec3 light=vec3(1.14,.619,.305)*warm*lamps+
      vec3(.29,.44,.96)*(sky*1.12+ambient)+vec3(.042,.028,.016)*ao*lamps;
    float nearWindow=smoothstep(4.2,-2.0,vPosition.z);
    light+=flash*(.02+.38*sky)*nearWindow;
    light+=festival*vec3(.51,.22,.058)*(nearWindow*.8+.2)*ao;
    vec3 col=base*light;
    // Softbox reflections and the cool doorway in lacquer, brass and polished boards.
    float door=smoothstep(-.42,.1,-reflected.z)*smoothstep(-.24,.22,reflected.y);
    vec3 env=vec3(.13,.26,.57)*(.25+.75*door);
    float shine=glint(vec3(-3.45,2.03,-1.62),reflected,gloss)+
      glint(vec3(3.23,2.62,-1.49),reflected,gloss)+
      glint(vec3(2.1,3.9,1.03),reflected,gloss)+
      glint(vec3(-3.6,1.46,1.85),reflected,gloss)+
      glint(vec3(0.7,2.8,4.5),reflected,gloss);
    env+=vec3(1.,.60,.24)*(shine*3.1+.5*max(0.,reflected.y))*lamps;
    env*=.24+.76*ao;
    col+=env*gloss*mix(vec3(.054+fresnel*.23),base*(.78+fresnel*.7),metal);
    float alpha=1.;
    if(vPosition.y<.008&&vPosition.y>-.016&&n.y>.94){
      #ifdef CACHED_VIEW
        // Store the board reflectance for the cached screen-space reflection.
        alpha=.11+.21*clamp(ao*1.35,0.,1.)*smoothstep(.23,1.,1.-dot(view,n));
        col*=.81;
      #else
      vec2 uv=gl_FragCoord.xy/dimensions;
      uv.y=1.-uv.y;
      uv+=vec2(.0018,.0026)*(tex.rb-vec2(.49));
      vec3 reflectedFloor=textureLod(floorReflection,uv,2.219+tex.r*.725).rgb;
      float shine=smoothstep(.17,.98,1.-dot(view,n));
      float strength=(.132+.187*shine)*clamp(ao*1.35,0.,1.);
      col=col*.81+pow(reflectedFloor,vec3(2.5))*strength;
      #endif
    }
    if (emission!=0.) {
      float g = abs(emission)*(emission>0.?lamps:1.);
      col+=base*vec3(1.,.78,.52)*g;
    }
    gl_FragColor=vec4(film(col*.91),alpha);
  }
`;

export function buildInn(scene: T.Group, assets: Assets, shared: RoomUniforms, lowPower: boolean) {
  for (const { name, geometry, map } of assets.batches) {
    const mat = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { ...shared, lighting: { value: assets.light }, surface: { value: map } },
      defines: { USE_SURFACE: !!map, CACHED_VIEW: lowPower },
    });
    const mesh = new T.Mesh(geometry, mat);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
}
