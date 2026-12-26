// A small offline diffuse light mapper for the inn. Reads the charts from forge.ts.
// The three channels are warm irradiance, sky irradiance and local visibility.
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>
#include <chrono>
using namespace std;
constexpr float pi=3.14159265f;
struct V {
  float x=0,y=0,z=0;
  V operator+(V a)const{return {x+a.x,y+a.y,z+a.z};}
  V operator-(V a)const{return {x-a.x,y-a.y,z-a.z};}
  V operator*(float j)const{return {x*j,y*j,z*j};}
  V operator*(V a)const{return {x*a.x,y*a.y,z*a.z};}
  float operator[](int k)const{return k==0?x:k==1?y:z;}
};
static inline V minV(V a,V b){return {min(a.x,b.x),min(a.y,b.y),min(a.z,b.z)};}
static inline V maxV(V a,V b){return {max(a.x,b.x),max(a.y,b.y),max(a.z,b.z)};}
static inline float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
static inline V normalize(V a){return a*(1.f/sqrtf(max(1e-18f,dot(a,a))));}
struct Vertex {V p,n; float u,v;};
struct Light {V p; float power; V r,dir; float beam;};
struct Face {V p,e,f,mid; int a,b,c;float diffuse;};
struct Box {
  V low={1e6,1e6,1e6},hi={-1e6,-1e6,-1e6};
  void add(V p){low=minV(low,p);hi=maxV(hi,p);}
  bool hit(const V& p,const V& inv,float len) const {
    V l=(low-p)*inv,h=(hi-p)*inv;
    V m=minV(l,h),n=maxV(l,h);
    return max(max(m.x,m.y),max(m.z,0.f))<=min(min(n.x,n.y),min(n.z,len));
  }
};
struct Node { Box box; int lo,hi,left,right,axis; };
struct Hit { float d=1e4,u,v; int id=-1; };
struct Point { V p,n; };
struct Sampler {
  uint32_t state;
  float next() {
    state=1664525u*state+1013904223u;
    uint32_t a=state;
    a^=a>>16; a*=0x7feb352d; a^=a>>15; a*=0x846ca68b; a^=a>>16;
    return float(a>>8)*(1.f/16777216.f);
  }
};
int W,H;
vector<Face> tris;
vector<Vertex> vertices;
vector<Node> nodes;
vector<Light> lamps;
vector<Point> points;
vector<V> direct, result;
vector<uint8_t> active;
vector<int> valid;
int tree(int start,int end) {
  int id=nodes.size();
  Box box,centroids;
  for(int i=start;i<end;i++) {
    const auto &f=tris[i];
    box.add(f.p);box.add(f.p+f.e);box.add(f.p+f.f);
    centroids.add(f.mid);
  }
  auto span=centroids.hi-centroids.low;
  int axis=span.x>span.y?(span.x>span.z?0:2):(span.y>span.z?1:2);
  nodes.push_back({box,start,end,0,0,axis});
  if(end-start>5) {
    int mid=(start+end)/2;
    nth_element(tris.begin()+start,tris.begin()+mid,tris.begin()+end,
      [axis](const Face &a,const Face &b){return a.mid[axis]<b.mid[axis];});
    int a=tree(start,mid),b=tree(mid,end);
    nodes[id].left=a;
    nodes[id].right=b;
  }
  return id;
}
template<bool any>
bool cast(V o,V ray,Hit& hit) {
  V inv={1.f/(ray.x+1.e-18f),1.f/(ray.y+1.e-18f),1.f/(ray.z+1.e-18f)};
  int pending[64],n=0;
  pending[n++]=0;
  while(n) {
    const Node& node=nodes[pending[--n]];
    if(!node.box.hit(o,inv,hit.d))continue;
    if(node.left) {
      bool neg=inv[node.axis]<0;
      pending[n++]=neg?node.left:node.right;
      pending[n++]=neg?node.right:node.left;
    } else {
      for(int i=node.lo;i<node.hi;i++) {
        const auto& t=tris[i];
        V p=cross(ray,t.f);
        float det=dot(t.e,p);
        if(fabsf(det)<1.e-11f)continue;
        float invD=1.f/det;
        V delta=o-t.p;
        float u=dot(delta,p)*invD;
        if(u<0||u>1)continue;
        V q=cross(delta,t.e);
        float v=dot(ray,q)*invD;
        if(v<0||v+u>1)continue;
        float d=dot(t.f,q)*invD;
        if(d<.0004f||d>=hit.d)continue;
        if(any)return true;
        hit={d,u,v,i};
      }
    }
  }
  return hit.id>=0;
}
void rasterize(int a,int b,int c,float albedo) {
  auto A=vertices[a],B=vertices[b],C=vertices[c];
  auto e=B.p-A.p,f=C.p-A.p;
  auto normal=normalize(cross(e,f));
  if(dot(normal,normal)<.1f)return;
  if(albedo>=0) tris.push_back({A.p,e,f,A.p+(e+f)*.33333f,a,b,c,albedo});
  float ub=B.u-A.u,uc=C.u-A.u,vb=B.v-A.v,vc=C.v-A.v;
  float area=ub*vc-uc*vb;
  if(abs(area)<.000001f)return;
  int xmin=max(0,(int)floorf(min({A.u,B.u,C.u}))),xmax=min(W-1,(int)floorf(max({A.u,B.u,C.u})));
  int ymin=max(0,(int)floorf(min({A.v,B.v,C.v}))),ymax=min(H-1,(int)floorf(max({A.v,B.v,C.v})));
  for(int y=ymin;y<=ymax;y++)for(int x=xmin;x<=xmax;x++) {
    float vx=x+.5f-A.u,vy=y+.5f-A.v;
    float v=(vx*vc-uc*vy)/area,w=(ub*vy-vx*vb)/area,u=1.f-v-w;
    if(u<-.0001f||v<-.0001f||w<-.0001f)continue;
    V n=normalize(A.n*u+B.n*v+C.n*w);
    if(dot(n,n)<.1f)n=normal;
    // Pull edge samples slightly inside their chart to avoid evaluating the adjoining wall.
    float offset=min(.0028f,.035f*min(sqrtf(dot(e,e)),sqrtf(dot(f,f))));
    V o=A.p+e*v+f*w;
    V centroid=A.p+(e+f)*.33333333f;
    o=o+normal*.00093f+n*.00093f+normalize(centroid-o)*offset;
    points[y*W+x]={o,n}; active[y*W+x]=1;
  }
}
float directWarm(const Point& p, Sampler &random, int rays) {
  float light=0;
  for(auto& l:lamps) {
    V d=l.p-p.p;
    float rr=dot(d,d);
    float range2=l.power*65.f;
    if(rr>range2)continue;
    float cosNL=dot(d,p.n);
    float radius=max(l.r.x,max(l.r.y,l.r.z));
    if(cosNL < -radius*1.45f)continue;
    float beam=dot(l.dir,l.dir)>0?clamp((-dot(l.dir,d)/sqrtf(rr)-l.beam)/(1.f-l.beam),0.f,1.f):1.f;
    if(beam<.001f)continue;
    float f=1.f-rr/range2;
    float power=l.power*f*f*beam;
    float level=power*max(.005f,cosNL+radius)/(sqrtf(rr)*(rr+.08f));
    if(level<.001f)continue;
    int samples=clamp(int(rays*sqrtf(level*4.f)),1,rays);
    float sum=0;
    for(int j=0;j<samples;j++) {
      V pt={random.next()*2-1,random.next()*2-1,random.next()*2-1};
      V to=d+pt*l.r;
      float nd=dot(to,p.n);
      if(nd<=0)continue;
      float dist=dot(to,to),len=sqrtf(dist);
      Hit h{len-.001f};
      if(!cast<true>(p.p,to*(1/len),h)) sum += nd/(len*(dist+.045f+radius*radius*.43f));
    }
    light+=sum*power/samples;
  }
  return light;
}
V indirect(const Point& p,Sampler &random,int rays,bool bounce) {
  V t=normalize(cross(p.n,fabsf(p.n.y)>.93f?V{1,0,0}:V{0,1,0}));
  V b=cross(p.n,t);
  V sum;
  float offset=random.next()*pi*2;
  for(int i=0;i<rays;i++) {
    float k=(i+random.next())/rays, r=sqrtf(k), angle=offset+i*2.39996323f;
    V d=t*(r*cosf(angle))+b*(r*sinf(angle))+p.n*sqrtf(1-k);
    Hit h;
    if(cast<false>(p.p,d,h)) {
      sum.z+=min(1.f,h.d*1.32f);
      if(!bounce)continue;
      const Face& tri=tris[h.id];
      const Vertex &a=vertices[tri.a],&bb=vertices[tri.b],&c=vertices[tri.c];
      float w=1.f-h.u-h.v;
      int x=int(a.u*w+bb.u*h.u+c.u*h.v),y=int(a.v*w+bb.v*h.u+c.v*h.v);
      V lit=direct[y*W+x];
      sum.x+=min(lit.x,4.5f)*tri.diffuse;
      sum.y+=min(lit.y,1.6f)*tri.diffuse;
    }else{
      sum.z+=1;
      float env=.16f+1.03f*clamp(.48f+.62f*d.y-.19f*d.z,0.f,1.f);
      sum.y+=env;
    }
  }
  return sum*(1.f/rays);
}
void dilate(vector<V>& map,int depth) {
  vector<uint8_t> mask(active);
  for(int n=0;n<depth;n++) {
    vector<uint8_t> next(mask);
    for(int y=1;y<H-1;y++)for(int x=1;x<W-1;x++){
      int k=y*W+x;
      if(mask[k])continue;
      V total;
      float count=0;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++) {
        int index=k+j*W+i;
        if(mask[index]) {total=total+map[index];count+=1;}
      }
      if(count) {next[k]=1;map[k]=total*(1/count);}
    }
    mask.swap(next);
  }
}
template<class Func>
void run(Func fn) {
  int count=valid.size();
  atomic<int> cursor(0);
  vector<thread> jobs;
  for(unsigned i=0;i<min(thread::hardware_concurrency(),12u);i++)jobs.emplace_back([&](){
    while(true) {
      int first=cursor.fetch_add(64);
      if(first>=count)break;
      for(int j=first;j<min(count,first+64);j++)fn(valid[j]);
    }
  });
  for(auto& t:jobs)t.join();
}
int main(int argc,char**argv) {
  auto t=chrono::steady_clock::now();
  int samples=argc>1?max(1,atoi(argv[1])):12;
  FILE* in=fopen(".checks/room.bin","rb");
  if(!in)return 1;
  float header[5];fread(header,sizeof(float),5,in);
  W=int(header[0]);H=int(header[1]);
  lamps.resize(int(header[4])); vertices.resize(int(header[2]));
  fread(lamps.data(),sizeof(Light),lamps.size(),in);
  fread(vertices.data(),sizeof(Vertex),vertices.size(),in);
  points.resize(W*H); active.resize(W*H); direct.resize(W*H);result.resize(W*H);
  for(int i=0;i<int(header[3]);i++){
    float f[4];fread(f,sizeof(float),4,in);
    rasterize(int(f[0]),int(f[1]),int(f[2]),f[3]);
  }
  fclose(in);
  tree(0,tris.size());
  for(int i=0;i<W*H;i++) if(active[i])valid.push_back(i);
  auto report=[&](const char* phase){
    printf("%s, %.2f seconds\n",phase,chrono::duration<double>(chrono::steady_clock::now()-t).count());fflush(stdout);
  };
  printf("%zu texels, %zu triangles, %d light samples\n",valid.size(),tris.size(),samples);
  report("Prepared");
  run([&](int k) {
    Sampler s{uint32_t(k*131u+324u)};
    auto &p=points[k];
    float lamp=directWarm(p,s,samples);
    V env=indirect(p,s,max(5,samples*2),false);
    direct[k]={lamp,env.y,env.z};
  });
  dilate(direct,1);
  report("Direct lighting");
  run([&](int k) {
    Sampler s{uint32_t(k*71153u+173u)};
    V scatter=indirect(points[k],s,max(8,samples*4),true);
    V src=direct[k];
    result[k]={src.x+scatter.x*1.06f,scatter.y*.8f+src.y*.2f,scatter.z*.65f+src.z*.35f};
  });
  report("Indirect lighting");
  dilate(result,3);
  vector<uint8_t> bytes(W*H*3);
  for(int i=0;i<W*H;i++){
    V c=result[i];
    bytes[i*3]=uint8_t(clamp(powf(c.x/9.f,.39f),0.f,1.f)*255+.5f);
    bytes[i*3+1]=uint8_t(clamp(sqrtf(c.y/1.45f),0.f,1.f)*255+.5f);
    bytes[i*3+2]=uint8_t(clamp(c.z,0.f,1.f)*255+.5f);
  }
  FILE* out=fopen(".checks/radiance.ppm","wb");
  fprintf(out,"P6\n%d %d\n255\n",W,H);
  fwrite(bytes.data(),1,bytes.size(),out);
  fclose(out);
  report("Baked");
}
