# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = ["bpy==4.5.18","numpy==1.26.4","Pillow"]
# ///

"""Run with uv run warehouse.py in this directory. All dimensions in metres."""

import json
from pathlib import Path

import bpy
from mathutils import Vector
from bake import bake

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new("Overcast skylight")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get("Background")
bg.inputs["Color"].default_value = (0.56, 0.72, 1, 1)
bg.inputs["Strength"].default_value = 0.62


def surface(label, color):
    mat = bpy.data.materials.new(label)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = 0.68
    return mat


wall = surface("Wall", (0.43, 0.46, 0.48))
deck = surface("Roof", (0.38, 0.42, 0.47))
frame = surface("Steel", (0.12, 0.14, 0.16))
rack = surface("Loaded racks", (0.26, 0.21, 0.16))


def box(mat, x, y, z, width, height, depth):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y))
    obj = bpy.context.object
    obj.name = mat.name
    obj.dimensions = (width, depth, height)
    obj.data.materials.append(mat)


for sign in [-1, 1]:
    box(wall, 12.1 * sign, 5, 0, .2, 10, 32)
    box(wall, 0, 5, 16.1 * sign, 24, 10, .2)
    box(rack, 8.35 * sign, 3.3, 0, 2.7, 6.6, 24)
    box(deck, 9.75 * sign, 10, 0, 4.5, .12, 32)
    box(deck, 3 * sign, 10, 0, 3, .12, 32)

for z in [-8, 9]:
    box(wall, 0, 3.5, z, 14, 7, .2)
for x in [-6, 0, 6]:
    for z in [-13.5, 13.5]:
        box(deck, x, 10, z, 3, .12, 5)
    box(frame, x, 10, 0, .08, .12, 22)
    for z in range(-9, 10, 2):
        box(frame, x, 10, z, 3, .12, .1)

for x in [-3, 3]:
    for z in [-6, 0, 6]:
        bpy.ops.object.light_add(type="AREA", location=(x, -z, 8))
        lamp = bpy.context.object.data
        lamp.shape = "RECTANGLE"
        lamp.size = .38
        lamp.size_y = 2.4
        lamp.color = (.75, .87, 1)
        lamp.energy = 60

config = Path("grid-source.json")
sun = json.loads(config.read_text())["sun"]
x, y, z = sun["direction"]
bpy.ops.object.light_add(type="SUN", location=(x * 12, -z * 12, y * 12))
light = bpy.context.object
light.rotation_euler = (-Vector((x, -z, y))).to_track_quat("-Z", "Y").to_euler()
light.data.name = "Sun"
light.data.color = sun["color"]
light.data.energy = sun["energy"]
light.data.angle = 0.014
bake(config, "ready", size=2048, samples=48)
