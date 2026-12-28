import bpy,math,sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath='/tmp/claude-0/s/883794108286/scratchpad/bl/rk.blend');C=bpy.context;D=bpy.data;sc=C.scene
name,cx,cy,cz,tx,ty,tz,lens,spp=sys.argv[1],*map(float,sys.argv[2:10])
sc.render.engine='CYCLES';sc.cycles.samples=int(spp);sc.cycles.use_denoising=True;sc.render.resolution_x=1000;sc.render.resolution_y=700;sc.view_settings.view_transform='Filmic';sc.view_settings.look='Medium High Contrast';sc.view_settings.exposure=.25
w=D.worlds.new('w');sc.world=w;w.use_nodes=True;t=w.node_tree;e=t.nodes.new('ShaderNodeTexEnvironment');e.image=D.images.load('/tmp/claude-0/s/883794108286/scratchpad/bl/urban_street_01.hdr');mp=t.nodes.new('ShaderNodeMapping');tc=t.nodes.new('ShaderNodeTexCoord');mp.inputs['Rotation'].default_value[2]=math.radians(float(sys.argv[10]) if len(sys.argv)>10 else 0);t.links.new(tc.outputs['Generated'],mp.inputs[0]);t.links.new(mp.outputs[0],e.inputs[0]);t.links.new(e.outputs[0],t.nodes['Background'].inputs[0]);t.nodes['Background'].inputs[1].default_value=1.0
bpy.ops.mesh.primitive_plane_add(size=16);g=C.object;m=D.materials.new('g');m.use_nodes=True;n=m.node_tree;b=n.nodes['Principled BSDF'];tc=n.nodes.new('ShaderNodeTexCoord');mp=n.nodes.new('ShaderNodeMapping');mp.inputs['Scale'].default_value=(8,8,8);n.links.new(tc.outputs['UV'],mp.inputs[0])
for f,s_,cs in(('diff','Base Color','sRGB'),('rough','Roughness','Non-Color'),('nor_gl',None,'Non-Color')):
    q=n.nodes.new('ShaderNodeTexImage');q.image=D.images.load(f'/tmp/claude-0/s/883794108286/scratchpad/bl/cobblestone_floor_08_{f}.jpg');q.image.colorspace_settings.name=cs;n.links.new(mp.outputs[0],q.inputs[0])
    if s_:n.links.new(q.outputs[0],b.inputs[s_])
    else:nm=n.nodes.new('ShaderNodeNormalMap');n.links.new(q.outputs[0],nm.inputs['Color']);n.links.new(nm.outputs[0],b.inputs['Normal'])
g.data.materials.append(m)
c=D.cameras.new('c');c.lens=lens;o=D.objects.new('c',c);C.collection.objects.link(o);o.location=(cx,cy,cz);o.rotation_euler=(Vector((tx,ty,tz))-o.location).to_track_quat('-Z','Y').to_euler();sc.camera=o
sc.render.filepath=f'/tmp/claude-0/s/883794108286/scratchpad/bl/{name}.png';bpy.ops.render.render(write_still=True)
