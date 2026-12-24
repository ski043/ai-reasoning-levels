// Offline two-channel light baker for the suite. Compile with
// c++ -O3 -std=c++17 -ffast-math art/bake.cpp -o .work/bake
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <thread>
#include <vector>
#include <chrono>
using namespace std;
using Clock=chrono::steady_clock;
static auto start=Clock::now();
static void report(const char* s){
    fprintf(stderr,"%s  %.2fs\n",s,chrono::duration<double>(Clock::now()-start).count());
}
struct V {
    float x=0,y=0,z=0;
    float operator[](int i) const{return (&x)[i];}
    V operator+(V b) const{return {x+b.x,y+b.y,z+b.z};}
    V operator-(V b) const{return {x-b.x,y-b.y,z-b.z};}
    V operator*(V b) const{return {x*b.x,y*b.y,z*b.z};}
    V operator*(float k) const{return {x*k,y*k,z*k};}
    V& operator+=(V b){return *this=*this+b;}
    float dot(V b) const{return x*b.x+y*b.y+z*b.z;}
    V cross(V b)const{return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
    float sq()const{return dot(*this);}
    V unit() const{return *this*(1.f/sqrtf(max(1.e-20f,sq())));}
    V inverse()const{return {1.f/x,1.f/y,1.f/z};}
};
V lo(V a,V b){return {min(a.x,b.x),min(a.y,b.y),min(a.z,b.z)};}
V hi(V a,V b){return {max(a.x,b.x),max(a.y,b.y),max(a.z,b.z)};}
float least(V a){return min(a.x,min(a.y,a.z));}
float most(V a){return max(a.x,max(a.y,a.z));}
float sat(float t){return max(0.f,min(1.f,t));}
struct Box{
    V l={1.e9,1.e9,1.e9},h={-1.e9,-1.e9,-1.e9};
    void grow(V p){l=lo(l,p);h=hi(h,p);}
    void grow(const Box& b){l=lo(l,b.l);h=hi(h,b.h);}
    float area() const{V d=hi(h-l,{});return d.x*d.y+d.y*d.z+d.z*d.x;}
    float near(V p,V inv,float t) const{
        V a=(l-p)*inv,b=(h-p)*inv;
        const float front=max(0.f,most(lo(a,b))),back=min(t,least(hi(a,b)));
        return front>back?1.e10f:front;
    }
};
struct Vertex{V p,n;float u,v;V color;};
struct Index{int a,b,c,skip;};
struct Tri{V a,ab,ac; int idx;};
struct Node{Box box;int first,count;};
struct Hit{float t,u=0,v=0;int idx=-1;};
struct Light{V a,b,power;float radius,falloff;};
struct RGB{V sky,light;};
struct Surface{V p,n,ng;bool valid=false;};
struct Build{Box bounds;V center;int idx;};
vector<Vertex> vertices;
vector<Index> indices;
vector<Light> lamps;
vector<Build> parts;
vector<Tri> triangles;
vector<Node> tree;
vector<Surface> g;
vector<RGB> buffers[2];
vector<V> direct;
int side=0,workers=5;
static constexpr float pi=3.14159265358979323846f;

void splitNode(int node,int offset,int n,int depth){
    Box bounds,centers;
    for(int i=offset;i<offset+n;i++){bounds.grow(parts[i].bounds);centers.grow(parts[i].center);}
    tree[node]={bounds,offset,n};
    if(n<=5||depth>=44)return;
    const int buckets=12;
    float best=n*bounds.area(),cut=0;
    int axis=-1;
    for(int j=0;j<3;j++){
        float c=centers.l[j],span=centers.h[j]-c;
        if(span<1.e-6f)continue;
        Box box[buckets],prefix;
        int counts[buckets]={},sum=0;
        float costs[buckets]={};
        for(int i=offset;i<offset+n;i++){
            const int k=min(buckets-1,max(0,int((parts[i].center[j]-c)*buckets/span)));
            counts[k]++;box[k].grow(parts[i].bounds);
        }
        for(int k=0;k<buckets-1;k++){
            prefix.grow(box[k]);sum+=counts[k];costs[k]=prefix.area()*sum;
        }
        Box suffix;sum=0;
        for(int k=buckets-1;k>0;k--){
            suffix.grow(box[k]);sum+=counts[k];
            float cost=costs[k-1]+suffix.area()*sum;
            if(cost<best){best=cost;axis=j;cut=c+span*k/buckets;}
        }
    }
    if(axis<0)return;
    int middle=int(partition(parts.begin()+offset,parts.begin()+offset+n,[&](auto& item){
        return item.center[axis]<cut;
    })-parts.begin());
    if(middle==offset||middle==offset+n)return;
    int child=(int)tree.size();
    tree[node].first=child;tree[node].count=0;tree.resize(child+2);
    splitNode(child,offset,middle-offset,depth+1);
    splitNode(child+1,middle,offset+n-middle,depth+1);
}

void rasterize(bool geometryOnly=false,bool includeLamps=false){
    for(int i=0;i<(int)indices.size();i++){
        auto t=indices[i];
        const Vertex &a=vertices[t.a],&b=vertices[t.b],&c=vertices[t.c];
        const V normal=(b.p-a.p).cross(c.p-a.p);
        Box bounds;bounds.grow(a.p);bounds.grow(b.p);bounds.grow(c.p);
        if((includeLamps||!t.skip)&&normal.sq()>1.e-20f)parts.push_back({bounds,(bounds.l+bounds.h)*.5f,i});
        if(geometryOnly)continue;
        float bx=b.u-a.u,by=b.v-a.v,cx=c.u-a.u,cy=c.v-a.v;
        float denom=bx*cy-by*cx;
        if(abs(denom)<1.e-10f)continue;
        int x0=int(ceilf(min(a.u,min(b.u,c.u))-.0001f)),x1=int(floorf(max(a.u,max(b.u,c.u))+.0001f));
        int y0=int(ceilf(min(a.v,min(b.v,c.v))-.0001f)),y1=int(floorf(max(a.v,max(b.v,c.v))+.0001f));
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            float u=((x-a.u)*cy-(y-a.v)*cx)/denom,v=((y-a.v)*bx-(x-a.u)*by)/denom,w=1-u-v;
            if(u<-.0002f||v<-.0002f||w<-.0002f)continue;
            V p=a.p*w+b.p*u+c.p*v,n=(a.n*w+b.n*u+c.n*v).unit();
            V ng=normal.unit();
            if(n.dot(ng)<0)ng=ng*(-1.f);
            g[y*side+x]={p,n,ng,true};
        }
    }
    tree.push_back({});splitNode(0,0,(int)parts.size(),0);
    for(auto& item:parts){
        auto t=indices[item.idx];
        V a=vertices[t.a].p;
        triangles.push_back({a,vertices[t.b].p-a,vertices[t.c].p-a,item.idx});
    }
    parts.clear();parts.shrink_to_fit();
}
template<bool shadow>
Hit trace(V origin,V d,float distance){
    Hit hit={distance};
    const V inv=d.inverse();
    int stack[64]={0},top=1;
    float nearDist[64]={0};
    while(top){
        --top;
        if(nearDist[top]>=hit.t)continue;
        const Node& node=tree[stack[top]];
        if(node.count==0){
            int a=node.first,b=a+1;
            float na=tree[a].box.near(origin,inv,hit.t),nb=tree[b].box.near(origin,inv,hit.t);
            if(na<nb){swap(na,nb);swap(a,b);}
            if(na<hit.t){stack[top]=a;nearDist[top++]=na;}
            if(nb<hit.t){stack[top]=b;nearDist[top++]=nb;}
            continue;
        }
        for(int i=node.first;i<node.first+node.count;i++){
            const Tri& t=triangles[i];
            V p=d.cross(t.ac);
            const float det=t.ab.dot(p);
            if(abs(det)<1.e-12f)continue;
            const V s=origin-t.a;
            const float invDet=1.f/det, u=s.dot(p)*invDet;
            if(u<0||u>1)continue;
            const V q=s.cross(t.ab);
            const float v=d.dot(q)*invDet;
            if(v<0||u+v>1)continue;
            const float time=t.ac.dot(q)*invDet;
            if(time>.00012f&&time<hit.t){
                hit={time,u,v,t.idx};
                if(shadow)return hit;
            }
        }
    }
    return hit;
}
uint32_t hash32(uint32_t x){
    x^=x>>16;x*=0x7feb352d;x^=x>>15;x*=0x846ca68b;x^=x>>16;return x;
}
float rng(uint32_t x){return (hash32(x)>>8)*(1.f/16777216.f);}
inline float fract(float x){return x-floorf(x);}
V uniformSphere(float u,float v){
    float z=2.f*u-1,r=sqrtf(max(0.f,1-z*z)),phi=v*2*pi;
    return {r*cosf(phi),z,r*sinf(phi)};
}

