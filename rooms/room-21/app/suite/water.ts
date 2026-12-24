import * as THREE from "three";
import { commonShader, type SuiteUniforms } from "./interior";

// The water is shaded in display space. This lets the distant cliffs, fish,
// and open water converge on the same hue at the optical horizon.
export const waterShader = /* glsl */ `
  ${commonShader}
  vec3 deepWater(vec3 d) {
    float y=d.y;
    float daylight=smoothstep(-.38,.34,y);
    float flank=1.-smoothstep(.04,.91,abs(d.x+.11));
    float sun=exp(-3.9*length((d.xy-vec2(-.215,.416))*vec2(.71,1.)));
    vec3 blue=mix(vec3(.003,.039,.131),vec3(.004,.485,.75),daylight);
    blue*=.77+.23*flank;
    blue+=vec3(.005,.159,.175)*flank*smoothstep(-.1,.34,y);
    blue+=sun*vec3(.43,.481,.344);
    return mix(blue,blue*vec3(.23,.19,.43)+vec3(.01,.008,.041),bloom);
  }
  float waterLength(vec3 p) {
    float l=length(p-cameraPosition);
    return l*saturate1((-3.3-p.z)/max(.01,cameraPosition.z-p.z));
  }
  vec3 mist(vec3 color,vec3 p){
    vec3 d=normalize(p-cameraPosition);
    float distance=waterLength(p);
    float haze=1.-exp(-.040*distance-.00091*distance*distance);
    vec3 fog=deepWater(d);
    vec3 attenuated=color*vec3(exp(-.061*distance),1.,1.);
    return mix(attenuated,fog,haze);
  }
`;

const oceanVertex = /* glsl */ `
  varying vec3 direction;
  void main(){
    direction=position;
    gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
  }
`;

const oceanFragment = /* glsl */ `
  varying vec3 direction;
  ${waterShader}
  // Refracted light arrives from a sheet of ripples above the observation
  // deck. Perspective foreshortening compresses it into streaks at the horizon.
  float shaft(vec3 dir,vec2 source,float k){
    vec2 q=dir.xy/max(.25,-dir.z)-source;
    float a=atan(q.x,-q.y);
    float fade=1.-smoothstep(.27,1.69,abs(a));
    float t=clock*.012;
    vec2 st=vec2(a*.315+k,t*.17+k);
    float fine=texture2D(grain,st*vec2(2.4,1.)+vec2(t*.073,0.)).g;
    float broad=texture2D(grain,st*.92-vec2(t*.05,0.)).g;
    float bands=texture2D(grain,st*vec2(.77,.5)+vec2(0.,.41)).r;
    float rays=max(0.,.74*fine+.48*broad+.114*bands-.448);
    return rays*rays*3.9*fade/(.87+2.9*dot(q,q));
  }
  void main(){
    vec3 d=normalize(direction);
    float t=clock;
    float y=max(.003,d.y);
    vec2 uv=(cameraPosition.xz+d.xz*((10.9-cameraPosition.y)/y))*.043;
    float sea=texture2D(grain,uv*.583+vec2(t*.009,t*.006)).g;
    vec2 warp=vec2(sea,texture2D(grain,uv*.93-vec2(t*.013,t*.014)).g);
    vec2 p=uv*1.2+.14*warp;
    vec3 w=texture2D(grain,p+vec2(t*.026,0.)).rgb;
    vec3 v=texture2D(grain,p.yx*1.13-vec2(0.,t*.018)).rgb;
    float sn=.28*w.b+.23*v.b+.78*(w.g+v.g-1.)+.16*sea;
    float spec=smoothstep(.175,.57,sn);
    float surface=smoothstep(.097,.448,d.y);
    float glint=smoothstep(.22,.71,d.y);
    vec3 lightDir=normalize(vec3(-.24,.346,-1.));
    float sun=pow(max(0.,dot(lightDir,d)),24.);
    float glow=pow(max(0.,dot(lightDir,d)),89.);
    vec3 color=deepWater(d);
    vec3 surfaceColor=vec3(.016,.353,.514)+vec3(.11,.43,.48)*sea+vec3(.61,.73,.61)*sn;
    surfaceColor+=vec3(.76,.62,.44)*spec*(.34+sun);
    color=mix(color,surfaceColor,(1.-.85*bloom)*surface*.81);
    float rays=shaft(d,vec2(-.252,.422),.274)+.55*shaft(d,vec2(-.382,.514),.581);
    float thin=shaft(d,vec2(-.301,.413),.902);
    float dust=texture2D(grain,d.xy*.77+vec2(.539,t*.003)).g-.5;
    float falloff=smoothstep(-.4,.13,d.y);
    vec3 columns=(vec3(.25,.54,.47)*rays+vec3(.36,.46,.38)*thin*.64)*(.76+.24*sea);
    color+=(1.-.91*bloom)*(
      columns*falloff*(1.-surface*.46)
      +vec3(.05,.087,.082)*dust
      +vec3(.189,.174,.15)*sun+vec3(.40,.313,.23)*glow
      +vec3(.41,.42,.36)*spec*surface*(1.+.38*glint));
    // Soft shoulder on the sunlit water preserves bright ripple highlights.
    vec3 extra=max(vec3(0.),color-.756);
    color=min(color,vec3(.756))+.244*(1.-exp(-extra*4.1));
    color+=.005*hash(gl_FragCoord.xy);
    gl_FragColor=vec4(color,1.);
  }
`;

