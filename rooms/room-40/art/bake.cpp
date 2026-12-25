// Offline diffuse lighting for The Northstar. Rasterize the parameter charts,
// trace area light shadows, then integrate the first bounce and sky through
// the actual window openings. No tracing or shadow maps are needed at runtime.
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <thread>
#include <vector>
using namespace std;
using Clock = chrono::steady_clock;
struct V {
  float x, y, z;
  float &operator[](int a) { return (&x)[a]; }
  float operator[](int a) const { return (&x)[a]; }
  V operator+(V b)const { return {x+b.x,y+b.y,z+b.z}; }
  V operator-(V b)const { return {x-b.x,y-b.y,z-b.z}; }
  V operator*(V b)const { return {x*b.x,y*b.y,z*b.z}; }
  V operator*(float k)const { return {x*k,y*k,z*k}; }
  V operator/(float k)const { return *this*(1.f/k); }
};
float dot(V a,V b) {return a.x*b.x+a.y*b.y+a.z*b.z;}
V unit(V a) {return a/sqrtf(max(1.e-18f,dot(a,a)));}
V cross(V a,V b) {return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
struct Vertex { V p,n; float u,v,x,y; V color; float spec,metal,emit; };
struct Lamp { V p; float radius; V rgb; float group,quality; };
struct Face { unsigned i,j,k; };
struct Tri { V p,a,b,mid; int face; };
struct Pixel { V p,n,color; };
struct Pair { V c[2]; };
struct Ray { V o,d,inv; };
struct Hit { float dist,u,v; int id; };

unsigned W,H;
int quality=1;
vector<Vertex> verts;
vector<Face> faces;
vector<Tri> tris;
vector<Lamp> lights;
vector<Pixel> samples;
vector<Pair> lighting,fin;
struct Node {
  V lo={1e8f,1e8f,1e8f},hi={-1e8f,-1e8f,-1e8f};
  int start=0,count=0,l=-1,r=-1;
  void include(V p) {
    for(int a=0;a<3;a++){lo[a]=min(lo[a],p[a]);hi[a]=max(hi[a],p[a]);}
  }
};
vector<Node> nodes;
int build(int start,int end) {
  Node node,centers;
  for(int i=start;i<end;i++){
    Tri &t=tris[i];
    node.include(t.p);node.include(t.p+t.a);node.include(t.p+t.b);
    centers.include(t.mid);
  }
  const int index=int(nodes.size());
  nodes.push_back(node);
  if(end-start<=5) {
    node.start=start;node.count=end-start;
  } else {
    V span=centers.hi-centers.lo;
    int axis=span.x>span.y?0:1;
    if(span.z>span[axis]) axis=2;
    float pivot=.5f*(centers.hi[axis]+centers.lo[axis]);
    int half=int(partition(tris.begin()+start,tris.begin()+end,[&](const Tri &a){return a.mid[axis]<pivot;})-tris.begin());
    if(half==start || half==end) half=start+(end-start)/2;
    node.l=build(start,half);node.r=build(half,end);
  }
  nodes[index]=node;
  return index;
}
inline bool inside(const Ray &ray,const Node &b,float far) {
  V a=(b.lo-ray.o)*ray.inv, c=(b.hi-ray.o)*ray.inv;
  const float mn=max(0.f,max(min(a.x,c.x),max(min(a.y,c.y),min(a.z,c.z))));
  const float mx=min(far,min(max(a.x,c.x),min(max(a.y,c.y),max(a.z,c.z))));
  return mn<=mx;
}
template<bool shadow>
Hit trace(V o,V d,float limit) {
  const Ray ray={o,d,{1.f/(d.x+1.e-19f),1.f/(d.y+1.e-19f),1.f/(d.z+1.e-19f)}};
  Hit hit={limit,0,0,-1};
  int stack[96]={0},count=1;
  while(count){
    const Node &node=nodes[stack[--count]];
    if(!inside(ray,node,hit.dist))continue;
    if(node.count==0) {stack[count++]=node.r;stack[count++]=node.l;continue;}
    for(int i=node.start;i<node.start+node.count;i++){
      const Tri &t=tris[i];
      V p=cross(ray.d,t.b),s=ray.o-t.p;
      float det=dot(t.a,p);
      if(abs(det)<1.e-11f)continue;
      float u=dot(s,p)/det;
      if(u<0||u>1)continue;
      V q=cross(s,t.a);
      float v=dot(ray.d,q)/det;
      if(v<0||u+v>1)continue;
      float dist=dot(t.b,q)/det;
      if(dist>.001f && dist<hit.dist){
        hit={dist,u,v,t.face};
        if(shadow)return hit;
      }
    }
  }
  return hit;
}
void raster(const Vertex &a,const Vertex &b,const Vertex &c) {
  float u=b.x-a.x,v=b.y-a.y,s=c.x-a.x,t=c.y-a.y;
  float area=u*t-v*s;
  if(abs(area)<1.e-10f)return;
  int x0=int(min({a.x,b.x,c.x})),x1=int(max({a.x,b.x,c.x}));
  int y0=int(min({a.y,b.y,c.y})),y1=int(max({a.y,b.y,c.y}));
  for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
    float X=x+.5f-a.x,Y=y+.5f-a.y;
    float f=(X*t-Y*s)/area,g=(u*Y-v*X)/area,h=1.f-f-g;
    if(f<-.0001f||g<-.0001f||h<-.0001f)continue;
    Pixel &p=samples[x+y*W];
    p.p=a.p*h+b.p*f+c.p*g;
    p.n=unit(a.n*h+b.n*f+c.n*g);
    p.color=a.color*a.color*(.74f-.24f*a.metal);
  }
}

