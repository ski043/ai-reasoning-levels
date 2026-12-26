"""Ink panels. Splines, brush marks, needles, feathers and gold leaf are drawn from scratch."""
from PIL import Image, ImageDraw, ImageFilter
from materials import xy, paper, save, rgb, noise, mix
import random, math, numpy as np
from math import sin,cos,pi
from scipy.interpolate import splprep,splev

random.seed(14217)
def spline(points,closed=False,step=38):
    if closed: points=points+[points[0]]
    x,y=zip(*points)
    tck,u=splprep([x,y],s=0,per=closed,k=min(3,len(points)-1))
    xs,ys=list(splev(np.linspace(0,1,step),tck))
    return list(zip(xs,ys))

# Crane in banking flight. Coordinates use a natural size of 380 x 300 at scale 1.
def crane(d,x,y,scale,angle,pose,flip=False):
    def t(u,v):
        u=(-u if flip else u)*scale; v*=scale
        return (x+u*cos(angle)-v*sin(angle),y+v*cos(angle)+u*sin(angle))
    def line(p,color,width=1):
        d.line([t(*v) for v in spline(p)],fill=color,width=max(1,int(width*scale)))
    def shape(p,color,edge=None):
        d.polygon([t(*v) for v in spline(p,True,80)],fill=color,outline=edge)
    def disk(u,v,r,col):
        cx,cy=t(u,v)
        d.ellipse((cx-r*scale,cy-r*scale,cx+r*scale,cy+r*scale),fill=col)
    ink='#131924'
    shape([(-57,7),(-91,9),(-104,17),(-75,26),(-14,22)],ink)
    for j in range(2):
        line([(-62,15+j*6),(-126,31+j*5),(-188,48+j*9)],ink,4)
        line([(-175,45+j*9),(-206,49+j*10)],ink,2)
    # far wing, copper gray tips
    shape([(-66,10),(-92,54*pose),(-122,93*pose),(-79,78*pose),(-35,58*pose),(16,9)],'#bbc0b5')
    for i in range(10):
        l=(-115+4.0*i,90*pose-i*3*pose)
        line([(-66,16),(-100+i*4,69*pose-i*3*pose),l],'#26303a',4)
    # body and long black throat
    shape([(-86,13),(-62,3),(-29,-12),(21,-17),(49,-12),(90,-8),(114,-17),(124,-13),(96,1),(43,5),(12,19),(-31,28),(-70,21)],'#f5efdb')
    shape([(59,-10),(104,-13),(131,-28),(146,-30),(144,-19),(131,-19),(103,-1),(61,4)],ink)
    shape([(80,-11),(108,-16),(130,-33),(146,-34),(144,-29),(129,-27),(99,-10)],'#f8f0d9')
    shape([(128,-33),(139,-38),(151,-33),(146,-30)],'#d22d1e')
    d.polygon([t(147,-32),t(205,-33),t(148,-25)],fill='#b89156')
    line([(147,-28),(202,-32)],ink,1.25)
    disk(141,-26,2.4,'#fcd068');disk(141,-26,1.2,ink)
    # Lifted wing, hand-ruled primary feathers.
    shape([(19,0),(-2,-80),(-48,-127),(-138,-190),(-123,-134),(-123,-87),(-100,-39),(-54,5)],'#f3eddb','#c1b9a9')
    for j in range(16):
        t0=j/15
        a=(-13-31*t0,-68+78*t0)
        b=(-151+47*t0,-207+171*t0)
        q=(-98-26*sin(t0*pi),-130+104*t0)
        shape([a,(q[0]+8,q[1]-7),b,(q[0]-2,q[1]+10)],ink if j<9 else '#f4ecd8','#a59980')
        line([a,q,(b[0]+4,b[1]+3)],'#ad9b81',.8)
    for i in range(13):
        t0=i/12
        a=(-9,-57+53*t0); b=(-85+28*t0,-123+t0*115)
        q=((a[0]+b[0])/2+3,(a[1]+b[1])/2-6)
        shape([a,q,b,(q[0]-8,q[1]+9)],'#f8f3de','#baac94')
    for i in range(12):
        line([(9-i*3,1),(2-i*4,5),(-10-i*4,6+i)],'#c5b69d',1.6)

def pine(d,points,width=38):
    deep='#0a171e'
    p=spline(points,step=120)
    for j,(a,b) in enumerate(zip(p,p[1:])):
        w=max(2,int((1-j/126)*width))
        d.line([a,b],fill=deep,width=w)
        d.line([(a[0]+2,a[1]-w*.35),(b[0]+2,b[1]-w*.35)],fill='#765535',width=2)
    for i in range(30,117,15):
        ox,oy=p[i]; size=random.uniform(45,115)
        x=ox+random.uniform(-size,size);y=oy-random.uniform(30,135)
        d.line([(ox,oy),((x+ox)/2+7,oy-31),(x,y)],fill=deep,width=5)
        for k in range(6):
            a=random.uniform(-.84,.84)
            x1,y1=x+size*a,y-(1-abs(a))*size*.46+random.uniform(-12,12)
            r=random.uniform(.19,.54)*size
            d.line([(x,y),(x1,y1)],fill=deep,width=3)
            d.ellipse((x1-r,y1-r*.56,x1+r,y1+r*.43),fill=random.choice(['#102730','#0d1e22','#172d2c']))
            for j in range(75):
                angle=random.uniform(-pi*.99,-pi*.01)
                length=random.uniform(.36,1.21)*r
                u=x1+length*cos(angle)
                v=y1+length*sin(angle)*.62
                d.line([(x1,y1),(u,v)],fill=random.choice([deep,'#c49b57','#3e5344','#233732']),width=1)

