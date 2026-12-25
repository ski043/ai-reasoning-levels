import * as T from "three";

// Depth-aware contact shading brings out the joins in the woodwork, soft
// fabric and small objects. One full-screen pass, with the original MSAA color.
export function lens(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
  const target = new T.WebGLRenderTarget(2, 2, {
    depthTexture: new T.DepthTexture(2, 2, T.UnsignedIntType),
    samples: 4,
  });
  const plane = new T.PlaneGeometry(2, 2);
  const material = new T.ShaderMaterial({
    uniforms: {
      colorImage: { value: target.texture },
      distances: { value: target.depthTexture },
      projectionScale: { value: new T.Vector2() },
      nearFar: { value: new T.Vector2(camera.near, camera.far) },
    },
    vertexShader: `
      varying vec2 coord;
      void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader: `
      varying vec2 coord;
      uniform vec2 nearFar, projectionScale;
      uniform sampler2D distances, colorImage;
      float depth(vec2 p) {
        float z=texture2D(distances, p).r;
        return nearFar.x*nearFar.y/(nearFar.y*(1.-z)+nearFar.x*z);
      }
      vec3 point(vec2 p) {
        return vec3((p-.5)/projectionScale,-1.)*depth(p);
      }
      void main() {
        vec3 p=point(coord);
        vec3 norm=normalize(cross(dFdx(p),dFdy(p)));
        vec3 rgb=texture2D(colorImage,coord).rgb;
        float occlusion=0.;
        if(-p.z<14.) {
          float radius=clamp(-p.z*.071,.125,.39);
          float angle=6.283*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
          vec2 dir=vec2(cos(angle),sin(angle));
          mat2 rotate=mat2(-.73737,.67549,-.67549,-.73737);
          for(int i=0;i<16;i++) {
            float stepSize=(float(i)+.5)/16.;
            vec2 sampleAt=coord + dir * (projectionScale/-p.z) * (radius*stepSize*stepSize+.002);
            vec3 delta=point(sampleAt)-p;
            float amount=max(0., dot(norm,delta)-.002);
            float dist=length(delta);
            occlusion+=max(0.,amount/(dist+.001)-.063)*(1.-smoothstep(.0,radius,dist));
            dir=rotate*dir;
          }
        }
        rgb *= max(.32,1.-occlusion*.115);
        vec2 edge=coord*2.-1.;
        float vignette=1.-.158*dot(edge,edge);
        rgb *= vignette;
        rgb = rgb*(.876+.124*rgb);
        rgb += vec3(.009,.011,.021);
        gl_FragColor=vec4(rgb,1.);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const screen = new T.Mesh(plane, material);
  screen.frustumCulled = false;
  const size = new T.Vector2();
  return {
    resize() {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
      const scale = 0.5 / Math.tan(T.MathUtils.degToRad(camera.fov / 2));
      material.uniforms.projectionScale.value.set(scale / camera.aspect, scale);
    },
    draw(scene: T.Scene) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(screen, camera);
    },
    dispose() {
      target.dispose();
      plane.dispose();
      material.dispose();
    },
  };
}
