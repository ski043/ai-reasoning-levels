import * as T from "three";

// Sample a spiral around each point on the depth surface. The second pass
// rejects neighbors across a depth discontinuity when upsampling the shadows.
const occlusion = `
varying vec2 uv0;
uniform sampler2D zBuffer;
uniform vec2 pixel, viewSlope;
uniform float near, far;
float viewZ(vec2 uv){
  float d=texture2D(zBuffer,uv).r;
  return near*far/((far-near)*d-far);
}
vec3 point(vec2 uv){
  uv=(floor(uv/pixel+.002)+.5)*pixel;
  float z=viewZ(uv);
  return vec3((.5-uv)*viewSlope*z,z);
}
void main(){
  vec2 origin=(floor(uv0/pixel+.002)+.5)*pixel;
  vec3 p=point(origin);
  if(p.z < -14.){gl_FragColor=vec4(1.);return;}
  vec3 dx=point(origin+vec2(pixel.x,0.))-p;
  vec3 dx2=p-point(origin-vec2(pixel.x,0.));
  vec3 dy=point(origin+vec2(0.,pixel.y))-p;
  vec3 dy2=p-point(origin-vec2(0.,pixel.y));
  if(abs(dx.z)>abs(dx2.z))dx=dx2;
  if(abs(dy.z)>abs(dy2.z))dy=dy2;
  vec3 n=normalize(cross(dx,dy));
  float a=6.283185*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  vec2 spin=vec2(cos(a),sin(a));
  float sum=0.;
  for(int i=0;i<16;i++){
    float r=(float(i)+1.)/16.;
    vec2 offset=(.017+.53*r*r)*spin/(-p.z*viewSlope);
    vec3 d=point(origin+offset)-p;
    float dist=length(d);
    sum+=max(0.,dot(d,n)-.005)/(dist+.001)*max(0.,1.-dist*1.52);
    spin=mat2(-.73737,.67549,-.67549,-.73737)*spin;
  }
  float shade=max(.21,1.-sum*.218);
  gl_FragColor=vec4(shade,-p.z/14.,0.,1.);
}
`;
const finish = `
varying vec2 uv0;
uniform sampler2D colorMap, shadows;
uniform vec2 pixel,viewSlope;
uniform mat4 toWorld;
uniform float near,far,time,light;
uniform sampler2D depthMap;

// Slow moving caustics cast onto interior surfaces from the oculus.
float caustic(vec2 p){
  float t=time*.44;
  p+=.44*vec2(sin(1.36*p.y+t)+cos(p.x*1.7+t),cos(p.x*1.235-t)+sin(1.67*p.y-t));
  float v=sin(3.17*p.x+.3*sin(t+p.y))+sin(3.83*p.y+.6*sin(p.x+t));
  float w=cos(5.36*p.y-t+sin(p.x*3.4))+sin(4.25*p.x+t*.4+cos(p.y*2.5));
  return .44*pow(max(0.,1.-abs(v)*.54),4.)+.56*pow(max(0.,1.-abs(w)*.65),5.);
}
void main(){
  vec3 linear=texture2D(colorMap,uv0).rgb;
  vec3 col=sRGBTransferOETF(vec4(linear,1.)).rgb;
  vec2 data=texture2D(shadows,uv0).rg;
  float occ=data.r, weight=1.;
  for(int i=0;i<8;i++){
    float t=.785398*float(i);
    vec2 light=texture2D(shadows,uv0+pixel*vec2(cos(t),sin(t))*2.).rg;
    float w=max(0.,1.-abs(data.g-light.g)*126.);
    weight+=w;
    occ+=light.r*w;
  }
  occ/=weight;
  // Keep light sources brilliant while giving the timber a deeper black point.
  vec3 darkness=mix(vec3(occ),vec3(1.),smoothstep(.65,.94,col.r)*.77);
  col*=darkness;
  float d=texture2D(depthMap,uv0).r;
  float z=near*far/((far-near)*d-far);
  vec3 world=(toWorld*vec4((.5-uv0)*viewSlope*z,z,1.)).xyz;
  if(abs(world.x)<5.96&&world.y<4.92&&world.z>-3.82){
    vec2 uv=world.xz-world.y*vec2(.2,.47);
    float beam=max(0.,1.-smoothstep(1.33,3.87,length(uv-vec2(-.13,.15))));
    float port=1.-smoothstep(-3.7,-.3,world.z);
    float water=caustic(uv*1.33);
    float lum=(.24+.31*water)*(.75+.25*sin(uv.x*1.52+uv.y-time*.14));
    vec3 sun=vec3(.2,.87,.97)*(.204+.83*water)*lum*(beam+.32*port);
    col+=sun*(.39+light*.26);
  }
  col=(col-.46)*1.067+.46;
  col+=vec3(.005,.009,.016)*(1.-smoothstep(.0,.52,col.g));
  gl_FragColor=vec4(col,1.);
}
`;
export function shading(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
  const zBuffer = new T.DepthTexture(1, 1);
  const image = new T.WebGLRenderTarget(1, 1, {
    samples: 4,
    colorSpace: T.SRGBColorSpace,
    depthTexture: zBuffer,
  });
  const mask = new T.WebGLRenderTarget(1, 1, { depthBuffer: false, format: T.RGFormat });
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new T.PlaneGeometry(2, 2);
  const pixel = new T.Vector2(),
    viewSlope = new T.Vector2();
  const options = {
    vertexShader: `varying vec2 uv0;void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    depthTest: false,
    depthWrite: false,
  };
  const shadows = new T.ShaderMaterial({
    ...options,
    fragmentShader: occlusion,
    uniforms: {
      zBuffer: { value: zBuffer },
      viewSlope: { value: viewSlope },
      pixel: { value: pixel },
      near: { value: camera.near },
      far: { value: camera.far },
    },
  });
  const elapsed = { value: 0 },
    light = { value: 0 };
  const grade = new T.ShaderMaterial({
    ...options,
    fragmentShader: finish,
    uniforms: {
      colorMap: { value: image.texture },
      shadows: { value: mask.texture },
      pixel: { value: pixel },
      depthMap: { value: zBuffer },
      viewSlope: { value: viewSlope },
      toWorld: { value: camera.matrixWorld },
      near: { value: camera.near },
      far: { value: camera.far },
      time: elapsed,
      light,
    },
  });
  const effect = new T.Mesh(quad, shadows);
  effect.frustumCulled = false;
  return {
    resize() {
      const { width, height } = renderer.domElement;
      image.setSize(width, height);
      mask.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
      pixel.set(1 / width, 1 / height);
    },
    draw(scene: T.Scene, t: number, intensity: number) {
      elapsed.value = t;
      light.value = intensity;
      viewSlope.set(2 / camera.projectionMatrix.elements[0], 2 / camera.projectionMatrix.elements[5]);
      renderer.setRenderTarget(image);
      renderer.render(scene, camera);
      effect.material = shadows;
      renderer.setRenderTarget(mask);
      renderer.render(effect, screen);
      effect.material = grade;
      renderer.setRenderTarget(null);
      renderer.render(effect, screen);
    },
    dispose() {
      quad.dispose();
      image.dispose();
      mask.dispose();
      zBuffer.dispose();
      shadows.dispose();
      grade.dispose();
    },
  };
}
