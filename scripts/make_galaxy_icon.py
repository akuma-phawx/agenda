"""Render Nova's galaxy app icon (1024 px master + maskable). Usage: python3 scripts/make_galaxy_icon.py
Needs: pip install cairocffi opencv-python-headless numpy pillow. Writes full.png / maskable.png next to the cwd;
the PWA sizes in public/ were cut from these (rounded 192/512/favicon, full-bleed apple-touch, maskable 512)."""
import math, random, sys, numpy as np, cairocffi as cairo, cv2
random.seed(11); np.random.seed(11)
S = 1024
def render(scale_galaxy=1.0):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S); c = cairo.Context(surf)
    g = cairo.RadialGradient(S*.5, S*.45, 0, S*.5, S*.5, S*.75)
    g.add_color_stop_rgb(0, 0x26/255, 0x12/255, 0x5a/255); g.add_color_stop_rgb(.55, 0x12/255, 0x08/255, 0x34/255); g.add_color_stop_rgb(1, 0x07/255, 0x04/255, 0x1a/255)
    c.set_source(g); c.paint()
    # nebula wisps
    for (x,y,r,col,a) in [(.28,.30,.42,(0.48,0.30,1.0),.35),(.76,.74,.38,(1.0,0.48,0.19),.22),(.75,.22,.3,(0.84,0.31,0.78),.18)]:
        rg = cairo.RadialGradient(S*x,S*y,0,S*x,S*y,S*r); rg.add_color_stop_rgba(0,*col,a); rg.add_color_stop_rgba(1,*col,0)
        c.set_source(rg); c.paint()
    # background stars
    for _ in range(260):
        x,y=random.random()*S,random.random()*S; r=random.random()*1.8+.4
        c.set_source_rgba(1,1,1,random.random()*.7+.2); c.arc(x,y,r,0,6.283); c.fill()
    base = np.ndarray((S,S,4),np.uint8,surf.get_data()).copy()
    # galaxy particles on separate layer
    gs = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S); gc = cairo.Context(gs)
    cx, cy, R = S/2, S/2, S*.40*scale_galaxy
    tilt=.62; rot=-0.5
    def col(t):
        stops=[(0,(1,.95,1)),(.35,(.72,.52,1)),(.7,(1,.55,.45)),(1,(1,.6,.22))]
        for (t0,c0),(t1,c1) in zip(stops,stops[1:]):
            if t<=t1:
                k=(t-t0)/(t1-t0); return tuple(a+(b-a)*k for a,b in zip(c0,c1))
        return stops[-1][1]
    for i in range(16000):
        t = random.random()**0.6
        arm = i % 2
        a = arm*math.pi + t*6.6 + random.gauss(0,.42*(1-t*.45))
        r = t*R + random.gauss(0, R*.04)
        x0, y0 = math.cos(a)*r, math.sin(a)*r*tilt
        x = cx + x0*math.cos(rot) - y0*math.sin(rot); y = cy + x0*math.sin(rot) + y0*math.cos(rot)
        cr,cg,cb = col(min(1,t))
        gc.set_source_rgba(cr,cg,cb,(1-t*.55)*random.uniform(.35,.95))
        gc.arc(x,y,random.uniform(.7,2.2)*(1.15-t*.45),0,6.283); gc.fill()
    # core
    core = cairo.RadialGradient(cx,cy,0,cx,cy,R*.30)
    core.add_color_stop_rgba(0,1,.98,1,.95); core.add_color_stop_rgba(.2,.9,.78,1,.6); core.add_color_stop_rgba(.6,.6,.38,1,.18); core.add_color_stop_rgba(1,.5,.3,1,0)
    gc.set_source(core); gc.arc(cx,cy,R*.30,0,6.283); gc.fill()
    gal = np.ndarray((S,S,4),np.uint8,gs.get_data()).copy()
    # glow: blur at quarter size
    small = cv2.resize(gal,(S//4,S//4),interpolation=cv2.INTER_AREA)
    glow = cv2.resize(cv2.GaussianBlur(small,(0,0),9),(S,S),interpolation=cv2.INTER_LINEAR)
    glow2 = cv2.resize(cv2.GaussianBlur(small,(0,0),3),(S,S),interpolation=cv2.INTER_LINEAR)
    out = base[...,:3].astype(np.int32)
    for layer,w in [(glow,1.1),(glow2,0.7),(gal,0.95)]:
        out += (layer[...,:3].astype(np.int32)*w).astype(np.int32)
    out = np.clip(out,0,255).astype(np.uint8)
    return cv2.cvtColor(out, cv2.COLOR_BGRA2RGBA if False else cv2.COLOR_BGR2RGB)  # cairo is BGRA
import PIL.Image as Image
full = render(1.0); Image.fromarray(full).save('full.png')
mask = render(0.78); Image.fromarray(mask).save('maskable.png')
