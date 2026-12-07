"""Одежда и глаза для показа жестов.

blender -b --python avatar-clothes.py -- FBX TEXDIR WORKDIR [r,g,b]

Запускать до avatar-prepare.py: он берёт перерисованные текстуры из WORKDIR.

Переводчики жестового языка носят однотонный тёмный верх: кисти на нём хорошо видны.
У модели Rocketbox майка и голые руки нарисованы на текстуре тела, поэтому кофта тоже рисуется
на текстурах: кожа плеч, груди и рук до запястья и сама майка перекрашиваются в ткань,
складки и тени берутся из исходной текстуры. Кисти остаются кожей, у запястья манжета.
Верх груди нарисован на текстуре головы: там круглый ворот.
Радужка темнее (карие глаза), нарисованные блики убраны: блик в сцене свой.

На выходе в WORKDIR: PRE_body_color.png, PRE_body_rough.png, PRE_head_color.png, PRE_head_rough.png.
"""
import bpy, sys, os, math
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
FBX, TEX, WORK = argv[:3]
BASE = [float(x) for x in argv[3].split(',')] if len(argv) > 3 else [0.06, 0.19, 0.20]  # тёмный изумруд
PRE = next(f for f in os.listdir(TEX) if f.endswith('_body_color.tga')).split('_')[0]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX, use_anim=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
me = mesh.data
me.calc_loop_triangles()

P = np.array([tuple(mesh.matrix_world @ v.co) for v in me.vertices])
nv = len(P)
M = 1.66 / (P[:, 2].max() - P[:, 2].min())  # единицы FBX → метры
print('PREFIX', PRE, 'verts', nv)


def hw(name):
    return np.array(tuple(arm.matrix_world @ arm.data.bones[name].head_local))


gidx = {g.name: g.index for g in mesh.vertex_groups}


def wsum(pred):
    ids = {gi for n, gi in gidx.items() if pred(n)}
    w = np.zeros(nv)
    for v in me.vertices:
        for g in v.groups:
            if g.group in ids:
                w[v.index] += g.weight
    return w


hand_w = wsum(lambda n: n.endswith(' Hand') or ' Finger' in n)

# Координата вдоль предплечья от запястья, метры: >0 кисть, <0 рука. Только у вершин рядом с предплечьем.
cuff_c = np.full(nv, -1.0)
for side in 'LR':
    E = hw(f'Bip01 {side} Forearm')
    W = hw(f'Bip01 {side} Hand')
    d = (W - E) / np.linalg.norm(W - E)
    rel = P - W
    along = rel @ d
    radial = np.linalg.norm(rel - np.outer(along, d), axis=1)
    near = (radial * M < 0.07) & (along * M > -0.35) & (along * M < 0.25)
    cuff_c = np.where(near, np.maximum(cuff_c, along * M), cuff_c)

pelvis_z = hw('Bip01 Pelvis')[2]
up = (P[:, 2] - pelvis_z) * M  # выше таза > 0

# Ворот: высота относительно основания шеи и угол вокруг шеи (0 спереди, 180 сзади).
N = hw('Bip01 Neck')
fwd = hw('Bip01 MNose') - hw('Bip01 Head')
fwd[2] = 0
fwd /= np.linalg.norm(fwd)
side_ax = np.cross([0, 0, 1], fwd)
rel = P - N
theta = np.arctan2(rel @ side_ax, rel @ fwd)
z_rel = rel[:, 2] * M
# Линия ворота: спереди на 3 см ниже основания шеи, сбоку на уровне, сзади на 1 см выше.
neck_line = -0.005 - 0.02 * np.cos(theta) - 0.005 * np.cos(2 * theta)
below_neck = neck_line - z_rel  # >0 под воротом (ткань)

mi = {m.name.split('_')[-1]: i for i, m in enumerate(me.materials)}
uvl = me.uv_layers.active.data


