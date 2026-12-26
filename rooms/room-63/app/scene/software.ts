import * as T from "three";

// Software WebGL can spend seconds compiling every variant of Phong and PBR.
// Use a single diffuse + glossy shader for the interior in that case. A white
// texel lets untextured surfaces share exactly the same program as textiles.
export function softwareLighting(scene: T.Scene, root: T.Group, hem: T.HemisphereLight, env: T.CubeTexture) {
  const white = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const lamps: T.PointLight[] = [];
  scene.traverse((o) => {
    if (o instanceof T.PointLight) lamps.push(o);
  });
  const position = new T.Vector3();
  const sources = lamps.map(() => new T.Vector4());
  const energy = lamps.map(() => new T.Vector3());
  const ambient = { value: hem.intensity };
  const materials = new Map<T.Material, T.ShaderMaterial>();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const mat = o.material;
    if (!(mat instanceof T.MeshPhongMaterial || mat instanceof T.MeshStandardMaterial)) return;
    let surface = materials.get(mat);
    if (!surface) {
      const glossy = mat instanceof T.MeshPhongMaterial;
      const mirror = glossy && mat.envMap ? mat.reflectivity : 0;
      surface = new T.ShaderMaterial({
        vertexColors: true,
        uniforms: {
          opacity: { value: mat.opacity },
          albedo: { value: mat.map ?? white },
          tint: { value: mat.color },
          emit: { value: mat.emissive },
          shine: { value: glossy ? mat.specular : new T.Color(0x121212) },
          finish: { value: new T.Vector3(mat.alphaTest, mirror, glossy ? mat.shininess : 16) },
          reflection: { value: env },
          sources: { value: sources },
          energy: { value: energy },
          ambient,
        },
        transparent: mat.transparent,
        depthWrite: mat.depthWrite,
        side: mat.side,
        vertexShader: `
          varying vec2 tex;
          varying vec3 vColor, vNormal, vWorld;
          void main() {
            tex=uv;
            vColor=color;
            vNormal=normalize((vec4(normalMatrix*normal,0.)*viewMatrix).xyz);
            vec4 p=modelMatrix*vec4(position,1.);
            vWorld=p.xyz;
            gl_Position=projectionMatrix*viewMatrix*p;
          }
        `,
        fragmentShader: `
          varying vec2 tex;
          varying vec3 vColor, vNormal, vWorld;
          uniform sampler2D albedo;
          uniform samplerCube reflection;
          uniform vec3 tint,emit,shine,finish;
          uniform vec4 sources[${lamps.length}];
          uniform vec3 energy[${lamps.length}];
          uniform float ambient,opacity;
          void main() {
            vec4 base=texture2D(albedo,tex);
            if(base.a<finish.x)discard;
            vec3 n=normalize(vNormal);
            if(!gl_FrontFacing)n=-n;
            vec3 eye=normalize(cameraPosition-vWorld);
            vec3 irradiance=ambient*mix(vec3(.5,.26,.16),vec3(.72,.81,1.),n.y*.5+.5);
            irradiance+=max(dot(n,vec3(.15,.44,-.89)),0.)*vec3(.216,.332,.55);
            vec3 specular=vec3(0.);
            for(int i=0;i<${lamps.length};i++){
              vec3 delta=sources[i].xyz-vWorld;
              float d2=max(.013,dot(delta,delta));
              float fade=max(1.-d2*d2*sources[i].w,0.);
              vec3 dir=delta*inversesqrt(d2);
              vec3 incident=energy[i]*(max(dot(n,dir),0.)*fade*fade/d2);
              irradiance+=incident;
              if(i<5)specular+=incident*pow(max(dot(n,normalize(dir+eye)),0.),finish.z);
            }
            vec3 c=base.rgb*vColor*tint*irradiance*.31831+specular*shine*.78+emit;
            if(finish.y>0.)c=mix(c,textureCube(reflection,reflect(-eye,n)).rgb,finish.y);
            gl_FragColor=vec4(c,base.a*opacity);
            #include <colorspace_fragment>
          }
        `,
      });
      materials.set(mat, surface);
    }
    o.material = surface;
  });
  return () => {
    ambient.value = hem.intensity;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i];
      l.getWorldPosition(position);
      sources[i].set(position.x, position.y, position.z, 1 / Math.pow(l.distance, 4));
      energy[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity * Math.pow(2, 2 - l.decay));
    }
  };
}
