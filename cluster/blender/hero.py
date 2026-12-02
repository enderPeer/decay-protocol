"""DECAY//PROTOCOL hero scene for Blender 4.5 (Cycles, GPU).

Three floating program cards textured with AI-generated move art, a glowing radiation
trefoil behind them, decaying shards, a glossy floor and bloom.

blender -b -P cluster/blender/hero.py -- <art_dir> <out.png> [width height samples]
blender -b -P cluster/blender/hero.py -- <art_dir> <out_prefix> <width> <height> <samples> anim <frames>
  art_dir holds move-*.png, bg-hero.png and card-back.png (the selected images)
  anim renders a seamless WebM loop: the trefoil turns 120 degrees (it looks the same
  after a third of a turn) while the cards float.
"""
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
ART, OUT = argv[0], argv[1]
W, H, SAMPLES = (int(argv[2]), int(argv[3]), int(argv[4])) if len(argv) >= 5 else (1600, 900, 160)
ANIM = len(argv) >= 7 and argv[5] == "anim"
FRAMES = int(argv[6]) if ANIM else 1
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- render settings: Cycles on the GPU (OptiX), denoised ----------
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Punchy"
except TypeError:
    pass


def hex_rgb(h, a=1.0):
    h = h.lstrip("#")
    lin = lambda c: (c / 255) ** 2.2
    return (lin(int(h[0:2], 16)), lin(int(h[2:4], 16)), lin(int(h[4:6], 16)), a)


def material(name, color="#141c36", metal=0.6, rough=0.3, emit=None, strength=0.0, image=None, image_emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = hex_rgb(color)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = hex_rgb(emit)
        p.inputs["Emission Strength"].default_value = strength
    if image:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(image)
        nt.links.new(tex.outputs["Color"], p.inputs["Base Color"])
        if image_emit:
            nt.links.new(tex.outputs["Color"], p.inputs["Emission Color"])
            p.inputs["Emission Strength"].default_value = image_emit
    return m


def link(obj):
    bpy.context.collection.objects.link(obj)
    return obj


def plane(name, w, h, mat):
    bpy.ops.mesh.primitive_plane_add(size=1)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, h, 1)
    o.data.materials.append(mat)
    return o


# ---------- cards ----------
def card(name, image, rim, loc, rot_deg, broken=False):
    """A card: dark beveled body, glowing rim behind it, art plane on the front."""
    root = bpy.data.objects.new(name, None)
    link(root)
    bpy.ops.mesh.primitive_cube_add(size=1)
    body = bpy.context.active_object
    body.scale = (1.0, 0.03, 1.4)
    bev = body.modifiers.new("bevel", "BEVEL")
    bev.width, bev.segments = 0.04, 4
    body.data.materials.append(material(name + "-body", "#141c36", metal=0.7, rough=0.25))
    body.parent = root
    glow = plane(name + "-rim", 1.08, 1.48, material(name + "-rim-mat", "#000000", 0, 1, emit=rim, strength=4))
    glow.rotation_euler = (math.radians(90), 0, 0)
    glow.location = (0, 0.03, 0)
    glow.parent = root
    art = plane(name + "-art", 0.86, 0.86, material(name + "-art-mat", image=image, metal=0, rough=0.5, image_emit=0.9))
    art.rotation_euler = (math.radians(90), 0, 0)
    art.location = (0, -0.018, 0.16)
    art.parent = root
    stripe = plane(name + "-stripe", 0.86, 0.06, material(name + "-stripe-mat", "#000000", 0, 1, emit=rim, strength=4))
    stripe.rotation_euler = (math.radians(90), 0, 0)
    stripe.location = (0, -0.018, -0.48)
    stripe.parent = root
    root.location = loc
    root.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    if broken:  # decay: shards drifting off the card's edge
        shard_mat = material("shard", "#000000", 0, 1, emit="#f472b6", strength=8)
        for i in range(9):
            bm = bmesh.new()
            pts = [Vector((random.uniform(-.06, .06), 0, random.uniform(-.06, .06))) for _ in range(3)]
            bm.faces.new([bm.verts.new(p) for p in pts])
            me = bpy.data.meshes.new("shard")
            bm.to_mesh(me)
            s = link(bpy.data.objects.new("shard", me))
            s.data.materials.append(shard_mat)
            s.location = (loc[0] + 0.55 + i * 0.09 + random.uniform(0, .08), loc[1] - 0.1, loc[2] + random.uniform(-.5, .6))
            s.rotation_euler = (random.uniform(0, 3), random.uniform(0, 3), random.uniform(0, 3))
            s.scale = (1 + i * .15,) * 3
    return root


cards = [
    card("card-left", os.path.join(ART, "move-guard.png"), "#60a5fa", (-1.25, 0.35, 0.05), (0, -14, 8)),
    card("card-right", os.path.join(ART, "move-counter.png"), "#f472b6", (1.25, 0.35, 0.05), (0, 14, -8), broken=True),
    card("card-center", os.path.join(ART, "move-strike.png"), "#f87171", (0, -0.15, 0.25), (0, 0, 0)),
]

