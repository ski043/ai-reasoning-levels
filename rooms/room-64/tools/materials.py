"""Original wood, fabrics, paper and ceramic surface studies for the suite."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import map_coordinates, gaussian_filter
import math, random
random.seed(982)
rng = np.random.default_rng(3120)
PI = math.pi
def save(a, name, quality=90):
    img = a if isinstance(a, Image.Image) else Image.fromarray(np.uint8(np.clip(a,0,255)))
    img.save("public/art/"+name+".webp",quality=quality,method=5)
def rgb(col):
    return np.array(list(bytes.fromhex(col.replace('#',''))),'f')
def circle01(n):
    return (np.sin(n*PI*2)+1)*.5
def noise(x,y,i,j):
    vals=rng.normal(size=(j,i)).astype('f')
    return map_coordinates(vals,[y*j,x*i],order=3,mode='grid-wrap')
def mix(a,b,t):
    k=np.clip(t[...,None],0,1)
    return a*(1-k)+b*k
def xy(n,m=None):
    m=m or n
    y,x=np.indices((m,n),dtype='f')
    return x/n,y/m
def paper(w,h):
    x,y=xy(w,h)
    broad=noise(x,y,9,11)*3+noise(x,y,32,32)*2
    thin=noise(x,y,4,180)*1.7+noise(x,y,270,12)*1.5
    fiber=noise(x,y,145,270)*3+noise(x,y,33,199)*1.3
    return broad+thin+fiber+rng.normal(size=x.shape)*5
def wood():
    x,y=xy(1536,768)
    drift=noise(x,y,3,5)*.025+noise(x,y,2,25)*.004+noise(x,y,6,11)*.005
    drift+=noise(x,y,9,45)*.0007+noise(x,y,18,132)*.0005
    tube = y + drift
    band=noise(x,tube,3,76)*8+noise(x,tube,2,10)*14
    fibers=noise(x,tube,10,550)*10+noise(x,tube,5,198)*6
    fleck = noise(x,tube,95,576)
    rings=(circle01(tube*32+noise(x,y,1,8)*1.25)**7)*9
    pores = np.power(np.clip(-fleck/2.2,0,1),4)*42
    grain = noise(x,tube,52,12)*1.5+noise(x,tube,33,140)*3
    lines = noise(x,tube,34,540)*3 + rng.normal(size=x.shape)*3
    tone = band + fibers + grain - rings - pores + lines
    wood = rgb('c78a59')+tone[...,None]*np.array([1.05,1.03,.86])
    save(wood,'cedar',88)

def mats():
    x,y=xy(1024)
    a,b=np.mod(x*16,1),np.mod(y*140,1)
    warp = (.5+.5*np.cos(2*PI*y*140 + noise(x,y,9,50)*.36))**2
    weft = ((np.cos(2*PI*x*16)+1)*.5)**72
    tint = noise(x,y,16,140)*6+noise(x,y,5,128)*7+noise(x,y,30,7)*3
    light = 4+warp*12-(1-warp)**6*13 - weft*32*(circle01(y*70 + .02)>.25)
    light += tint+noise(x,y,64,300)*5+rng.normal(size=x.shape)*4
    save(rgb('e8cd93')+light[...,None],'reed',91)
    x,y=xy(512)
    vertical = (np.cos(x*PI*412))**3
    horizontal = np.cos(y*PI*468)**3
    weave = (vertical+horizontal)*10 + vertical*horizontal*23
    weave += noise(x,y,16,236)*6+noise(x,y,222,8)*6
    weave += noise(x,y,19,20)*2 + rng.normal(size=x.shape)*9
    save(rgb('edebe1')+weave[...,None],'linen',90)
    save(rgb('f5efe5')+paper(768,768)[...,None],'paper',82)
    glaze = noise(x,y,4,6)*8+noise(x,y,12,260)*3+noise(x,y,18,218)*2
    glaze += noise(x,y,90,90)*4+np.clip(noise(x,y,171,130)-1.65,0,1)*62
    glaze += np.clip(-noise(x,y,149,222)-1.72,0,1)*(-75)
    save(rgb('dfdcd4')+glaze[...,None],'glaze',88)

# Japanese patterns are drawn as continuous repeats, with two-tone silk and woven gold thread.
def textile(im,name):
    x,y=xy(*im.size)
    weave=np.sin(PI*(x*im.width*.66+y*im.height*.5))*4+rng.normal(size=x.shape)*5
    sheen=noise(x,y,3,4)*5+noise(x,y,47,5)*1.4
    save(np.array(im)+(weave+sheen)[...,None],name,92)
def waves():
    n=1024
    im=Image.new('RGB',(n,n),'#92272a')
    dr=ImageDraw.Draw(im)
    p=128
    for j in range(-2,19):
        yy=j*p/2
        for i in range(-1,10):
            xx=(i+j%2*.5)*p
            for k, r in enumerate([94,85,74,63,52,41,30,19,8]):
                dr.ellipse((xx-r,yy-r,xx+r,yy+r),fill=['#ac2931','#981522','#ac2130'][j%3],outline=['#f2b663','#d84d44','#e5784b','#d45b44','#e79552','#c54239','#f4c77a','#eb8447','#ed9149'][k],width=3 if k in (0,6) else 2)
    textile(im,'waves')

def hemp():
    n,h=1024,886
    im=Image.new('RGB',(n,h),'#1f2d3b')
    dr=ImageDraw.Draw(im)
    r=128
    for j in range(-1,10):
        for i in range(-1,10):
            x,y=(i+(j%2)*.5)*r,j*h/8
            tri=[(x,y),(x-r/2,y+h/8),(x+r/2,y+h/8)]
            for sign in [-1,1]:
                tri=[(x,y),(x-r/2,y+sign*h/8),(x+r/2,y+sign*h/8)]
                m=(x,y+sign*h/12)
                dr.polygon(tri,outline='#c49b60',width=2)
                for v in tri:
                    dr.line([m,v],fill='#918465',width=3)
                for k in range(3):
                    v,w=tri[k],tri[(k+1)%3]
                    dr.line([m,((v[0]+w[0])/2,(v[1]+w[1])/2)],fill='#655951',width=1)
    textile(im,'hemp')

def blossom(dr,x,y,r,phase,base,line):
    def vec(angle,rr):
        return x+rr*math.cos(angle),y+rr*math.sin(angle)
    petals=5
    for i in range(petals):
        a=phase+2*PI*i/petals
        points=[]
        for t in np.arange(0,PI*2,.09):
            points.append(vec(a+math.sin(t)*.59,r*(.60-.40*math.cos(t)-.19*math.exp(-((t-PI)*6)**2))))
        dr.polygon(points,fill=base,outline=line,width=2)
        for k in range(3):
            v=vec(a+(k-1)*.26,r*.49)
            dr.line([(x,y),v],fill=line,width=2)
            dr.ellipse((v[0]-2,v[1]-2,v[0]+2,v[1]+2),fill=line)
    dr.ellipse((x-r*.14,y-r*.14,x+r*.14,y+r*.14),fill=line)
def plum():
    im=Image.new('RGB',(1024,1024),'#ad1e25')
    dr=ImageDraw.Draw(im)
    for j in range(-1,6):
        for i in range(-1,6):
            x,y=256*(i+j%2*.5),j*256
            for a in range(8):
                dr.arc([x-223+a*8,y-223+a*8,x+223-a*8,y+223-a*8],0,360,fill='#bd3933',width=2)
    for j in range(-1,6):
        for i in range(-1,6):
            x,y=256*(i+j%2*.5),j*256
            blossom(dr,x,y,108,.2+j*.66,'#981421','#f2bb6f')
            blossom(dr,x+89,y+96,49,.2+j*.66,'#efa74d','#b22924')
            blossom(dr,x+8,y+149,37,.9,'#941522','#f1c276')
    textile(im,'plum')

def lantern():
    x,y=xy(512)
    rib=(circle01(y*36)**34)*.40
    wire=(circle01(x*10)**16)*.085
    glow=(np.maximum(np.sin(y*PI),0)**.5)
    light=mix(rgb('ba5a24'),rgb('fff4c8'),glow)
    light*= (1-rib-wire)[...,None]
    save(light+paper(512,512)[...,None],'lantern',95)

def clouds():
    im=Image.new('RGB',(1024,1024),'#f0e1ca')
    dr=ImageDraw.Draw(im)
    for j in range(-1,7):
        for i in range(-1,6):
            x,y=256*(i+j%2*.5),j*171
            for r in (84,72,60,48):
                dr.arc((x-r,y-r,x+r,y+r),149,388,fill='#b89e7f',width=3)
            for r in (71,59,47):
                dr.arc((x+73-r,y+30-r,x+73+r,y+30+r),169,370,fill='#b89e7f',width=2)
            dr.line((x-92,y+29,x+163,y+29),fill='#b89e7f',width=4)
            dr.line((x-178,y+38,x+34,y+38),fill='#b89e7f',width=2)
            dr.line((x+44,y+38,x+129,y+38),fill='#b89e7f',width=2)
    textile(im,'clouds')
if __name__=='__main__':
    wood();mats();waves();hemp();plum();lantern();clouds()
