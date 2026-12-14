"""Builds the ThreeTemplate sample scene in headless Blender and exports it as a GLB.

Run from the template root:
    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 \
        --python content/build_sample_scene.py [-- --render <preview.png>]

It writes content/sample-scene.blend and content/export/sample-scene.glb. The scene is a small courtyard: a ground
slab, a few distinct props (a tower, a gate, a fountain, trees) and a field of crates. Every crate is a SEPARATE mesh
datablock on purpose, so a later optimization pass has repeated geometry to turn into linked duplicates or instances.
"""

import json
import math
import os
import sys

import bpy

# ------------------------------------------------------------------------------------------------------------------
# Paths and layout constants
# ------------------------------------------------------------------------------------------------------------------

CONTENT_FOLDER = os.path.dirname(os.path.abspath(__file__))
BLEND_PATH = os.path.join(CONTENT_FOLDER, "sample-scene.blend")
GLB_PATH = os.path.join(CONTENT_FOLDER, "export", "sample-scene.glb")

GROUND_SIZE_METERS = 24.0
GROUND_THICKNESS_METERS = 0.3
CRATE_GRID_COLUMNS = 8
CRATE_GRID_ROWS = 6
CRATE_SIZE_METERS = 0.8
CRATE_SPACING_METERS = 1.3
CRATE_GRID_ORIGIN = (-4.5, 2.0)
# Each crate is turned by a repeatable pseudo-random yaw within +/- half this range, so the field does not look tiled.
CRATE_YAW_RANGE_DEGREES = 40
CRATE_YAW_ROW_STEP = 17
CRATE_YAW_COLUMN_STEP = 29
TREE_POSITIONS = [(-9.0, -8.0), (9.0, -8.0), (-9.0, 9.0), (9.0, 9.0)]


def parse_render_path():
    """Returns the preview PNG path given after `-- --render`, or None when no preview was asked for."""
    if "--" not in sys.argv:
        return None
    script_arguments = sys.argv[sys.argv.index("--") + 1:]
    if "--render" not in script_arguments:
        return None
    return script_arguments[script_arguments.index("--render") + 1]


def clear_scene():
    """Removes every object, mesh and material, so the build starts from an empty file."""
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for material in list(bpy.data.materials):
        bpy.data.materials.remove(material)


def make_material(name, base_color, roughness=0.7, metallic=0.0):
    """Creates a Principled BSDF material.

    Args:
        name: Material name, kept in the glTF.
        base_color: Linear RGB tuple from 0 to 1.
        roughness: Surface roughness from 0 to 1.
        metallic: Metalness from 0 to 1.
    Returns:
        The new material.
    """
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (base_color[0], base_color[1], base_color[2], 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material


def finish_object(scene_object, name, material, bevel_width=0.0, smooth=False):
    """Names an object, assigns its material, optionally bevels it and applies every transform-free modifier.

    Args:
        scene_object: The object just added.
        name: Object and mesh name.
        material: Material for every face.
        bevel_width: Bevel width in meters; 0 for none.
        smooth: Whether to shade the object smooth.
    Returns:
        The same object.
    """
    scene_object.name = name
    scene_object.data.name = name
    scene_object.data.materials.append(material)
    if bevel_width > 0.0:
        bevel = scene_object.modifiers.new("Bevel", "BEVEL")
        bevel.width = bevel_width
        bevel.segments = 2
        bpy.context.view_layer.objects.active = scene_object
        bpy.ops.object.modifier_apply(modifier=bevel.name)
    if smooth:
        bpy.context.view_layer.objects.active = scene_object
        bpy.ops.object.shade_smooth()
    return scene_object


def add_ground(materials):
    """Adds the ground slab, its top face at height 0."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, -GROUND_THICKNESS_METERS / 2.0))
    ground = bpy.context.active_object
    ground.scale = (GROUND_SIZE_METERS, GROUND_SIZE_METERS, GROUND_THICKNESS_METERS)
    bpy.ops.object.transform_apply(scale=True)
    finish_object(ground, "Ground", materials["ground"], bevel_width=0.08)


def add_tower(materials):
    """Adds a round watchtower with a cone roof at the back of the courtyard."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.4, depth=6.0, location=(6.0, 6.0, 3.0))
    finish_object(bpy.context.active_object, "Tower", materials["stone"], smooth=True)
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=1.9, depth=2.4, location=(6.0, 6.0, 7.2))
    finish_object(bpy.context.active_object, "TowerRoof", materials["roof"], smooth=True)


def add_gate(materials):
    """Adds a gate of two pillars and a lintel at the front of the courtyard."""
    for side, pillar_x in (("Left", -2.2), ("Right", 2.2)):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(pillar_x, -7.0, 2.0))
        pillar = bpy.context.active_object
        pillar.scale = (0.8, 0.8, 4.0)
        bpy.ops.object.transform_apply(scale=True)
        finish_object(pillar, f"GatePillar{side}", materials["stone"], bevel_width=0.06)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -7.0, 4.4))
    lintel = bpy.context.active_object
    lintel.scale = (5.6, 1.0, 0.8)
    bpy.ops.object.transform_apply(scale=True)
    finish_object(lintel, "GateLintel", materials["roof"], bevel_width=0.06)