struct RNG {
  uint32_t seed;
  float next() {seed=seed*1664525u+1013904223u;return float(seed>>8)*5.96046448e-8f;}
  V sphere() {
    float z=next()*2-1,a=next()*6.2831853f,r=sqrtf(max(0.f,1.f-z*z));
    return {cosf(a)*r,z,sinf(a)*r};
  }
};
template<typename F>
void parallel(F render) {
  atomic<unsigned> index={0};
  vector<thread> pool;
  for(unsigned i=0;i<min(10u,max(2u,thread::hardware_concurrency()-1));i++) {
    pool.emplace_back([&](){
      while(true) {
        unsigned a=index.fetch_add(256);
        if(a>=W*H)return;
        for(unsigned k=a;k<min(a+256,W*H);k++)if(dot(samples[k].n,samples[k].n)>.25f)render(k);
      }
    });
  }
  for(auto &t:pool)t.join();
}
void direct(unsigned k) {
  const auto &p=samples[k];
  V origin=p.p+p.n*.004f;
  RNG rng={k*24151u+3723u};
  for(const Lamp &l:lights) {
    V d=l.p-origin;
    float d2=dot(d,d);
    float dist=sqrtf(d2)+.0001f;
    float cosL=dot(d,p.n)/dist;
    if(cosL<-.12f || (d2+1.f)*.0009f>max({l.rgb.x,l.rgb.y,l.rgb.z}))continue;
    float rad=min(l.radius,dist*.9f);
    int n=l.quality<=0?0:max(1,int(l.quality*(quality==0?1:quality==1?5:13)));
    float amount=0.f;
    if(n==0) {
      amount=max(0.f,.24f+.76f*cosL);
    } else {
      if(dist>3.5f)n=max(1,n/2);
      for(int j=0;j<n;j++){
        V dir=d+rng.sphere()*rad;
        float len=sqrtf(dot(dir,dir));
        dir=dir/(len+.000001f);
        float cosA=dot(p.n,dir);
        if(cosA>0 && trace<true>(origin,dir,len-.006f).id<0)amount+=cosA;
      }
      amount/=n;
    }
    if(amount>0){
      V &sum=lighting[k].c[int(l.group)];
      sum=sum+l.rgb*(amount/(.07f+d2+l.radius*l.radius));
    }
  }
}
void indirect(unsigned k) {
  const auto &p=samples[k];
  RNG rng={k*7625669u+155u};
  V origin=p.p+p.n*.006f;
  int n=quality==0?4:quality==1?18:50;
  float occ=0,sky=0;
  Pair bounce={};
  V x=unit(cross(p.n,abs(p.n.x)>.8f?V{0,1,0}:V{1,0,0})),y=cross(p.n,x);
  const float rot=rng.next()*6.283185f;
  for(int j=0;j<n;j++) {
    float q=(j+rng.next())/n,f=sqrtf(q),a=rot+j*2.39996323f;
    V dir=p.n*sqrtf(1.f-q)+x*(cosf(a)*f)+y*(sinf(a)*f);
    Hit hit=trace<false>(origin,dir,12.f);
    if(hit.id<0) {
      sky+=1.f+.35f*dir.y;occ+=1;
    } else {
      float vis=hit.dist/(hit.dist+.28f);
      occ+=vis;
      auto [i,jj,z]=faces[hit.id];
      const auto &A=verts[i],&B=verts[jj],&C=verts[z];
      float r=1.f-hit.u-hit.v;
      int u=int(A.x*r+B.x*hit.u+C.x*hit.v),v=int(A.y*r+B.y*hit.u+C.y*hit.v);
      int index=u+v*W;
      for(int g=0;g<2;g++){
        V incoming=lighting[index].c[g]*samples[index].color;
        bounce.c[g]=bounce.c[g]+V{min(incoming.x,1.8f),min(incoming.y,1.8f),min(incoming.z,1.8f)}*(.12f+.88f*vis);
      }
    }
  }
  occ/=n;sky/=n;
  float ao=occ*(.14f+.86f*occ);
  float up=.85f+.15f*p.n.y;
  fin[k].c[0]=lighting[k].c[0]*(.37f+.82f*occ)+V{.114f,.139f,.25f}*(ao*up)+V{.30f,.63f,1.30f}*sky+bounce.c[0]*(1.18f/n);
  fin[k].c[1]=lighting[k].c[1]*(.39f+.77f*occ)+V{.56f,.305f,.18f}*(ao*up)+bounce.c[1]*(1.34f/n);
}
void blur(unsigned k) {
  const auto &p=samples[k];
  int x=int(k%W), y=int(k/W);
  Pair sum={};
  float total=0;
  for(int a=-2;a<=2;a++)for(int b=-2;b<=2;b++){
    if(x+a<0||y+b<0||x+a>=int(W)||y+b>=int(H))continue;
    const int i=(y+b)*W+(x+a);
    V dp=p.p-samples[i].p;
    float n=dot(p.n,samples[i].n);
    if(n<.58f || dot(dp,dp)>.012f)continue;
    float w=(3-abs(a))*(3-abs(b))*n*n;
    for(int g=0;g<2;g++)sum.c[g]=sum.c[g]+fin[i].c[g]*w;
    total+=w;
  }
  for(int g=0;g<2;g++)lighting[k].c[g]=sum.c[g]/total;
}
int main(int argc,char **argv) {
  auto start=Clock::now();
  auto status=[&](const char *what){printf("%s (%.2fs)\n",what,chrono::duration<double>(Clock::now()-start).count());fflush(stdout);};
  if(argc>1)quality=atoi(argv[1]);
  unsigned counts[5];
  FILE *input=fopen(".checks/carriage.raw","rb");
  if(!input)return 1;
  fread(counts,4,5,input);
  W=counts[0];H=counts[1];
  verts.resize(counts[2]);faces.resize(counts[3]/3);lights.resize(counts[4]);
  vector<unsigned char> flags(faces.size());
  fread(verts.data(),sizeof(Vertex),verts.size(),input);
  fread(faces.data(),sizeof(Face),faces.size(),input);
  fread(lights.data(),sizeof(Lamp),lights.size(),input);
  fread(flags.data(),1,flags.size(),input);
  fclose(input);
  for(auto &v:verts){v.x*=W;v.y*=H;}
  samples.resize(W*H);
  lighting.resize(W*H);
  fin.resize(W*H);
  for(int i=0;i<int(faces.size());i++){
    auto [j,k,l]=faces[i];
    const auto &a=verts[j], &b=verts[k],&c=verts[l];
    raster(a,b,c);
    if(flags[i])tris.push_back({a.p,b.p-a.p,c.p-a.p,(a.p+b.p+c.p)/3.f,i});
  }
  build(0,int(tris.size()));
  status("Mapped surfaces");
  parallel(direct);
  status("Area lights");
  parallel(indirect);
  status("Sky, bounce and contact shadows");
  parallel(blur);
  for(int g=0;g<2;g++){
    vector<uint8_t> bytes(W*H*3);
    for(unsigned i=0;i<W*H;i++) {
      int k=i;
      if(dot(samples[i].n,samples[i].n)<.2f){
        for(int r=1;r>=0;--r)for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){
          int j=int(i)+a+b*int(W);
          if(j>=0&&j<int(W*H)&&abs(a)+abs(b)<=r+1&&dot(samples[j].n,samples[j].n)>.2f)k=j;
        }
      }
      for(int a=0;a<3;a++)bytes[i*3+a]=uint8_t(min(255.f,roundf(sqrtf(max(0.f,lighting[k].c[g][a]))*96.f)));
    }
    FILE *out=fopen(g?".checks/gold.raw":".checks/blue.raw","wb");
    fwrite(bytes.data(),1,bytes.size(),out);fclose(out);
  }
  status("Lighting complete");
}
