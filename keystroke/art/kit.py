"""Shared tools for modelling the sets in Blender (the `bpy` package) and baking their light.

Every set is modelled in metres with z up, lit with Cycles, and exported as
  models/<set>.glb            geometry, with a second UV set for the light
  models/<set>-<light>.webp   what the light does to every surface, bounces included
"""
import math
import os
import sys
import time

import bpy  # has to come first: it brings bmesh and mathutils with it
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "models")
SOURCES = os.environ.get("ART_SOURCES", os.path.join(HERE, "sources"))
os.makedirs(OUT, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 6
    s.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("sky")
    s.world = w
    return s


def rgb(hexa):
    c = [int(hexa[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


MATS = {}


def mat(name, color="#808080", rough=0.6, metal=0, glow=0, image=None, tint=None, scale=None):
    """A material. `metal` is only switched on for the export: light is baked as if matt."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    p = n["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*rgb(color), 1)
    p.inputs["Roughness"].default_value = rough
    if glow:
        p.inputs["Emission Color"].default_value = (*rgb(color), 1)
        p.inputs["Emission Strength"].default_value = glow
    if image:
        t = n.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(image, check_existing=True)
        m.node_tree.links.new(t.outputs[0], p.inputs["Base Color"])
    m["metal"] = metal
    MATS[name] = m
    return m


def obj(name, verts, faces, material, uvs=None, smooth=True, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.materials.append(material)
    layer = me.uv_layers.new(name="UVMap")
    if uvs is not None:
        for loop in me.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
    me.validate()
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if smooth:
        for poly in me.polygons:
            poly.use_smooth = True
    if parent:
        o.parent = parent
    return o


def shade(o, angle=35):
    """Smooth shading that keeps hard edges hard."""
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(0) < math.radians(angle)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    return o


def project(o, size=1.0, turn=False):
    """Box-projects the first UV set, `size` metres per repeat."""
    me = o.data
    layer = me.uv_layers[0]
    for poly in me.polygons:
        n = [abs(v) for v in poly.normal]
        k = n.index(max(n))
        a, b = [(1, 2), (0, 2), (0, 1)][k]
        if turn:
            a, b = b, a
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            layer.data[li].uv = (v[a] / size, v[b] / size)
    return o


def box(name, size, at, material, bevel=0.004, seg=3, rot=(0, 0, 0), uv=0.0, turn=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(
            bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.49), segments=seg, affect="EDGES", profile=0.5
        )
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material)
    me.uv_layers.new(name="UVMap")
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    shade(o, 60 if bevel else 20)
    if uv:
        project(o, uv, turn)
    o.location = at
    o.rotation_euler = rot
    return o


def round_rect(w, h, r, steps=6):
    pts = []
    for x, y, q in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 1), (-w / 2 + r, -h / 2 + r, 2), (w / 2 - r, -h / 2 + r, 3)):
        for i in range(steps + 1):
            a = (q + i / steps) * math.pi / 2
            pts.append((x + math.cos(a) * r, y + math.sin(a) * r))
    return pts


def loft(name, loops, material, cap=(True, True), angle=40, uv=0.0):
    """Skins equal-length loops [(points, z)], bottom to top."""
    n = len(loops[0][0])
    verts = [(x, y, z) for pts, z in loops for x, y in pts]
    faces = []
    for l in range(len(loops) - 1):
        for i in range(n):
            a, b = l * n + i, l * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    if cap[0]:
        faces.append(tuple(reversed(range(n))))
    if cap[1]:
        faces.append(tuple((len(loops) - 1) * n + i for i in range(n)))
    o = obj(name, verts, faces, material)
    shade(o, angle)
    if uv:
        project(o, uv)
    return o


def lathe(name, profile, material, seg=48, angle=40):
    """Spins [(radius, height)] round the z axis."""
    verts, faces = [], []
    n = len(profile)
    for i in range(seg):
        a = i / seg * math.tau
        verts += [(math.cos(a) * r, math.sin(a) * r, z) for r, z in profile]
    for i in range(seg):
        for j in range(n - 1):
            a, b = i * n + j, ((i + 1) % seg) * n + j
            faces.append((a, b, b + 1, a + 1))
    o = obj(name, verts, faces, material)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return shade(o, angle)


def tube(name, points, radius, material, res=8, sides=3):
    c = bpy.data.curves.new(name, "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = radius
    c.bevel_resolution = sides
    c.resolution_u = res
    c.use_fill_caps = True
    sp = c.splines.new("NURBS")
    sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points):
        p.co = (*q, 1)
    sp.use_endpoint_u = True
    sp.order_u = 4
    o = bpy.data.objects.new(name, c)
    bpy.context.scene.collection.objects.link(o)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    me.materials.clear()
    me.materials.append(material)
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return shade(o, 60)


def bring(path, at=(0, 0, 0), size=1.0, turn=0.0, keep=None, drop=(), faces=None, name=None):
    """Imports a glb, puts its base at `at`, and thins it to `faces` polygons."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    meshes = []
    for o in new:
        if o.type != "MESH" or (keep and o.name.split(".")[0] not in keep) or any(d in o.name for d in drop):
            continue
        m = o.matrix_world.copy()
        o.parent = None
        o.modifiers.clear()
        o.data = o.data.copy()
        o.animation_data_clear()
        o.data.transform(m)
        o.matrix_world = Matrix()
        meshes.append(o)
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o)
    pts = np.array([v.co for o in meshes for v in o.data.vertices])
    lo, hi = pts.min(0), pts.max(0)
    mid = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))
    total = sum(len(o.data.polygons) for o in meshes)
    for o in meshes:
        o.data.transform(Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(size, 4) @ Matrix.Translation(-mid))
        o.location = at
        if faces and total > faces:
            d = o.modifiers.new("thin", "DECIMATE")
            d.ratio = faces / total
            bpy.context.view_layer.objects.active = o
            with bpy.context.temp_override(object=o, active_object=o):
                bpy.ops.object.modifier_apply(modifier="thin")
        if name:
            o.name = f"{name}_{o.name}"
        while len(o.data.uv_layers) > 1:
            o.data.uv_layers.remove(o.data.uv_layers[-1])
    return meshes


def only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def unwrap(objs, weights, margin=0.0015):
    """A second UV set in which nothing overlaps; heavier things get more texels."""
    for o in objs:
        me = o.data
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        lm = me.uv_layers.new(name="light")
        me.uv_layers.active = lm
    only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        w = next((v for k, v in weights.items() if o.name.startswith(k)), 1)
        d = o.data.uv_layers["light"].data
        a = np.empty(len(d) * 2, np.float32)
        d.foreach_get("uv", a)
        d.foreach_set("uv", a * w)
    only(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=margin, rotate=True, margin_method="FRACTION", shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def fuse(objs, name="fused"):
    """One joined copy of everything, because baking many objects rebuilds the scene for each."""
    copies = []
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        c.parent = None
        c.matrix_world = o.matrix_world
        copies.append(c)
        o.hide_render = True
    only(copies)
    bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = name
    return out


def bake(objs, name, size, samples, top, colour=False):
    """Bakes light into models/<name>.webp. Stored as (light / top) ** (1 / 2.2)."""
    if os.environ.get("NOBAKE"):  # flat light, to try out a set in the page
        Image.new("RGB", (8, 8), (110, 110, 110)).save(os.path.join(OUT, name + ".webp"))
        return None
    t0 = time.time()
    s = bpy.context.scene
    img = bpy.data.images.new(name, size, size, float_buffer=True, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    for m in {m for o in objs for m in o.data.materials}:
        m.use_nodes = True
        n = m.node_tree.nodes
        t = n.get("bake") or n.new("ShaderNodeTexImage")
        t.name = "bake"
        t.image = img
        uv = n.get("bakeuv") or n.new("ShaderNodeUVMap")
        uv.name = "bakeuv"
        uv.uv_map = "light"
        m.node_tree.links.new(uv.outputs[0], t.inputs[0])
        n.active = t
        for q in n:
            if q.type == "BSDF_PRINCIPLED":
                for l in list(q.inputs["Metallic"].links):
                    m.node_tree.links.remove(l)
                q.inputs["Metallic"].default_value = 0
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    s.render.bake.margin = 6
    only(objs)
    bpy.ops.object.bake(
        type="DIFFUSE",
        pass_filter={"DIRECT", "INDIRECT"} | ({"COLOR"} if colour else set()),
        margin=6,
        use_clear=True,
    )
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)[:, :, :3]
    px = clean(px)
    print(f"BAKED {name} {time.time() - t0:.0f}s mean {px.mean():.3f} p99 {np.percentile(px, 99):.2f} max {px.max():.1f}")
    enc = np.clip(px / top, 0, 1) ** (1 / 2.2)
    Image.fromarray((enc[::-1] * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, name + ".webp"), quality=90, method=6)
    bpy.data.images.remove(img)
    return px


def clean(px):
    """Open Image Denoise has a filter made for baked light."""
    import pyoidn

    return pyoidn.denoise(np.ascontiguousarray(px, np.float32), hdr=True, filter_type="RTLightmap")


def export(objs, name):
    for m in {m for o in objs if o.type == "MESH" for m in o.data.materials}:
        for q in m.node_tree.nodes:
            if q.type == "BSDF_PRINCIPLED" and "metal" in m:
                q.inputs["Metallic"].default_value = m["metal"]
        for k in ("bake", "bakeuv"):
            if k in m.node_tree.nodes:
                m.node_tree.nodes.remove(m.node_tree.nodes[k])
    only(objs)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, name + ".raw.glb"),
        use_selection=True,
        export_apply=True,
        export_yup=False,
        export_extras=True,
        export_animations=False,
        export_tangents=False,
    )
    print("EXPORTED", name, sum(len(o.data.polygons) for o in objs if o.type == "MESH"), "faces", len(objs), "objects")


