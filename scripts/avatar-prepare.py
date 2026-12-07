"""Подготовка аватара Rocketbox для браузера (сейчас Sports_Female_02, текстуры f013).

blender -b --python prepare.py -- FBX TEXDIR WORKDIR OUT [preview]

1. Импорт FBX с мимикой, разворот лицом к -Y (в glTF это +Z, к камере), масштаб в метрах.
2. Материалы: цвет, рельеф, шероховатость (из карты бликов), прозрачность волос и ресниц.
   Свои текстуры из WORKDIR (одежда из avatar-clothes.py) важнее исходных. Часы с запястья удаляются.
   Подвёрнутая кромка майки (вырез, бретели, проймы) получает нормаль гладкой поверхности вокруг.
3. Лишние ключи формы удаляются, остаются артикуляция губ и мимика ARKit.
4. preview: кадры лица и кисти в Blender. Иначе экспорт GLB и rig.json: кончики пальцев, рельеф тела,
   карта расстояний до головы и туловища (без рук и волос) и толщина плеча и предплечья.
"""
import bpy, bmesh, sys, os, math, json
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
FBX, TEX, WORK, OUT = argv[:4]
MODE = argv[4] if len(argv) > 4 else 'export'
# Префикс текстур модели: f011, f013 …
PRE = next(f for f in os.listdir(TEX) if f.endswith('_body_color.tga')).split('_')[0]
print('PREFIX', PRE)


def tex(name):
    # Своя версия текстуры (например, одежда с рукавами) лежит в WORK и важнее исходной.
    for ext in ('png', 'tga'):
        for d in (WORK, TEX):
            p = f'{d}/{PRE}_{name}.{ext}'
            if os.path.exists(p):
                return p
    raise FileNotFoundError(name)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX, use_anim=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
print('ARM', arm.location[:], arm.rotation_euler[:], arm.scale[:])

# Часы на запястье (их остров внизу посередине текстуры тела) отвлекают от формы кисти: убираем.
bm = bmesh.new()
bm.from_mesh(mesh.data)
uvl = bm.loops.layers.uv.active
body_i = next(i for i, m in enumerate(mesh.data.materials) if m.name.endswith('_body'))
watch = []
for f in bm.faces:
    if f.material_index != body_i:
        continue
    cu = sum(l[uvl].uv.x for l in f.loops) / len(f.loops)
    cv = sum(l[uvl].uv.y for l in f.loops) / len(f.loops)
    # Только у самого запястья: у других моделей там может быть одежда.
    near = min(min((mesh.matrix_world @ v.co - arm.matrix_world @ arm.data.bones[f'Bip01 {s} Hand'].head_local).length for s in 'LR') for v in f.verts)
    if 0.31 < cu < 0.62 and cv < 0.15 and near < 0.08 * max(mesh.dimensions):
        watch.append(f)
zs_w = [(mesh.matrix_world @ v.co).z for f in watch for v in f.verts]
print('WATCH faces', len(watch), 'z', min(zs_w, default=0), max(zs_w, default=0))
bmesh.ops.delete(bm, geom=watch, context='FACES')
bm.to_mesh(mesh.data)
bm.free()
mesh.data.update()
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

# ---------- кромка майки ----------
# Майка смоделирована с подвёрнутой кромкой: у выреза, бретелей и пройм поверхность загибается
# валиком в пару миллиметров, нормали там смотрят вверх и назад. На однотонной кофте это читалось
# бы светлой линией выреза. В таких вершинах нормаль берём у гладкой поверхности вокруг (3 см).
# Только туловище (без рук) и только тело: шов шеи с головой не трогаем.
from mathutils.kdtree import KDTree
me = mesh.data
bi, hi = me.materials.find(f'{PRE}_body'), me.materials.find(f'{PRE}_head')
cn = [c.vector.copy() for c in me.corner_normals]
vloops = [[] for _ in me.vertices]
vmats = [set() for _ in me.vertices]
for poly in me.polygons:
    for li in poly.loop_indices:
        vi = me.loops[li].vertex_index
        vloops[vi].append(li)
        vmats[vi].add(poly.material_index)
vn = [sum((cn[l] for l in ls), Vector()).normalized() if ls else Vector((0, 0, 1)) for ls in vloops]
head_vs = {me.loops[li].vertex_index for poly in me.polygons if poly.material_index == hi for li in poly.loop_indices}
kd = KDTree(len(head_vs))
for vi in head_vs:
    kd.insert(me.vertices[vi].co, vi)
kd.balance()
sh = head_w('Bip01 L UpperArm')
torso = [vi for vi, ls in enumerate(vloops)
         if ls and vmats[vi] == {bi} and sh.z - 0.2 < me.vertices[vi].co.z < sh.z + 0.16
         and abs(me.vertices[vi].co.x) < abs(sh.x) + 0.01 and kd.find(me.vertices[vi].co)[2] > 2e-3]
yc = sum(me.vertices[vi].co.y for vi in torso) / len(torso)
kdt = KDTree(len(torso))
for vi in torso:
    kdt.insert(me.vertices[vi].co, vi)