template<class Func> void each(Func fn) {
    atomic<int> index{0};
    vector<thread> pool;
    for(int w=0;w<workers;w++)pool.emplace_back([&]{
        for(;;){
            int base=index.fetch_add(128);
            if(base>=side*side)break;
            for(int i=base;i<min(base+128,side*side);i++)if(g[i].valid)fn(i);
        }
    });
    for(auto& t:pool)t.join();
}
void localLights(int quality){
    direct.resize(side*side);
    each([&](int i){
        const auto &s=g[i];
        const V origin=s.p+s.n*.0018f+s.ng*.0004f;
        V light;
        int seed=i;
        for(const auto& l:lamps){
            seed+=131711;
            const V axis=l.b-l.a;
            const float length=sqrtf(axis.sq());
            const V tangent=axis.unit(),a=l.a-origin,b=l.b-origin;
            if(max(a.dot(s.n),b.dot(s.n))< -l.radius)continue;
            const float foot=clamp(-a.dot(tangent),0.f,length);
            const float dist2=(a+tangent*foot).sq();
            float strength=most(l.power)/((dist2+.025f)*(1+dist2*l.falloff));
            if(strength<.0015f)continue;
            float angle1=0,span=0,offset=0,perp=1;
            if(length>0){
                offset=-a.dot(tangent);
                perp=sqrtf((a+tangent*offset).sq()+l.radius*l.radius);
                angle1=atanf(-offset/perp);
                span=atanf((length-offset)/perp)-angle1;
            }
            const float jitter=rng(seed),ju=rng(seed+1),jv=rng(seed+2);
            const int count=max(1,int(quality*min(1.f,sqrtf(strength*6))*(length>0?1.f:.7f)));
            float energy=0;
            for(int j=0;j<count;j++){
                const float a0=(j+jitter)/count;
                float x=0,weight=1;
                if(length>0){
                    const float q=tanf(angle1+span*a0);
                    x=offset+perp*q;
                    weight=span*perp*(1+q*q);
                }
                const V wobble=uniformSphere(length>0?fract(ju+j*.75487766f):a0,fract(jv+j*.61803399f));
                const V delta=a+tangent*x+wobble*l.radius;
                const float dist=sqrtf(delta.sq()+1.e-14f);
                const V d=delta*(1.f/dist);
                const float cosine=s.n.dot(d);
                if(cosine<=0||trace<true>(origin,d,dist-.0006f).idx>=0)continue;
                energy+=cosine*weight/((dist*dist+l.radius*l.radius+.025f)*(1+l.falloff*dist*dist));
            }
            light+=l.power*(energy/count);
        }
        direct[i]=light;
    });
}

