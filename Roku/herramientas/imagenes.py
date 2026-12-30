# Dibuja las imágenes de Roku (iconos, avatares por capas, bordes y sombras) a partir de los mismos trazos que usan las otras versiones.
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter
from playwright.sync_api import sync_playwright
A=os.path.dirname(os.path.abspath(__file__)); D=os.path.join(A,'../app/imagenes'); S=os.path.join(A,'../../Samsung/src')
P=json.load(open(S+'/piezas.json')); I=json.load(open(S+'/iconos.json')); os.makedirs(D+'/avatar',exist_ok=True); os.makedirs(D+'/iconos',exist_ok=True)
jobs=[]
for n,d in I.items(): jobs.append((f'iconos/{n}.png',72,f'<svg viewBox="0 0 24 24"><path fill="#fff" d="{d}"/></svg>'))
o=P['one']; g=lambda x,clip='': f'<svg viewBox="0 0 100 100"><defs><clipPath id="r"><circle cx="50" cy="50" r="50"/></clipPath>{clip}</defs><g clip-path="url(#r)"><g transform="translate(50 60) scale(1.12) translate(-50 -60)">{x}</g></g></svg>'
f=lambda d,c='#fff': f'<path d="{d}" fill="{c}"/>'; s=lambda d,w,c='#fff': f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>'
paint=lambda l: ''.join(s(d,w,c) if w else f(d,c) for d,c,w in l); a=lambda n,x: jobs.append((f'avatar/{n}.png',248,x))
a('circulo','<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#fff"/></svg>'); a('camisa',g(f(o['shirt']))); a('cuello',g(f(o['neck']))); a('piel',g(f(o['ears'])+f(o['head'])))
a('ojos',g(''.join(f'<ellipse cx="{x}" cy="48.5" rx="4.3" ry="3.7" fill="#fff"/>' for x in (41.5,58.5)))); a('iris',g(''.join(f'<circle cx="{x}" cy="48.7" r="3.1" fill="#fff"/>' for x in (41.5,58.5))))
a('pupila',g(''.join(f'<circle cx="{x}" cy="48.7" r="1.55" fill="#120C0C"/><circle cx="{x+1.1}" cy="47.5" r=".85" fill="#fff"/>' for x in (41.5,58.5))))
a('cejas',g(s(o['brows'],1.9))); a('nariz',g(s(o['nose'],1.6))); a('boca0',g(s(o['neutral'],1.9))); a('boca1',g(s(o['smile'],2))); a('boca2',g(f(o['mouth'],'#6B1E22')+f(o['teeth'])))
for i,(b,t) in enumerate(P['hair']):
    for k,brim in (('',0),('s',36),('g',39)):
        clip=f'<clipPath id="a"><rect x="13" y="{brim-5}" width="74" height="80" rx="14"/></clipPath><clipPath id="b"><rect x="0" y="{brim}" width="100" height="80"/></clipPath>' if brim else ''
        w=lambda x,c: f'<g clip-path="url(#{c})">{x}</g>' if brim else x
        if b: a(f'atras{i}{k}',g(w(f(b),'a'),clip))
        if t: a(f'pelo{i}{k}',g(w(f(t),'b'),clip))
for n,l in P['wear'].items(): a(n,g(paint(l)))
for n,l in P['rooms'].items(): a('cuarto_'+n,f'<svg viewBox="0 0 100 100"><defs><clipPath id="r"><circle cx="50" cy="50" r="50"/></clipPath></defs><g clip-path="url(#r)">{paint(l)}</g></svg>')
import math
seal=''.join(('L' if i else 'M')+f'{50+50*(.89+.11*math.cos(i/90*math.pi*10))*math.cos(i/90*math.pi):.1f} {50+50*(.89+.11*math.cos(i/90*math.pi*10))*math.sin(i/90*math.pi):.1f}' for i in range(181))+'Z'
jobs.append(('iconos/sello.png',72,f'<svg viewBox="0 0 100 100"><path fill="#fff" d="{seal}"/></svg>'))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome')); g_=b.new_page(viewport=dict(width=300,height=300))
    for n,z,x in jobs:
        g_.set_content(f'<body style="margin:0"><style>svg{{display:block;width:{z}px;height:{z}px}}</style>{x}'); g_.screenshot(path=f'{D}/{n}',omit_background=True,clip=dict(x=0,y=0,width=z,height=z))
    b.close()
