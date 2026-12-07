import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { handPoints, SHAPES, type V3 } from '../demo/handModel.ts'
import { poseAt, rotate, type Pose } from '../demo/motion.ts'
import type { Key } from '../demo/signDemos.ts'
import rigData from './rig.json'

/*
 * Поза 3D-Айгерим по тем же ключевым кадрам, что у рисованной руки и автотестов.
 *
 * Координаты мира как в glTF: x вправо на экране (её левая сторона), y вверх, z к зрителю, метры.
 * Тело: нос в начале, единица ширина плеч, y вниз (как pos в signDemos.ts).
 *
 * Рука ставится так:
 * 1. Запястье в точку pos, глубина по рельефу тела (касание лица и груди) или перед грудью.
 * 2. Плечо и локоть: две кости, сгиб в плоскости шарнира локтя. Локоть смотрит вниз, наружу и чуть
 *    назад, и чем выше кисть, тем больше наружу.
 * 3. Кисть: оси «пальцы, поперёк ладони, нормаль ладони» совпадают с осями модели кисти,
 *    повёрнутыми на rot. Часть поворота вокруг предплечья берёт само предплечье, как в жизни.
 * 4. Каждая фаланга смотрит туда же, куда фаланга модели кисти. В колечке и щепоти
 *    большой палец дотягивается до указательного.
 * 5. Если кисть или пальцы ушли внутрь лица или груди, рука отодвигается вперёд до касания.
 * 6. Плечо и предплечье не уходят в тело: глубина берётся по карте расстояний до головы и туловища
 *    (rig.json body). Если рука в теле, локоть поворачивается наружу и вперёд вокруг оси «плечо,
 *    запястье» до первого угла, где рука снаружи. Если и этого мало (кисть у самой груди),
 *    запястье чуть выходит вперёд. Путь локтя на весь жест считается заранее и сглаживается,
 *    поэтому локоть отходит загодя и без рывков.
 * 7. Голову и грудь двигают дыхание, покачивание, наклон при слушании и кивок. Кисть, которая
 *    касается лица или груди, идёт вместе с ними: палец у виска остаётся у виска, когда Айгерим
 *    кивает, а ладонь на груди поднимается на вдохе.
 */

type Side = 'L' | 'R'
const SIDES: Side[] = ['L', 'R']

interface RigJson {
  tips: Record<string, [number, number, number]>
  noseTip: [number, number, number]
  joints: Record<string, [number, number, number]>
  depth: { x0: number; yTop: number; step: number; nx: number; ny: number; z: (number | null)[][] }
  /** Голова и туловище без рук: расстояние до кожи со знаком на сетке, int8 в base64. */
  body: { x0: number; y0: number; z0: number; step: number; nx: number; ny: number; nz: number; unit: number; sdf: string }
  /** Радиус руки модели у четырёх участков плеча и предплечья (от сустава к концу). */
  armRadius: { upper: (number | null)[]; fore: (number | null)[] }
}
const RIG = rigData as unknown as RigJson

/** Голова и туловище без рук: расстояние до кожи со знаком (внутри меньше нуля), метры. */
export class Body {
  private readonly d: Float32Array
  private readonly g: RigJson['body']

  constructor(g: RigJson['body']) {
    this.g = g
    const raw = atob(g.sdf)
    this.d = new Float32Array(raw.length)
    for (let i = 0; i < raw.length; i++) {
      const v = raw.charCodeAt(i)
      this.d[i] = (v > 127 ? v - 256 : v) * g.unit
    }
  }

  /** Трилинейно по сетке 2 см; вне сетки тела нет. */
  at(x: number, y: number, z: number): number {
    const g = this.g
    const fx = (x - g.x0) / g.step
    const fy = (y - g.y0) / g.step
    const fz = (z - g.z0) / g.step
    if (fx < 0 || fy < 0 || fz < 0 || fx > g.nx - 1 || fy > g.ny - 1 || fz > g.nz - 1) return 1
    const i = Math.min(g.nx - 2, Math.floor(fx))
    const j = Math.min(g.ny - 2, Math.floor(fy))
    const k = Math.min(g.nz - 2, Math.floor(fz))
    const u = fx - i, v = fy - j, w = fz - k
    const sy = g.nx, sz = g.nx * g.ny
    const o = k * sz + j * sy + i
    const d = this.d
    const c00 = d[o] + (d[o + 1] - d[o]) * u
    const c10 = d[o + sy] + (d[o + sy + 1] - d[o + sy]) * u
    const c01 = d[o + sz] + (d[o + sz + 1] - d[o + sz]) * u
    const c11 = d[o + sz + sy] + (d[o + sz + sy + 1] - d[o + sz + sy]) * u
    const c0 = c00 + (c10 - c00) * v
    const c1 = c01 + (c11 - c01) * v
    return c0 + (c1 - c0) * w
  }

  atV(p: Vector3): number {
    return this.at(p.x, p.y, p.z)
  }
}