void gather(int pass,int count){
    auto& out=buffers[pass&1];
    auto& previous=buffers[1-(pass&1)];
    each([&](int i){
        const auto &s=g[i];
        const V origin=s.p+s.n*.0018f+s.ng*.0004f;
        const V axis=abs(s.n.y)<.95f?V{0,1,0}:V{1,0,0};
        const V a=s.n.cross(axis).unit(),b=s.n.cross(a);
        const float rotation=rng(i+14523*pass),jitter=rng(i+pass*23732+22);
        V day,night;
        float ao=0;
        for(int j=0;j<count;j++){
            float u=(j+jitter)/count,r=sqrtf(u),theta=2.f*pi*fract(rotation+j*.61803399f);
            V d=a*(r*cosf(theta))+b*(r*sinf(theta))+s.n*sqrtf(1.f-u);
            Hit h=trace<false>(origin,d,24);
            ao+=min(1.f,h.t*2.3f);
            if(h.idx==-1){
                if(d.z<-.01f){
                    float t=(-3.3f-origin.z)/d.z;
                    V q=origin+d*t;
                    if(t>=0&&abs(q.x)<3.5&&q.y>.28f&&q.y<3.41f){
                        // Brighter overhead light, blue-green bounce from the deep reef.
                        float a=sat(.27f+.91f*d.y+.09f*(q.y-1.4f));
                        day+=V{.065f,.34f,.57f}+V{.64f,2.27f,2.62f}*(a*a+a*.42f);
                    }
                }
            }else if(pass){
                auto t=indices[h.idx];
                const auto &p=vertices[t.a],&q=vertices[t.b],&r=vertices[t.c];
                float w=1-h.u-h.v;
                int x=int(p.u*w+q.u*h.u+r.u*h.v+.5f),y=int(p.v*w+q.v*h.u+r.v*h.v+.5f);
                const RGB& src=previous[y*side+x];
                const V diffuse=(p.color*w+q.color*h.u+r.color*h.v)*.77f;
                day+=lo(src.sky,{3,4,5})*diffuse;
                night+=lo(src.light,{6,4,3})*diffuse;
            }
        }
        const float k=1.f/count;
        day=day*k+V{.027f,.057f,.086f}*(ao*k);
        night=night*k+V{.10f,.061f,.037f}*(ao*k)+direct[i];
        out[i]={day,night};
    });
}