def sky(path=None, strength=1.0, colour="#ffffff", turn=0.0):
    w = bpy.context.scene.world
    w.use_nodes = True
    n = w.node_tree.nodes
    n.clear()
    bg = n.new("ShaderNodeBackground")
    bg.inputs[0].default_value = (*rgb(colour), 1)
    bg.inputs[1].default_value = strength
    if path:
        e = n.new("ShaderNodeTexEnvironment")
        e.image = bpy.data.images.load(path, check_existing=True)
        mp = n.new("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0, 0, turn)
        tc = n.new("ShaderNodeTexCoord")
        w.node_tree.links.new(tc.outputs["Generated"], mp.inputs[0])
        w.node_tree.links.new(mp.outputs[0], e.inputs[0])
        w.node_tree.links.new(e.outputs[0], bg.inputs[0])
    out = n.new("ShaderNodeOutputWorld")
    w.node_tree.links.new(bg.outputs[0], out.inputs[0])


def light(kind, at, power, colour="#ffffff", look=None, size=0.1, size_y=None, spot=None, angle=None, name="light"):
    d = bpy.data.lights.new(name, kind)
    d.energy = power
    d.color = rgb(colour)
    if kind == "AREA":
        d.size = size
        if size_y:
            d.shape = "RECTANGLE"
            d.size_y = size_y
    elif kind == "SUN":
        d.angle = angle or 0.01
    else:
        d.shadow_soft_size = size
        if spot:
            d.spot_size = spot
            d.spot_blend = 0.6
    o = bpy.data.objects.new(name, d)
    o.location = at
    if look is not None:
        o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)
    return o


