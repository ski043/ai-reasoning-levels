import * as T from "three";
import type { RoomUniforms } from "./assets";

const screenVertex = /* glsl */ `
  varying vec2 st;
  void main(){st=uv;gl_Position=vec4(position,1.);}
`;

// Low-resolution planar reflections and a soft bloom from the actual scene lights.
// All meshes in the room use the same display-referred colour space.
export function film(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, u: RoomUniforms) {
  const plane = new T.Plane(new T.Vector3(0, 1, 0), -0.039);
  const mirror = new T.PerspectiveCamera();
  const clip = new T.Vector4(),
    q = new T.Vector4();
  const eyePlane = new T.Plane();
  const reflection = new T.WebGLRenderTarget(576, 324, {
    depthBuffer: true,
    generateMipmaps: true,
    minFilter: T.LinearMipMapLinearFilter,
  });
  const image = new T.WebGLRenderTarget(1, 1, { samples: 4, depthBuffer: true });
  const halo = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipMapLinearFilter,
  });
  const identity = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = new T.Scene();
  const extract = new T.ShaderMaterial({
    uniforms: { frame: { value: image.texture }, dimensions: u.dimensions },
    vertexShader: screenVertex,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D frame;
      uniform vec2 dimensions;
      vec3 bright(vec2 p){
        vec3 c=texture2D(frame,p).rgb;
        float l=dot(c,vec3(.32,.54,.14));
        float peak=max(c.r,max(c.g,c.b));
        float factor=smoothstep(.51,.949,.64*l+.36*peak);
        return c*c*factor;
      }
      void main(){
        vec2 d=vec2(.836)/dimensions;
        vec3 high=bright(st+d)+bright(st-d)+bright(st+vec2(d.x,-d.y))+bright(st+vec2(-d.x,d.y));
        gl_FragColor=vec4(high*.25,1.);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const grade = new T.ShaderMaterial({
    uniforms: {
      frame: { value: image.texture },
      halo: { value: halo.texture },
      dimensions: u.dimensions,
      festival: u.festival,
    },
    vertexShader: screenVertex,
    fragmentShader: `
      varying vec2 st;
      uniform vec2 dimensions;
      uniform float festival;
      uniform sampler2D frame,halo;
      vec3 glow(float level,float spread){
        vec2 o=spread/dimensions;
        return .25*(textureLod(halo,st+o,level).rgb+textureLod(halo,st-o,level).rgb+
          textureLod(halo,st+o*vec2(-1.,1.),level).rgb+textureLod(halo,st+o*vec2(1.,-1.),level).rgb);
      }
      void main(){
        vec3 c=texture2D(frame,st).rgb;
        vec3 bloom=.32*glow(1.25,2.27)+.47*glow(2.67,5.48)+.57*glow(4.14,13.67);
        float luma=dot(c,vec3(.255,.661,.084));
        c=mix(vec3(luma),c,1.019);
        // Gentle toe, separation between the warm practicals and cool mountain shadows.
        c=max(vec3(0.),(c-.37)*1.073+.352);
        c+=vec3(.022,.017,.043)*pow(1.-smoothstep(.0,.63,luma),1.7);
        c*=mix(vec3(.967,.997,1.071),vec3(1.014,.999,.969),smoothstep(.17,.83,luma));
        c+=bloom*(.415+.093*festival)*mix(vec3(1.,.779,.539),vec3(.64,.75,1.),smoothstep(-.1,.12,bloom.b-bloom.r))*(1.-c*.925);
        c-=max(c-.813,0.)*.182;
        // Fine screen-space dithering removes banding in the low-light gradients.
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
        c+=.009*grain;
        gl_FragColor=vec4(c,1.);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), extract);
  quad.frustumCulled = false;
  pass.add(quad);
  const resize = () => {
    const d = renderer.getDrawingBufferSize(u.dimensions.value);
    image.setSize(d.x, d.y);
    halo.setSize(Math.max(1, Math.ceil(d.x / 3)), Math.max(1, Math.ceil(d.y / 3)));
    reflection.setSize(Math.min(660, Math.ceil(d.x * 0.45)), Math.min(420, Math.ceil(d.y * 0.45)));
  };
  resize();
  let lastReflection = -1;
  const lastPosition = new T.Vector3();
  const lastOrientation = new T.Quaternion();
  function reflect() {
    // Reflect world Y and clip to the top face of the floor in camera space.
    mirror.layers.mask = camera.layers.mask;
    mirror.position.copy(camera.position);
    mirror.position.y *= -1;
    mirror.rotation.set(-camera.rotation.x, camera.rotation.y, -camera.rotation.z, "YXZ");
    mirror.updateMatrixWorld();
    eyePlane.copy(plane).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(...eyePlane.normal.toArray(), eyePlane.constant);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    const m = mirror.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + m[8]) / m[0], (Math.sign(clip.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
    const dot = clip.dot(q);
    if (dot <= 0.001) return;
    clip.multiplyScalar(2 / dot);
    m[2] = clip.x;
    m[6] = clip.y;
    m[10] = clip.z + 1;
    m[14] = clip.w;
    u.floorReflection.value = null;
    renderer.setRenderTarget(reflection);
    renderer.render(scene, mirror);
    u.floorReflection.value = reflection.texture;
    lastReflection = u.clock.value;
    lastPosition.copy(camera.position);
    lastOrientation.copy(camera.quaternion);
  }
  function render() {
    if (
      (camera.position.z > -2.6 || Math.cos(camera.rotation.y) < 0) &&
      camera.rotation.x < 0.74 &&
      (u.clock.value - lastReflection > 0.078 ||
        lastPosition.distanceToSquared(camera.position) > 0.0008 ||
        Math.abs(lastOrientation.dot(camera.quaternion)) < 0.99999)
    )
      reflect();
    renderer.setRenderTarget(image);
    renderer.render(scene, camera);
    quad.material = extract;
    renderer.setRenderTarget(halo);
    renderer.render(pass, identity);
    quad.material = grade;
    renderer.setRenderTarget(null);
    renderer.render(pass, identity);
  }
  return {
    render,
    resize,
    dispose() {
      image.dispose();
      reflection.dispose();
      halo.dispose();
      quad.geometry.dispose();
      extract.dispose();
      grade.dispose();
    },
  };
}

// Software WebGL can spend hundreds of milliseconds just processing the village
// geometry. Keep its colour and depth while the camera is still. Moving objects
// are depth-tested against that view, including the railings and every window.
export function cachedFilm(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  u: RoomUniforms
) {
  const target = () =>
    new T.WebGLRenderTarget(1, 1, {
      depthTexture: new T.DepthTexture(1, 1),
      depthBuffer: true,
      minFilter: T.LinearMipMapLinearFilter,
      generateMipmaps: true,
    });
  const still = target(),
    motion = target();
  const pass = new T.Scene();
  const identity = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = new T.ShaderMaterial({
    uniforms: {
      frame: { value: still.texture },
      depth: { value: still.depthTexture },
      flash: u.flash,
      festival: u.festival,
      tilt: { value: 0 },
    },
    depthTest: true,
    depthWrite: true,
    depthFunc: T.AlwaysDepth,
    vertexShader: screenVertex,
    fragmentShader: `
      uniform sampler2D frame,depth;
      uniform vec3 flash;
      uniform float festival,tilt;
      varying vec2 st;
      void main(){
        vec4 base=texture2D(frame,st);
        vec3 c=base.rgb;
        if(base.a<.45){
          vec2 uv=vec2(st.x,1.-st.y-tilt);
          vec3 lacquer=textureLod(frame,uv,3.4).rgb;
          c+=lacquer*lacquer*base.a*(1.-smoothstep(.84,.998,uv.y));
        }
        vec3 glow=textureLod(frame,st,3.5).rgb;
        c=max(vec3(0.),(c-.37)*1.065+.352);
        c+=vec3(.018,.012,.037)*(1.-smoothstep(.0,.56,c.g));
        c+=glow*glow*vec3(.463,.343,.25)*(1.-c);
        c+=flash*.13+festival*vec3(.065,.026,.006);
        gl_FragColor=vec4(c,1.);
        gl_FragDepth=texture2D(depth,st).x;
      }`,
  });
  const copy = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  copy.frustumCulled = false;
  pass.add(copy);
  const position = new T.Vector3(),
    orientation = new T.Quaternion(),
    flash = new T.Vector3();
  let lamps = -1,
    settled = true;
  function resize() {
    const d = renderer.getDrawingBufferSize(u.dimensions.value);
    still.setSize(d.x, d.y);
    motion.setSize(Math.ceil(d.x * 0.48), Math.ceil(d.y * 0.48));
    lamps = -1;
  }
  resize();
  function render() {
    const moving =
      lamps >= 0 &&
      (position.distanceToSquared(camera.position) > 1e-6 ||
        Math.abs(orientation.dot(camera.quaternion)) < 0.99999995 ||
        Math.abs(u.lamps.value - lamps) > 0.02);
    if (moving || !settled || lamps < 0) {
      settled = !moving;
      const background = moving ? motion : still;
      position.copy(camera.position);
      orientation.copy(camera.quaternion);
      lamps = u.lamps.value;
      // Never freeze a passing flash in the still scenery.
      flash.copy(u.flash.value);
      u.flash.value.set(0, 0, 0);
      const value = u.festival.value;
      u.festival.value = 0;
      const mask = camera.layers.mask;
      camera.layers.set(2);
      camera.layers.enable(3);
      renderer.setRenderTarget(background);
      renderer.render(scene, camera);
      material.uniforms.frame.value = background.texture;
      material.uniforms.depth.value = background.depthTexture;
      material.uniforms.tilt.value = Math.tan(camera.rotation.x) * camera.projectionMatrix.elements[5];
      camera.layers.mask = mask;
      u.flash.value.copy(flash);
      u.festival.value = value;
    }
    renderer.setRenderTarget(null);
    renderer.render(pass, identity);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
  }
  return {
    resize,
    render,
    dispose() {
      still.dispose();
      motion.dispose();
      copy.geometry.dispose();
      material.dispose();
    },
  };
}
