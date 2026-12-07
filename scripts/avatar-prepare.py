"""Подготовка Rocketbox Female_Adult_11 для браузера.

blender -b --python prepare.py -- FBX TEXDIR WORKDIR OUT [preview]

1. Импорт FBX с мимикой, разворот лицом к -Y (в glTF это +Z, к камере), масштаб в метрах.
2. Материалы: цвет, рельеф, шероховатость (из карты бликов), прозрачность волос и ресниц.
3. Лишние ключи формы удаляются, остаются артикуляция губ и мимика ARKit.
4. preview: кадры лица и кисти в Blender. Иначе экспорт GLB и rig.json (кончики пальцев, рельеф тела).
"""
import bpy, bmesh, sys, os, math, json
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
FBX, TEX, WORK, OUT = argv[:4]
MODE = argv[4] if len(argv) > 4 else 'export'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX, use_anim=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
print('ARM', arm.location[:], arm.rotation_euler[:], arm.scale[:])
print('MESH', mesh.location[:], mesh.rotation_euler[:], mesh.scale[:])


def head_w(name):
    return arm.matrix_world @ arm.data.bones[name].head_local


# Куда смотрит лицо: от головы к носу, в горизонтальной плоскости.
fwd = head_w('Bip01 MNose') - head_w('Bip01 Head')
fwd.z = 0
fwd.normalize()
ang = math.atan2(fwd.y, fwd.x)
target = -math.pi / 2  # -Y
rot = target - ang
print('FORWARD', fwd[:], 'rotate by deg', math.degrees(rot))
bpy.context.view_layer.update()
arm.matrix_world = Matrix.Rotation(rot, 4, 'Z') @ arm.matrix_world
bpy.context.view_layer.update()

# Рост в метрах: от ступней до макушки (верх головы оцениваем по вершинам).
zs = [(mesh.matrix_world @ v.co).z for v in mesh.data.vertices]
height = max(zs) - min(zs)
print('HEIGHT before', height)
k = 1.66 / height
arm.matrix_world = Matrix.Scale(k, 4) @ arm.matrix_world
bpy.context.view_layer.update()

# Применить поворот и масштаб к арматуре и мешу.
for o in bpy.data.objects:
    o.select_set(o in (arm, mesh))
bpy.context.view_layer.objects.active = arm
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.context.view_layer.update()
zs = [(mesh.matrix_world @ v.co).z for v in mesh.data.vertices]
print('HEIGHT after', max(zs) - min(zs), 'min z', min(zs))
# Ступни на нуле.
dz = -min(zs)
arm.location.z += dz
bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
bpy.context.view_layer.update()
print('NOSE', head_w('Bip01 MNose')[:], 'HEAD', head_w('Bip01 Head')[:])
print('L UpperArm', head_w('Bip01 L UpperArm')[:], 'R UpperArm', head_w('Bip01 R UpperArm')[:])

# ---------- материалы ----------
def img(path, non_color=False):
    im = bpy.data.images.load(path, check_existing=True)
    if non_color:
        im.colorspace_settings.name = 'Non-Color'
    return im


def setup(mat, color, normal=None, rough=None, alpha=False):
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = img(color)
    nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    if alpha:
        nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
        try:
            mat.surface_render_method = 'DITHERED'
        except Exception:
            pass
        mat.blend_method = 'HASHED' if hasattr(mat, 'blend_method') else None
    if normal:
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = img(normal, True)
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    if rough:
        tr = nt.nodes.new('ShaderNodeTexImage')
        tr.image = img(rough, True)
        nt.links.new(tr.outputs['Color'], bsdf.inputs['Roughness'])
    else:
        bsdf.inputs['Roughness'].default_value = 0.8
    bsdf.inputs['Metallic'].default_value = 0.0


