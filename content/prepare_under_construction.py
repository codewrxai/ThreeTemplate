"""
Prepares the Under Construction starter scene for ThreeJS and exports it.

Run headless from ThreeTemplate/:
    blender -b --factory-startup -P content/prepare_under_construction.py -- <source.glb> <paint-can-color-image>

<source.glb> is the Unity scene written by the standard UnityGLTF exporter. The script drops the low-detail duplicates,
rebuilds the paint can's material (a Unity shader graph has no glTF form), caps texture sizes, saves
content/under-construction.blend and exports public/samples/under-construction/underconstruction.glb.
"""

import os
import sys

import bpy

SOURCE_GLB, PAINT_CAN_IMAGE = sys.argv[sys.argv.index("--") + 1:][:2]
CONTENT_FOLDER = os.path.dirname(os.path.abspath(__file__))
PROJECT_FOLDER = os.path.dirname(CONTENT_FOLDER)
BLEND_PATH = os.path.join(CONTENT_FOLDER, "under-construction.blend")
GLB_PATH = os.path.join(PROJECT_FOLDER, "public", "samples", "under-construction", "underconstruction.glb")
MAX_TEXTURE_SIZE = 1024
WEBP_QUALITY = 86


def remove_low_detail_objects():
    """Removes the workbench's second level of detail."""
    for scene_object in list(bpy.data.objects):
        name = scene_object.name
        if scene_object.type == "MESH" and name.endswith(" Low") or "LOD1" in name:
            bpy.data.objects.remove(scene_object, do_unlink=True)


def rebuild_paint_can_material(image_path):
    """Gives the paint can its painted label, which the shader graph drew in Unity."""
    for material in bpy.data.materials:
        if not material.name.startswith("Paint1G"):
            continue
        material.use_nodes = True
        nodes = material.node_tree.nodes
        shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = bpy.data.images.load(image_path)
        texture.image.name = "Paint1G_Albedo"
        material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
        shader.inputs["Metallic"].default_value = 0.1
        shader.inputs["Roughness"].default_value = 0.45


def cap_texture_sizes():
    """Scales down any image larger than MAX_TEXTURE_SIZE."""
    for image in bpy.data.images:
        width, height = image.size
        if max(width, height) > MAX_TEXTURE_SIZE:
            ratio = MAX_TEXTURE_SIZE / max(width, height)
            image.scale(round(width * ratio), round(height * ratio))


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE_GLB)
remove_low_detail_objects()
rebuild_paint_can_material(PAINT_CAN_IMAGE)
cap_texture_sizes()
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, compress=True)
os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=GLB_PATH, export_format="GLB", export_yup=True, export_extras=True, export_cameras=False, export_lights=False,
    export_animations=False, export_image_format="WEBP", export_image_quality=WEBP_QUALITY,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
print("PREPARED", os.path.getsize(GLB_PATH), [scene_object.name for scene_object in bpy.data.objects if scene_object.type == "MESH"])