/** Радиус руки на доле t участка (0 у сустава, 1 у следующего). */
function radiusAt(r: (number | null)[], t: number): number {
  const v = r.map((x, i) => x ?? r[i - 1] ?? r[i + 1] ?? 0.03)
  const f = Math.min(v.length - 1, Math.max(0, t * v.length - 0.5))
  const i = Math.min(v.length - 2, Math.floor(f))
  return v[i] + (v[i + 1] - v[i]) * (f - i)
}

/** Имя кости как у three.js: пробелы заменены подчёркиванием. */
export const boneName = (n: string) => n.replace(/\s/g, '_').replace(/[[\].:/]/g, '')

const FINGER_BONES = [
  ['Finger0', 'Finger01', 'Finger02'],
  ['Finger1', 'Finger11', 'Finger12'],
  ['Finger2', 'Finger21', 'Finger22'],
  ['Finger3', 'Finger31', 'Finger32'],
  ['Finger4', 'Finger41', 'Finger42'],
]
/** Точки модели кисти (как у MediaPipe) для каждой кости пальца: начало, следующий сустав. */
const FINGER_MODEL = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
]

interface FingerRig {
  bones: Bone[]
  /** Следующий сустав (или кончик) в осях каждой кости. */
  next: Vector3[]
  model: number[]
}

interface ArmRig {
  side: Side
  sign: 1 | -1
  clav: Bone
  upper: Bone
  fore: Bone
  hand: Bone
  lenU: number
  lenF: number
  /** Направление плеча и ось шарнира локтя в осях плечевой кости. */
  dirU: Vector3
  hingeU: Vector3
  /** Направление предплечья в его осях. */
  dirF: Vector3
  /** Анатомические оси кисти (поперёк ладони, к пальцам, из ладони) в осях кости кисти. */
  frame: Matrix4
  fingers: FingerRig[]
}

/** Анатомические оси кисти по четырём точкам: запястье, основания указательного, среднего, мизинца. */
export function frameOf(w: Vector3, index: Vector3, middle: Vector3, pinky: Vector3): Matrix4 {
  const y = middle.clone().sub(w).normalize()
  const x = pinky.clone().sub(index)
  x.addScaledVector(y, -x.dot(y)).normalize()
  const z = new Vector3().crossVectors(x, y)
  return new Matrix4().makeBasis(x, y, z)
}

const vec = (p: V3) => new Vector3(p[0], p[1], p[2])

/** Оси модели кисти (handModel.ts) в её собственных координатах. */
export const MODEL_FRAME = (() => {
  const p = handPoints(SHAPES.open).map(vec)
  return frameOf(p[0], p[5], p[9], p[17])
})()

/** Поворот R = Ry(yaw)·Rx(pitch)·Rz(roll) как матрица: столбцы это повёрнутые оси. */
export function rotMatrix(rot: [number, number, number]): Matrix4 {
  return new Matrix4().makeBasis(vec(rotate([1, 0, 0], rot)), vec(rotate([0, 1, 0], rot)), vec(rotate([0, 0, 1], rot)))
}

/** Глубина передней поверхности головы и туловища, с плавным спадом за краем силуэта. */
class Surface {
  private readonly z: Float32Array
  readonly nx: number
  readonly ny: number
  readonly x0: number
  readonly yTop: number
  readonly step: number

  constructor(d: RigJson['depth']) {
    this.nx = d.nx
    this.ny = d.ny
    this.x0 = d.x0
    this.yTop = d.yTop
    this.step = d.step
    const z = new Float32Array(d.nx * d.ny).fill(-Infinity)
    for (let j = 0; j < d.ny; j++) for (let i = 0; i < d.nx; i++) z[j * d.nx + i] = d.z[j][i] ?? -Infinity
    // За краем силуэта поверхность не обрывается, а уходит назад: 1,5 см на сантиметр.
    // Иначе рука прыгала бы вперёд в тот кадр, когда палец заходит на щёку.
    const fall = 1.5 * d.step
    for (let pass = 0; pass < 6; pass++) {
      for (let j = 0; j < d.ny; j++)
        for (let i = 0; i < d.nx; i++) {
          const k = j * d.nx + i
          let best = z[k]
          if (i > 0) best = Math.max(best, z[k - 1] - fall)
          if (i < d.nx - 1) best = Math.max(best, z[k + 1] - fall)
          if (j > 0) best = Math.max(best, z[k - d.nx] - fall)
          if (j < d.ny - 1) best = Math.max(best, z[k + d.nx] - fall)
          z[k] = best
        }
    }
    this.z = z
  }

  /** Глубина поверхности в точке (x, y) мира; -Infinity, где тела нет. */
  at(x: number, y: number): number {
    const fx = (x - this.x0) / this.step
    const fy = (this.yTop - y) / this.step
    if (fx < 0 || fy < 0 || fx > this.nx - 1 || fy > this.ny - 1) return -Infinity
    const i = Math.min(this.nx - 2, Math.floor(fx))
    const j = Math.min(this.ny - 2, Math.floor(fy))
    const u = fx - i
    const w = fy - j
    const k = j * this.nx + i
    const a = this.z[k], b = this.z[k + 1], c = this.z[k + this.nx], e = this.z[k + this.nx + 1]
    if (![a, b, c, e].every(Number.isFinite)) return Math.max(a, b, c, e)
    return (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + e * u) * w
  }
}