# ---------- radiation trefoil core ----------
bm = bmesh.new()
for k in range(3):
    c = math.radians(90 + k * 120)
    outer = [(math.cos(c + math.radians(a)), math.sin(c + math.radians(a))) for a in range(-30, 31, 5)]
    inner = [(0.32 * math.cos(c + math.radians(a)), 0.32 * math.sin(c + math.radians(a))) for a in range(30, -31, -10)]
    bm.faces.new([bm.verts.new((x, 0, z)) for x, z in outer + inner])
ring = [bm.verts.new((0.18 * math.cos(t), 0, 0.18 * math.sin(t))) for t in [i * math.tau / 24 for i in range(24)]]
bm.faces.new(ring)
me = bpy.data.meshes.new("trefoil")
bm.to_mesh(me)
tref = link(bpy.data.objects.new("trefoil", me))
tref.modifiers.new("thick", "SOLIDIFY").thickness = 0.08
tref.data.materials.append(material("core", "#2a0f30", 0.2, 0.4, emit="#c026d3", strength=1.6))
tref.location = (0, 3.4, 1.05)
tref.scale = (1.35, 1.35, 1.35)
tref.rotation_euler = (0, math.radians(12), 0)

# ---------- floating particles ----------
for i in range(70):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=random.uniform(.008, .025), subdivisions=2,
                                          location=(random.uniform(-3.2, 3.2), random.uniform(-0.8, 3.5), random.uniform(-0.9, 2.2)))
    o = bpy.context.active_object
    o.data.materials.append(material(f"p{i}", "#000000", 0, 1, emit=random.choice(["#22d3ee", "#e879f9", "#9b85ff"]), strength=12))

# ---------- backdrop, floor, lights, camera ----------
bg = plane("backdrop", 16, 9, material("backdrop", "#000000", 0, 1, image=os.path.join(ART, "bg-hero.png"), image_emit=0.8))
bg.rotation_euler = (math.radians(90), 0, 0)
bg.location = (0, 6, 1)
floor = plane("floor", 30, 30, material("floor", "#0b1020", metal=0.4, rough=0.18))
floor.location = (0, 0, -1.25)

for name, loc, color, power in [("key", (-3, -4, 4), "#cfd8ff", 900), ("cyan", (-4, 1, 1), "#22d3ee", 700), ("magenta", (4, 1, 1.5), "#e879f9", 700)]:
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy, ld.size = power, 3
    ld.color = hex_rgb(color)[:3]
    lo = link(bpy.data.objects.new(name, ld))
    lo.location = loc
    lo.rotation_euler = (Vector((0, 0.5, 0.2)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 42
cam_data.dof.use_dof = True
cam_data.dof.focus_distance = 6.2
cam_data.dof.aperture_fstop = 3.2
cam = link(bpy.data.objects.new("cam", cam_data))
cam.location = (0, -6.2, 0.75)
cam.rotation_euler = (Vector((0, 0.6, 0.35)) - cam.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = cam

world = bpy.data.worlds.new("world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = hex_rgb("#05070f")
scene.world = world

# ---------- bloom in the compositor ----------
scene.use_nodes = True
nt = scene.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
rl = nt.nodes.new("CompositorNodeRLayers")
glare = nt.nodes.new("CompositorNodeGlare")
glare.glare_type = "BLOOM" if "BLOOM" in [e.identifier for e in glare.bl_rna.properties["glare_type"].enum_items] else "FOG_GLOW"
for prop, sock, val in [("threshold", "Threshold", 0.9), ("size", "Size", 7)]:
    if hasattr(glare, prop):
        setattr(glare, prop, val)
    elif sock in glare.inputs:
        glare.inputs[sock].default_value = val if sock != "Size" else 0.6
comp = nt.nodes.new("CompositorNodeComposite")
nt.links.new(rl.outputs["Image"], glare.inputs["Image"])
nt.links.new(glare.outputs["Image"], comp.inputs["Image"])

if not ANIM:
    scene.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
    print("rendered", OUT)
else:
    # Seamless loop: key frame 1 and frame FRAMES+1 identically, render frames 1..FRAMES.
    scene.frame_start, scene.frame_end = 1, FRAMES
    scene.render.fps = 24
    base = tref.rotation_euler.y
    for f, angle in ((1, 0.0), (FRAMES + 1, math.radians(120))):
        tref.rotation_euler.y = base + angle
        tref.keyframe_insert("rotation_euler", index=1, frame=f)
    for k, root in enumerate(cards):
        z0, amp, phase = root.location.z, (0.05, 0.05, 0.07)[k], (0.0, 0.5, 0.25)[k]
        for t in (0, .25, .5, .75, 1):
            root.location.z = z0 + amp * math.sin(2 * math.pi * (t + phase))
            root.keyframe_insert("location", index=2, frame=1 + round(t * FRAMES))
    for obj in [tref] + cards:
        for fc in obj.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR" if obj is tref else "BEZIER"
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "WEBM"
    scene.render.ffmpeg.codec = "WEBM"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.ffmpeg_preset = "GOOD"
    scene.render.ffmpeg.audio_codec = "NONE"
    scene.render.filepath = OUT
    bpy.ops.render.render(animation=True)
    print("rendered animation", OUT)