# Bordes redondos: imágenes de nueve partes, con sus marcas negras en la orilla
def nine(n,r,fill=None,line=0,corner=None,k=4,fuera=0):
    z=2*r+4; im=Image.new('L',(z*k,z*k),0); d=ImageDraw.Draw(im); d.rounded_rectangle((0,0,z*k-1,z*k-1),r*k,fill=255)
    if line: d.rounded_rectangle((line*k,line*k,z*k-1-line*k,z*k-1-line*k),(r-line)*k,fill=0)
    m=im.resize((z,z),Image.LANCZOS)
    if corner: m=Image.eval(m,lambda v:255-v)
    c=corner or (255,255,255); q=Image.new('RGBA',(z,z),c+(0,)); q.putalpha(m); f=Image.new('RGBA',(z+2,z+2),(0,0,0,0)); f.paste(q,(1,1)); px=f.load()
    for i in (r+1,r+2,r+3,r+4): px[i,0]=px[0,i]=(0,0,0,255)
    for i in range(1+fuera,z+1-fuera): px[i,z+1]=px[z+1,i]=(0,0,0,255)
    f.save(f'{D}/{n}.9.png',optimize=True)
INK=(11,13,20)
nine('r40',40); nine('r24',24); nine('r48',48); nine('r52',52); nine('marco',32,line=6,fuera=9); nine('marco48',48,line=5); nine('esquina',24,corner=INK); nine('borde',28,line=3)
ring=Image.new('L',(204*4,204*4),0); ImageDraw.Draw(ring).ellipse((0,0,815,815),outline=255,width=20); r2=Image.new('RGBA',(204,204),(255,255,255,0)); r2.putalpha(ring.resize((204,204),Image.LANCZOS)); r2.save(D+'/aro.png',optimize=True)
hole=Image.new('L',(176*4,176*4),255); ImageDraw.Draw(hole).ellipse((0,0,703,703),fill=0); h2=Image.new('RGBA',(176,176),INK+(0,)); h2.putalpha(hole.resize((176,176),Image.LANCZOS)); h2.save(D+'/hoyo.png',optimize=True)
def grad(n,w,h,fn,c=INK):
    im=Image.new('RGBA',(w,h)); px=im.load()
    for y in range(h):
        for x in range(w): px[x,y]=c+(max(0,min(255,round(255*fn(x/(w-1),y/(h-1))))),)
    im.save(f'{D}/{n}.png',optimize=True)
def pts(v,l):
    for (a,x),(b,y) in zip(l,l[1:]):
        if v<=b: return x+(y-x)*(v-a)/(b-a) if b>a else y
    return l[-1][1]
over=lambda a,b: a+b*(1-a)
grad('velo',480,212,lambda x,y: over(pts(x,[(0,.94),(.38,.62),(.72,0),(1,0)]),pts(y,[(0,.18),(.25,0),(.55,0),(1,1)])))
grad('abajo',8,128,lambda x,y:y); grad('rango',95,95,lambda x,y:.8*max(0,1-(x+y)/1.05),(0,0,0)); grad('tarjeta',8,64,lambda x,y:.7*max(0,(y-.45)/.55),(0,0,0))
grad('reproductor',8,270,lambda x,y:pts(y,[(0,.5),(.3,0),(.52,0),(1,.9)]),(0,0,0))
glow=Image.new('RGBA',(480,270)); px=glow.load()
for y in range(270):
    for x in range(480):
        t=min(1,math.hypot(x-75,y-50)/375); px[x,y]=tuple(round(p+(q-p)*t) for p,q in zip((42,31,92),INK))+(255,)
glow.convert('RGB').save(D+'/entrada.png',optimize=True)
luna=Image.open(S+'/../app/luna.png').convert('RGBA'); mk=Image.new('L',(1344,1344),0); ImageDraw.Draw(mk).rounded_rectangle((0,0,1343,1343),320,fill=255); luna.putalpha(mk.resize(luna.size,Image.LANCZOS)); luna.resize((168,168),Image.LANCZOS).save(D+'/luna.png',optimize=True); luna.resize((52,52),Image.LANCZOS).save(D+'/luna52.png',optimize=True); Image.open(S+'/../app/manzana.png').convert('RGBA').resize((44,44),Image.LANCZOS).save(D+'/manzana.png',optimize=True)
ban=Image.open(A+'/../../Tele/app/src/main/res/drawable-xhdpi/banner.png').convert('RGB')
def fit(w,h):
    k=max(w/ban.width,h/ban.height); q=ban.resize((round(ban.width*k),round(ban.height*k)),Image.LANCZOS); x=(q.width-w)//2; y=(q.height-h)//2; return q.crop((x,y,x+w,y+h))
fit(540,405).save(D+'/icono_fhd.png',optimize=True); fit(290,218).save(D+'/icono_hd.png',optimize=True)
sp=Image.new('RGB',(1920,1080),INK); z=300; l=luna.resize((z,z),Image.LANCZOS); sp.paste(l,((1920-z)//2,(1080-z)//2),l); sp.save(D+'/inicio.png',optimize=True)
