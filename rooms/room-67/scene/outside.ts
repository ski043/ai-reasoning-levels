import * as THREE from "three";
import { NOISE } from "./noise";

/** Everything beyond the glass: the living room, its clock, the fireworks in its window. Drawn before the globe's own scene. */
export class Outside {
  scene = new THREE.Scene();
  /** Turns view directions into living-room directions while the globe is tipped over. */
  tilt = new THREE.Matrix3();
  world = new THREE.Group();
  private sky: THREE.ShaderMaterial;
  private bursts: THREE.ShaderMaterial;
  private hour: THREE.Mesh;
  private minute: THREE.Mesh;
  skyMesh: THREE.Mesh;

  constructor(pano: { fire: THREE.Texture; rest: THREE.Texture; flash: THREE.Texture }, range: { fire: number; rest: number; flash: number }) {
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        fire: { value: pano.fire }, rest: { value: pano.rest }, flash: { value: pano.flash },
        range: { value: new THREE.Vector3(range.fire, range.rest, range.flash) },
        uFlash: { value: new THREE.Color() }, uFire: { value: 1 }, uTilt: { value: this.tilt },
      },
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p; }`,
      fragmentShader: `${NOISE}
        uniform sampler2D fire, rest, flash; uniform vec3 range, uFlash; uniform float uFire; uniform mat3 uTilt; varying vec3 vD;
        void main(){ vec3 d = normalize(uTilt * vD); vec2 uv = vec2(.5 + atan(d.x, -d.z) / 6.2831853, .5 - asin(clamp(d.y, -1., 1.)) / 3.14159265);
        vec3 a = texture2D(fire, uv).rgb, b = texture2D(rest, uv).rgb; float c = texture2D(flash, uv).r;
        gl_FragColor = vec4(1.55 * (a * a * range.x * uFire + b * b * range.y) + c * c * range.z * uFlash * 1.3, 1.);
        gl_FragColor.rgb *= 1. + (hash1(dot(floor(gl_FragCoord.xy), vec2(1., 57.13))) - .5) * .06; }` /* a little grain hides banding in the dark */,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 32), this.sky);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -10;
    this.scene.add(this.skyMesh, this.world);

    // Fireworks over the city, seen through the living-room window and out of focus like everything else out there.
    this.bursts = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uShow: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `${NOISE}
        uniform float uTime, uShow; varying vec2 vUv;
        void main(){ vec2 p = vUv * vec2(1.57, 1.93); vec3 col = vec3(0.);
          for (int i = 0; i < 7; i++) { float fi = float(i), rate = .42 + .1 * hash1(fi + 3.), cyc = floor(uTime * rate + hash1(fi)), t = fract(uTime * rate + hash1(fi)); float s = fi * 17. + cyc;
            vec2 c = vec2(.15 + 1.27 * hash1(s), .75 + 1.0 * hash1(s + 5.)); vec2 q = p - c; q.y += t * t * .16; float r = length(q), a = atan(q.y, q.x);
            float n = 14. + floor(hash1(s + 9.) * 10.), ray = abs(fract(a / 6.2832 * n + hash1(s)) - .5) * 2.; float R = (.16 + .2 * hash1(s + 2.)) * (1. - exp(-t * 6.));
            float ring = smoothstep(.075, .0, abs(r - R)) * smoothstep(.75, .0, ray) + smoothstep(.06, 0., abs(r - R * .62)) * smoothstep(.8, .1, ray) * .7; float tw = .7 + .3 * sin(uTime * 40. + a * 9.);
            vec3 hue = .5 + .5 * cos(6.2832 * (hash1(s + 7.) + vec3(0., .33, .67))); hue = mix(hue, vec3(1., .75, .35), step(.6, hash1(s + 4.)));
            col += hue * ring * pow(1. - t, 1.6) * tw * 3.2 + hue * exp(-r * 9.) * exp(-t * 14.) * 3.; }
          vec2 e = vec2(1.57, 1.93); float m = smoothstep(0., .05, p.x) * smoothstep(0., .05, e.x - p.x) * smoothstep(0., .05, p.y) * smoothstep(0., .05, e.y - p.y);
          m *= smoothstep(.0, .05, abs(p.x - .52)) * smoothstep(.0, .05, abs(p.x - 1.05)) * smoothstep(0., .05, abs(p.y - .68)) * smoothstep(0., .05, abs(p.y - 1.33));
          gl_FragColor = vec4(col * m * uShow, 1.); }`,
    });
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1570, 1930), this.bursts);
    pane.position.set(165, 809, -2290);
    this.world.add(pane);

    const soft = document.createElement("canvas");
    soft.width = 64; soft.height = 256;
    const g = soft.getContext("2d")!;
    g.filter = "blur(9px)";
    g.fillStyle = "#fff";
    g.fillRect(24, 20, 16, 216);
    const alpha = new THREE.CanvasTexture(soft);
    const hand = (length: number) => {
      const geometry = new THREE.PlaneGeometry(length * 0.42, length);
      geometry.translate(0, length * 0.42, 0);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x050403, alphaMap: alpha, transparent: true, depthWrite: false }));
      mesh.position.set(-1000, 1394, -1962);
      this.world.add(mesh);
      return mesh;
    };
    this.hour = hand(105);
    this.minute = hand(150);
  }

  update(time: number, flicker: number, flash: THREE.Color, show: number, clockMinutes: number) {
    this.sky.uniforms.uFire.value = 0.85 + 0.3 * flicker;
    (this.sky.uniforms.uFlash.value as THREE.Color).copy(flash);
    this.bursts.uniforms.uTime.value = time;
    this.bursts.uniforms.uShow.value = show;
    this.minute.rotation.z = (-clockMinutes / 60) * Math.PI * 2;
    this.hour.rotation.z = (-clockMinutes / 720) * Math.PI * 2;
  }
}

/** The dome itself. Mostly invisible, except where it mirrors the living room or someone very large breathes on it. */
export function makeDome(pano: THREE.Texture, tilt: THREE.Matrix3) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { pano: { value: pano }, uTilt: { value: tilt }, uFog: { value: 0 }, uFogAt: { value: new THREE.Vector3(0, 0, -1) }, uTap: { value: 0 }, uTapAt: { value: new THREE.Vector3(0, 0, -1) }, uFlash: { value: new THREE.Color() } },
    vertexShader: `varying vec3 vW, vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(position); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${NOISE}
      uniform sampler2D pano; uniform mat3 uTilt; uniform float uFog, uTap; uniform vec3 uFogAt, uTapAt, uFlash; varying vec3 vW, vN;
      void main(){ vec3 n = normalize(vN), v = normalize(vW - cameraPosition); float c = clamp(dot(v, n), 0., 1.); float fr = .025 + .75 * pow(1. - c, 3.5);
        vec3 r = uTilt * reflect(v, -n); vec2 uv = vec2(.5 + atan(r.x, -r.z) / 6.2831853, .5 - asin(clamp(r.y, -1., 1.)) / 3.14159265); vec3 m = texture2D(pano, uv).rgb; m *= m * 6. * 1.3;
        float d = distance(n, uFogAt), e = vnoise(n.xy * 26.) * .05 + vnoise(n.xy * 70.) * .02; float fog = smoothstep(.40, .06, d + e) * uFog;
        float drops = smoothstep(.62, .8, vnoise(n.xy * 150.)) * .25; fog *= .62 + drops;
        float td = distance(n, uTapAt), ring = smoothstep(.03, .0, abs(td - (1. - uTap) * .8)) * uTap;
        vec3 fc = vec3(.42, .40, .42) + uFlash * .4; float a = clamp(fr + fog + ring * .35, 0., 1.);
        gl_FragColor = vec4((m * fr + fc * fog + vec3(.7, .8, 1.) * ring * .35) / max(a, .001), a); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(54, 96, 64), material);
  dome.position.set(0, 10, -2);
  dome.renderOrder = 5;
  return { dome, material };
}
