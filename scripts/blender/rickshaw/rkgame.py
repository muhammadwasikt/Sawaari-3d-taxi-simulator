"""The Blender rickshaw made light for the game: python3 rkgame.py <out.glb>. Runs rk.py from its own folder."""
import sys,os,math,bpy,numpy as np
from mathutils import Vector,noise
H=os.path.dirname(os.path.abspath(__file__));out=sys.argv[1]
src=open(os.path.join(H,'rk.py')).read().split("if __name__=='__main__'")[0]
def rep(a,b):
    global src
    assert a in src,a[:60];src=src.replace(a,b)
rep(";mod(gl,'SOLIDIFY',thickness=.005)","");rep(";mod(o,'SOLIDIFY',thickness=.004)","")
rep("n=72;v=","n=30;v=");rep(".028,.02,TUBE,'x',24,.004",".028,.02,TUBE,'x',12");rep(".0105,.004,DARK,'x',16",".0105,.004,DARK,'x',6")
rep("wheel(0,-1.10,.205);wheel(-.565,1.0,.205);wheel(.565,1.0,.205)","""WHL={}
for nm,x,y in(('wheel_fl',0,-1.10),('wheel_rl',.565,1.0),('wheel_rr',-.565,1.0)):
    b4=set(D.objects);wheel(x,y,.205);WHL[nm]=[o.name for o in set(D.objects)-b4]""")
rep("1.712,.17,.13,.055,CLOTH","1.722,.17,.10,.055,CLOTH")
rep("np.linspace(0,50,230)","np.linspace(0,50,84)");rep("c.bevel_resolution=4","c.bevel_resolution=1");rep("res=6,poly","res=3,poly")
rep("major_segments=64,minor_segments=14","major_segments=32,minor_segments=6")
exec(compile(src,os.path.join(H,'rk.py'),'exec'))
for o in [o for o in D.objects if o.name.startswith('platef')]:D.objects.remove(o)
# windows of the hood, one sheet each
obj('wglass',[(x,1.318-(z-1.17)*.10,z) for z in(1.165,1.425) for x in(-.275,.275)],[(0,1,3,2)],GLASS,False)
for s in(-1,1):obj('wglass',[(s*(.612-(z-.99)*.075),y,z) for z in(1.165,1.405) for y in(.575,.835)],[(0,1,3,2)],GLASS,False)
def tris(o):return sum(len(p.vertices)-2 for p in o.data.polygons)
def dec(o,n):
    t=tris(o)
    if t>n:
        m=o.modifiers.new('d','DECIMATE');m.ratio=n/t;m.use_collapse_triangulate=True;act(o);bpy.ops.object.modifier_apply(modifier=m.name)
T={'cab':9500,'hood':5600,'rear':3600,'guard':420,'bench':900,'benchback':900,'dseat':300,'dback':300,'windscreen':420,'refl':300,'lens':220,'mirror':150,'mglass':12,'dash':150,'floor':60,'floor2':44,'hump':200,'partition':44,'sill':80,'step':44,'benchbox':44,'dbox':44,'flap':44,'slot':12,'lid':60,'plate':44,'ind':60,'tail':90,'t1':80,'t2':80,'t3':80,'gauge':60,'pivot':40}
for o in list(D.objects):
    k=o.name.split('.')[0]
    if o.type=='MESH' and k in T:dec(o,T[k])
def new(n,c,r=.5,m=0,tr=0,em=None):
    M=D.materials.new(n);M.use_nodes=True;b=M.node_tree.nodes['Principled BSDF'];b.inputs['Base Color'].default_value=(*c,1);b.inputs['Roughness'].default_value=r;b.inputs['Metallic'].default_value=m
    if tr:b.inputs['Alpha'].default_value=tr;M.surface_render_method='BLENDED'
    if em:b.inputs['Emission Color'].default_value=(*em,1)
    return M