/** Насколько рука перед грудью, если жест её не касается (метры). */
const GAP_FREE = 0.15
/** Зазор между кожей кисти и лица при касании: толщина кожи и чтобы не мерцало. */
const MARGIN = 0.003
/** Сколько поворота кисти вокруг предплечья берёт само предплечье. */
const FORE_TWIST = 0.6
/** Плечо изнутри прижимается к боку: столько капсуле плеча можно зайти в бок (метры). */
const UPPER_SLACK = 0.008
/** Предплечье идёт перед телом с таким запасом (метры). */
const FORE_GAP = 0.004
const DEG = Math.PI / 180
/** Ближе этого запястье к плечевому суставу не подходит (метры). */
const FOLD = 0.11

const _q = new Quaternion()
const _q2 = new Quaternion()
const _m = new Matrix4()
const _m2 = new Matrix4()
const _v = new Vector3()
const _v2 = new Vector3()
const _v3 = new Vector3()

function worldQ(o: Object3D, out = new Quaternion()): Quaternion {
  return o.getWorldQuaternion(out)
}

function worldP(o: Object3D, out = new Vector3()): Vector3 {
  return o.getWorldPosition(out)
}

/** Поставить кости мировой поворот q (родитель уже обновлён) и обновить её мировую матрицу. */
export function setWorldQ(b: Object3D, q: Quaternion) {
  worldQ(b.parent!, _q2).invert()
  b.quaternion.copy(_q2.multiply(q))
  b.updateMatrixWorld(true)
}

export class Rig {
  readonly bones = new Map<string, Bone>()
  private readonly bind = new Map<Bone, { p: Vector3; q: Quaternion }>()
  readonly arms: Record<Side, ArmRig>
  readonly nose: Vector3
  readonly sw: number
  readonly surface = new Surface(RIG.depth)
  readonly body = new Body(RIG.body)
  /** Грудь по центру: от неё считается «перед грудью». */
  readonly chestZ: number
  /** Низ подбородка (y): выше кисть касается лица, ниже шеи и груди. */
  readonly chinY: number
  private readonly root: Object3D
  /** Голова и грудь и их мировые матрицы в исходной позе: насколько их сдвинули к кадру. */
  private readonly head: Bone
  private readonly headRest = new Matrix4()
  private readonly chest: Bone
  private readonly chestRest = new Matrix4()

  constructor(root: Object3D) {
    this.root = root
    root.traverse((o) => {
      if ((o as Bone).isBone) {
        const b = o as Bone
        this.bones.set(b.name, b)
        this.bind.set(b, { p: b.position.clone(), q: b.quaternion.clone() })
      }
    })
    root.updateMatrixWorld(true)
    this.nose = vec(RIG.noseTip)
    const lu = worldP(this.bone('Bip01 L UpperArm'))
    const ru = worldP(this.bone('Bip01 R UpperArm'))
    this.sw = lu.distanceTo(ru)
    this.arms = { L: this.armRig('L'), R: this.armRig('R') }
    this.chestZ = this.surface.at(this.nose.x, this.nose.y - 0.9 * this.sw)
    this.head = this.bone('Bip01 Head')
    this.headRest.copy(this.head.matrixWorld)
    this.chest = this.bone('Bip01 Spine2')
    this.chestRest.copy(this.chest.matrixWorld)
    // Подбородок: ниже носа рельеф лица сильнее всего уходит назад к шее.
    let drop = 0
    this.chinY = this.nose.y - 0.07
    for (let y = this.nose.y - 0.03; y > this.nose.y - 0.15; y -= 0.002) {
      const d = this.surface.at(this.nose.x, y) - this.surface.at(this.nose.x, y - 0.01)
      if (d > drop) {
        drop = d
        this.chinY = y - 0.005
      }
    }
  }

  bone(n: string): Bone {
    const b = this.bones.get(boneName(n))
    if (!b) throw new Error(`нет кости ${n}`)
    return b
  }

  has(n: string): boolean {
    return this.bones.has(boneName(n))
  }