def add_fountain(materials):
    """Adds a fountain: a ring basin and a gold sphere on a column, left of centre. The sphere carries an authored
    `Spinner` script component (the `toolkit` custom property), so it spins and bobs in the game."""
    bpy.ops.mesh.primitive_torus_add(major_radius=1.6, minor_radius=0.35, location=(-6.0, -2.0, 0.35))
    finish_object(bpy.context.active_object, "FountainBasin", materials["stone"], smooth=True)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.25, depth=1.6, location=(-6.0, -2.0, 0.8))
    finish_object(bpy.context.active_object, "FountainColumn", materials["stone"], smooth=True)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.6, location=(-6.0, -2.0, 2.1))
    fountain_orb = finish_object(bpy.context.active_object, "FountainOrb", materials["gold"], smooth=True)
    # A script component authored as content: Blender custom properties export as glTF extras, which the
    # toolkit reads from userData.toolkit (@threejs-toolkit/next, D4).
    fountain_orb["toolkit"] = json.dumps({
        "components": [
            {"klass": "PROJECT.Spinner", "order": 0,
             "properties": {"auto__degreesPerSecond": 60, "auto__bobHeight": 0.2, "auto__bobFrequency": 0.5}}
        ]
    })


def add_trees(materials):
    """Adds four stylised trees (trunk and cone canopy) at the courtyard's corners."""
    for index, (tree_x, tree_y) in enumerate(TREE_POSITIONS):
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.25, depth=1.6, location=(tree_x, tree_y, 0.8))
        finish_object(bpy.context.active_object, f"TreeTrunk{index + 1:02d}", materials["bark"])
        bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=1.3, depth=3.2, location=(tree_x, tree_y, 3.2))
        finish_object(bpy.context.active_object, f"TreeCanopy{index + 1:02d}", materials["leaves"])


def add_crates(materials):
    """Adds the crate field: CRATE_GRID_COLUMNS x CRATE_GRID_ROWS crates, each with its own mesh datablock."""
    crate_count = 0
    for row in range(CRATE_GRID_ROWS):
        for column in range(CRATE_GRID_COLUMNS):
            crate_x = CRATE_GRID_ORIGIN[0] + column * CRATE_SPACING_METERS
            crate_y = CRATE_GRID_ORIGIN[1] - row * CRATE_SPACING_METERS
            # A new primitive per crate, never a linked duplicate: the separate datablocks are the point of the sample.
            bpy.ops.mesh.primitive_cube_add(size=CRATE_SIZE_METERS, location=(crate_x, crate_y, CRATE_SIZE_METERS / 2.0))
            crate = bpy.context.active_object
            yaw_degrees = (row * CRATE_YAW_ROW_STEP + column * CRATE_YAW_COLUMN_STEP) % CRATE_YAW_RANGE_DEGREES - CRATE_YAW_RANGE_DEGREES / 2
            crate.rotation_euler = (0.0, 0.0, math.radians(yaw_degrees))
            crate_count += 1
            finish_object(crate, f"Crate{crate_count:02d}", materials["crate"], bevel_width=0.05)
    return crate_count


def render_preview(render_path):
    """Renders a quick EEVEE preview of the scene from a three-quarter view into `render_path`."""
    scene = bpy.context.scene
    bpy.ops.object.camera_add(location=(18.0, -20.0, 14.0))
    camera = bpy.context.active_object
    direction = camera.location.copy()
    camera.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 32
    scene.camera = camera
    bpy.ops.object.light_add(type="SUN", location=(0.0, 0.0, 20.0), rotation=(math.radians(40), math.radians(20), math.radians(30)))
    bpy.context.active_object.data.energy = 4.0
    scene.world = scene.world or bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.35, 0.45, 0.6, 1.0)
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 900
    scene.render.filepath = render_path
    # Runs after the save and export, so the preview camera and sun never reach the .blend or the glTF.
    bpy.ops.render.render(write_still=True)


def build():
    """Builds, saves and exports the sample scene."""
    clear_scene()
    materials = {
        "ground": make_material("Ground", (0.22, 0.32, 0.18), roughness=0.95),
        "stone": make_material("Stone", (0.55, 0.52, 0.48), roughness=0.85),
        "roof": make_material("Roof", (0.55, 0.16, 0.10), roughness=0.6),
        "gold": make_material("Gold", (0.95, 0.70, 0.25), roughness=0.3, metallic=1.0),
        "bark": make_material("Bark", (0.25, 0.15, 0.08), roughness=0.9),
        "leaves": make_material("Leaves", (0.10, 0.40, 0.15), roughness=0.8),
        "crate": make_material("Crate", (0.62, 0.42, 0.20), roughness=0.75),
    }
    add_ground(materials)
    add_tower(materials)
    add_gate(materials)
    add_fountain(materials)
    add_trees(materials)
    crate_count = add_crates(materials)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.ops.export_scene.gltf(filepath=GLB_PATH, export_format="GLB", export_apply=True, export_lights=False,
                              export_cameras=False, export_yup=True, export_extras=True)
    print(f"sample scene: {crate_count} crates, {len(bpy.data.meshes)} meshes -> {GLB_PATH}")
    render_path = parse_render_path()
    if render_path is not None:
        render_preview(render_path)


build()