def screen():
    w,h=2048,1024
    x,y=xy(w,h)
    a=paper(w,h)
    r=noise(x,y,8,8)
    bg=mix(rgb('1b3545'),rgb('071921'),y*.85+r*.1)
    im=Image.fromarray(np.uint8(np.clip(bg+(a*.58)[...,None],0,255)))
    dr=ImageDraw.Draw(im)
    # leaf squares in the sun
    cx,cy,rd=1415,478,385
    mask=Image.new('L',(w,h))
    ImageDraw.Draw(mask).ellipse((cx-rd,cy-rd,cx+rd,cy+rd),fill=255)
    leaf=mix(rgb('b47837'),rgb('f7ce77'),1-y+r*.16)
    leaf+=a[...,None]*1.2
    leaf+=np.repeat(np.repeat(np.random.default_rng(56).normal(size=(16,32)),64,axis=0),64,axis=1)[...,None]*6
    im.paste(Image.fromarray(np.uint8(np.clip(leaf,0,255))),mask=mask)
    dr.ellipse((cx-rd-10,cy-rd-10,cx+rd+10,cy+rd+10),outline='#c99249',width=3)
    for _ in range(860):
        u=random.randrange(w);v=random.randrange(h)
        r=random.choice([1,2,3])
        dr.rectangle((u-r,v-r,u+r,v+r),fill=random.choice(['#ac6c38','#e3ab56','#f2c686']))
    # Distant, copper-edged hills
    for k,col in enumerate(['#47535a','#303e45','#14232d','#0b1820']):
        q=[]
        for i in range(-2,41):
            xx=i*w/38
            y0=651+k*90+95*math.sin(i*.35+k*.8)+random.uniform(-25,24)
            q.append((xx,y0))
        ridge=spline(q,step=540)
        dr.polygon(ridge+[(w,h),(0,h)],fill=col)
        dr.line(ridge,fill='#c59250',width=2)
        for j in range(6):
            dr.line([(u,v+j*5+10) for u,v in ridge],fill=['#73604a','#373934'][j%2],width=1)
    for u,v,length in [(30,128,640),(647,265,400),(1495,201,619),(256,703,483),(1295,741,570),(773,564,270)]:
        for i in range(4):
            a1=u+random.randrange(0,92);b=u+length-random.randrange(0,125);c=v+11*i
            dr.rounded_rectangle((a1,c,b,c+6),3,fill='#d9a95b')
    pine(dr,[(-40,754),(48,608),(156,536),(306,497),(469,341),(654,326)],71)
    pine(dr,[(28,644),(202,677),(402,620),(651,625),(720,559)],38)
    pine(dr,[(2122,990),(1941,796),(1830,725),(1583,774),(1393,751)],65)
    pine(dr,[(2088,818),(2010,490),(1900,435),(1640,398)],50)
    crane(dr,888,470,.70,-.37,.99,True)
    crane(dr,1190,547,1.25,-.17,1.32,True)
    crane(dr,1556,389,1.20,.23,.78,True)
    # weathering on top
    final=np.array(im)+paper(w,h)[...,None]*.84
    save(final,"cranes",94)
    Image.fromarray(np.uint8(np.clip(final,0,255))).resize((1024,512)).save('.checks/cranes.png')

def scroll():
    # Individual ink strokes. 月見 means moon viewing.
    w,h=512,1536
    a=paper(w,h)
    im=Image.fromarray(np.uint8(np.clip(rgb('ebd8b3')+a[...,None],0,255)))
    d=ImageDraw.Draw(im)
    d.ellipse((88,135,424,471),fill="#ca4933")
    def brush(p,widths):
        q=spline(p,False,90)
        stroke=np.interp(np.linspace(0,1,len(q)),np.linspace(0,1,len(widths)),widths)
        for i,(x,y) in enumerate(q):
            r=stroke[i]*.5*random.uniform(.9,1.1)
            d.ellipse((x-r,y-.73*r,x+r,y+.73*r),fill='#192125')
            if i%3==0 and i>0:d.line([(q[i-1][0]+r,q[i-1][1]),(x+r+3,y)],fill='#4c3c30',width=2)
    brush([(161,315),(169,408),(155,545),(124,631),(69,702)],[18,39,35,23,1])
    brush([(150,321),(245,311),(328,300),(350,316),(346,572),(340,682),(267,648)],[4,34,38,33,49,1])
    brush([(169,432),(236,421),(307,411)],[8,27,11])
    brush([(155,536),(231,524),(308,517)],[7,32,12])
    brush([(148,788),(159,921),(161,1019)],[13,29,22])
    brush([(154,797),(301,777),(342,787),(328,1005)],[5,33,36,23])
    for j in range(3):brush([(168,869+68*j),(244,857+69*j),(324,850+69*j)],[9,28,18])
    brush([(219,1004),(204,1081),(150,1151),(77,1199)],[32,35,20,1])
    brush([(273,1000),(267,1128),(279,1163),(351,1165),(403,1145),(388,1085)],[27,37,32,19,1])
    d.rectangle((353,1263,421,1335),fill='#aa3824')
    d.rectangle((359,1269,415,1329),outline='#efd4a4',width=3)
    for j in range(4):
        d.line([(365+10*j,1275),(365+10*j,1307),(371+10*j,1319)],fill='#efd4a4',width=3)
    save(np.array(im)+paper(w,h)[...,None]*.65,'scroll',92)
if __name__=='__main__':screen();scroll()
