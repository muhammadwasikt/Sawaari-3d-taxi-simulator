import os;HERE=os.path.dirname(os.path.abspath(__file__))+'/'
import bpy,bmesh,math,sys,numpy as np
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
C=bpy.context;D=bpy.data
def mat(n,c,r=.5,m=0,coat=0,alpha=1,trans=0,noise=0,emit=0):
    M=D.materials.new(n);M.use_nodes=True;b=M.node_tree.nodes['Principled BSDF'];b.inputs['Base Color'].default_value=(*c,1);b.inputs['Roughness'].default_value=r;b.inputs['Metallic'].default_value=m;b.inputs['Coat Weight'].default_value=coat;b.inputs['Coat Roughness'].default_value=.08
    if trans:b.inputs['Transmission Weight'].default_value=trans;b.inputs['IOR'].default_value=1.45
    if emit:b.inputs['Emission Color'].default_value=(*c,1);b.inputs['Emission Strength'].default_value=emit
    if noise:
        t=M.node_tree;n1=t.nodes.new('ShaderNodeTexNoise');n1.inputs['Scale'].default_value=noise;bp=t.nodes.new('ShaderNodeBump');bp.inputs['Strength'].default_value=.12;t.links.new(n1.outputs['Fac'],bp.inputs['Height']);t.links.new(bp.outputs['Normal'],b.inputs['Normal'])
    return M
def dust(M,top=.62,amt=.75):
    t=M.node_tree;L=t.links;b=t.nodes['Principled BSDF'];g=t.nodes.new('ShaderNodeNewGeometry');s=t.nodes.new('ShaderNodeSeparateXYZ');L.new(g.outputs['Position'],s.inputs[0]);r=t.nodes.new('ShaderNodeMapRange');r.inputs[1].default_value=.12;r.inputs[2].default_value=top;r.inputs[3].default_value=1;r.inputs[4].default_value=.05;L.new(s.outputs['Z'],r.inputs[0])
    n=t.nodes.new('ShaderNodeTexNoise');n.inputs['Scale'].default_value=7;n.inputs['Detail'].default_value=9;n.inputs['Roughness'].default_value=.7;L.new(g.outputs['Position'],n.inputs['Vector']);c=t.nodes.new('ShaderNodeMapRange');c.inputs[1].default_value=.35;c.inputs[2].default_value=.75;L.new(n.outputs[0],c.inputs[0]);m=t.nodes.new('ShaderNodeMath');m.operation='MULTIPLY';L.new(r.outputs[0],m.inputs[0]);L.new(c.outputs[0],m.inputs[1]);k=t.nodes.new('ShaderNodeMath');k.operation='MULTIPLY';k.inputs[1].default_value=amt;L.new(m.outputs[0],k.inputs[0])
    x=t.nodes.new('ShaderNodeMix');x.data_type='RGBA';x.inputs[6].default_value=b.inputs['Base Color'].default_value;x.inputs[7].default_value=(.30,.245,.18,1);L.new(k.outputs[0],x.inputs[0]);L.new(x.outputs[2],b.inputs['Base Color']);q=t.nodes.new('ShaderNodeMix');q.inputs[2].default_value=b.inputs['Roughness'].default_value;q.inputs[3].default_value=.9;L.new(k.outputs[0],q.inputs[0]);L.new(q.outputs[0],b.inputs['Roughness'])
def lin(h):return tuple((v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4) for v in(int(h[i:i+2],16)/255 for i in(0,2,4)))
BLACK=mat('black',lin('050506'),.2,0,.6);YEL=mat('paint',lin('ff9d00'),.3,0,.6);CLOTH=mat('cloth',lin('4c423d'),.88,noise=260);RUB=mat('rubber',lin('17181a'),.85);STEEL=mat('steel',lin('a4a8ad'),.42,.75);CHR=mat('chrome',lin('d8dade'),.12,1);DARK=mat('inner',lin('1d1d1f'),.8);RED=mat('seat',lin('7a1210'),.42,noise=90);SEATB=mat('seatblack',lin('1c1c1e'),.5,noise=90);TUBE=mat('tube',lin('2a2b2d'),.45,.4);GLASS=mat('glass',lin('dfe8ea'),.02,trans=1);LENS=mat('lens',(1,1,1),.03,trans=1);RL=mat('lamp_red',lin('b01008'),.15,coat=1);AM=mat('lamp_amber',lin('ff7a00'),.15,coat=1);WH=mat('plate',lin('e9e9e4'),.5);BULB=mat('reflector',lin('e8ebee'),.16,1)
dust(BLACK,.42,.30);dust(RUB,.5,.45);dust(STEEL,.6,.6);dust(CLOTH,2.4,.18);dust(DARK,.5,.35);dust(TUBE,.7,.5)
def obj(n,vs,fs,m,smooth=True):
    me=D.meshes.new(n);me.from_pydata([tuple(v) for v in vs],[],fs);me.validate();o=D.objects.new(n,me);C.collection.objects.link(o);me.materials.append(m)
    if smooth:
        for p in me.polygons:p.use_smooth=True
    return o