export function createOcean(uniforms: SuiteUniforms) {
  const material = new THREE.ShaderMaterial({
    vertexShader: oceanVertex,
    fragmentShader: oceanFragment,
    uniforms: { ...uniforms },
    side: THREE.BackSide,
    depthWrite: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(80, 40, 30), material);
  dome.renderOrder = 4;
  return dome;
}

export function randomStream(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export function marineSnow(uniforms: SuiteUniforms) {
  const random = randomStream(2048);
  const points = new THREE.BufferGeometry();
  const p = [],
    attributes = [];
  for (let i = 0; i < 3100; i++) {
    const depth = 3.68 + random() ** 1.62 * 23;
    const width = 4.7 + depth * 0.73;
    p.push((random() * 2 - 1) * width, random() * 10, -depth);
    attributes.push(random(), random(), i < 105 ? 1 : 0);
  }
  points.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  points.setAttribute("kind", new THREE.Float32BufferAttribute(attributes, 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      uniform float clock;
      attribute vec3 kind;
      varying float alpha,bubble;
      void main() {
        vec3 p=position;
        bubble=kind.z;
        float t=clock*(.19+.26*kind.y);
        p.y=mod(p.y+t*(.13+.88*bubble),10.)-2.7;
        p.x+=.11*sin(t+p.z)+.23*sin(t*.56+p.y*1.13+kind.y*4.);
        p.z+=.097*sin(t*.77+kind.x*13.);
        vec4 q=viewMatrix*vec4(p,1.);
        float radius=(.009+.033*pow(kind.x,4.)+.028*bubble);
        gl_PointSize=clamp(radius*1170./max(.1,-q.z),1.2,26.);
        alpha=(.13+.41*kind.y)*(.74+.26*sin(t*2.6+kind.x*57.))*(1.-smoothstep(4.,30.,-q.z));
        gl_Position=projectionMatrix*q;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float alpha,bubble;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=length(p);
        float f=mix(exp(-r*r*14.)*(1.-smoothstep(.31,.5,r)),
          (1.-smoothstep(.02,.08,abs(r-.395)))*(.46-p.y)+1.-smoothstep(.02,.14,length(p+vec2(.13,.24))),bubble);
        gl_FragColor=vec4(.53,.94,1.,f*alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const particles = new THREE.Points(points, material);
  particles.renderOrder = 8;
  return particles;
}

export function createGarden(geometry: THREE.BufferGeometry, uniforms: SuiteUniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      attribute vec3 surface;
      attribute vec3 pigment;
      varying vec3 vWorld,vColor,vNormal;
      varying vec3 type;
      uniform float clock;
      void main() {
        vec3 p=position/480.;
        vNormal=normal;
        vColor=pigment;
        type=surface;
        if(surface.x>=2.) {
          float motion=surface.y/255.;
          float flow=clock*.79+p.z*.95-p.y*1.45;
          p.x+=motion*(.14*sin(flow)+.097*sin(.67*flow+p.x*1.32));
          p.z+=motion*.088*cos(clock*.51+p.x*1.65+p.y*.78);
          p.y+=motion*.036*sin(flow*1.33);
        }
        vWorld=p;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      ${waterShader}
      varying vec3 vWorld,vColor,vNormal;
      varying vec3 type;
      void main(){
        vec3 p=vWorld;
        vec3 n=normalize(vNormal);
        vec3 eye=normalize(cameraPosition-p);
        if(dot(eye,n)<0.)n=-n;
        vec3 sun=normalize(vec3(-.31,.79,-.36));
        float lambert=dot(n,sun);
        float edge=pow(1.-abs(dot(eye,n)),3.);
        vec2 q=vec2(p.x+p.y*.31,p.z-p.y*.53);
        float glow=ripple(q);
        vec3 color=vColor;
        int species=int(type.x+.5);
        vec2 uv=p.xz+p.y*vec2(.238,.862);
        vec3 noise=texture2D(grain,uv*.54).rgb;
        float speckle=texture2D(grain,uv*2.81).g;
        float light=max(0.,lambert*.76+.24);
        float top=.57+.47*n.y;
        float sunspot=(1.27*glow+.36)*light;
        if(species==0){
          float a=texture2D(grain,uv*1.77).g;
          float rough=clamp(.78*noise.g+.42*noise.r+.35*speckle-.27,0.,1.);
          color=mix(color,vec3(.276,.444,.214),smoothstep(.475,.66,rough)*.63*smoothstep(.1,.94,n.y));
          color*=.35+.76*rough+.66*(a-.36);
          color*=.21+.51*top+.62*light+.27*sunspot;
          color+=vec3(.011,.123,.161)*sunspot;
          color+=vec3(.002,.055,.079)*edge;
        }else if(species==1){
          color*=.57+.204*speckle+.248*noise.r;
          color+=vec3(.27,.47,.49)*sunspot*.79;
          color*=.65+.13*sin(p.z*.92+p.x*.45)+.17*cos(p.x*.79-p.z*.12);
        }else{
          color*=.73+.32*noise.g+.21*speckle;
          if(species==5){
            color*=.43+.37*top+.46*light;
            color+=vec3(.009,.049,.077)*abs(lambert);
          } else {
            color*=.632+.172*top+.34*light+.19*sunspot;
            color+=vec3(.064,.111,.123)*sunspot;
            color+=edge*vec3(.094,.154,.187);
          }
        }
        float ao=type.z/255.;
        float openness=smoothstep(.03,.913,ao);
        color*=.237+.926*openness;
        if(species>=2) color*=vec3(1.06,.864,.873);
        if(species==2) color*=vec3(1.34,.78,.79);
        if(species==0) color=mix(color,vec3(.004,.082,.162),.24);
        if(species==4 || species==6) {
          vec2 polyps=uv*(species==4?71.:34.);
          vec2 cell=fract(polyps)-.5;
          float r=length(cell);
          float antialias=clamp(fwidth(polyps.x)+fwidth(polyps.y),.02,.44);
          float dark=1.-smoothstep(.105-antialias,.11+antialias,r);
          float honey=1.-smoothstep(.021,.067+antialias,abs(r-.317));
          color*=.88+.32*honey-.55*dark+.23*speckle;
        }
        color+=vec3(.003,.036,.072)*(1.-openness);
        color=mix(color,color*vec3(.29,.23,.56)+vColor*vec3(.136,.037,.236),bloom);
        color=mist(color,p);
        float depth=waterLength(p);
        float dist=1.-exp(-.0058*depth*depth);
        vec3 horizon=deepWater(normalize(p-cameraPosition));
        color=mix(color,horizon,dist*.71);
        float rays=texture2D(grain,vec2(p.x*.089+p.y*.046+clock*.0017,p.z*.052)).g;
        color+=dist*(1.-bloom)*vec3(.008,.174,.244)*(.42+rays)*smoothstep(-1.,3.,p.y);
        gl_FragColor=vec4(color+hash(gl_FragCoord.xy)*.009,1.);
      }
    `,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  return mesh;
}
