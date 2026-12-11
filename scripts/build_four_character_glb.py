import bpy
import json
import math
import os
from mathutils import Vector

ROOT = "/Users/nate/Documents/GitHub/threejs-khr-body"
EXPORT_DIR = os.path.join(ROOT, "exports")
PREVIEW_DIR = os.path.join(ROOT, ".preview")
EXPORT_PATH = os.path.join(EXPORT_DIR, "four-character-lineup.glb")
PREVIEW_PATH = os.path.join(ROOT, "exports", "four-character-lineup.png")
REPORT_PATH = os.path.join(EXPORT_DIR, "four-character-lineup-report.json")
os.makedirs(EXPORT_DIR, exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)
if os.path.exists(EXPORT_PATH):
    raise RuntimeError("Refusing to overwrite existing export: " + EXPORT_PATH)

FAT_BODY = os.path.join(ROOT, "assets-backup/characters/male/male-fat.glb")
FIT_BODY = os.path.join(ROOT, "assets-backup/characters/male/male-fit.glb")
FEMALE_BODY = os.path.join(ROOT, "source-assets/female/female-athlete-dark-hair-03.glb")
MALE_OUTFIT = os.path.join(ROOT, "assets-backup/sets/complete-outfits/male-outfit-complete-unrigged.glb")
for path in (FAT_BODY, FIT_BODY, FEMALE_BODY, MALE_OUTFIT):
    if not os.path.isfile(path):
        raise FileNotFoundError(path)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
characters_collection = bpy.data.collections.new("Characters")
scene.collection.children.link(characters_collection)
created_character_roots = []
build_receipt = []


def import_objects(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    objects = [obj for obj in bpy.data.objects if obj not in before]
    bpy.context.view_layer.update()
    return objects


def mesh_objects(objects):
    return [obj for obj in objects if obj.type == 'MESH']


def bounds(objects):
    points = []
    for obj in mesh_objects(objects):
        points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    if not points:
        raise RuntimeError("No mesh bounds for " + ", ".join(obj.name for obj in objects))
    low = Vector(tuple(min(point[i] for point in points) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in points) for i in range(3)))
    return low, high


def parent_roots(objects, parent, collection):
    for obj in objects:
        for old_collection in list(obj.users_collection):
            old_collection.objects.unlink(obj)
        collection.objects.link(obj)
        if obj.parent is None:
            obj.parent = parent


def add_clearance(objects, amount):
    for obj in mesh_objects(objects):
        for vertex in obj.data.vertices:
            vertex.co += vertex.normal * amount
        obj.data.update()


