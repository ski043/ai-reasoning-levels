import * as T from "three";
import { random } from "./art";
import { type Lights, tau, cos, sin } from "./studio";

// The countdown and lettering are schools of luminous plankton behind the rail.
export function midnight(scene: T.Scene, lights: Lights) {
  const r = random(9165);
  const glyphs = ["3", "2", "1", "Happy New Year"].map((text, i) => {
    const board = document.createElement("canvas");
    board.width = 900;
    board.height = 230;
    const c = board.getContext("2d")!;
    c.fillStyle = "white";
    c.font = i === 3 ? "italic 110px Georgia, serif" : "bold 199px Georgia, serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 450, 112);
    const pixels = c.getImageData(0, 0, 900, 230).data;
    const points = [];
    for (let j = 0; j < 230; j += 3)
      for (let k = 0; k < 900; k += 3) {
        if (pixels[(j * 900 + k) * 4 + 3] > 100)
          points.push((k + r() - 450) * 0.013, (115 - j - r()) * 0.013, (r() - 0.5) * 0.087);
      }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    const body = new T.Points(
      geo,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...lights, spread: { value: 0 } },
        vertexShader: `
        uniform float time,spread;
        varying float a;
        void main(){
          vec3 p=position;
          float k=fract(sin(position.z*935.)*513.2);
          p.y+=.022*sin(2.8*p.x+time*3.)+spread*sin(k*52.)*6.;
          p.x+=spread*cos(k*108.)*6.;
          a=.84+.16*cos(k*89.+time*6.);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
          gl_PointSize=clamp(79./gl_Position.w,2.,11.);
        }`,
        fragmentShader: `
        varying float a;
        void main(){gl_FragColor=vec4(1.,.85+.15*a,.26+.48*a, a*(1.-smoothstep(.19,.5,length(gl_PointCoord-.5))));}`,
      }),
    );
    body.position.set(0, 2.54, -10.72);
    body.visible = false;
    body.renderOrder = 6;
    scene.add(body);
    return body;
  });
  // A luminous haze gives the lettering contrast even when a whale swims behind it.
  const haze = new T.Mesh(
    new T.PlaneGeometry(17, 5.6),
    new T.MeshBasicMaterial({
      map: lights.shadow.value,
      transparent: true,
      color: 0x150937,
      depthWrite: false,
      opacity: 0.61,
    }),
  );
  haze.position.set(0, 2.54, -10.91);
  haze.renderOrder = 4;
  scene.add(haze);
  const geo = new T.BufferGeometry(),
    p = [],
    v = [],
    color = [],
    offset = [];
  const palette = [
    [1, 0.55, 0.2],
    [0.42, 1, 0.96],
    [1, 0.1, 0.46],
    [0.76, 0.44, 1],
    [1, 0.87, 0.46],
  ];
  for (let j = 0; j < 17; j++) {
    const hue = palette[j % palette.length],
      x = (j % 2 ? 1 : -1) * (1.14 + r() * 4.42),
      y = 1.24 + r() * 3.63,
      z = -9.55 - r() * 3.4;
    for (let i = 0; i < 230; i++) {
      const a = (i * tau) / 230,
        b = Math.acos(2 * r() - 1),
        speed = 1.9 + r() * 3;
      for (let trail = 0; trail < 4; trail++) {
        p.push(x, y, z);
        v.push(cos(a) * sin(b) * speed, cos(b) * speed, sin(a) * sin(b) * speed);
        color.push(...hue.map((c) => c * (1 - 0.165 * trail)));
        offset.push(j * 0.443 + trail * 0.041 + r() * 0.083);
      }
    }
  }
  geo.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  geo.setAttribute("velocity", new T.Float32BufferAttribute(v, 3));
  geo.setAttribute("hue", new T.Float32BufferAttribute(color, 3));
  geo.setAttribute("start", new T.Float32BufferAttribute(offset, 1));
  const sparks = new T.Points(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { elapsed: { value: -1 } },
      vertexShader: `
      attribute vec3 hue,velocity;
      attribute float start;
      uniform float elapsed;
      varying vec3 c;
      void main(){
        float t=elapsed-start;
        float life=step(0.,t)*(1.-smoothstep(.29,2.3,t));
        vec3 p=position+velocity*(1.-exp(-1.59*max(t,0.)))*.73;
        p.y-=.52*t*t;
        c=hue*life*(1.+.36*cos(t*28.));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=1.7+life*5.5;
      }`,
      fragmentShader: `varying vec3 c;void main(){gl_FragColor=vec4(c,1.-smoothstep(.02,.5,length(gl_PointCoord-.5)));}`,
    }),
  );
  scene.add(sparks);
  sparks.visible = false;
  // Thin foil tumbles under gravity with a different drift for every piece.
  const flight = new T.ShaderMaterial({
    uniforms: { elapsed: { value: 0 } },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec4 foil;
      uniform float elapsed;
      void main() {
        float j=float(gl_InstanceID);
        float a=fract(j*.61803399);
        float b=fract(j*.73623);
        float t=elapsed-2.2*b;
        vec3 p=position;
        float angle=j*17.+t*(3.+a*6.);
        p.xy=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xy;
        p.x*=cos(angle*.61);
        p+=vec3((a-.5)*8.3+.37*sin(3.*t+j),3.89-t*(.71+.45*a)+.126*sin(t*4.+a*6.),-3.23+fract(j*.849)*4.38);
        vec3 base=mod(j,5.)<3.?vec3(1.,.68,.24):(mod(j,3.)<1.?vec3(.27,.93,.89):vec3(1.,.43,.34));
        foil=vec4(mix(base,vec3(1.,.98,.83),pow(abs(sin(angle)),7.)),smoothstep(.0,.21,p.y)*step(.0,t));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying vec4 foil;void main(){gl_FragColor=foil;}`,
  });
  const confetti = new T.InstancedMesh(new T.PlaneGeometry(0.028, 0.061), flight, 320);
  confetti.frustumCulled = false;
  scene.add(confetti);
  return (age: number) => {
    const active = age >= 0 && age < 13;
    lights.show.value = active
      ? T.MathUtils.smoothstep(age, 2.56, 3.31) * (1 - T.MathUtils.smoothstep(age, 10, 13))
      : 0;
    glyphs.forEach((g, i) => {
      g.visible = active && age >= i && age < (i === 3 ? 10 : i + 1);
      if (g.visible)
        g.material.uniforms.spread.value =
          i === 3 ? Math.max(0, 0.24 - (age - i), age - 9) : Math.max(0, 0.1 - (age - i), age - i - 0.83);
    });
    haze.visible = active && age >= 0 && age < 10;
    haze.material.opacity = age > 9 ? Math.max(0, (10 - age) * 0.55) : age >= 3 ? 0.55 : 0.29;
    confetti.visible = active && age >= 3 && age < 11.4;
    flight.uniforms.elapsed.value = age - 3;
    sparks.visible = active && age > 3;
    sparks.material.uniforms.elapsed.value = age - 3;
  };
}