def shot(path, at, look, fov=50, size=(960, 540), samples=48, pano=False, exposure=0.0):
    s = bpy.context.scene
    c = bpy.data.cameras.new("cam")
    o = bpy.data.objects.new("cam", c)
    s.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    c.clip_start = 0.01
    c.clip_end = 5000
    c.sensor_fit = "VERTICAL"
    c.angle = math.radians(fov)
    if pano:
        c.type = "PANO"
        c.panorama_type = "EQUIRECTANGULAR"
        o.rotation_euler = (math.pi / 2, 0, 0)
    s.camera = o
    s.cycles.samples = samples
    s.render.resolution_x, s.render.resolution_y = size
    s.view_settings.exposure = exposure
    s.render.filepath = path
    s.render.image_settings.file_format = "HDR" if path.endswith(".hdr") else "PNG"
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(o)
    print("SHOT", path)


def pano(name, at, top, samples=200, size=(512, 256)):
    """The whole room as seen from one point, for things to reflect; stored like baked light."""
    path = os.path.join(bpy.app.tempdir or "/tmp", name + ".hdr")
    shot(path, at, (at[0], at[1] + 1, at[2]), size=size, samples=samples, pano=True)
    img = bpy.data.images.load(path)
    px = np.empty(size[0] * size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(size[1], size[0], 4)[::-1, :, :3]
    print("PANO", name, "mean", px.mean(), "max", px.max())
    enc = np.clip(px / top, 0, 1) ** (1 / 2.2)
    Image.fromarray((enc * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, name + ".webp"), quality=92, method=6)
