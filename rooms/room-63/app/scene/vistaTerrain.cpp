// Original procedural mountain painting for the distant cylindrical backdrop.
// Build with c++ -O3 -std=c++17 app/scene/vistaTerrain.cpp -o terrain
// ./terrain | python3 -c "import sys; from PIL import Image; Image.frombytes('RGBA',(12288,864),sys.stdin.buffer.read()).save('public/vista.webp',quality=95)"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>
#include <vector>
using namespace std;

constexpr int W=12288, H=864, S=2;
constexpr double scale=W/(M_PI*2), bottom=-.126;
struct C {
  float r,g,b;
  C operator+(C o) const {return {r+o.r,g+o.g,b+o.b};}
  C operator-(C o) const {return {r-o.r,g-o.g,b-o.b};}
  C operator*(float n) const {return {r*n,g*n,b*n};}
};
struct Pixel {unsigned char r,g,b,a;};
float clamp01(float x){return min(1.f,max(x,0.f));}
float smooth(float a,float b,float t){
  t=clamp01((t-a)/(b-a)); return t*t*(3-2*t);
}
template<class T> T mix(T a,T b,float t) { return a + (b-a)*t; }
unsigned char channel(float c){return roundf(clamp01(c/255)*255);}
vector<Pixel> image(W*H*S*S);
static float v[512][512];
float noise(float x,float y) {
  int i=floorf(x), j=floorf(y); x-=i; y-=j;
  x=x*x*(3-2*x); y=y*y*(3-2*y);
  int l=i&511,r=(i+1)&511,d=j&511,u=(j+1)&511;
  return mix(mix(v[l][d],v[r][d],x),mix(v[l][u],v[r][u],x),y);
}
float crag(float n){return .5f-fabs(n);}
struct Peak {float x,h,z,w;};
vector<Peak> peaks[3] = {
  { {-.57,.13,.06,1},{-.47,.165,.07,.93},{-.38,.125,.06,1.25},{-.19,.09,.04,.87},
    {-.11,.126,.08,.7},{-.04,.108,.07,.8},{.025,.095,.09,.6},{.095,.116,.09,1.24},
    {.158,.15,.05,.85},{.205,.131,.06,.76},{.283,.108,.05,1},{.35,.099,.06,1.37},{.47,.14,.07,.75} },
  { {-.64,.174,.08,.94},{-.48,.083,.13,.68},{-.409,.104,.1,.69},{-.375,.13,.06,1.14},
    {-.317,.168,.15,.78},{-.265,.19,.13,1.35},{-.22,.147,.14,1.21},{-.165,.093,.045,.69},
    {-.073,.043,.09,.53},{.08,.023,.07,.34},{.15,.044,.08,.57},{.235,.08,.06,.93},
    {.295,.064,.1,.8},{.369,.106,.08,.73},{.441,.135,.07,1.4},{.484,.168,.1,1.13},{.55,.11,.145,.69} },
  { {-.61,.112,.06,.34},{-.27,.016,.045,.32},{-.182,.004,.07,.19},{-.093,-.02,.07,.27},
    {.04,-.029,.06,.27},{.18,-.003,.07,.21},{.334,.032,.05,.42},{.58,.094,.08,.4} }
};
float terrain(float x,float z,int layer) {
  float t=layer*14;
  float u=x+.022f*noise(x*11,z*9+t)+.008f*noise(x*27,z*19+t)+.0021f*noise(x*88,z*65+t);
  float w=z+.025f*noise(x*16,z*12-t)+.009f*noise(x*36,z*12+t);
  float h=-1;
  for(auto p:peaks[layer]){
    float dx=fabs(u-p.x), dz=fabs(w-p.z);
    if(dx>.49f) continue;
    h=max(h,p.h-max(dx*p.w,dz)*(layer==2?.9f:.72f)-dx*p.w*.26f-dz*.24f);
  }
  float f=24, amp=layer==2?.011f:.040f;
  float m=x+.014f*noise(x*18+t,z*8)+.0038f*noise(x*78,z*26+t);
  for(int k=0;k<7;k++){
    h+=amp*(crag(noise(m*f+t,z*f*.48f))-.17f);
    f*=2.03f; amp*=.47f;
  }
  return h;
}
C shade(int layer,float x,float z,float y,float dx,float dz,float sdx,float sdz){
  float grain=noise(x*2667,z*2359);
  if(layer==2){
    float a=.25f+noise(x*45,z*20)*.24f+max(0.f,dx*-.56f)+grain*.19f;
    C c=mix(C{15,31,66},C{54,86,130},clamp01(a));
    return mix(c,C{74,104,157},clamp01(z*2.f+.1f+smooth(.04,-.05,y)*.24f));
  }
  float norm=sqrtf(1+dx*dx+dz*dz);
  float broad=(-sdx*.95f+.6f-sdz*.36f)/sqrtf(1+sdx*sdx+sdz*sdz);
  float local=(-dx*.92f+.52f-dz*.45f)/norm;
  float direct=smooth(.11f,.8f,local*.39f+broad*.69f+grain*.069f);
  float light=clamp01((1/norm)*.33f+broad*.36f+.09f+grain*.035f);
  float snow=smooth(.31f,.46f,1/norm+sdx*.02f+noise(x*395,z*430)*.08f+grain*.035f+.18f*smooth(.03f,.16f,y)-.13f);
  C rock=mix(C{7,14,39},C{42,63,104},clamp01(light+local*.12f));
  C ice=mix(C{22,44,88},C{72,110,168},light);
  ice=mix(ice,C{173,212,254},direct*(.47f+.55f*light));
  C c=mix(rock,ice,snow);
  float haze=smooth(.17f,-.018f,y)*.26f+z*.45f;
  if(layer==0) haze+=.28f;
  return mix(c,C{116,145,212},clamp01(haze));
}
int main(){
  mt19937 rng(3718);
  auto r=[&](){return float(rng())/rng.max();};
  for(auto& row:v) for(auto& x:row) x=r()*2-1;
  for(int layer=0;layer<3;layer++){
    for(float x=.63f;x<6.25f-.6f;x+=.05f+r()*.13f){
      float h=layer==2?.005f+.09f*r():.07f+r()*.113f;
      float w=layer==2?.24f+r()*.36f:.7f+r()*.6f;
      peaks[layer].push_back({float(x>M_PI?x-M_PI*2:x),h,.045f+r()*.095f,w});
    }
  }
  constexpr int side=24;
  constexpr int D=2000, N=W*S;
  vector<float> h((D+side*2)*N);
  vector<int> top(N);
  auto height=[&](int i,int j)->float& {return h[((i+N)%N)+(j+side)*N];};
  auto xAt=[](int i){return (i-N/2)/float(scale*S);};
  auto zAt=[](int j){return .415f-j/float(scale*S);};
  for(int layer=0;layer<3;layer++) {
    fill(top.begin(),top.end(),0);
    for(int j=-side;j<D+side;j++) for(int i=0;i<N;i++) height(i,j)=terrain(xAt(i),zAt(j),layer);
    for(int j=0;j<D;j++)for(int i=0;i<N;i++){
      float y=height(i,j); int row=min(H*S,int((y-bottom)*scale*S));
      if(row<=top[i]) continue;
      float dx=(height(i+1,j)-height(i-1,j))*scale*S*.5f;
      float dz=(height(i,j-1)-height(i,j+1))*scale*S*.5f;
      float bx=(height(i+13,j)-height(i-13,j))*scale*S/26;
      float bz=(height(i,j-13)-height(i,j+13))*scale*S/26;
      C c=shade(layer,xAt(i),zAt(j),y,dx,dz,bx,bz);
      for(int k=top[i];k<row;k++){
        image[(H*S-1-k)*N+i]={channel(c.r),channel(c.g),channel(c.b),255};
      }
      top[i]=row;
    }
  }
  for(int j=0;j<H;j++) for(int i=0;i<W;i++){
    float a=0; C c={};
    for(int y=0;y<S;y++)for(int x=0;x<S;x++){
      auto p=image[(j*S+y)*N+i*S+x];
      if(p.a){c=c+C{float(p.r),float(p.g),float(p.b)}; a++;}
    }
    if(a) c=c*(1.f/a);
    Pixel p={channel(c.r),channel(c.g),channel(c.b),channel(255*a/(S*S))};
    fwrite(&p,4,1,stdout);
  }
}
