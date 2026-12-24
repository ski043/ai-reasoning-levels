import * as THREE from "three";
import { oceanMat } from "./ocean";

const LEN = 78, R0 = 12.4, EYE_S = 6.2;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Path parameter p is the angle travelled; p = 0 brings the eye to the front window.
const pathR = (p: number) => 12.4 + 30 * (1 - ss(-4.9, -3.2, p)) + 1.6 * ss(0.35, 1.2, p) + 1.6 * ss(-0.35, -1.2, p) + 34 * ss(3.6, 7.2, p);
const pathY = (p: number) => 1.75 - 11 * (1 - ss(-4.9, -2.2, p)) - 0.9 * ss(-0.4, -1.6, p) + 13 * ss(0.7, 6.5, p);
const GL = `float ss(float a,float b,float x){return smoothstep(a,b,x);}
float pR(float p){return 12.4+30.*(1.-ss(-4.9,-3.2,p))+1.6*ss(.35,1.2,p)+1.6*(1.-ss(-1.2,-.35,p))+34.*ss(3.6,7.2,p);}
float pY(float p){return 1.75-11.*(1.-ss(-4.9,-2.2,p))-.9*(1.-ss(-1.6,-.4,p))+13.*ss(.7,6.5,p);}
vec3 path(float s){float p=uHead-(s-${EYE_S})/${R0};float a=-1.5708+p;float r=pR(p);return vec3(cos(a)*r,pY(p)+sin(s*.17-uTime*.8)*smoothstep(8.,30.,s)*1.3,sin(a)*r);}
float girth(float s){float t=s/${LEN}.;return 4.15*(pow(clamp(s/5.5,0.,1.),.42)*.94+.06)*mix(1.,.74,smoothstep(8.,17.,s))*pow(1.-t*t*.97,1.1);}`;
export function buildLeviathan() {
  const uniforms = { uHead: { value: -6 }, uPhos: { value: 0 }, uLit: { value: 0 } };
  const ns = 340, na = 44, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= ns; i++) for (let j = 0; j <= na; j++) pos.push(LEN * (i / ns) ** 1.25, (j / na) * Math.PI * 2, 0);
  for (let i = 0; i < ns; i++) for (let j = 0; j < na; j++) { const a = i * (na + 1) + j; idx.push(a, a + na + 1, a + 1, a + 1, a + na + 1, a + na + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const root = new THREE.Group(); root.visible = false;
  const body = new THREE.Mesh(g, oceanMat({
    uniforms, side: THREE.DoubleSide,
    // φ = 0 faces the tower
    vert: `uniform float uHead;${GL}varying vec3 vP,vN;varying vec2 vS;void main(){float s=position.x,f=position.y;vec3 c=path(s),d=normalize(path(s-.3)-path(s+.3));vec3 U=normalize(vec3(0,1,0)-d*d.y);vec3 I=normalize(cross(d,U));if(dot(I,vec3(c.x,0.,c.z))>0.)I=-I;
      float b=girth(s);float ridge=pow(max(sin(f),0.),30.)*(.10+.42*pow(abs(sin(s*.62)),.6))*smoothstep(7.,14.,s)*b;float ff=f>3.14159?f-6.28318:f;float ed=length(vec2(s-${EYE_S},(ff-.07)*4.0));float brow=.62*exp(-pow((ed-2.75)/.7,2.))*(1.+.5*sin(ff))+.35*smoothstep(3.,1.,ed);
      vec3 n=I*cos(f)+U*sin(f);vS=vec2(s,f);vN=n;vP=c+n*(b*vec3(1.).x*(1.-.10*abs(sin(f)))+ridge+brow);gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`,
    frag: `uniform float uPhos,uLit;varying vec3 vP,vN;varying vec2 vS;
      float cell(vec2 p){vec2 i=floor(p),f=fract(p);float d=9.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 q=vec2(x,y);vec2 o=vec2(h21(i+q),h21(i+q+7.3));d=min(d,length(q+o*.8-f));}return d;}
      float H(vec2 q){return cell(q*vec2(1.5,3.4))*.5+vn(q*vec2(5.,14.))*.22+vn(q*vec2(.7,2.))*.5;}
      void main(){float f=vS.y>3.14159?vS.y-6.28318:vS.y;vec2 q=vec2(vS.x,f*1.15);float e=.03,h=H(q);vec3 N=normalize(vN);vec3 T=normalize(dFdx(vP)*dFdy(vS.x)-dFdy(vP)*dFdx(vS.x)+1e-6);vec3 B=normalize(cross(N,vec3(0,1,0))+1e-5);
      N=normalize(N+B*(H(q+vec2(e,0.))-h)*3.2+vec3(0,1,0)*(H(q+vec2(0.,e))-h)*2.6);vec3 V=normalize(cameraPosition-vP);
      vec3 a=mix(vec3(.030,.055,.075),vec3(.10,.15,.16),h);a*=.7;a=mix(a,vec3(.20,.21,.18),smoothstep(-.7,-1.5,f)*.7);a*=1.-.65*exp(-pow((length(vec2(vS.x-6.2,(f-.07)*4.))-2.2)/.5,2.));
      vec3 c=lit(a,N,vP)*1.5;float rim=pow(1.-max(dot(N,V),0.),3.);c+=vec3(.025,.15,.19)*rim*(.35+uPhos);vec3 L=normalize(vec3(0.,2.,0.)-vP);c+=vec3(.10,.42,.5)*pow(max(dot(reflect(-L,N),V),0.),40.)*(.05+.09*uLit);
      c+=a*vec3(1.,.55,.16)*uLit*1.5*exp(-pow(vS.x-${EYE_S},2.)*.035)*(.35+.65*h);
      float mem=smoothstep(.955,.99,sin(vS.y));c=mix(c,vec3(.006,.03,.04)+vec3(.02,.10,.13)*pow(abs(sin(vS.x*7.)),12.),mem);float ph=0.;for(int k=0;k<3;k++){float row=k==0?-.42:k==1?-.62:.72;float sp=k==1?.8:1.3;float x=vS.x/sp;vec2 d=vec2((fract(x)-.5)*sp,(f-row)*3.2);float r=k==1?.09:.17;ph+=smoothstep(r,r*.35,length(d))*(.4+.6*pow(.5+.5*sin(uTime*2.6-floor(x)*sp*.32+float(k)),3.))+exp(-dot(d,d)*7.)*.12;}
      ph*=smoothstep(9.5,13.,vS.x);vec3 g=mix(vec3(.1,.9,1.),vec3(.45,.35,1.),smoothstep(20.,65.,vS.x));c+=g*ph*uPhos*2.6;gl_FragColor=vec4(veil(c,vP),1.);}`,
  }));
  body.frustumCulled = false; root.add(body);

  const eu = { uOpen: { value: 0 }, uPupil: { value: 0.5 }, uGaze: { value: new THREE.Vector3(0, 0, 1) }, uPower: { value: 1 } };
  const eye = new THREE.Mesh(new THREE.SphereGeometry(2.3, 72, 48), oceanMat({
    uniforms: eu,
    vert: `varying vec3 vP,vL;void main(){vL=normalize(position);vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    frag: `uniform float uOpen,uPupil,uPower;uniform vec3 uGaze;varying vec3 vP,vL;void main(){vec3 N=normalize(vL),V=normalize(cameraPosition-vP);vec3 G=normalize(uGaze);
      vec3 r=refract(-V,N,.82);vec3 X=normalize(cross(vec3(0,1,0),G)),Y=cross(G,X);vec3 K=normalize(N+r*.16);float cx=dot(K,X),cy=dot(K,Y),cz=dot(K,G);float d=acos(clamp(cz,-1.,1.));float a=atan(cy,cx);
      float R=.92;float t=d/R;float fib=vn(vec2(a*16.,t*2.2))*.5+vn(vec2(a*47.,t*4.+uTime*.06))*.35+vn(vec2(a*110.,t*3.))*.25;
      vec3 iris=mix(vec3(.95,.58,.09),vec3(.80,.14,.012),smoothstep(.25,.95,t+fib*.25-.1));iris=mix(iris,vec3(.12,.75,.5),smoothstep(.55,.3,t)*.55*fib*1.6);iris*=.10+1.35*fib*fib+.35*smoothstep(.06,.0,abs(t-.52-.05*fib));iris*=smoothstep(1.02,.86,t)*.93+.07;
      float px=cx/(.055+.30*uPupil),py=cy/(.50+.08*uPupil);float pd=pow(abs(px),1.55)+pow(abs(py),1.9);float pup=smoothstep(.9,1.08,pd+fib*.10);iris*=mix(.55,1.,smoothstep(1.,2.6,pd));
      vec3 deep=vec3(.004,.012,.014)+vec3(.004,.035,.030)*exp(-dot(vec2(px,py)-vec2(.15,.2),vec2(px,py)-vec2(.15,.2))*1.4)*.5;
      vec3 scl=vec3(.020,.022,.020)*(.5+.6*vn(N.xy*9.))+vec3(.09,.012,.004)*pow(vn(vec2(a*20.,d*6.)),3.);vec3 c=mix(mix(deep,iris*.95,pup),scl,smoothstep(.96,1.08,t));
      vec3 rf=reflect(-V,N);float fr=.03+.5*pow(1.-max(dot(N,V),0.),4.);c+=water(rf)*fr*3.;
      vec3 toRoom=normalize(vec3(0.,2.6,0.)-vP);vec3 lr=rf-toRoom;float wa=atan(rf.x,-rf.z*-1.);float win=smoothstep(.42,.36,abs(rf.y-toRoom.y+.02))*smoothstep(.52,.44,abs(rf.x-toRoom.x))*step(.12,fract((rf.x-toRoom.x)*5.));c+=vec3(.16,.42,.5)*win*.05;
      c*=uPower*(.15+.85*uOpen);gl_FragColor=vec4(veil(c,vP),1.);}`,
  }));
  const lidMat = oceanMat({
    uniforms, side: THREE.DoubleSide,
    vert: `varying vec3 vP,vN,vL;void main(){vL=position;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}`,
    frag: `uniform float uLit;varying vec3 vP,vN,vL;void main(){float a=atan(vL.y,vL.z);float h=vn(vec2(a*13.+vn(vL.xy*2.)*2.,vL.x*1.1))*.55+vn(vL.xy*5.)*.3+vn(vL.xy*14.)*.15;vec3 N=normalize(vN);vec3 V=normalize(cameraPosition-vP);N=normalize(N+vec3(0.,(h-.5)*1.5,0.));vec3 al=mix(vec3(.018,.034,.046),vec3(.085,.12,.12),h*h*1.3);
      vec3 c=lit(al,N,vP)*1.5+vec3(.02,.10,.13)*pow(1.-abs(dot(normalize(vN),V)),3.)*.35+al*vec3(1.,.55,.16)*uLit*1.1;gl_FragColor=vec4(veil(c,vP),1.);}`,
  });
  // upper and lower lids: quarter shells that swing about the eye's horizontal axis
  const lid = (s: number) => { const q = new THREE.SphereGeometry(2.43, 64, 32, 0, Math.PI, 0, Math.PI / 2 + 0.03); if (s < 0) q.scale(1, -1, 1); return new THREE.Mesh(q, lidMat); };
  const up = lid(1), low = lid(-1), head = new THREE.Group(); head.add(eye, up, low); root.add(head);
  const v = new THREE.Vector3(), q = new THREE.Quaternion();
  return {
    root,
    set(p: number, open: number, pupil: number, phos: number, cam: THREE.Vector3, t: number) {
      uniforms.uHead.value = p; uniforms.uPhos.value = phos; uniforms.uLit.value = open; eu.uOpen.value = open; eu.uPupil.value = pupil;
      const a = -Math.PI / 2 + p, r = pathR(p) - 2.85, y = pathY(p) + 0.3 + Math.sin(t * 0.7) * 0.06;
      head.position.set(Math.cos(a) * r, y, Math.sin(a) * r); head.rotation.y = -a - Math.PI / 2; // local +z looks at the tower
      const swing = 0.12 + open * 0.80; up.rotation.x = -swing + 0.1; low.rotation.x = swing * 0.8 - 0.08;
      v.copy(cam).sub(head.position).normalize().applyQuaternion(q.copy(head.quaternion).invert());
      v.x += Math.sin(t * 7.3) * 0.004 + Math.sin(t * 1.7) * 0.012; eu.uGaze.value.lerp(v, 0.09).normalize();
    },
  };
}
