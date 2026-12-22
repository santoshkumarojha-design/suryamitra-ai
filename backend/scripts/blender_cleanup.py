"""Run inside Blender: import a mesh, remove loose parts, simplify it and export GLB.

    blender --background --factory-startup --python blender_cleanup.py -- input.ply output.glb
"""
import sys

import bpy

source, target = sys.argv[sys.argv.index("--") + 1 :][:2]
MAX_FACES = 200_000

bpy.ops.wm.read_factory_settings(use_empty=True)
if source.lower().endswith(".ply"):
    bpy.ops.wm.ply_import(filepath=source)
else:
    bpy.ops.wm.obj_import(filepath=source)

for obj in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode="OBJECT")
    faces = len(obj.data.polygons)
    if faces > MAX_FACES:
        mod = obj.modifiers.new("Simplify", "DECIMATE")
        mod.ratio = MAX_FACES / faces
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)

bpy.ops.export_scene.gltf(filepath=target, export_format="GLB")
