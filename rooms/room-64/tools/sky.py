"""Paint the cylindrical night panorama in angular coordinates. No source images."""
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates
import numpy as np, math, random, os

seed = 6453
rng = np.random.default_rng(seed)
random.seed(seed)
W, H = 8192, 1536
scale = W / 360
# Pixel centers cover [-180,180] x [55,-12.5] degrees.
x = ((np.arange(W, dtype='f') + .5) / scale - 180)[None, :]
y = (55 - (np.arange(H, dtype='f') + .5) / scale)[:, None]
def c(rgb):
    if isinstance(rgb, str): rgb = bytes.fromhex(rgb.lstrip('#'))
    return np.array(list(rgb), dtype='f')
def mix(a,b,t):
    t = np.clip(t,0,1)[...,None]
    return a*(1-t)+b*t
def smooth(a,b,n):
    t = np.clip((n-a)/(b-a),0,1)
    return t*t*(3-2*t)
def norm(a):
    return (a-a.mean())/max(.00001, a.std())
def noise(w,h,ww=W,hh=H):
    r = rng.normal(size=(int(hh/h)+3,int(ww/w)+3)).astype('f')
    return norm(np.array(Image.fromarray(r).resize((ww,hh),Image.Resampling.BICUBIC)))
def fbm(w,h,n=6,ww=W,hh=H,decay=.58):
    a = np.zeros((hh,ww),'f')
    for i in range(n):
        a += noise(max(w/2**i,1),max(h/2**i,1),ww,hh)*(decay**i)
    return norm(a)