  private armRig(side: Side): ArmRig {
    const b = (n: string) => this.bone(`Bip01 ${side} ${n}`)
    const clav = b('Clavicle'), upper = b('UpperArm'), fore = b('Forearm'), hand = b('Hand')
    const S = worldP(upper), E = worldP(fore), W = worldP(hand)
    const lenU = S.distanceTo(E)
    const lenF = E.distanceTo(W)
    const qU = worldQ(upper)
    const qF = worldQ(fore)
    const qH = worldQ(hand)
    const dirU = E.clone().sub(S).normalize().applyQuaternion(qU.clone().invert())
    const n = new Vector3().crossVectors(E.clone().sub(S), W.clone().sub(E)).normalize()
    const hingeU = n.applyQuaternion(qU.clone().invert())
    hingeU.addScaledVector(dirU, -hingeU.dot(dirU)).normalize()
    const dirF = W.clone().sub(E).normalize().applyQuaternion(qF.clone().invert())

    const head = (name: string) => worldP(b(name))
    const frameWorld = frameOf(W, head('Finger1'), head('Finger2'), head('Finger4'))
    // В осях кисти: R_hand^T · F.
    const frame = new Matrix4().makeRotationFromQuaternion(qH).transpose().multiply(frameWorld)

    const fingers: FingerRig[] = FINGER_BONES.map((names, f) => {
      const bones = names.map((nm) => b(nm))
      const next = bones.map((bone, k) => {
        if (k < 2) return bones[k + 1].position.clone()
        const tip = RIG.tips[`Bip01 ${side} ${names[2]}`]
        return vec(tip).applyMatrix4(_m.copy(bone.matrixWorld).invert())
      })
      return { bones, next, model: FINGER_MODEL[f] }
    })
    return { side, sign: side === 'L' ? 1 : -1, clav, upper, fore, hand, lenU, lenF, dirU, hingeU, dirF, frame, fingers }
  }

  /** Всё как в исходной позе модели (руки в стороны). */
  reset() {
    for (const [b, t] of this.bind) {
      b.position.copy(t.p)
      b.quaternion.copy(t.q)
    }
  }

  /** Сбросить только кости рук: тело, голову и лицо задают до этого. */
  resetArms() {
    for (const side of SIDES) {
      const a = this.arms[side]
      for (const b of [a.clav, a.upper, a.fore, a.hand, ...a.fingers.flatMap((f) => f.bones)]) {
        const t = this.bind.get(b)!
        b.quaternion.copy(t.q)
      }
    }
  }

  bodyToWorld(bx: number, by: number, z: number, out = new Vector3()): Vector3 {
    return out.set(this.nose.x + bx * this.sw, this.nose.y - by * this.sw, z)
  }

  update() {
    this.root.updateMatrixWorld(true)
  }

  /**
   * Поза рук для кадра показа: левая рука показывает жест, правая опущена.
   * pose === null: обе руки опущены (Айгерим просто сидит и говорит).
   */
  pose(pose: Pose | null) {
    this.resetArms()
    this.update()
    this.rest(this.arms.R)
    if (!pose) {
      this.rest(this.arms.L)
      return
    }
    // Локоть идёт по заранее рассчитанному плавному пути жеста.
    const hint = pose.keys && pose.time !== undefined ? this.elbowAt(pose.keys, pose.time) : null
    this.solveSign(pose, 0, hint)
    this.followHead(pose, hint)
  }

  /**
   * Руку ставили по лицу и груди в исходной позе, а к этому кадру их сдвинули дыхание,
   * покачивание, наклон головы при слушании и кивок. Кисть, которая касается лица или груди,
   * идёт за ними как приклеенная: иначе на кивке лоб уходил бы в палец на 4 см.
   * Кисть в воздухе остаётся на месте.
   */
  private followHead(pose: Pose, hint: Vector3 | null) {
    const L = this.arms.L
    // Ближайшая к коже точка кисти решает: касание лица или груди.
    let gap = Infinity, y = 0
    for (const p of this.handPoints(L)) {
      const s = this.surface.at(p.x, p.y)
      if (Number.isFinite(s) && p.z - s < gap) {
        gap = p.z - s
        y = p.y
      }
    }
    const near = Math.min(1, Math.max(0, (0.1 - gap) / 0.06))
    if (near < 1e-3) return
    const face = Math.min(1, Math.max(0, (y - this.chinY + 0.035) / 0.03))
    const Dh = new Matrix4().multiplyMatrices(this.head.matrixWorld, _m2.copy(this.headRest).invert())
    const Dc = new Matrix4().multiplyMatrices(this.chest.matrixWorld, _m2.copy(this.chestRest).invert())
    const qh = new Quaternion().setFromRotationMatrix(Dh)
    const qc = new Quaternion().setFromRotationMatrix(Dc)
    const qf = new Quaternion().slerp(qc.clone().slerp(qh, face), near)
    const move = (p: Vector3) => {
      const c = p.clone().applyMatrix4(Dc)
      return p.lerp(c.lerp(p.clone().applyMatrix4(Dh), face), near)
    }
    const wrist = move(this.wristTarget.clone())
    // Голова и грудь на месте (исходная поза, проверки): ставить заново незачем.
    if (qf.angleTo(_q.identity()) < 1e-6 && wrist.distanceTo(this.wristTarget) < 1e-6) return
    const R = new Matrix4().makeRotationFromQuaternion(qf).multiply(rotMatrix(pose.rot))
    const target = new Matrix4().multiplyMatrices(R, MODEL_FRAME)
    const qHand = new Quaternion().setFromRotationMatrix(target.multiply(_m.copy(L.frame).transpose()))
    this.solveArm(L, wrist, qHand, 0, hint ? move(hint.clone()) : null)
    this.solveFingers(L, pose.points, R)
    this.wristTarget.copy(wrist)
  }