def recolor_material(material, rgba):
    if not material.use_nodes:
        material.use_nodes = True
    tree = material.node_tree
    principled = next((node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED'), None)
    if principled is None:
        return
    base = principled.inputs.get('Base Color')
    if base is None:
        return
    existing = next((link for link in tree.links if link.to_socket == base), None)
    mix = tree.nodes.new('ShaderNodeMixRGB')
    mix.name = 'Outfit_Colorway'
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1.0
    mix.inputs[2].default_value = rgba
    if existing:
        tree.links.new(existing.from_socket, mix.inputs[1])
        tree.links.remove(existing)
    else:
        mix.inputs[1].default_value = material.diffuse_color
    tree.links.new(mix.outputs[0], base)


def make_character(name, body_path, height, x_position, outfit=False, fat=False, colorway=None):
    root = bpy.data.objects.new(name, None)
    characters_collection.objects.link(root)
    root.empty_display_type = 'PLAIN_AXES'
    root['character'] = name
    root['source_body'] = os.path.relpath(body_path, ROOT)

    body_objects = import_objects(body_path)
    body_low, body_high = bounds(body_objects)
    body_height = body_high.z - body_low.z
    body_root = bpy.data.objects.new(name + "_Body", None)
    characters_collection.objects.link(body_root)
    body_root.parent = root
    parent_roots(body_objects, body_root, characters_collection)
    for index, obj in enumerate(body_objects):
        obj.name = f"{name}_BodyMesh_{index:02d}" if obj.type == 'MESH' else f"{name}_BodyNode_{index:02d}"

    outfit_objects = []
    if outfit:
        outfit_objects = import_objects(MALE_OUTFIT)
        add_clearance(outfit_objects, 0.0035 if fat else 0.0020)
        outfit_root = bpy.data.objects.new(name + "_FullOutfit", None)
        characters_collection.objects.link(outfit_root)
        outfit_root.parent = root
        parent_roots(outfit_objects, outfit_root, characters_collection)
        if fat:
            outfit_root.scale = (1.50, 1.0, body_height / 0.9917604923248291)
        if colorway:
            for obj in mesh_objects(outfit_objects):
                for material in obj.data.materials:
                    if material and 'Tank_Top' in material.name:
                        recolor_material(material, colorway['tank'])
                    if material and 'Jeans' in material.name and colorway.get('jeans'):
                        recolor_material(material, colorway['jeans'])
        for index, obj in enumerate(outfit_objects):
            obj.name = f"{name}_OutfitMesh_{index:02d}" if obj.type == 'MESH' else f"{name}_OutfitNode_{index:02d}"

    all_objects = body_objects + outfit_objects
    uniform_scale = height / body_height
    root.scale = (uniform_scale, uniform_scale, uniform_scale)
    root.rotation_euler.z = -math.pi / 2
    bpy.context.view_layer.update()
    low, high = bounds(all_objects)
    center = (low + high) * 0.5
    root.location = (x_position - center.x, -center.y, -low.z)
    bpy.context.view_layer.update()
    low, high = bounds(all_objects)
    created_character_roots.append(root)
    record = {
        "name": name,
        "heightM": round(high.z - low.z, 4),
        "dimensionsM": [round(value, 4) for value in (high - low)],
        "location": [round(value, 4) for value in root.location],
        "meshCount": len(mesh_objects(all_objects)),
        "materials": sorted({material.name for obj in mesh_objects(all_objects) for material in obj.data.materials if material}),
        "fullMaleOutfit": outfit,
        "fatAdaptation": fat,
    }
    build_receipt.append(record)


make_character("Fat_Man_01", FAT_BODY, 1.86, -3.30, outfit=True, fat=True,
               colorway={"tank": (0.34, 0.52, 0.36, 1), "jeans": (0.62, 0.72, 0.82, 1)})
make_character("Fat_Man_02", FAT_BODY, 1.86, -1.10, outfit=True, fat=True,
               colorway={"tank": (0.50, 0.38, 0.62, 1), "jeans": (0.40, 0.46, 0.56, 1)})
make_character("Woman", FEMALE_BODY, 1.72, 1.10)
make_character("Fit_Man", FIT_BODY, 1.86, 3.30, outfit=True)

# Export only the four character hierarchies; studio objects are never part of the GLB.
bpy.ops.object.select_all(action='DESELECT')
export_objects = []
for root in created_character_roots:
    export_objects.append(root)
    export_objects.extend(list(root.children_recursive))
for obj in export_objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = created_character_roots[0]

bpy.ops.export_scene.gltf(
    filepath=EXPORT_PATH,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_animations=False,
    export_skins=False,
    export_materials='EXPORT',
    export_extras=True,
)
if not os.path.isfile(EXPORT_PATH) or os.path.getsize(EXPORT_PATH) < 1024:
    raise RuntimeError("GLB export did not create a non-empty file")

# Re-import the delivered artifact into a clean scene for validation and preview.
bpy.ops.wm.read_factory_settings(use_empty=True)
verify_scene = bpy.context.scene
verify_scene.unit_settings.system = 'METRIC'
verify_scene.unit_settings.scale_length = 1.0
imported = import_objects(EXPORT_PATH)
imported_meshes = mesh_objects(imported)
if len(imported_meshes) < 4:
    raise RuntimeError("Re-import verification failed: fewer than four meshes")
low, high = bounds(imported)
root_names = sorted(obj.name for obj in imported if obj.type == 'EMPTY' and obj.get('character'))
if len(root_names) != 4:
    raise RuntimeError("Expected four character roots, found: " + repr(root_names))

world = bpy.data.worlds.new("LineupStudioWorld")
verify_scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.055, 0.065, 0.085, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 0.32

floor_material = bpy.data.materials.new("StudioFloor")
floor_material.diffuse_color = (0.105, 0.125, 0.155, 1)
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.008))
floor = bpy.context.object
floor.name = "StudioFloor_NotExported"
floor.data.materials.append(floor_material)


def area_light(name, location, energy, size, color, target=(0, 0, 0.9)):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.shape = 'DISK'
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    verify_scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


area_light("Key", (0, -5, 7), 1900, 7, (1.0, 0.88, 0.76))
area_light("Fill", (-6, -1, 4), 1300, 6, (0.68, 0.82, 1.0))
area_light("Rim", (5, 4, 6), 1800, 5, (0.82, 0.90, 1.0))

camera_data = bpy.data.cameras.new("LineupCamera")
camera = bpy.data.objects.new("LineupCamera", camera_data)
verify_scene.collection.objects.link(camera)
camera.location = (5.2, -12.5, 4.4)
camera.rotation_euler = (Vector((0, 0, 0.92)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera_data.type = 'ORTHO'
camera_data.ortho_scale = 9.25
verify_scene.camera = camera

verify_scene.render.engine = 'BLENDER_EEVEE'
verify_scene.render.resolution_x = 1800
verify_scene.render.resolution_y = 900
verify_scene.render.resolution_percentage = 100
verify_scene.render.image_settings.file_format = 'PNG'
verify_scene.render.filepath = PREVIEW_PATH
verify_scene.render.film_transparent = False

report = {
    "artifact": EXPORT_PATH,
    "preview": PREVIEW_PATH,
    "bytes": os.path.getsize(EXPORT_PATH),
    "characters": build_receipt,
    "verification": {
        "reimported": True,
        "characterRoots": root_names,
        "meshCount": len(imported_meshes),
        "vertexCount": sum(len(obj.data.vertices) for obj in imported_meshes),
        "materialCount": len({material.name for obj in imported_meshes for material in obj.data.materials if material}),
        "boundsMin": list(low),
        "boundsMax": list(high),
        "animations": len(bpy.data.actions),
        "skins": sum(1 for obj in imported_meshes if obj.find_armature() is not None),
    },
}
with open(REPORT_PATH, 'w') as handle:
    json.dump(report, handle, indent=2)

bpy.ops.render.render(write_still=True)
print("KIMI_BLENDER_RESULT=" + json.dumps(report))