def act(o):
    bpy.ops.object.select_all(action='DESELECT');o.select_set(True);C.view_layer.objects.active=o
def mod(o,t,ap=True,**k):
    m=o.modifiers.new(t,t)
    for a,b in k.items():setattr(m,a,b)
    if ap:act(o);bpy.ops.object.modifier_apply(modifier=m.name)
    return m
def smooth(o,a=35):act(o);bpy.ops.object.shade_smooth_by_angle(angle=math.radians(a))
def box(n,c,s,m,bev=.01,seg=3):
    bpy.ops.mesh.primitive_cube_add(size=1,location=c);o=C.object;o.name=n;o.scale=s;act(o);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(m)
    if bev:mod(o,'BEVEL',width=bev,segments=seg,limit_method='NONE')
    smooth(o);return o
def cyl(n,c,r,d,m,ax='z',v=48,bev=0):
    rot={'z':(0,0,0),'x':(0,math.pi/2,0),'y':(math.pi/2,0,0)}[ax];bpy.ops.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=d,location=c,rotation=rot);o=C.object;o.name=n;o.data.materials.append(m);act(o);bpy.ops.object.transform_apply(location=False,rotation=True,scale=False)
    if bev:mod(o,'BEVEL',width=bev,segments=3,limit_method='ANGLE')
    smooth(o);return o
def tube(n,pts,r,m,cyc=False,res=6,poly=False):
    c=D.curves.new(n,'CURVE');c.dimensions='3D';c.bevel_depth=r;c.bevel_resolution=4;c.resolution_u=res;s=c.splines.new('POLY' if poly else 'BEZIER')
    if poly:
        s.points.add(len(pts)-1)
        for p,q in zip(s.points,pts):p.co=(*q,1)
    else:
        s.bezier_points.add(len(pts)-1)
        for p,q in zip(s.bezier_points,pts):p.co=q;p.handle_left_type=p.handle_right_type='AUTO'
    s.use_cyclic_u=cyc;o=D.objects.new(n,c);C.collection.objects.link(o);c.materials.append(m);act(o);bpy.ops.object.convert(target='MESH');o=C.object
    for p in o.data.polygons:p.use_smooth=True
    return o
def cut(o,k,op='DIFFERENCE'):
    n0=len(o.data.vertices);keep=o.data.copy()
    for sv in('EXACT','MANIFOLD','FLOAT'):
        try:mod(o,'BOOLEAN',object=k,operation=op,solver=sv)
        except Exception as e:print('  boolean',sv,e);o.modifiers.clear();continue
        n=len(o.data.vertices)
        if n>n0*.35 and n!=n0:break
        print('  retry',o.name,sv,n0,n);o.data=keep.copy()
    D.objects.remove(k)
def outw(o,c):
    act(o);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.remove_doubles(threshold=.0003);bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT')
    s=sum((p.center-Vector(c)).dot(p.normal)*p.area for p in o.data.polygons)
    if s<0:o.data.flip_normals()