// Denoise across neighbours on the same surface. Normal and position
// rejection avoids bleeding across packed charts and around thin brass trim.
void filterPass(int read,int step) {
    const auto& src=buffers[read];
    auto& dst=buffers[1-read];
    each([&](int i){
        int x=i%side,y=i/side;
        const auto &s=g[i];
        float sum=0;
        V day,lit;
        for(int j=-2;j<=2;j++)for(int k=-2;k<=2;k++){
            int px=x+k*step,py=y+j*step;
            if(px<0||py<0||px>=side||py>=side)continue;
            int index=py*side+px;
            const auto &q=g[index]; if(!q.valid)continue;
            const V delta=q.p-s.p;
            const float plane=abs(delta.dot(s.n));
            if(plane>.017f||delta.sq()>.08f)continue;
            float alignment=sat(q.n.dot(s.n));alignment*=alignment;alignment*=alignment;
            float w=expf(-.49f*(k*k+j*j)-100*plane-385*delta.sq())*alignment;
            if(index==i)w=1;
            day+=src[index].sky*w;lit+=src[index].light*w;sum+=w;
        }
        dst[i]={day*(1.f/sum),lit*(1.f/sum)};
    });
}
void save(const vector<RGB>& src,bool warm){
    FILE* file=fopen(warm?".work/lamps.raw":".work/reef.raw","wb");
    for(int y=0;y<side;y++)for(int x=0;x<side;x++){
        int i=x+y*side;
        if(!g[i].valid){
            int best=3;
            for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){
                const int idx=y*side+x+j*side+k;
                if(idx>=0&&idx<side*side&&g[idx].valid&&abs(j)+abs(k)<best){i=idx;best=abs(j)+abs(k);}
            }
        }
        const V p=warm?src[i].light:src[i].sky;
        for(int k=0;k<3;k++)fputc(int(255*sat(sqrtf(max(0.f,p[k]))*.4f)+.5f),file);
    }
    fclose(file);
}
// The instrument brass is polished, so it should pick up the real shape
// of the bed, window and lamps. Capture both lighting states in one probe.
void reflectRoom(const vector<RGB>& src){
    tree.clear();triangles.clear();rasterize(true,true);
    FILE* out=fopen(".work/glints.raw","wb");
    const int w=768,h=w/2;
    V origin={.16f,1.55f,.44f};
    vector<RGB> probe(w*h);
    for(int y=0;y<h;y++)for(int x=0;x<w;x++){
        RGB pixel;
        for(int k=0;k<4;k++){
            float a=((x+(k%2+.5f)*.5f)/w-.5f)*pi*2.f;
            float b=(.5f-(y+(k/2+.5f)*.5f)/h)*pi;
            V ray={sinf(a)*cosf(b),sinf(b),cosf(a)*cosf(b)};
            Hit hit=trace<false>(origin,ray,17);
            if(hit.idx<0){
                float glow=sat(.57f+1.82f*ray.y);
                pixel.sky+=V{.047f,.34f,.52f}+V{.28f,1.47f,1.77f}*glow;
            }else{
                auto t=indices[hit.idx];
                const auto &p=vertices[t.a],&q=vertices[t.b],&r=vertices[t.c];
                float u=hit.u,v=hit.v,z=1-u-v;
                int i=int(p.u*z+q.u*u+r.u*v+.5f),j=int(p.v*z+q.v*u+r.v*v+.5f);
                const auto &lux=src[j*side+i];
                V base=p.color*z+q.color*u+r.color*v;
                float emission=max(t.skip-1,0)/32.f;
                pixel.sky+=base*lux.sky;
                pixel.light+=base*lux.light+base*emission;
            }
        }
        probe[y*w+x]={pixel.sky*.25f,pixel.light*.25f};
    }
    for(int light=0;light<=1;light++){
        for(auto& layer:probe){
            V value=light?layer.light:layer.sky;
            for(int k=0;k<3;k++)fputc(int(255*sat(sqrtf(max(0.f,value[k]))*.4f)+.5f),out);
        }
    }
    fclose(out);
}