kdt.balance()
hem = 0
for vi in torso:
    co = me.vertices[vi].co
    out = Vector((co.x, co.y - yc, 0)).normalized()
    ref = Vector()
    for _, u, _ in kdt.find_range(co, 0.03):
        if vn[u].dot(out) > -0.2:
            ref += vn[u]
    if ref.length < 1e-6:
        continue
    ref.normalize()
    creased = max(cn[vloops[vi][0]].angle(cn[l]) for l in vloops[vi]) > math.radians(8)
    if creased or vn[vi].angle(ref) > math.radians(25):
        for l in vloops[vi]:
            cn[l] = ref
        hem += 1
me.normals_split_custom_set(cn)
print('HEM verts', hem, 'of', len(torso))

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
        setup(m, tex('body_color'), tex('body_normal'), tex('body_rough'))
    elif n.endswith('_head'):
        setup(m, tex('head_color'), tex('head_normal'), tex('head_rough'))
    elif n.endswith('_opacity'):
        setup(m, tex('opacity_color'), alpha=True)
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

# ---------- объём тела без рук: расстояние до кожи со знаком (внутри < 0) ----------
# Нужен, чтобы плечо, предплечье и кисть не проходили сквозь грудь, живот и бёдра.
# Внутри или снаружи решает обобщённое число оборотов (у сетки без рук дыры у плеч).
import numpy as np, base64
bm = bmesh.new()
bm.from_mesh(mesh.data)
bm.transform(mesh.matrix_world)
mats = mesh.data.materials
kill = [f for f in bm.faces if any(armish(v) for v in f.verts) or mats[f.material_index].name.endswith('_opacity')]
bmesh.ops.delete(bm, geom=kill, context='FACES_ONLY')
bmesh.ops.triangulate(bm, faces=bm.faces[:])
tree = BVHTree.FromBMesh(bm)
tris = np.array([[tuple(v.co) for v in f.verts] for f in bm.faces], dtype=np.float64)
print('SDF tris', len(tris))
SD = 0.02
gx0, gx1 = -0.30, 0.30
gy0, gy1 = 0.70, 1.74   # glTF y (вверх)
gz0, gz1 = -0.20, 0.22  # glTF z (к зрителю)
gnx = int(round((gx1 - gx0) / SD)) + 1
gny = int(round((gy1 - gy0) / SD)) + 1
gnz = int(round((gz1 - gz0) / SD)) + 1
pts = []
for k in range(gnz):
    for j in range(gny):
        for i in range(gnx):
            # glTF (x, y, z) → Blender (x, -z, y)
            pts.append((gx0 + i * SD, -(gz0 + k * SD), gy0 + j * SD))
pts = np.array(pts)


def winding(p):
    a = tris[None, :, 0, :] - p[:, None, :]
    b = tris[None, :, 1, :] - p[:, None, :]
    c = tris[None, :, 2, :] - p[:, None, :]
    la, lb, lc = (np.linalg.norm(x, axis=2) for x in (a, b, c))
    num = np.einsum('ijk,ijk->ij', a, np.cross(b, c))
    den = la * lb * lc + np.einsum('ijk,ijk->ij', a, b) * lc + np.einsum('ijk,ijk->ij', a, c) * lb + np.einsum('ijk,ijk->ij', b, c) * la
    return (2 * np.arctan2(num, den)).sum(1) / (4 * math.pi)


wn = np.concatenate([winding(pts[i:i + 400]) for i in range(0, len(pts), 400)])
dist = np.array([tree.find_nearest(Vector(p))[3] for p in pts])
sdf = np.where(wn > 0.5, -dist, dist)
c = Vector((0, -0.05, nose_tip.z - 0.30))
print('SDF chest wn', winding(np.array([tuple(c)]))[0], 'inside', int((wn > 0.5).sum()), 'of', len(pts))
q = np.clip(np.round(sdf / 0.0025), -127, 127).astype(np.int8)
rig['body'] = {'x0': gx0, 'y0': gy0, 'z0': gz0, 'step': SD, 'nx': gnx, 'ny': gny, 'nz': gnz, 'unit': 0.0025,
               'sdf': base64.b64encode(q.tobytes()).decode()}
bm.free()

# Толщина руки: средний радиус плеча и предплечья у локтя и у запястья (как у капсул).
radii = {}
for seg, a_name, b_name in (('upper', 'UpperArm', 'Forearm'), ('fore', 'Forearm', 'Hand')):
    A = head_w(f'Bip01 L {a_name}')
    B = head_w(f'Bip01 L {b_name}')
    ax = (B - A).normalized()
    ln = (B - A).length
    bins = [[] for _ in range(4)]
    for v in verts_of(f'Bip01 L {a_name}', 0.6):
        t = (v - A).dot(ax) / ln
        if 0 <= t < 1:
            bins[min(3, int(t * 4))].append(((v - A) - ax * (v - A).dot(ax)).length)
    radii[seg] = [round(float(np.median(b)), 4) if b else None for b in bins]
rig['armRadius'] = radii
print('ARM RADII', radii)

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