  /** Путь локтя на круге жеста: x, y, z через каждые 1/30 с. Считается раз на жест. */
  private readonly elbows = new WeakMap<Key[], Float32Array>()
  private lastSwivel = 0
  private readonly lastElbow = new Vector3()

  /** Где локоть в момент t жеста (между точками пути линейно). */
  private elbowAt(keys: Key[], t: number): Vector3 {
    let path = this.elbows.get(keys)
    if (!path) {
      path = this.plan(keys)
      this.elbows.set(keys, path)
    }
    const n = path.length / 3
    const f = ((t / keys[keys.length - 1].t) * n) % n
    const i = Math.floor(f)
    const j = (i + 1) % n
    const k = f - i
    return new Vector3(
      path[3 * i] + (path[3 * j] - path[3 * i]) * k,
      path[3 * i + 1] + (path[3 * j + 1] - path[3 * i + 1]) * k,
      path[3 * i + 2] + (path[3 * j + 2] - path[3 * i + 2]) * k,
    )
  }

  /**
   * Путь локтя на круге жеста.
   * 1. Какой поворот локтя нужен в каждый момент, чтобы плечо и предплечье шли снаружи тела.
   * 2. Нужный поворот берётся заранее: с весом, убывающим к ±0,35 с. Иначе, когда кисть
   *    подходит к груди, локоть вылетал бы вперёд за пару кадров.
   * 3. Путь сглаживается по времени: когда рука сложена (палец у виска), малый сдвиг кисти
   *    сильно двигает локоть, и он бы метался.
   */
  private plan(keys: Key[]): Float32Array {
    // Считается в исходной позе: путь не зависит от того, кивала ли Айгерим в первом кадре жеста.
    const saved = [...this.bind.keys()].map((b) => [b, b.position.clone(), b.quaternion.clone()] as const)
    this.reset()
    const total = keys[keys.length - 1].t
    const shapes = keys.map((k) => handPoints(k.shape))
    const n = Math.max(2, Math.round(total * 30))
    const at = (i: number) => poseAt(keys, shapes, (i * total) / n)
    const need = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      this.resetArms()
      this.update()
      this.solveSign(at(i), 0, null)
      need[i] = this.lastSwivel
    }
    const ramp = (0.35 * n) / total
    const raw = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) {
      let floor = 0
      for (let j = 0; j < n; j++) {
        if (need[j] <= floor) continue
        let d = Math.abs(j - i)
        d = Math.min(d, n - d)
        floor = Math.max(floor, need[j] * (1 - d / ramp))
      }
      this.resetArms()
      this.update()
      this.solveSign(at(i), floor, null)
      this.lastElbow.toArray(raw, 3 * i)
    }
    const out = new Float32Array(3 * n)
    const sig = (0.07 * n) / total
    const span = Math.ceil(3 * sig)
    for (let i = 0; i < n; i++) {
      let sw = 0
      const acc = [0, 0, 0]
      for (let d = -span; d <= span; d++) {
        const j = (((i + d) % n) + n) % n
        const w = Math.exp(-(d * d) / (2 * sig * sig))
        sw += w
        for (let c = 0; c < 3; c++) acc[c] += raw[3 * j + c] * w
      }
      for (let c = 0; c < 3; c++) out[3 * i + c] = acc[c] / sw
    }
    for (const [b, p, q] of saved) {
      b.position.copy(p)
      b.quaternion.copy(q)
    }
    this.resetArms()
    this.update()
    this.rest(this.arms.R)
    return out
  }

  private solveSign(pose: Pose, floor: number, hint: Vector3 | null) {
    const L = this.arms.L
    const R = rotMatrix(pose.rot)
    const target = new Matrix4().multiplyMatrices(R, MODEL_FRAME)
    // Целевой поворот кости кисти: R_hand · frame = target.
    const qHand = new Quaternion().setFromRotationMatrix(_m2.copy(target).multiply(_m.copy(L.frame).transpose()))

    const wrist = this.bodyToWorld(pose.pos[0], pose.pos[1], 0)
    const base = this.surface.at(wrist.x, wrist.y)
    const gap = GAP_FREE * (1 - pose.touch)
    wrist.z = (Number.isFinite(base) ? Math.max(base, this.chestZ - 0.06) : this.chestZ - 0.04) + gap
    this.shrug(L, wrist)
    this.wristAsked.copy(wrist)
    // Кисть не уходит в лицо и грудь, а если жест с касанием, придвигается к коже
    // (до самой близкой точки: кончик пальца у виска, костяшки у подбородка).
    const want = GAP_FREE * (1 - pose.touch) + MARGIN
    // Ближе этого запястье не придвигается: предплечье не входит в грудь, рука не складывается.
    let lo = -Infinity
    for (let iter = 0; iter < 6; iter++) {
      this.solveArm(L, wrist, qHand, floor, hint)
      this.solveFingers(L, pose.points, R)
      this.wristTarget.copy(wrist)
      const c = this.clearance(L)
      let dz = 0
      if (c < MARGIN) dz = MARGIN - c
      else if (pose.touch > 0.05 && Number.isFinite(c) && c > want + 0.003) dz = Math.max(want - c, -0.08)
      // Предплечье у запястья всё ещё в груди (локоть уже вынесен вперёд): кисть вперёд.
      // Когда кисть касается лица или груди, предплечье может прижаться к груди, как у живого.
      const fore = this.depth('L').fore + FORE_GAP - 0.012 * pose.touch
      if (fore > 0.001) lo = Math.max(lo, wrist.z + fore)
      // Рука не складывается вплотную (палец у виска): запястье не ближе FOLD к плечевому суставу,
      // иначе малый сдвиг кисти сильно двигает локоть.
      const S = worldP(L.upper, _v)
      const room = FOLD * FOLD - (wrist.x - S.x) ** 2 - (wrist.y - S.y) ** 2
      if (room > 0) lo = Math.max(lo, S.z + Math.sqrt(room))
      dz = Math.max(dz, lo - wrist.z)
      if (Math.abs(dz) < 0.001) break
      wrist.z += dz
    }
  }

  /** Для проверок: куда просили поставить запястье и куда оно ушло после касания с лицом и грудью. */
  readonly wristAsked = new Vector3()
  readonly wristTarget = new Vector3()

  /** Плечо чуть поднимается, когда кисть выше плеча. */
  private shrug(a: ArmRig, wrist: Vector3) {
    const S = worldP(a.upper, _v)
    const lift = Math.min(1, Math.max(0, (wrist.y - S.y + 0.05) / (0.35 * this.sw)))
    if (lift <= 0) return
    const axis = _v2.set(0, 0, a.sign)
    const q = _q.setFromAxisAngle(axis, lift * 0.14)
    const cur = worldQ(a.clav, new Quaternion())
    setWorldQ(a.clav, q.multiply(cur))
  }

  /** Опущенная рука: запястье у бедра, кисть продолжает предплечье. */
  private rest(a: ArmRig) {
    const w = this.bodyToWorld(0.62 * a.sign, 1.75, this.chestZ - 0.02)
    this.solveArm(a, w, null)
  }

  private solveArm(a: ArmRig, T: Vector3, qHand: Quaternion | null, floor = 0, hint: Vector3 | null = null) {
    a.upper.parent!.updateMatrixWorld(true)
    const S = worldP(a.upper, new Vector3())
    const d = T.clone().sub(S)
    const dist = Math.min(a.lenU + a.lenF - 1e-4, Math.max(Math.abs(a.lenU - a.lenF) + 1e-4, d.length()))
    const u = d.normalize()
    const cosA = (a.lenU * a.lenU + dist * dist - a.lenF * a.lenF) / (2 * a.lenU * dist)
    const ang = Math.acos(Math.min(1, Math.max(-1, cosA)))
    // Локоть вниз, наружу и назад. Когда кисть у лица (выше плеча), локоть не тянется назад,
    // а смотрит вниз и наружу: иначе это направление почти противоположно руке и локоть мечется.
    // Локоть туда, куда ведёт путь жеста (hint), а без него по правилу.
    const v = hint ? hint.clone().sub(S) : new Vector3()
    v.addScaledVector(u, -v.dot(u))
    if (v.lengthSq() < 1e-6) {
      const high = Math.min(1, Math.max(0, (T.y - S.y + 0.1) / 0.2))
      const pole = _v3.set((0.32 + 0.25 * high) * a.sign, -1, -0.45 * (1 - high))
      v.copy(pole).addScaledVector(u, -pole.dot(u))
      if (v.lengthSq() < 1e-8) v.set(0, 0, -1).addScaledVector(u, -u.z)
    }
    v.normalize()
    const reach = S.clone().addScaledVector(u, dist)
    // Если так рука уходит в грудь, локоть поворачивается вокруг линии плечо–запястье.
    const phi = Math.max(floor, this.swivel(a, S, u, v, ang, reach))
    if (phi) v.applyAxisAngle(u, phi * this.outward(u, v, a))
    const E = S.clone().addScaledVector(u, Math.cos(ang) * a.lenU).addScaledVector(v, Math.sin(ang) * a.lenU)
    if (a.side === 'L') {
      this.lastSwivel = phi
      this.lastElbow.copy(E)
    }

    // Плечо: направление на локоть и ось шарнира локтя поперёк плоскости руки.
    const t1 = E.clone().sub(S).normalize()
    const n = new Vector3().crossVectors(v, u)
    n.addScaledVector(t1, -n.dot(t1)).normalize()
    const local = new Matrix4().makeBasis(a.dirU, a.hingeU, new Vector3().crossVectors(a.dirU, a.hingeU))
    const world = new Matrix4().makeBasis(t1, n, new Vector3().crossVectors(t1, n))
    const qU = new Quaternion().setFromRotationMatrix(world.multiply(local.transpose()))
    setWorldQ(a.upper, qU)

    // Предплечье: сгиб в локте к запястью. Каждый раз от несвёрнутого предплечья, иначе при
    // повторной постановке в том же кадре оно докручивалось бы и рукав у запястья прыгал.
    a.fore.quaternion.copy(this.bind.get(a.fore)!.q)
    const qF = worldQ(a.fore, new Quaternion())
    const Ew = worldP(a.fore, new Vector3())
    const cur = a.dirF.clone().applyQuaternion(qF)
    const want = reach.clone().sub(Ew).normalize()
    qF.premultiply(_q.setFromUnitVectors(cur, want))

    if (qHand) {
      // Поворот кисти относительно предплечья; его часть вокруг оси предплечья уходит в предплечье.
      const handBind = this.bind.get(a.hand)!.q
      const rel = qF.clone().invert().multiply(qHand).multiply(handBind.clone().invert())
      const axis = a.dirF
      const proj = axis.dot(_v.set(rel.x, rel.y, rel.z))
      const twist = 2 * Math.atan2(proj, rel.w)
      qF.multiply(_q.setFromAxisAngle(axis, wrapAngle(twist) * FORE_TWIST))
    }
    setWorldQ(a.fore, qF)
    if (qHand) setWorldQ(a.hand, qHand)
  }

  /**
   * Локоть ходит по кругу вокруг линии плечо–запястье. Если в обычном положении (вниз, наружу,
   * назад) плечо или предплечье уходят в тело, локоть поворачивается наружу и вперёд ровно
   * настолько, чтобы рука шла снаружи: кисть у подбородка или на груди, а предплечье перед грудью,
   * как у живого человека. Первый такой угол меняется плавно вместе с кистью, без рывков.
   */
  private swivel(a: ArmRig, S: Vector3, u: Vector3, v: Vector3, ang: number, W: Vector3): number {
    const c = S.clone().addScaledVector(u, Math.cos(ang) * a.lenU)
    const r = Math.sin(ang) * a.lenU
    // Положительный поворот уводит локоть наружу и вперёд.
    const w = new Vector3().crossVectors(u, v).multiplyScalar(this.outward(u, v, a))
    const E = new Vector3()
    const pen = (phi: number) => {
      E.copy(c).addScaledVector(v, Math.cos(phi) * r).addScaledVector(w, Math.sin(phi) * r)
      const du = this.segDepth(S, E, RIG.armRadius.upper, 0.45) - UPPER_SLACK
      // Предплечье у самого запястья поворот локтя почти не двигает: его отодвигает сама кисть.
      const df = this.segDepth(E, W, RIG.armRadius.fore, 0, 0.7) + FORE_GAP
      return Math.max(du, df)
    }
    if (pen(0) <= 0) return 0
    const STEP = 3 * DEG
    let best = 0
    let bestP = Infinity
    for (let phi = STEP; phi <= 150 * DEG; phi += STEP) {
      const p = pen(phi)
      // Локоть выше плеча: дальше не поднимаем.
      if (E.y > S.y + 0.03) break
      if (p <= 0) {
        // Точная граница между «в теле» и «снаружи».
        let lo = phi - STEP
        let hi = phi
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) / 2
          if (pen(mid) <= 0) hi = mid
          else lo = mid
        }
        return hi
      }
      if (p < bestP) {
        bestP = p
        best = phi
      }
    }
    return best
  }

  /** Знак поворота вокруг u, при котором локоть идёт наружу и вперёд. */
  private outward(u: Vector3, v: Vector3, a: ArmRig): 1 | -1 {
    const w = _v2.crossVectors(u, v)
    return w.x * a.sign + w.z < 0 ? -1 : 1
  }

  private solveFingers(a: ArmRig, points: V3[], R: Matrix4) {
    const dir = new Vector3()
    for (const f of a.fingers) {
      for (let k = 0; k < 3; k++) {
        const bone = f.bones[k]
        const q = worldQ(bone, new Quaternion())
        const cur = f.next[k].clone().applyQuaternion(q).normalize()
        const from = points[f.model[k]], to = points[f.model[k + 1]]
        dir.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]).transformDirection(R)
        q.premultiply(_q.setFromUnitVectors(cur, dir))
        setWorldQ(bone, q)
      }
    }
    // Колечко и щепоть: кончик большого пальца тянется к кончику указательного. Тянется тем
    // сильнее, чем ближе они у модели кисти, поэтому при переходе к колечку палец не перескакивает.
    const pt = points
    const d = Math.hypot(pt[4][0] - pt[8][0], pt[4][1] - pt[8][1], pt[4][2] - pt[8][2])
    const w = Math.min(1, Math.max(0, (0.32 - d) / 0.16))
    if (w > 0) this.reachThumb(a, w)
  }

  /** Кончик пальца f в мире. */
  tip(a: ArmRig, f: number, out = new Vector3()): Vector3 {
    const fr = a.fingers[f]
    return out.copy(fr.next[2]).applyMatrix4(fr.bones[2].matrixWorld)
  }

  /** Большой палец дотягивается подушечкой до кончика указательного (CCD по трём суставам); w доля пути. */
  private reachThumb(a: ArmRig, w: number) {
    const index = this.tip(a, 1, new Vector3())
    const thumb = a.fingers[0]
    const t0 = this.tip(a, 0, new Vector3())
    // Подушечки соприкасаются: цель чуть не доходит до кончика указательного.
    const touch = index.clone().addScaledVector(t0.clone().sub(index).normalize(), 0.013)
    const target = t0.clone().lerp(touch, w)
    for (let it = 0; it < 6; it++) {
      for (let k = 2; k >= 0; k--) {
        const bone = thumb.bones[k]
        const J = worldP(bone, new Vector3())
        const tip = this.tip(a, 0, new Vector3())
        const cur = tip.sub(J).normalize()
        const want = target.clone().sub(J).normalize()
        const turn = new Quaternion().setFromUnitVectors(cur, want)
        // Небольшими шагами: палец не выворачивается.
        const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)))
        if (angle > 0.5) turn.slerp(new Quaternion(), 1 - 0.5 / angle)
        const q = worldQ(bone, new Quaternion()).premultiply(turn)
        setWorldQ(bone, q)
      }
      if (this.tip(a, 0, new Vector3()).distanceTo(target) < 0.002) break
    }
  }

  /** Точки кисти в порядке MediaPipe: запястье, суставы и кончики пальцев. */
  handPoints(a: ArmRig): Vector3[] {
    const out = [worldP(a.hand, new Vector3())]
    for (let f = 0; f < 5; f++) {
      for (const b of a.fingers[f].bones) out.push(worldP(b, new Vector3()))
      out.push(this.tip(a, f, new Vector3()))
    }
    return out
  }

  /** 21 точка кисти в порядке MediaPipe: запястье, большой палец, указательный … мизинец. */
  landmarks(side: Side = 'L'): Vector3[] {
    return this.handPoints(this.arms[side])
  }

  /**
   * Насколько рука ушла в голову или туловище, метры (больше нуля: ушла).
   * Плечо и предплечье как капсулы с радиусом руки модели, кисть по 21 точке с толщиной пальцев.
   * Плечо у самого сустава всегда «в теле» (подмышка), поэтому оно проверяется от середины.
   */
  depth(side: Side = 'L'): { upper: number; fore: number; hand: number } {
    const a = this.arms[side]
    const S = worldP(a.upper, new Vector3()), E = worldP(a.fore, new Vector3()), W = worldP(a.hand, new Vector3())
    return { upper: this.segDepth(S, E, RIG.armRadius.upper, 0.45), fore: this.segDepth(E, W, RIG.armRadius.fore, 0), hand: this.handDepth(a) }
  }

  private segDepth(A: Vector3, B: Vector3, r: (number | null)[], from: number, to = 1): number {
    let worst = -Infinity
    const n = 8
    for (let i = 0; i <= n; i++) {
      const t = from + ((to - from) * i) / n
      _v.copy(A).lerp(B, t)
      worst = Math.max(worst, radiusAt(r, t) - this.body.atV(_v))
    }
    return worst
  }

  private handDepth(a: ArmRig): number {
    const pts = this.handPoints(a)
    let worst = -Infinity
    pts.forEach((p, i) => (worst = Math.max(worst, (i === 0 ? 0.022 : i % 4 === 1 ? 0.012 : 0.008) - this.body.atV(p))))
    return worst
  }

  /**
   * Зазор между кистью и лицом или грудью, метры: самая близкая к коже точка кисти с учётом
   * толщины ладони и пальцев. Меньше нуля, если кисть ушла внутрь; Infinity, если кисть не над телом.
   */
  clearance(a: ArmRig = this.arms.L): number {
    const pts = this.handPoints(a)
    const normal = _v.set(0, 0, 1).transformDirection(_m.makeRotationFromQuaternion(worldQ(a.hand, _q)).multiply(a.frame))
    const palm = pts[0].clone().add(pts[5]).add(pts[13]).multiplyScalar(1 / 3)
    let gap = Infinity
    const test = (p: Vector3, half: number) => {
      for (const s of [-1, 1]) {
        const x = p.x + normal.x * half * s
        const y = p.y + normal.y * half * s
        const z = p.z + normal.z * half * s
        const surf = this.surface.at(x, y)
        if (Number.isFinite(surf)) gap = Math.min(gap, z - surf)
      }
    }
    test(pts[0], 0.018)
    test(palm, 0.013)
    for (let i = 1; i < pts.length; i++) test(pts[i], 0.007)
    return gap
  }
}

/** Угол в (-π, π]. */
function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI
  while (a <= -Math.PI) a += 2 * Math.PI
  return a
}