w1=(1,1,1);NM={'paint_body':new('paint_body',lin('ffb400'),.3),'body':new('body',w1,.3),'dull':new('dull',w1,.62),'chrome':new('chrome',lin('d8dade'),.14,1),'canopy':new('canopy',w1,.92),'glass_tinted':new('glass_tinted',lin('26343a'),.05,0,.34),'lens':new('lens',w1,.04,0,.22),'headlight_l':new('headlight_l',lin('e8ebee'),.18,.9),'headlight_r':new('headlight_r',lin('e8ebee'),.18,.9),'indicator_l':new('indicator_l',lin('ff7a00'),.2),'indicator_r':new('indicator_r',lin('ff7a00'),.2),'taillight':new('taillight',lin('b01008'),.2),'brakelight':new('brakelight',lin('b01008'),.2),'sticker':M}
TO={'black':'body','paint':'paint_body','cloth':'canopy','chrome':'chrome','glass':'glass_tinted','lens':'lens','sticker':'sticker'}
COL={'black':lin('0c0c0d'),'cloth':lin('433d39'),'rubber':lin('17181a'),'steel':lin('8d9093'),'inner':lin('1d1d1f'),'seat':lin('9a1713'),'seatblack':lin('1c1c1e'),'tube':lin('2a2b2d'),'plate':lin('e9e9e4'),'stripe':lin('f2a900'),'stripe2':lin('b3140f')}
DU={'black':(.62,.8),'rubber':(.5,.75),'steel':(.6,.6),'cloth':(2.4,.22),'inner':(.6,.6),'tube':(.7,.5)}
def dustat(p,k):
    if k not in DU:return 0
    top,a=DU[k];f=1-(1-.05)*min(1,max(0,(p.z-.12)/(top-.12)));n=noise.fractal(Vector(p)*7,.7,2.0,6)*.5+.5;return a*f*min(1,max(0,(n-.35)/.4))
for o in D.objects:
    if o.type!='MESH':continue
    me=o.data;ca=me.color_attributes.new('Color','FLOAT_COLOR','CORNER');k0=o.name.split('.')[0]
    names=[m.name.split('.')[0] for m in me.materials];mw=o.matrix_world
    for p in me.polygons:
        k=names[p.material_index]
        for li in p.loop_indices:
            c=COL.get(k,w1)
            if k in DU:q=dustat(mw@me.vertices[me.loops[li].vertex_index].co,k);c=tuple(a*(1-q)+b*q for a,b in zip(c,(.30,.245,.18)))
            ca.data[li].color=(*c,1)
    L=o.location.x or sum(v.co.x for v in me.vertices);side='l' if L>0 else 'r'
    for i,k in enumerate(names):
        t=TO.get(k,'dull')
        if k=='reflector':t='headlight_'+side
        if k0 in('ind','t3'):t='indicator_'+side
        if k0=='t1':t='taillight'
        if k0=='t2':t='brakelight'
        me.materials[i]=NM[t]
    if not me.uv_layers:me.uv_layers.new(name='UVMap')
    else:me.uv_layers[0].name='UVMap'
def join(names,n,piv):
    os_=[D.objects[x] for x in names];bpy.ops.object.select_all(action='DESELECT')
    for o in os_:o.select_set(True)
    C.view_layer.objects.active=os_[0]
    if len(os_)>1:bpy.ops.object.join()
    o=C.object;o.name=n;bpy.ops.object.transform_apply(location=True,rotation=True,scale=True);sc=C.scene;sc.cursor.location=piv;bpy.ops.object.origin_set(type='ORIGIN_CURSOR');return o
bar=[o.name for o in D.objects if o.name.split('.')[0] in('bar','grip')];wip=[o.name for o in D.objects if o.name.split('.')[0] in('wiper','blade','pivot')]
used=set(bar+wip+sum(WHL.values(),[]))
for nm,l in WHL.items():join(l,nm,(sum((D.objects[x].matrix_world@Vector(D.objects[x].bound_box[0])).x*0 for x in l)+{'wheel_fl':0,'wheel_rl':.565,'wheel_rr':-.565}[nm],-1.10 if nm=='wheel_fl' else 1.0,.205))
join(bar,'steering_wheel',(0,-.79,.975));join(wip,'wiper',(.05,yw(.05,1.085),1.085))
ch=join([o.name for o in D.objects if o.type=='MESH' and o.name not in('wheel_fl','wheel_rl','wheel_rr','steering_wheel','wiper')],'chassis',(0,-.05,0))
e=D.objects.new('plate_rear',None);C.collection.objects.link(e);e.location=(0,1.3595,.625)
for o in D.objects:o.location.y+=.05
tot=0
for o in D.objects:
    if o.type=='MESH':
        n=tris(o);tot+=n;print(o.name,n,[m.name for m in o.data.materials][:0] or len(set(m.name for m in o.data.materials)))
        # one slot for each material
        me=o.data;u=[];ix=[]
        for m in me.materials:
            if m.name not in u:u.append(m.name)
            ix.append(u.index(m.name))
        q=[ix[p.material_index] for p in me.polygons];me.materials.clear()
        for x in u:me.materials.append(D.materials[x])
        for p,i in zip(me.polygons,q):p.material_index=i
print('all',tot)
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_yup=True,export_apply=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False,export_tangents=False,export_animations=False)
print('MB',os.path.getsize(out)/1e6)