for m in mesh.data.materials:
    n = m.name
    if n.endswith('_body'):
        setup(m, f'{TEX}/f011_body_color.tga', f'{TEX}/f011_body_normal.tga', f'{WORK}/f011_body_rough.png')
    elif n.endswith('_head'):
        setup(m, f'{TEX}/f011_head_color.tga', f'{TEX}/f011_head_normal.tga', f'{WORK}/f011_head_rough.png')
    elif n.endswith('_opacity'):
        setup(m, f'{TEX}/f011_opacity_color.tga', alpha=True)
    print('MATERIAL', n)

# ---------- ключи формы ----------
KEEP_AK = {1, 2, 3, 4, 5, 7, 8, 9, 10, 19, 20, 21, 22, 25, 27, 28, 29, 30, 31, 32, 34, 35, 36, 37, 38, 40, 41, 44, 45, 46, 47, 48, 49}
sk = mesh.data.shape_keys
names = [kb.name for kb in sk.key_blocks]
for kb in list(sk.key_blocks)[1:]:
    n = kb.name
    keep = n.startswith('AA_VI_') or (n.startswith('AK_') and int(n[3:5]) in KEEP_AK)
    if not keep:
        mesh.shape_key_remove(kb)
print('SHAPEKEYS kept', len(mesh.data.shape_keys.key_blocks) - 1)

pb = arm.pose.bones


def pose_rot(name, axis, deg):
    b = pb[name]
    b.rotation_mode = 'XYZ'
    e = list(b.rotation_euler)
    e['XYZ'.index(axis)] += math.radians(deg)
    b.rotation_euler = e


if MODE == 'preview':
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.08, 0.1, 0.16, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0

    def light(name, kind, loc, energy, size=1.0):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        if kind == 'AREA':
            ld.size = size
        o = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(o)
        o.location = loc
        d = Vector((0, 0, 1.45)) - Vector(loc)
        o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        return o

    light('key', 'AREA', (-0.9, -1.4, 2.0), 180, 1.2)
    light('fill', 'AREA', (1.2, -1.2, 1.5), 60, 1.5)
    light('rim', 'AREA', (0.6, 1.0, 2.0), 80, 1.0)

    cam_d = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam

    def shoot(path, at, dist, lens=85):
        cam_d.lens = lens
        cam.location = Vector(at) + Vector((0, -dist, 0))
        cam.rotation_euler = (Vector(at) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)

    nose = head_w('Bip01 MNose')
    shoot(f'{OUT}/prev_face.png', nose, 0.9)
    # Левая рука вперёд: локоть согнут, кисть перед грудью.
    hand = head_w('Bip01 L Hand')
    shoot(f'{OUT}/prev_hand_bind.png', hand + Vector((0, 0, 0.05)), 0.6)
    # Кулак.
    for f in '1234':
        for seg, deg in (('', 70), ('1', 95), ('2', 60)):
            pose_rot(f'Bip01 L Finger{f}{seg}', 'Z', deg)
    bpy.context.view_layer.update()
    shoot(f'{OUT}/prev_hand_fistZ.png', hand + Vector((0, 0, 0.05)), 0.6)
    sys.exit(0)

# Цвета вершин в glTF умножаются на текстуру: убираем.
for ca in list(mesh.data.color_attributes):
    mesh.data.color_attributes.remove(ca)
# ---------- экспорт ----------
G = lambda v: [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]  # Blender → glTF (Y вверх, лицо к +Z)
bones = arm.data.bones
groups = {g.index: g.name for g in mesh.vertex_groups}


def verts_of(bone_name, thr=0.5):
    gi = mesh.vertex_groups[bone_name].index
    out = []
    for v in mesh.data.vertices:
        for g in v.groups:
            if g.group == gi and g.weight >= thr:
                out.append(mesh.matrix_world @ v.co)
    return out


