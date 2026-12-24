import * as T from "three";

// Small-radius contact shadows, evaluated in view space. Use the nearer depth
// derivative at silhouettes so a fish never darkens the wall around the glass.
export function screen(canvas: HTMLCanvasElement, camera: T.PerspectiveCamera) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false });
  const target = new T.WebGLRenderTarget(1, 1, { minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  target.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
  const pass = new T.Scene(),
    orthographic = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const shader = new T.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      raw: { value: target.texture },
      depth: { value: target.depthTexture },
      texel: { value: new T.Vector2() },
      aspect: { value: new T.Vector2() },
      near: { value: camera.near },
      far: { value: camera.far },
    },
    vertexShader: `
      varying vec2 point;
      void main(){point=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      varying vec2 point;
      uniform vec2 texel, aspect;
      uniform float near, far;
      uniform sampler2D raw, depth;
      vec3 positionAt(vec2 q) {
        float z=texture2D(depth,q).x;
        float dist=near*far/(far-z*(far-near));
        return vec3((2.*q-1.)*aspect,-1.)*dist;
      }
      vec3 smaller(vec3 a, vec3 b){
        return abs(a.z)<abs(b.z)?a:b;
      }
      void main(){
        vec3 p=positionAt(point);
        vec3 color=texture2D(raw,point).rgb;
        float occ=0.;
        if (p.z > -8.) {
          vec3 x=smaller(positionAt(point+vec2(texel.x,0.))-p,p-positionAt(point-vec2(texel.x,0.)));
          vec3 y=smaller(positionAt(point+vec2(0.,texel.y))-p,p-positionAt(point-vec2(0.,texel.y)));
          vec3 n=normalize(cross(x,y));
          vec2 dir=vec2(1.,0.);
          vec2 scale=.5/aspect*min(.2/-p.z,.105);
          for(int i=0;i<16;i++){
            dir=mat2(-.7374,-.6755,.6755,-.7374)*dir;
            vec3 sampleP=positionAt(point+dir*scale*(.075+float(i)*.061));
            vec3 delta=sampleP-p;
            float len=length(delta);
            occ+=max(0.,dot(n,delta)/max(.0001,len)-.08)*max(0.,1.-len*2.85);
          }
          color *= 1.-.73*min(occ*.15,.83);
        }
        vec2 d=point-.5;
        color *= 1.05 - dot(d,d)*.42;
        color = mix(vec3(dot(color,vec3(.27,.58,.15))), color, 1.075);
        gl_FragColor=vec4(color,1.);
      }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), shader);
  pass.add(quad);
  function resize(width: number, height: number, scale: number) {
    const ratio = scale * Math.min(1, 1680 / width, 1050 / height);
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    renderer.setSize(w, h, false);
    target.setSize(w, h);
    shader.uniforms.texel.value.set(1 / w, 1 / h);
    const y = Math.tan((camera.fov * Math.PI) / 360);
    shader.uniforms.aspect.value.set(camera.aspect * y, y);
  }
  return {
    resize,
    render(scene: T.Scene) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(pass, orthographic);
    },
    dispose() {
      quad.geometry.dispose();
      shader.dispose();
      target.dispose();
      renderer.dispose();
    },
  };
}
