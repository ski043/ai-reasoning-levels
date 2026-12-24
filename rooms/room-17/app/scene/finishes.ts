import * as T from "three";
import { paint, random } from "./kit";

// An irregular, tileable network of refracted light.
function ripples() {
  const r = random(531);
  const sites = Array.from({ length: 36 }, () => [r(), r()]);
  const map = paint(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let i = 0; i < s * s; i++) {
      const u = (i % s) / s,
        v = Math.floor(i / s) / s;
      const x = 6 * u + 0.31 * Math.sin(v * 12.566 + 2 * Math.cos(u * 6.283)),
        y = 6 * v + 0.39 * Math.cos(u * 12.566 + Math.sin(12.566 * v));
      let a = 10,
        b = 10;
      for (let p = Math.floor(x) - 1; p <= Math.floor(x) + 1; p++)
        for (let q = Math.floor(y) - 1; q <= Math.floor(y) + 1; q++) {
          const [j, k] = sites[((p + 6) % 6) + 6 * ((q + 6) % 6)];
          const d = (p + j - x) ** 2 + (q + k - y) ** 2;
          if (d < a) {
            b = a;
            a = d;
          } else if (d < b) b = d;
        }
      const d = Math.sqrt(b) - Math.sqrt(a);
      img.data[i * 4] = 255 * (0.4 * Math.exp(-7 * d) + 0.6 * Math.exp(-25 * d));
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  map.colorSpace = T.NoColorSpace;
  return map;
}

// A shared projection keeps the caustics continuous over adjacent surfaces.
export function finishes() {
  const phase = { value: 0 },
    map = ripples();
  function surface(color: string, texture: T.Texture | null = null, specular = "#171515", shininess = 21) {
    const mat = new T.MeshPhongMaterial({ color, map: texture, specular, shininess });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.phase = phase;
      shader.uniforms.ripple = { value: map };
      shader.vertexShader =
        "varying vec3 roomPos;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nroomPos=(modelMatrix*vec4(transformed,1.)).xyz;",
        );
      shader.fragmentShader =
        "varying vec3 roomPos; uniform float phase;uniform sampler2D ripple;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        vec3 p=roomPos;
        vec2 projection=vec2(p.x+.26*p.y,p.z*.76+p.y)*.29;
        float t=phase*.026;
        vec2 wobble=sin(projection.yx*11.+t*6.)*.038;
        float r=texture2D(ripple,projection+vec2(t,t*.4)+wobble).r;
        r*=.4+texture2D(ripple,projection.yx*.77+vec2(-t,t*.58)+wobble.yx).r;
        float pool=(1.-smoothstep(-3.7,2.2,p.z))*(1.-smoothstep(3.6,5.6,abs(p.x)));
        outgoingLight+=pool*r*vec3(.22,.85,1.0)*(.033+diffuseColor.rgb*.38);
        float ambient=.53+.47*smoothstep(.0,1.15,p.y);
        ambient*=1.-.31*smoothstep(4.05,4.62,p.y);
        ambient*=1.-.32*smoothstep(4.96,5.68,abs(p.x));
        if(p.y<.05){
          vec2 bed=max(abs(p.xz-vec2(-3.39,.08))-vec2(1.9,1.55),vec2(0.));
          float seat=length(p.xz-vec2(3.26,-1.9))-.57;
          float table=length(p.xz-vec2(2.01,-.38))-.42;
          float fall=min(min(length(bed),seat),table);
          ambient*=.24+.76*smoothstep(-.03,.68,fall);
          ambient*=1.-.55*smoothstep(3.43,4.26,-p.z);
        }
        outgoingLight*=ambient;
        #include <opaque_fragment>`,
        );
    };
    return mat;
  }
  return { surface, phase, map };
}

// Three original relief prints depicting a sunken sun.
export function print(index: number) {
  return paint(512, (c, s) => {
    c.fillStyle = "#e4c691";
    c.fillRect(0, 0, s, s);
    c.translate(-index * 535, 0);
    c.fillStyle = "#bd512a";
    c.beginPath();
    c.ellipse(790, 182, 226, 137, 0, 0, Math.PI * 2);
    c.fill();
    for (let k = 0; k < 8; k++) {
      c.beginPath();
      c.moveTo(0, 530);
      for (let x = 0; x < 1600; x += 4)
        c.lineTo(x, 206 + k * 40 + 50 * Math.sin(x * 0.005 + k * 0.33) + 20 * Math.cos(x * 0.011 - k * 0.2));
      c.lineTo(1600, 530);
      c.closePath();
      c.fillStyle = ["#5c9080", "#47817a", "#216769", "#125354", "#154648", "#0c383e", "#0d2d30", "#061f25"][
        k
      ];
      c.fill();
      c.strokeStyle = "#eeca77";
      c.lineWidth = 2;
      c.stroke();
    }
    c.translate(index * 535, 0);
    const r = random(17);
    for (let i = 0; i < 30000; i++) {
      c.fillStyle = i % 2 ? "#fffeed20" : "#11151322";
      c.fillRect(r() * 512, r() * 512, 2, 1);
    }
  });
}
