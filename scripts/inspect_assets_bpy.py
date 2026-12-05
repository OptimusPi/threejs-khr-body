import bpy
import json
import math
import os
from mathutils import Vector

ROOT = "/Users/nate/Documents/GitHub/threejs-khr-body"
OUT = os.path.join(ROOT, ".preview")
os.makedirs(OUT, exist_ok=True)

ASSETS = {
    "male_fat": "assets-backup/characters/male/male-fat.glb",
    "male_fit": "assets-backup/characters/male/male-fit.glb",
    "female": "source-assets/female/female-mannequin-t-pose-white-01.glb",
    "male_complete": "assets-backup/sets/complete-outfits/male-outfit-complete-unrigged.glb",
    "male_tank": "assets-backup/clothing/tops/male-tank-beige.glb",
    "male_pants": "assets-backup/clothing/pants/jeans-blue.glb",
    "male_jacket": "assets-backup/clothing/jackets/jacket-brown-01.glb",
    "male_hoodie": "assets-backup/clothing/jackets/hooded-jacket-olive-01.glb",
    "male_cargo": "assets-backup/clothing/pants/cargo-pants-olive-01.glb",
    "male_shoes": "assets-backup/shoes/high-top-sneakers-black.glb",
    "female_top": "assets-backup/clothing/tops/female-crop-top-black.glb",
    "female_pants": "assets-backup/clothing/pants/pants-white-01.glb",
    "female_dress": "assets-backup/clothing/dresses/dress-gray-01.glb",
    "female_shoes": "assets-backup/shoes/sneaker-single-black-01.glb",
    "hair": "assets-backup/hair/curly-hair-brown.glb",
}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0


def mesh_objects(objects):
    return [o for o in objects if o.type == 'MESH']


def world_bounds(objects):
    points = []
    for obj in mesh_objects(objects):
        points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    if not points:
        return None
    low = Vector(tuple(min(p[i] for p in points) for i in range(3)))
    high = Vector(tuple(max(p[i] for p in points) for i in range(3)))
    return low, high


def bounds_record(objects):
    bounds = world_bounds(objects)
    if bounds is None:
        return None
    low, high = bounds
    return {
        "min": list(low),
        "max": list(high),
        "dimensions": list(high - low),
        "center": list((high + low) * 0.5),
        "meshes": len(mesh_objects(objects)),
        "vertices": sum(len(o.data.vertices) for o in mesh_objects(objects)),
        "materials": sorted({m.name for o in mesh_objects(objects) for m in o.data.materials if m}),
    }


def import_asset(relative_path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, relative_path))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    return new


report = {}
for key, relative_path in ASSETS.items():
    objects = import_asset(relative_path)
    report[key] = {"path": relative_path, **(bounds_record(objects) or {})}
    for obj in objects:
        bpy.data.objects.remove(obj, do_unlink=True)

body_paths = {k: ASSETS[k] for k in ("male_fat", "male_fit", "female")}
for index, (key, relative_path) in enumerate(body_paths.items()):
    objects = import_asset(relative_path)
    bounds = world_bounds(objects)
    low, high = bounds
    height = max(high.z - low.z, 0.001)
    scale = 2.0 / height
    root = bpy.data.objects.new(key.upper(), None)
    scene.collection.objects.link(root)
    for obj in objects:
        if obj.parent is None:
            obj.parent = root
    root.scale = (scale, scale, scale)
    bpy.context.view_layer.update()
    low, high = world_bounds(objects)
    center = (low + high) * 0.5
    root.location.x += (index - 1) * 2.1 - center.x
    root.location.y -= center.y
    root.location.z -= low.z
    bpy.context.view_layer.update()
    report[key]["normalized"] = bounds_record(objects)

# Studio setup for a quick alignment preview.
world = bpy.data.worlds.new("PreviewWorld")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.055, 0.065, 0.085, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.35

floor_mat = bpy.data.materials.new("Floor")
floor_mat.diffuse_color = (0.12, 0.14, 0.18, 1)
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.006))
floor = bpy.context.object
floor.name = "PreviewFloor"
floor.data.materials.append(floor_mat)


def area_light(name, location, energy, size, color):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.shape = 'DISK'
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = location
    direction = Vector((0, 0, 1)) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


area_light("Key", (1, -4, 6), 1100, 5, (1.0, 0.88, 0.76))
area_light("Fill", (-4, -1, 3), 800, 4, (0.68, 0.82, 1.0))
area_light("Rim", (2, 4, 5), 1200, 3, (0.82, 0.9, 1.0))

camera_data = bpy.data.cameras.new("Camera")
camera = bpy.data.objects.new("Camera", camera_data)
scene.collection.objects.link(camera)
camera.location = (4.8, -9.5, 4.0)
target = Vector((0, 0, 1.0))
camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera_data.type = 'ORTHO'
camera_data.ortho_scale = 7.1
scene.camera = camera

scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1400
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = os.path.join(OUT, "bodies.png")
scene.render.film_transparent = False

with open(os.path.join(OUT, "asset-inspection.json"), "w") as handle:
    json.dump(report, handle, indent=2)

bpy.ops.render.render(write_still=True)
print("KIMI_ASSET_INSPECTION=" + json.dumps(report))
