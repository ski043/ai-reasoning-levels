import * as T from "three";

// Depth-based contact shading. The room geometry is fixed, so a resting camera
// can reuse its occlusion texture while the water and lights keep animating.
export function shading(scene: T.Scene, camera: T.PerspectiveCamera, renderer: T.WebGLRenderer) {
  const depth = new T.WebGLRenderTarget(1, 1);
  depth.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
  const shade = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const depthMaterial = new T.MeshDepthMaterial({ side: T.DoubleSide });
  const quadCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const texel = { value: new T.Vector2() };
  const vertexShader = `varying vec2 st;
    void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`;
  const ao = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    vertexShader,
    uniforms: {
      texel,
      depthMap: { value: depth.depthTexture },
      frustum: { value: new T.Vector2() },
      near: { value: camera.near },
      far: { value: camera.far },
    },
    fragmentShader: `
      varying vec2 st; uniform sampler2D depthMap;
      uniform vec2 texel,frustum;uniform float near,far;
      vec3 positionAt(vec2 p){
        float d=texture2D(depthMap,p).r;
        float z=near*far/((far-near)*d-far);
        return vec3((.5-p)*frustum*z,z);
      }
      void main(){
        vec3 p=positionAt(st);
        if(p.z < -23.){gl_FragColor=vec4(0.);return;}
        vec2 x=vec2(texel.x,0.),y=vec2(0.,texel.y);
        vec3 a=positionAt(st+x)-p,b=p-positionAt(st-x);
        vec3 c=positionAt(st+y)-p,d=p-positionAt(st-y);
        vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
        float spin=6.283*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.005838))));
        vec2 arm=vec2(cos(spin),sin(spin))*(-.56/p.z)/frustum;
        float sum=0.;
        for(int i=0;i<20;i++){
          float radius=(float(i)+.8)/20.;
          vec3 v=positionAt(st+arm*(radius*radius+.024))-p;
          float len=length(v);
          sum+=max(0.,dot(n,v)/(len+.001)-.062)*(1.-smoothstep(.0,.62,len));
          arm=vec2(arm.x*-.7374-arm.y*.6755,arm.x*.6755-arm.y*.7374);
        }
        gl_FragColor=vec4(clamp(sum*.164,0.,.77),-p.z/15.,0.,1.);
      }`,
  });
  const blur = new T.ShaderMaterial({
    vertexShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { texel, stamp: { value: shade.texture } },
    fragmentShader: `
      varying vec2 st;uniform sampler2D stamp;uniform vec2 texel;
      void main(){
        vec2 here=texture2D(stamp,st).rg;
        float acc=here.x*3.,weight=3.;
        for(int i=0;i<8;i++){
          float a=float(i)*.785398;
          vec2 s=texture2D(stamp,st+vec2(cos(a),sin(a))*texel*1.46).rg;
          float w=1.-smoothstep(.004,.017,abs(s.y-here.y));
          acc+=s.x*w;weight+=w;
        }
        gl_FragColor=vec4(.005,.007,.018,acc/weight*.944);
      }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), ao);
  const previous = new T.Matrix4().makeScale(0, 0, 0);
  const size = new T.Vector2();
  const trans: T.Object3D[] = [];
  scene.traverse((o) => {
    if ((o instanceof T.Mesh || o instanceof T.Sprite) && o.material.transparent) trans.push(o);
  });
  return {
    render() {
      renderer.getDrawingBufferSize(size);
      const w = Math.ceil(size.x * 0.62),
        h = Math.ceil(size.y * 0.62);
      if (w !== depth.width || h !== depth.height || !previous.equals(camera.matrixWorld)) {
        previous.copy(camera.matrixWorld);
        depth.setSize(w, h);
        shade.setSize(w, h);
        texel.value.set(1 / w, 1 / h);
        ao.uniforms.frustum.value.set(
          2 / camera.projectionMatrix.elements[0],
          2 / camera.projectionMatrix.elements[5],
        );
        renderer.setRenderTarget(depth);
        renderer.clear();
        for (const o of trans) o.visible = false;
        scene.overrideMaterial = depthMaterial;
        renderer.render(scene, camera);
        scene.overrideMaterial = null;
        for (const o of trans) o.visible = true;
        renderer.setRenderTarget(shade);
        quad.material = ao;
        renderer.render(quad, quadCamera);
        renderer.setRenderTarget(null);
      }
      quad.material = blur;
      renderer.render(quad, quadCamera);
    },
    dispose() {
      quad.geometry.dispose();
      blur.dispose();
      ao.dispose();
      depthMaterial.dispose();
      depth.dispose();
      shade.dispose();
    },
  };
}