def line_noise(n,rough=.56,ww=W):
    line = np.zeros(ww,'f')
    for i in range(10):
        samples = rng.normal(size=max(4,ww//max(n//(2**i),1))).astype('f')
        line += norm(np.interp(np.linspace(0,len(samples),ww),np.arange(len(samples)),samples,period=len(samples)))*rough**i
    return norm(line)
def pil(a):
    return Image.fromarray(np.uint8(np.clip(a,0,255)))
def asarray(a): return np.array(a).astype('f')
def add(buf, amt, color):
    buf += amt[...,None]*c(color)
def paint(buf,amt,color):
    buf[:] = mix(buf,c(color) if isinstance(color,(str,list,tuple)) else color,amt)
def glow(d,r,p=2):
    return (1+(d/r)**2)**(-p/2)
def gradient(keys,t):
    return np.stack([np.interp(t.ravel(),list(keys),np.array([c(p) for p in keys.values()])[:,channel]).reshape(t.shape) for channel in range(3)],axis=-1).astype('f')

def sky():
    # A twilight scattering gradient with a cobalt zenith, a pink band and warm haze over the lake.
    base = gradient({-15:"101f42",0:"f4ac85",2.8:"c18498",6:"706a9f",10:"374f92",16:"153671",27:"0b1a47",45:"060e2a",55:"050d24"},y)
    buf = np.broadcast_to(base,(H,W,3)).copy()
    gas = fbm(320,120,7)
    add(buf, (gas*.04+.2)*np.exp(-((y-14)/14)**2),[22,37,75])
    add(buf, fbm(90,9,4)*np.exp(-((y-3)/5)**2),[3.5,2,3])
    # Milky ribbon of stars
    way = np.exp(-((y-32-13*np.sin((x-10)*.042)+gas*2.5)/8.5)**2)
    add(buf,way*smooth(-2,2,gas+.55*fbm(32,25,4)),[13,22,47])
    stars = Image.new("RGB",(W,H))
    draw = ImageDraw.Draw(stars)
    for i in range(20500):
        xx,yy=random.randrange(W),random.randrange(H)
        tint=random.choice([(195,212,255),(255,236,194),(184,220,249),(254,250,254)])
        r = random.random()**6
        v = (.1+.9*r)*min(1,max(.0,(45-yy/scale)/12))
        rgb=tuple(int(k*v) for k in tint)
        draw.point((xx,yy),rgb)
        if r>.88:
            draw.line((xx-1,yy,xx+1,yy),fill=tuple(int(k*v*.62) for k in tint))
            draw.line((xx,yy-1,xx,yy+1),fill=tuple(int(k*v*.62) for k in tint))
            draw.point((xx,yy),rgb)
            if r>.985:
                for k in range(1,6):
                    z=tuple(int(k1*v*.60/(k**1.45)) for k1 in tint)
                    draw.point((xx,yy+k),z); draw.point((xx,yy-k),z)
                    if k<4: draw.point((xx+k,yy),z); draw.point((xx-k,yy),z)
    fade = smooth(3,11,y)[...,None]
    buf += (asarray(stars.filter(ImageFilter.GaussianBlur(.46)))+asarray(stars.filter(ImageFilter.GaussianBlur(3.2)))*2.7)*fade
    del gas, way, stars
    # A worn, softly illuminated ivory moon
    mx, my, rad = -10.9, 11.9, 3.74
    d = np.sqrt(((x-mx)*.978)**2+(y-my)**2)
    add(buf,glow(d,5.3,2.45),[99,110,82])
    add(buf,np.exp(-abs(d-rad)*.95),[100,81,46])
    face = np.ones_like(d)
    i1,i2 = int((55-my-rad-1)*scale),int((55-my+rad+1)*scale)
    j1,j2 = int((180+mx-rad-1)*scale),int((180+mx+rad+1)*scale)
    a=fbm(42,39,6,j2-j1,i2-i1,.62)
    value = np.clip(a*.055+.045,0,.20)
    value += smooth(1.4,1.55,a)*.04
    face[i1:i2,j1:j2] -= value
    lunar = mix(c("dca66d"),c("fff9d9"), face*1.12-.13*smooth(rad*.85,rad,d))
    lunar += face[...,None]*c([10,3,2])
    paint(buf,smooth(rad+.045,rad-.035,d),lunar)
    add(buf,np.exp(-abs(d-rad)*8),[17,20,23])
    del lunar,face
    # Torn-edged ribbons of cloud, lit on their lower edges.
    cloud = .9*fbm(275,35,7,decay=.53) + .27*fbm(177,8,5)
    density = smooth(.60,1.6,cloud) * np.exp(-((y-6)/9)**2)*(.35+.65*smooth(3.9,8,d))
    edge = smooth(-.1,1.1,cloud - np.roll(cloud,-7,axis=0))
    tint = mix(c("be758f"),c("19316a"),smooth(3,13,y))
    shine = np.exp(-((y-5)/8)**2)
    paint(buf,density*.82,tint+edge[...,None]*shine[...,None]*c([120,81,62]))
    filaments = smooth(1.4,2.1,fbm(120,6,4))*np.exp(-((y-4.5)/6.3)**2)
    paint(buf,filaments*.6,"ffb784")
    del density,edge,tint,shine,cloud,filaments
    return buf

def fuji(buf):
    # Orthographic rendering of a fluted volcanic cone. Procedural snow is tied to its valleys.
    w, h = 1620, 600
    xs = (np.arange(w)-w/2)/scale
    xc = -1.35
    xp = (xs-xc)/1.12
    peak = 9.32
    def elevation(r):
        t = np.clip(1-np.maximum(0,r-1.12)/31,0,1)
        return (peak+1.75)*t**2.15 - 1.75
    # Height as a function of azimuth and radial distance. Fissures run downhill.
    azimg = fbm(87,38,6,2048,256,.55)
    ravine = np.abs(fbm(22,135,5,2048,256,.49))
    cuts = fbm(7,74,4,2048,256)
    stains = fbm(58,110,6,2048,256)
    p = np.zeros((h,w,3),'f')
    sky1 = 15
    col = np.arange(w)
    prev = np.zeros(w,'f')+h
    prevH = np.zeros(w,'f')
    snowline = line_noise(90,.49,w)
    # Slopes facing the moon have cool ice highlights. Trace the projected ridge front to back.
    for i,z in enumerate(np.linspace(25,-1,1000)):
        r = np.sqrt(xp*xp+z*z)
        phi = np.arctan2(z, xp)
        a = ((phi + .018*np.sin(r*1.1 + phi*4) + .012*np.sin(r*1.85-phi*9))/(2*math.pi)+.5)*2047
        idx=(np.minimum(r*9,255),a)
        def at(layer): return map_coordinates(layer,idx,order=1,mode="wrap")
        field = at(azimg)
        g = at(ravine)
        micro = at(cuts)
        s = at(stains)
        height = elevation(r)+(.16*field+.125*g+.045*micro)*np.clip(r/2,.4,1)+.05*np.sin(r*2+phi*7)
        height -= smooth(2.8,1.1,r)*np.maximum(0,.125*field)
        top = np.minimum(h-1,np.maximum(0,np.rint((sky1-height)*scale))).astype(int)
        slope = np.gradient(height)*scale
        dz = (prevH-height)*38
        light = np.clip((slope*.78+1.2+dz*.16)/np.sqrt(slope*slope+dz*dz+1),0,1)
        amb = np.clip(.44-.035*xp+.09*field+.05*micro+.25*light,0,1)
        bright = np.clip(amb*.6+light*.4,0,1)
        stone = mix(c("233265"),c("6577a4"),bright**1.8)
        ice = mix(c("798ec2"),c("e1eafa"),bright**1.4)
        ice = mix(ice,c("ffe6d7"),(.20+smooth(7.8,9.45,height)*.53)*bright**2)
        amount = smooth(4.7,7.7,height+micro*.32-s*.62 + snowline*.52 + .4*field)
        amount *= (1-smooth(.44,.92,g*.83+abs(micro)*.19+abs(slope)*.10 - (height-6.5)*.36))
        amount = np.maximum(amount,smooth(5.35,7.48,height-s*.4-abs(micro)*.20+field*.2)*.99)
        skin = mix(stone,ice,amount)
        skin = mix(skin,c("f9dedd"),smooth(7.5,9.4,height)*(.42+.36*light))
        skin = mix(skin,c("a98eae"),.62*np.exp(-((height-1.7)/2.5)**2))
        # Only the highest visible point of each projected ray matters.
        for j in range(5):
            row = np.minimum(h-1,top+j)
            valid = row < prev
            p[row[valid],col[valid],:] = skin[valid]
        prev = np.minimum(top,prev)
        prevH = height
    # Fill the mountain below the last projected strip
    yy = sky1 - np.arange(h)[:,None]/scale
    for i in range(1,h):
        mask=(p[i,:,0]==0) & (p[i-1,:,0]>0)
        p[i,mask]=p[i-1,mask]
    alpha = gaussian_filter((p[:,:,0]>0).astype("f"),(.57,.44))
    p = gaussian_filter(p,(.57,.44,0))/np.maximum(alpha[:,:,None],.01)
    t = int((55-sky1)*scale)
    sub = buf[t:t+h, (W-w)//2:(W+w)//2]
    alpha = alpha*smooth(.85,4,yy)
    sub[:] = mix(sub,p,alpha)

def ridges(buf):
    # Overlapping silhouettes, pine silhouettes and atmospheric bands.
    for i,(height,low,hi,width) in enumerate([(4.55,'54568a','bd8da9',138),(3.4,'333f74','907da2',174),(2.5,'1c3564','607098',134),(1.5,'13284f','35507b',105),(.60,'0e2141','2a4764',95)]):
        boundary = height+line_noise(width,.57)*(.98-.09*i)
        boundary += (1.7-.2*i)*smooth(6,30,abs(x))[0]*np.sin(x[0]*.204+i*.77)
        boundary = gaussian_filter1d(boundary,1)
        boundary -= (2-i*.25)*smooth(22,2,abs(x[0]+2))
        boundary += (rng.random(W)-.45)*(.05+i*.026)
        fog = smooth(height+.9,-1.2,y)
        color = mix(c(low),c(hi),fog)
        paint(buf,smooth(-.03,.04,boundary-y),color)
        # Sparse amber flecks of villages strung along the contours
        if i>=2:
            dots=Image.new('RGB',(W,210))
            draw=ImageDraw.Draw(dots)
            top=int(50*scale)
            lights = 40+i*35
            for j in range(lights):
                xx = random.randrange(W)
                level = random.uniform(-1.75,.4)
                xx2=int((55-level)*scale-top)
                for _ in range(random.randrange(6,28)):
                    u,v = int(random.gauss(xx,12)),int(random.gauss(xx2,2.1))
                    tone = random.choice(['#c5723f','#743f26','#ffe9a9','#95959a','#d7985c'])
                    if 0<=u<W and (55-(v+top)/scale)<boundary[u]+.1:
                        draw.point((u,v),tone)
            buf[top:top+210] += asarray(dots)*.74+asarray(dots.filter(ImageFilter.GaussianBlur(2.1)))*1.8
    fade = smooth(-1,-5,y)
    paint(buf,fade,'11223f')

def main():
    if os.environ.get('QUICK') and os.path.exists('.checks/skybase.npy'):
        buf=np.load('.checks/skybase.npy')
    else:
        buf=sky()
        np.save('.checks/skybase.npy',buf)
    fuji(buf)
    ridges(buf)
    add(buf, rng.normal(size=(H,W)).astype('f'),[1.3,1.2,1.1])
    # Blend the seam at the far side, hidden behind the inn.
    for k in range(50):
        wgt = (1-k/50)/2
        twin = buf[:,k].copy()
        buf[:,k] = buf[:,k]*(1-wgt)+buf[:,W-1-k]*wgt
        buf[:,W-1-k] = buf[:,W-1-k]*(1-wgt)+twin*wgt
    image=pil(buf)
    if os.environ.get('QUICK') != '1': image.save('public/art/panorama.webp',quality=93,method=5)
    image.crop((W//2-840,700,W//2+840,1340)).save('.checks/sky.png')
if __name__=='__main__': main()