def S(a,b,x):t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
I=np.interp
# ---------- cab front: one lofted skin
zz=[.24,.27,.32,.40,.60,.80,1.0,1.15,1.35,1.58,1.62]
W=lambda z:I(z,zz,[.50,.548,.578,.597,.608,.612,.612,.606,.592,.572,.566])
YF=lambda z:I(z,zz,[-.93,-.985,-1.03,-1.07,-1.115,-1.125,-1.11,-1.07,-1.0,-.90,-.882])
YB=lambda z:I(z,[.24,.98,1.06,1.2,1.45,1.55,1.62],[-.72,-.715,-.712,-.705,-.685,-.67,-.66])
def section(w,yf,yb,rc,b,ns=26,nc=26,nf=60):
    P=[]
    for t in np.linspace(0,1,ns,endpoint=False):P.append((-w,yb+(yf+rc+b-yb)*t))
    for t in np.linspace(0,math.pi/2,nc,endpoint=False):P.append((-w+rc-rc*math.cos(t),yf+b+rc-rc*math.sin(t)))
    for x in np.linspace(-w+rc,w-rc,nf,endpoint=False):P.append((x,yf+b))
    P+= [(-x,y) for x,y in P[:ns+nc]][::-1]
    P=np.array(P);k=np.clip(1-(P[:,0]/w)**2,0,1);P[:,1]-=b*k*S(yb,yf+rc,P[:,1])**0*np.where(P[:,1]<yf+b+rc,1,0);return P
rows=[];zs=list(np.linspace(.24,1.62,150))
for z in zs:rows.append((z,section(W(z),YF(z),YB(z),I(z,[.24,.4,1,1.62],[.20,.22,.21,.17]),I(z,[.24,.6,1.6],[.03,.055,.05]))))
w0,y0=W(1.62),YF(1.62)
for a in np.linspace(.12,1,12)*math.pi/2:
    q=.10*(1-math.cos(a));rows.append((1.62+.085*math.sin(a),section(w0-q,y0+q*1.2,-.645,.17,.05)))