def raster(material, attrs, w, h, grow=64):
    """Атрибуты вершин, интерполированные по треугольникам материала в пиксели текстуры (строки снизу вверх)."""
    A = np.full((h, w, attrs.shape[1]), np.nan, dtype=np.float32)
    for t in me.loop_triangles:
        if t.material_index != mi[material]:
            continue
        uv = np.array([tuple(uvl[l].uv) for l in t.loops]) * [w, h] - 0.5
        va = attrs[list(t.vertices)]
        x0, y0 = np.floor(uv.min(0)).astype(int)
        x1, y1 = np.ceil(uv.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, w - 1), min(y1, h - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        (ax, ay), (bx, by), (cx, cy) = uv
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        l0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        l1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        l2 = 1 - l0 - l1
        inside = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not inside.any():
            continue
        val = l0[..., None] * va[0] + l1[..., None] * va[1] + l2[..., None] * va[2]
        sub = A[y0:y1 + 1, x0:x1 + 1]
        sub[inside] = val[inside]
    covered = ~np.isnan(A[:, :, 0])
    # Поля вокруг островов (чтобы при уменьшении текстуры не просвечивала кожа): заполняем соседями.
    for k in range(grow):
        miss = np.isnan(A[:, :, 0])
        if not miss.any():
            break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sh = np.roll(A, (dy, dx), axis=(0, 1))
            take = miss & ~np.isnan(sh[:, :, 0])
            A[take] = sh[take]
            miss = np.isnan(A[:, :, 0])
    return A, covered


def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[:, :, :3].copy()


def save(arr, path, gray=False):
    hh, ww = arr.shape[:2]
    im = bpy.data.images.new(os.path.basename(path), ww, hh, alpha=False)
    rgba = np.ones((hh, ww, 4), dtype=np.float32)
    rgba[:, :, :3] = arr[..., None] if gray else arr
    im.pixels.foreach_set(np.clip(rgba, 0, 1).ravel())
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    print('SAVED', path)


def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def smooth(a, b, x):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def blur(a, r):
    """Размытие коробкой r пикселей по строкам и столбцам."""
    k = 2 * r + 1
    c = np.cumsum(np.pad(a, ((r + 1, r), (0, 0)), mode='edge'), axis=0)
    a = (c[k:] - c[:-k]) / k
    c = np.cumsum(np.pad(a, ((0, 0), (r + 1, r)), mode='edge'), axis=1)
    return (c[:, k:] - c[:, :-k]) / k


def local_mean(v, m, r):
    """Среднее v по соседям в пределах маски m."""
    return blur(v * m, r) / np.maximum(blur(m.astype(np.float32), r), 1e-4)


rng = np.random.default_rng(7)


def fill_from(v, ok, r):
    """Значения v там, где ok мало, по гладкому продолжению соседей с ok (нормированная свёртка).
    Где в радиусе r соседей нет (узкая бретель у края развёртки), радиус больше; совсем без
    соседей остаётся само v."""
    w = ok.astype(np.float32)
    vv = v if v.ndim == 3 else v[..., None]
    out = vv.copy()
    done = np.zeros(w.shape, dtype=bool)
    for rad in (r, 2 * r, 4 * r):
        den = blur(w, rad)
        num = np.stack([blur(vv[..., c] * w, rad) for c in range(vv.shape[2])], axis=2)
        use = ~done & (den > 0.1)
        out[use] = num[use] / den[use][:, None]
        done |= use
    return out if v.ndim == 3 else out[..., 0]


def fabric(src, mask, region, parts, band, seam=None, src_ok=None):
    """Перекрасить пиксели под маской в ткань. Тени и складки из исходной яркости, нормированной
    по соседям своей части (кожа, майка), поэтому граница майки и кожи не видна. Полоса seam
    вдоль бывшего края майки заполняется тоном соседей: кромка выреза не просвечивает."""
    L = lin(src)
    lum = L @ np.array([0.2126, 0.7152, 0.0722])
    shade = np.ones_like(lum)
    for part in parts:
        if not part.any():
            continue
        ref = local_mean(lum, part, 28)
        s = np.clip(lum / np.maximum(ref, 1e-4), 0.55, 1.12)
        shade = np.where(part, s, shade)
    shade = np.where(region, 0.6 * blur(shade, 2) + 0.4 * shade, 1)
    if seam is not None:
        shade = shade * (1 - seam) + fill_from(shade, src_ok & (seam < 0.02), 20) * seam
    # Ровный тон ткани оживляет лёгкий шум трикотажа.
    noise = blur(rng.normal(0, 1, lum.shape).astype(np.float32), 1) * 0.06
    shade = shade * (1 + noise) * (1 - 0.16 * band)
    col = lin(np.array(BASE))[None, None, :] * shade[..., None] * 1.15
    out = L * (1 - mask[..., None]) + col * mask[..., None]
    return srgb(out)


def sat_of(src):
    mx = src.max(2)
    return (mx - src.min(2)) / np.maximum(mx, 1e-4)


def rough_out(name, mask):
    src = f'{WORK}/{PRE}_{name}_rough_src.png'
    if not os.path.exists(src):
        os.rename(f'{WORK}/{PRE}_{name}_rough.png', src)
    r = load(src)[:, :, 0]
    save(r * (1 - mask) + 0.92 * mask, f'{WORK}/{PRE}_{name}_rough.png', gray=True)


CUFF = -0.02  # манжета в 2 см от запястья

# ---------- тело ----------
src = load(f'{TEX}/{PRE}_body_color.tga')
h, w = src.shape[:2]
A, cov = raster('body', np.stack([hand_w, cuff_c, up, below_neck], axis=1), w, h)
hand_t, cuff_t, up_t, _bn = [np.nan_to_num(A[:, :, i], nan=-9) for i in range(4)]
lum = lin(src) @ np.array([0.2126, 0.7152, 0.0722])
# Всё светлое выше таза (майка и кожа), кроме кисти. Тёмные брюки и часы остаются.
region = (up_t > -0.02) & (hand_t < 0.5) & (lum > 0.03)
mask = region * smooth(CUFF + 0.002, CUFF - 0.002, cuff_t)
skin = region & (sat_of(src) > 0.18)
band = smooth(CUFF - 0.016, CUFF - 0.012, cuff_t) * (1 - smooth(CUFF - 0.001, CUFF, cuff_t))
# Бывший край майки: граница кожи и ткани (бретели) и края островов развёртки (вырез, проймы,
# боковые швы майки лежат по ним). Полоса ±12 пикселей вокруг, в ней кромка с окантовкой и швами.
edge = np.zeros(skin.shape, dtype=np.float32)
for ax in (0, 1):
    edge = np.maximum(edge, (skin != np.roll(skin, 1, axis=ax)) & region)
    for sh in (1, -1):
        edge = np.maximum(edge, cov & ~np.roll(cov, sh, axis=ax) & region)
seam = np.clip(blur(edge, 12) * 40, 0, 1)
seam = blur(seam, 3) * mask
body_out = fabric(src, mask, region, [skin, region & ~skin], band, seam, region & cov)

# Кожа кистей в Rocketbox розовее лица: у подбородка кулак выглядел бы чужим.
# Подгоняем средний цвет кистей под средний цвет щёк.
head_src = load(f'{TEX}/{PRE}_head_color.tga')
hh = head_src.shape[0]
cheeks = np.concatenate([head_src[hh - 840:hh - 760, 820:900].reshape(-1, 3), head_src[hh - 840:hh - 760, 1150:1230].reshape(-1, 3)])
face_lin = np.median(lin(cheeks), axis=0)
hand_px = (hand_t > 0.5) & (lum > 0.05) & (sat_of(src) > 0.15)
hand_lin = np.median(lin(src[hand_px]), axis=0)
gain = face_lin / np.maximum(hand_lin, 1e-4)
print('SKIN face', face_lin.round(3), 'hand', hand_lin.round(3), 'gain', gain.round(3))
keep = (hand_t > 0.3) | ((cuff_t > CUFF - 0.004) & (up_t > -0.02))
k = (keep * (1 - mask))[..., None]
body_lin = lin(body_out)
body_out = srgb(body_lin * (1 - k) + body_lin * gain[None, None, :] * k)
save(body_out, f'{WORK}/{PRE}_body_color.png')
rough_out('body', mask)
# Рельеф: у майки по краю окантовка и швы бретелек, на кофте их быть не должно.
# Полосу вдоль бывшего края заполняем гладким рельефом соседей.
nrm = load(f'{TEX}/{PRE}_body_normal.tga')
flat = fill_from(nrm, region & cov & (seam < 0.02), 20)
v = flat * 2 - 1
v /= np.maximum(np.linalg.norm(v, axis=2, keepdims=True), 1e-4)
flat = (v + 1) / 2
save(nrm * (1 - seam[..., None]) + flat * seam[..., None], f'{WORK}/{PRE}_body_normal.png')

# ---------- голова: ворот и глаза ----------
src = load(f'{TEX}/{PRE}_head_color.tga')
h, w = src.shape[:2]
A, _ = raster('head', np.stack([below_neck, z_rel], axis=1), w, h)
bn = np.nan_to_num(A[:, :, 0], nan=-9)
region = bn > -0.004
mask = smooth(-0.0015, 0.0015, bn)
# Окантовка ворота: полоса 1 см под краем чуть темнее.
band = smooth(0.0, 0.002, bn) * (1 - smooth(0.009, 0.012, bn))
out = fabric(src, mask, region, [region], band)

# Радужка: зрачок самый тёмный в острове глаза, вокруг него диск радужки.
lumh = lin(out) @ np.array([0.2126, 0.7152, 0.0722])
eye_w = wsum(lambda n: n.endswith('Eye'))
E, _ = raster('head', np.stack([eye_w], axis=1), w, h, grow=0)
eye = np.nan_to_num(E[:, :, 0], nan=0) > 0.5
ys, xs = np.nonzero(eye & (lumh < 0.004))
cy, cx = ys.mean(), xs.mean()
yy, xx = np.mgrid[0:h, 0:w]
rr = np.hypot(yy - cy, xx - cx)
# Радиус радужки: где кончается насыщенный цвет вокруг зрачка.
sat = sat_of(out)
rad = 0
for r0 in range(8, 80):
    ring = eye & (np.abs(rr - r0) < 0.7)
    if ring.any() and np.median(lumh[ring]) > 0.25:
        rad = r0
        break
print('IRIS', round(cx), round(h - cy), 'radius', rad)
if rad:
    iris = eye & (rr < rad + 1.5)
    L = lin(out)
    # Нарисованные блики: светлее медианы радужки. Заменяем средним по соседним пикселям радужки.
    med = np.median(lumh[iris & (rr > rad * 0.35)])
    spot = iris & (lumh > med * 1.5)
    clean = iris & ~spot
    for c in range(3):
        fill = local_mean(L[:, :, c], clean, 4)
        L[:, :, c] = np.where(spot, fill, L[:, :, c])
    # Карие глаза: темнее и теплее, к краю мягко.
    k = (1 - smooth(rad - 2, rad + 1.5, rr)) * eye
    dark = L * np.array([0.5, 0.42, 0.36])
    L = L * (1 - k[..., None]) + dark * k[..., None]
    out = srgb(L)
save(out, f'{WORK}/{PRE}_head_color.png')
rough_out('head', mask)