// The exterior plants bend, so attach their occlusion to the vertices.
int garden(){
    FILE* f=fopen(".work/plants.bin","rb");if(!f)return 1;
    int count[2];fread(count,4,2,f);
    vertices.resize(count[0]);indices.resize(count[1]);
    for(auto& t:indices)fread(&t,4,3,f);
    for(auto& v:vertices)fread(&v,4,6,f);
    fclose(f);
    rasterize(true);
    vector<uint8_t> result(vertices.size());
    side=int(ceil(sqrt(double(vertices.size()))));
    g.resize(side*side);
    for(int i=0;i<count[0];i++)g[i].valid=true;
    each([&](int i){
        const Vertex &s=vertices[i];
        const V normal=s.n.y<-.4?s.n*(-1.f):s.n;
        V p=s.p+normal*.003f;
        float sum=0,weight=0;
        const int n=54;
        const float seed=rng(i);
        for(int j=0;j<n;j++){
            V d=uniformSphere((j+.5f)/n,fract(j*.618034f+seed));
            d.y=abs(d.y);
            const float k=(.23f+.77f*max(0.f,d.dot(normal)))*(.53f+.63f*d.y);
            Hit h=trace<false>(p+d*.004f,d,2.7f);
            sum+=k*(1.f-expf(-h.t*2.6f));
            weight+=k;
        }
        float sun=0;
        for(int j=0;j<8;j++){
            V d=V{-.32f,.91f,-.3f}+uniformSphere((j+.5f)/8,fract(j*.618034f+seed))*.23f;
            sun+=trace<true>(p+d*.008f,d,10).idx<0?.125f:0;
        }
        result[i]=uint8_t(sat(.74f*sum/weight+.26f*sun)*255);
    });
    FILE* out=fopen(".work/ao.bin","wb");
    fwrite(result.data(),1,result.size(),out);
    fclose(out);report("Baked reef occlusion");
    return 0;
}

int main(int argc,char** argv){
    if(argc>1 && argv[1][0]=='g')return garden();
    int quality=argc>1?atoi(argv[1]):8;
    int passes=argc>2?atoi(argv[2]):2;
    if(argc>3)workers=atoi(argv[3]);
    FILE* f=fopen(".work/bake.bin","rb");if(!f)return 1;
    int head[4];fread(head,4,4,f);
    side=head[2];vertices.resize(head[0]);indices.resize(head[1]);lamps.resize(head[3]);
    fread(vertices.data(),sizeof(Vertex),vertices.size(),f);
    fread(indices.data(),sizeof(Index),indices.size(),f);
    fread(lamps.data(),sizeof(Light),lamps.size(),f);
    fclose(f);
    g.resize(side*side);
    for(auto& img:buffers)img.resize(side*side);
    rasterize();report("Built lightmap and acceleration structure");
    localLights(quality);report("Luminaires");
    for(int p=0;p<passes;p++){
        gather(p,max(4,int(quality*(p==passes-1?2.f:1.f))));
        report("Diffuse pass");
    }
    filterPass((passes-1)&1,1);
    filterPass(passes&1,1);
    const auto& final=buffers[(passes-1)&1];
    save(final,false);save(final,true);reflectRoom(final);report("Saved");
}