top=rows[-1][1]
for k in np.linspace(1,0,20)[1:]:rows.append((1.705+.014*(1-k*k),np.array([(x*k,y) for x,y in top])))
G=np.array([[(x,y,z) for x,y in P] for z,P in rows]);nr,nu,_=G.shape
du=np.gradient(G,axis=1);dv=np.gradient(G,axis=0);N=np.cross(du,dv);N/=np.linalg.norm(N,axis=2)[...,None]+1e-9;N[162:]=0
if N[60,nu//2,1]>0:N=-N
X,Y,Z=G[...,0],G[...,1],G[...,2];front=S(.35,.8,-N[...,1]);ax=np.abs(X)
sh=.215-.09*S(.98,.90,Z)*0-.05*S(.70,.48,Z);d=.030*(1-S(sh-.022,sh+.012,ax))*S(.45,.56,Z)*(1-S(.945,.982,Z))*front
d+=-.022*front*S(sh+.01,sh+.11,ax)*(1-S(-.01,.022,Z-(.735-.22*(ax-.2))))*S(.36,.70,Z+.18*(ax-.2))*(1-S(.44,.61,ax))
R=np.hypot(ax-.385,Z-.855);d+=.022*(1-S(.092,.150,R))*front
d+=-.007*np.exp(-((Z-1.0)/.006)**2)*(Z<1.1)
for c in(.60,.635,.67,.705):d+=.006*np.exp(-((Z-c)/.009)**2)*(1-S(.10,.12,ax))*front
G=G+N*d[...,None]
vs=G.reshape(-1,3);idx=lambda r,c:r*nu+c
fs=[(idx(r,c),idx(r,c+1),idx(r+1,c+1),idx(r+1,c)) for r in range(nr-1) for c in range(nu-1)]
cab=obj('cab',vs,fs,BLACK);cab.data.materials.append(YEL)
for p in cab.data.polygons:
    if p.center.z>1.0:p.material_index=1
act(cab);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.remove_doubles(threshold=.0004);bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT')
q=[p for p in cab.data.polygons if abs(p.center.x)<.2 and .55<p.center.z<.75 and p.center.y<-.9];print('front normal y',np.mean([p.normal.y for p in q]))
mod(cab,'SOLIDIFY',thickness=.022,offset=-1,use_even_offset=False)
def rrect(w0,w1,z0,z1,r,n=10):
    P=[]
    for (cx,cz,a0) in((w1-r,z1-r,0),(-w1+r,z1-r,90),(-w0+r,z0+r,180),(w0-r,z0+r,270)):
        for a in np.linspace(a0,a0+90,n):P.append((cx+r*math.cos(math.radians(a)),cz+r*math.sin(math.radians(a))))
    return P
def prism(P,ya,yb):
    n=len(P);v=[(x,ya,z) for x,z in P]+[(x,yb,z) for x,z in P];f=[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[tuple(range(n))[::-1],tuple(range(n,2*n))];o=obj('k',v,f,DARK,False);act(o);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT');return o
GP=rrect(.558,.512,1.12,1.605,.075)
cut(cab,prism(GP,-1.6,-.70));
for s in(-1,1):cut(cab,cyl('k',(s*.372,-1.12,.855),.084,.5,DARK,'y'))
kk=cyl('k',(0,-1.10,.23),.268,.30,DARK,'x',64);cut(cab,kk)
smooth(cab,32)
def yfront(x,z):
    P=section(W(z),YF(z),YB(z),I(z,[.24,.4,1,1.62],[.20,.22,.21,.17]),I(z,[.24,.6,1.6],[.03,.055,.05]));h=P[P[:,1]<YF(z)+.32];h=h[np.argsort(h[:,0])];return float(np.interp(x,h[:,0],h[:,1]))
# windscreen + rubber
wv=[];n1,n2=40,24
for j in range(n2):
    z=1.10+(1.625-1.10)*j/(n2-1)
    for i in range(n1):
        w=I(z,[1.1,1.6],[.572,.528]);x=-w+2*w*i/(n1-1);wv.append((x,yfront(x,z)+.012,z))
gl=obj('windscreen',wv,[(j*n1+i,j*n1+i+1,(j+1)*n1+i+1,(j+1)*n1+i) for j in range(n2-1) for i in range(n1-1)],GLASS);mod(gl,'SOLIDIFY',thickness=.005)
tube('rubber',[(x,yfront(x,z)-.009,z) for x,z in GP],.0105,RUB,True,poly=True)
# lamps
for s in(-1,1):
    y=yfront(s*.385,.855)-.020
    bpy.ops.mesh.primitive_torus_add(major_radius=.0885,minor_radius=.0085,location=(s*.385,y,.855),rotation=(math.pi/2,0,0),major_segments=64,minor_segments=14);o=C.object;o.data.materials.append(CHR);smooth(o)
    v=[];f=[];a,b=48,9
    for j in range(b):
        r=.086*(1-j/(b-1)*.86);
        for i in range(a):v.append((s*.385+r*math.cos(2*math.pi*i/a),y+.075*(1-(r/.086)**2),.855+r*math.sin(2*math.pi*i/a)))
    f=[(j*a+i,j*a+(i+1)%a,(j+1)*a+(i+1)%a,(j+1)*a+i) for j in range(b-1) for i in range(a)];obj('refl',v,f,BULB,False)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.012,location=(s*.385,y+.045,.855));C.object.data.materials.append(WH)
    v=[];
    for j in range(8):
        r=.086*j/7
        for i in range(a):v.append((s*.385+r*math.cos(2*math.pi*i/a),y-.022*(1-(r/.086)**2),.855+r*math.sin(2*math.pi*i/a)))
    o=obj('lens',v,[(j*a+i,j*a+(i+1)%a,(j+1)*a+(i+1)%a,(j+1)*a+i) for j in range(7) for i in range(a)],LENS);mod(o,'SOLIDIFY',thickness=.004)
    x=s*.545;x=s*.505;box('indb',(x,yfront(x,.955)-.006,.955),(.085,.03,.036),RUB,.008);box('ind',(x,yfront(x,.955)-.016,.955),(.066,.02,.022),AM,.006)
# ---------- rounded box helper for rear body and hood
def rbox(n,x,y0,y1,z0,z1,rv,rt,taper,m,sub=0,res=.02):
    # skin of a box open at the bottom and in front, corners rounded at the back and along the top
    P=[];ny=int((y1-y0)/res);nx=int(2*x/res)
    def ring(w,yb):
        r=min(rv,w*.9);q=[]
        for t in np.linspace(y0,yb-r,ny,endpoint=False):q.append((-w,t))
        for a in np.linspace(0,math.pi/2,14,endpoint=False):q.append((-w+r-r*math.cos(a),yb-r+r*math.sin(a)))
        for t in np.linspace(-w+r,w-r,nx,endpoint=False):q.append((t,yb))
        return np.array(q+[(-a,b) for a,b in q[:ny+14]][::-1])
    R=[]
    for z in np.arange(z0,z1-rt,res):
        t=(z-z0)/(z1-z0);R.append([(a,b,z) for a,b in ring(x-taper*t,y1-taper*1.2*t)])
    t=(z1-rt-z0)/(z1-z0);bx,by=x-taper*t,y1-taper*1.2*t
    if rt:
        for a in np.linspace(0,math.pi/2,12):q=rt*(1-math.cos(a));R.append([(c,d,z1-rt+rt*math.sin(a)) for c,d in ring(bx-q,by-q)])
        L=R[-1]
        for k in np.linspace(1,0,26)[1:]:R.append([(c*k,d,z1+.022*(1-k*k)) if d<by-rt-rv else (c*k,(by-rt)*1+(d-(by-rt)),z1+.022*(1-k*k)) for c,d,_ in L])
    G=np.array(R);a,b,_=G.shape
    return obj(n,G.reshape(-1,3),[(r*b+c,r*b+c+1,(r+1)*b+c+1,(r+1)*b+c) for r in range(a-1) for c in range(b-1)],m)
rear=rbox('rear',.628,.34,1.34,.27,.99,.12,0,.0,BLACK)
# belly of the rear tucks in, pressed panel lines
for v in rear.data.vertices:
    k=float(S(.42,.27,v.co.z));v.co.x*=1-.07*k;v.co.y-=.09*k*(v.co.y>1.0)
    v.co.x*=1+.012*math.exp(-((v.co.z-.80)/.012)**2)+.012*math.exp(-((v.co.z-.72)/.012)**2)
outw(rear,(0,.8,.6))
for v in rear.data.vertices:
    if v.co.y<.80 and abs(v.co.x)>.5:v.co.y+=(.80-v.co.y)*float(S(.42,.99,v.co.z))*.42
mod(rear,'SOLIDIFY',thickness=.02,offset=-1)
for s in(-1,1):cut(rear,cyl('k',(s*.62,1.0,.215),.262,.36,DARK,'x',64))
smooth(rear)
hood=rbox('hood',.628,-.675,1.350,.975,1.712,.10,.10,.05,CLOTH)
for v in hood.data.vertices:v.co.y-=.13*float(S(.98,1.70,v.co.z))*float(S(.3,1.3,v.co.y))
import random
for v in hood.data.vertices:
    x,y,z=v.co;n=Vector((x*.9,max(0,y-1.0),max(0,z-1.45)*2));n=n.normalized() if n.length else Vector((0,0,1))
    top=float(S(1.55,1.66,z));f=0
    for b in(-.18,.22,.62,1.0):f+=.013*math.exp(-((y-b)/.035)**2)
    f-=.012*top*(1-math.cos((y+.18)/.40*2*math.pi))/2
    f+=.007*math.sin(y*19+math.sin(z*11)*1.6)*(1-top)*float(S(1.0,1.35,z))+.004*math.sin(y*41+z*13+x*5)*math.sin(z*9+x*6)+.006*top*math.sin(x*9+y*3.1)*math.sin(y*7.3)+.004*math.sin(z*31+y*6)*(1-top)
    v.co+=n*f*1.25;v.co.z-=.05*float(S(.2,1.3,y))*top+.012*top*math.sin(y*5.1+x*3)
mod(hood,'SOLIDIFY',thickness=.010,offset=-1);
YQ=[(-.75,.90),(.36,.90),(.47,.975),(.70,1.02),(.735,1.10),(.735,1.44),(.70,1.505),(.60,1.525),(-.75,1.525)]
n=len(YQ);o=obj('k',[(-1,a,b) for a,b in YQ]+[(1,a,b) for a,b in YQ],[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[tuple(range(n))[::-1],tuple(range(n,2*n))],DARK,False);act(o);bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT');mod(o,'BEVEL',width=.03,segments=4,limit_method='ANGLE');cut(hood,o)
kw=prism(rrect(.33,.31,1.20,1.46,.06),1.0,1.7);cut(hood,kw)
smooth(hood,50)
# hem over the opening
for s in(-1,1):
    tube('hem',[(s*(.592),y,1.527+.007*math.sin(y*14)) for y in np.linspace(-.655,.66,30)],.011,CLOTH)
    tube('seam',[(s*.634,y,.992) for y in np.linspace(.56,1.22,8)]+[(s*.60,1.31,.992),(s*.51,1.343,.992)],.008,CLOTH)
tube('seamb',[(x,1.340,.992) for x in np.linspace(-.46,.46,5)],.008,CLOTH)
# ---------- floor, sill, posts
box('floor',(0,-.115,.275),(1.12,1.21,.03),DARK,.004);box('floor2',(0,-.83,.285),(.94,.24,.02),DARK,.004);box('hump',(0,-.86,.42),(.40,.30,.26),DARK,.06)
for s in(-1,1):
    box('sill',(s*.545,-.17,.272),(.050,1.08,.056),BLACK,.014)
    tube('post',[(s*.585,-.03,.95),(s*.582,-.03,1.2),(s*.575,-.03,1.53)],.012,TUBE)
    tube('postb',[(s*.60,.70,.98),(s*.59,.685,1.25),(s*.575,.655,1.53)],.011,TUBE)
box('partition',(0,.0,.62),(1.17,.035,.66),BLACK,.012)
for q in range(-3,4):box('prib',(q*.15,-.022,.55),(.018,.012,.40),BLACK,.004)
tube('rail',[(-.57,-.02,.98),(0,-.02,.985),(.57,-.02,.98)],.012,CHR)
# seats
def cushion(n,c,s,m,ribs=0,ax=0):
    o=box(n,c,s,m,min(s)*.42,6);mod(o,'SUBSURF',levels=2)
    if ribs:
        for v in o.data.vertices:
            t=(v.co.x/s[0]+.5)*ribs;v.co*=1;q=abs(math.sin(t*math.pi))**.45
            i=1 if s[1]<s[2] else 2;v.co[i]+=(-1 if i==1 else 1)*.012*(q-1)
    return o
cushion('bench',(0,.55,.60),(1.14,.44,.13),RED,9);cushion('benchback',(0,.79,.87),(1.14,.10,.42),RED,9);box('benchbox',(0,.60,.41),(1.10,.42,.27),DARK,.01)
cushion('dseat',(0,-.17,.62),(.46,.30,.10),SEATB,0);cushion('dback',(0,-.055,.80),(.40,.07,.24),SEATB,0);box('dbox',(0,-.17,.43),(.42,.28,.29),DARK,.01)
# bar and dash
tube('stem',[(0,-.92,.40),(0,-.80,.95)],.022,TUBE);tube('bar',[(-.34,-.60,.95),(-.20,-.72,.985),(0,-.77,.985),(.20,-.72,.985),(.34,-.60,.95)],.013,TUBE)
for s in(-1,1):tube('grip',[(s*.27,-.66,.968),(s*.345,-.595,.949)],.019,RUB)
box('dash',(0,-.93,1.02),(.96,.20,.09),DARK,.03);box('gauge',(0,-.82,1.06),(.18,.05,.10),SEATB,.02)
# ---------- wheels
def wheel(cx,cy,cz,R=.215,w=.135):
    P=[(-.5,.60),(-.52,.72),(-.50,.84),(-.44,.93),(-.36,.975),(-.2,.995),(-.195,.975),(-.15,.975),(-.145,1),(0,1),(.145,1),(.15,.975),(.195,.975),(.2,.995),(.36,.975),(.44,.93),(.50,.84),(.52,.72),(.5,.60)]
    n=72;v=[(cx+a*w,cy+b*R*math.cos(2*math.pi*i/n),cz+b*R*math.sin(2*math.pi*i/n)) for i in range(n) for a,b in P];m=len(P)
    o=obj('tyre',v,[(i*m+j,i*m+j+1,((i+1)%n)*m+j+1,((i+1)%n)*m+j) for i in range(n) for j in range(m-1)],RUB);smooth(o,40)
    Q=[(-.47,.62),(-.50,.60),(-.44,.56),(-.30,.53),(-.30,.40),(-.36,.33),(-.40,.22),(-.40,0)]
    for s in(-1,1):
        v=[(cx-s*a*w,cy+b*R*math.cos(2*math.pi*i/n),cz+b*R*math.sin(2*math.pi*i/n)) for i in range(n) for a,b in Q];m=len(Q)
        o=obj('rim',v,[(i*m+j,i*m+j+1,((i+1)%n)*m+j+1,((i+1)%n)*m+j) for i in range(n) for j in range(m-1)],STEEL);smooth(o,40)
        cyl('hub',(cx+s*.43*w,cy,cz),.028,.02,TUBE,'x',24,.004)
        for k in range(4):a=k*math.pi/2+.4;cyl('nut',(cx+s*.415*w,cy+.052*math.cos(a),cz+.052*math.sin(a)),.0085,.012,CHR,'x',6)
        for k in range(8):a=k*math.pi/4;cyl('hole',(cx+s*.302*w,cy+.095*math.cos(a),cz+.095*math.sin(a)),.0105,.004,DARK,'x',16)
wheel(0,-1.10,.215);wheel(-.555,1.0,.215);wheel(.555,1.0,.215)
# mudguard, fork, spring
v=[];n=20;m=15;RG=.262
for i in range(n):
    a=math.radians(8+128*i/(n-1));q=.5-.5*math.cos(math.pi*min(1,i/(n*.3)))
    for j in range(m):
        t_=(j/(m-1)*2-1);k=abs(t_);r=RG-.02*k**2-.075*max(0,k-.72)/.28*(1+.25*math.sin(a));x=t_*(.128+.040*math.sin(a)**2)*(.74+.26*q);v.append((x,-1.12-r*math.cos(a)*1.03,.222+r*math.sin(a)))
GM=mat('guard',lin('24262a'),.3,.5,.4);dust(GM,.5,.4);g=obj('guard',v,[(i*m+j,i*m+j+1,(i+1)*m+j+1,(i+1)*m+j) for i in range(n-1) for j in range(m-1)],GM);mod(g,'SOLIDIFY',thickness=.006);smooth(g,50)
tube('fork',[(.085,-1.10,.205),(.088,-1.03,.36),(.06,-.98,.50)],.017,TUBE);tube('fork2',[(-.085,-1.10,.205),(-.088,-1.03,.36),(-.06,-.98,.50)],.017,TUBE)
tube('spring',[(.118+.021*math.cos(t),-1.06+.05*t/50+.021*math.sin(t),.23+.20*t/50) for t in np.linspace(0,50,230)],.0045,STEEL,poly=True)
cyl('axle',(0,-1.10,.205),.013,.25,STEEL,'x',20)
# mirrors, wiper
for s in(-1,1):
    tube('stalk',[(s*.575,-.80,1.33),(s*.615,-.85,1.335),(s*.655,-.86,1.39)],.0065,TUBE);o=box('mirror',(s*.665,-.862,1.455),(.105,.032,.145),RUB,.015,5);act(o);bpy.ops.transform.resize(value=(1,1,1))
    for v_ in o.data.vertices:
        q=((v_.co.x/.0525)**2*.55+(v_.co.z/.0725)**2*.55);f=1/max(1,q**.5);v_.co.x*=f;v_.co.z*=f
    box('mglass',(s*.665,-.843,1.455),(.074,.004,.104),CHR,.002)
yw=lambda x,z:yfront(x,z)-.016
tube('wiper',[(.05,yw(.05,1.09),1.09),(.09,yw(.09,1.22),1.22),(.13,yw(.13,1.33),1.33)],.0055,RUB);tube('blade',[(.075,yw(.075,1.19)+.004,1.19),(.13,yw(.13,1.33)+.004,1.33),(.175,yw(.175,1.47)+.004,1.47)],.005,RUB);cyl('pivot',(.05,yw(.05,1.085),1.085),.014,.03,RUB,'y',20,.003)
# ---------- decoration, own drawings
M=D.materials.new('sticker');M.use_nodes=True;tn=M.node_tree;im=tn.nodes.new('ShaderNodeTexImage');im.image=D.images.load(HERE+'sticker.png');pb=tn.nodes['Principled BSDF'];tn.links.new(im.outputs[0],pb.inputs['Base Color']);tn.links.new(im.outputs[1],pb.inputs['Alpha']);pb.inputs['Roughness'].default_value=.35
def decal(n,P,m,flip=False):
    a,b=len(P),len(P[0]);o=obj(n,[p for r in P for p in r],[(j*b+i,j*b+i+1,(j+1)*b+i+1,(j+1)*b+i) for j in range(a-1) for i in range(b-1)],m);u=o.data.uv_layers.new()
    for l in o.data.loops:j,i=divmod(l.vertex_index,b);u.data[l.index].uv=((1-i/(b-1)) if flip else i/(b-1),j/(a-1))
    return o
def onside(z,ls,out):
    P=section(W(z),YF(z),YB(z),I(z,[.24,.4,1,1.62],[.20,.22,.21,.17]),I(z,[.24,.6,1.6],[.03,.055,.05]));P=P[:80];a=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))];T=np.gradient(P,axis=0);T/=np.linalg.norm(T,axis=1)[:,None];Q=P+out*np.c_[T[:,1],-T[:,0]]
    return [(float(np.interp(l,a,Q[:,0])),float(np.interp(l,a,Q[:,1])),z) for l in ls]