rig = {'tips': {}, 'counts': {}}
for side in 'LR':
    for f, (mid, dist) in enumerate([('0', '01'), ('1', '11'), ('2', '21'), ('3', '31'), ('4', '41')]):
        # Ось последней фаланги: от сустава перед ней к её началу.
        a = head_w(f'Bip01 {side} Finger{f}{dist[1:]}' if False else f'Bip01 {side} Finger{dist}')
        b_name = f'Bip01 {side} Finger{dist[0]}{int(dist[1]) + 1}'
        b = head_w(b_name)
        axis = (b - a).normalized()
        vs = verts_of(b_name, 0.5)
        far = max(((v - b).dot(axis) for v in vs), default=0.0)
        tip = b + axis * far
        rig['tips'][b_name] = G(tip)
        rig['counts'][b_name] = len(vs)
# Сколько вершин у кисти: насколько она детальна.
for side in 'LR':
    names = [n for n in groups.values() if n.startswith(f'Bip01 {side} Finger') or n == f'Bip01 {side} Hand']
    idx = {mesh.vertex_groups[n].index for n in names}
    rig['counts'][f'hand_{side}'] = sum(1 for v in mesh.data.vertices if any(g.group in idx and g.weight > 0.3 for g in v.groups))
rig['counts']['all'] = len(mesh.data.vertices)

# Кончик носа: самая передняя вершина в середине лица.
mn = head_w('Bip01 MNose')
cands = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
cands = [c for c in cands if abs(c.x) < 0.01 and abs(c.z - mn.z) < 0.04]
nose_tip = min(cands, key=lambda c: c.y)
rig['noseTip'] = G(nose_tip)
for n in ['Bip01 L UpperArm', 'Bip01 R UpperArm', 'Bip01 Head', 'Bip01 Neck', 'Bip01 LEye', 'Bip01 REye', 'Bip01 MNose', 'Bip01 MJaw']:
    rig.setdefault('joints', {})[n] = G(head_w(n))

# Рельеф передней поверхности головы и туловища без рук: глубина z (к камере) на сетке x, y.
ARMS = ('UpperArm', 'Forearm', 'Hand', 'Finger')
arm_idx = {g.index for g in mesh.vertex_groups if any(k in g.name for k in ARMS)}
bm = bmesh.new()
bm.from_mesh(mesh.data)
bm.transform(mesh.matrix_world)
bm.verts.ensure_lookup_table()
dw = mesh.data.vertices
def armish(v):
    return sum(g.weight for g in dw[v.index].groups if g.group in arm_idx) > 0.3
kill = [f for f in bm.faces if any(armish(v) for v in f.verts)]
bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
tree = BVHTree.FromBMesh(bm)
STEP = 0.01
x0, x1 = -0.32, 0.32
y0, y1 = nose_tip.z - 0.62, nose_tip.z + 0.16
nx = int(round((x1 - x0) / STEP)) + 1
ny = int(round((y1 - y0) / STEP)) + 1
depth = []
for j in range(ny):
    row = []
    zz = y1 - j * STEP  # сверху вниз
    for i in range(nx):
        xx = x0 + i * STEP
        hit = tree.ray_cast(Vector((xx, -2.0, zz)), Vector((0, 1, 0)), 4.0)
        row.append(round(-hit[0].y, 4) if hit[0] is not None else None)
    depth.append(row)
rig['depth'] = {'x0': x0, 'yTop': round(y1, 5), 'step': STEP, 'nx': nx, 'ny': ny, 'z': depth}
bm.free()

os.makedirs(OUT, exist_ok=True)
json.dump(rig, open(f'{OUT}/rig.json', 'w'))
print('RIG', json.dumps({k: v for k, v in rig.items() if k != 'depth'}))

for o in bpy.data.objects:
    o.select_set(o in (arm, mesh))
bpy.ops.export_scene.gltf(
    filepath=f'{OUT}/aigerim_raw.glb', export_format='GLB', use_selection=True,
    export_yup=True, export_skins=True, export_morph=True, export_morph_normal=True,
    export_try_sparse_sk=True, export_animations=False, export_def_bones=False,
    export_image_format='AUTO', export_apply=False, export_tangents=False,
)
print('EXPORTED')