for s in(-1,1):decal('sticker',[[(x if s<0 else -x,y,z) for x,y,z in onside(z,np.linspace(.42,.045,18),.007)] for z in np.linspace(.45,.70,10)],M,s<0)
F=D.materials.new('flower');F.use_nodes=True;fn=F.node_tree;fi=fn.nodes.new('ShaderNodeTexImage');fi.image=D.images.load(HERE+'flower.png');fb=fn.nodes['Principled BSDF'];fn.links.new(fi.outputs[0],fb.inputs['Base Color']);fn.links.new(fi.outputs[1],fb.inputs['Alpha'])
decal('flower',[[(x,yfront(x,z)+.006,z) for x in np.linspace(-.44,-.28,6)] for z in np.linspace(1.24,1.48,8)],F)
decal('gdec',[[(x,-1.12-.270*math.cos(math.radians(a))*1.03,.222+.270*math.sin(math.radians(a))) for x in np.linspace(-.06,.06,4)] for a in np.linspace(38,66,8)],M)
for q,l in((0,.10),(-.018,.085),(.018,.088)):tube('tassel',[(.30+q*.3,yfront(.3,1.56)+.05,1.585),(.30+q,yfront(.3,1.5)+.05,1.585-l)],.009,RED)
STR=mat('stripe',lin('f2a900'),.4);STR2=mat('stripe2',lin('b3140f'),.4)
for m,z0,z1 in((STR,.925,.955),(STR2,.905,.918)):
    for s in(-1,1):decal('tape',[[(s*(.628*(1+.0)+.0045),y,z) for y in np.linspace(.58,1.20,10)] for z in(z0,z1)],m)
# ---------- back
for s in(-1,1):
    box('tail',(s*.50,1.345,.74),(.085,.03,.24),RUB,.012);cyl('t1',(s*.50,1.363,.80),.034,.016,RL,'y',32,.004);cyl('t2',(s*.50,1.363,.725),.034,.016,RL,'y',32,.004);cyl('t3',(s*.50,1.363,.655),.030,.016,AM,'y',32,.004)
    for z in(.46,.58):tube('bump',[(s*.655,.62,z),(s*.668,.95,z+.004),(s*.665,1.25,z),(s*.56,1.42,z),(s*.3,1.45,z),(0,1.455,z)],.0145,TUBE)
    for y,x in((.70,.660),(1.25,.665)):tube('bv',[(s*x,y,.46),(s*x,y,.58)],.010,TUBE)
    tube('bv',[(s*.35,1.447,.46),(s*.35,1.447,.58)],.010,TUBE);tube('stay',[(s*.35,1.447,.52),(s*.35,1.33,.52)],.010,TUBE);tube('stay',[(s*.62,.70,.52),(s*.66,.70,.52)],.010,TUBE)
    box('flap',(s*.565,1.255,.24),(.13,.008,.20),RUB,.003)
box('lid',(0,1.345,.80),(.70,.012,.26),BLACK,.006)
for i in range(7):
    for s in(-1,1):box('slot',(s*.17,1.351,.72+i*.026),(.24,.008,.009),DARK,.002)
box('plate',(0,1.352,.625),(.34,.010,.11),WH,.004);P=D.materials.new('plate_tex');P.use_nodes=True;pn=P.node_tree;pi=pn.nodes.new('ShaderNodeTexImage');pi.image=D.images.load(HERE+'plate.png');pn.links.new(pi.outputs[0],pn.nodes['Principled BSDF'].inputs['Base Color']);decal('platef',[[(x,1.3585,z) for x in(.165,-.165)] for z in(.575,.675)],P);decal('platey',[[(x,yfront(x,z)-.034,z) for x in(-.075,.075)] for z in(.99,1.075)],mat('platey',lin('f2b400'),.5)) if 0 else None;tube('exhaust',[(.25,1.0,.25),(.28,1.3,.24),(.28,1.43,.235)],.02,STEEL)
if __name__=='__main__':
    bpy.ops.wm.save_as_mainfile(filepath=HERE+'rk.blend')
