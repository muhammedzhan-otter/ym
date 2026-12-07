import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { handPoints, SHAPES, type V3 } from '../demo/handModel.ts'
import { rotate, type Pose } from '../demo/motion.ts'
import rigData from './rig.json'

/*
 * Поза 3D-Айгерим по тем же ключевым кадрам, что у рисованной руки и автотестов.
 *
 * Координаты мира как в glTF: x вправо на экране (её левая сторона), y вверх, z к зрителю, метры.
 * Тело: нос в начале, единица ширина плеч, y вниз (как pos в signDemos.ts).
 *
 * Рука ставится так:
 * 1. Запястье в точку pos, глубина по рельефу тела (касание лица и груди) или перед грудью.
 * 2. Плечо и локоть: две кости, локоть смотрит вниз, наружу и чуть назад, сгиб в плоскости шарнира локтя.
 * 3. Кисть: оси «пальцы, поперёк ладони, нормаль ладони» совпадают с осями модели кисти,
 *    повёрнутыми на rot. Часть поворота вокруг предплечья берёт само предплечье, как в жизни.
 * 4. Каждая фаланга смотрит туда же, куда фаланга модели кисти. В колечке и щепоти
 *    большой палец дотягивается до указательного.
 * 5. Если кисть или пальцы ушли внутрь лица или груди, рука отодвигается вперёд до касания.
 */

type Side = 'L' | 'R'
const SIDES: Side[] = ['L', 'R']

interface RigJson {
  tips: Record<string, [number, number, number]>
  noseTip: [number, number, number]
  joints: Record<string, [number, number, number]>
  depth: { x0: number; yTop: number; step: number; nx: number; ny: number; z: (number | null)[][] }
}
const RIG = rigData as unknown as RigJson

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
  /** Грудь по центру: от неё считается «перед грудью». */
  readonly chestZ: number
  private readonly root: Object3D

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
    for (let iter = 0; iter < 4; iter++) {
      this.solveArm(L, wrist, qHand)
      this.solveFingers(L, pose.points, R)
      const c = this.clearance(L)
      let dz = 0
      if (c < MARGIN) dz = MARGIN - c
      else if (pose.touch > 0.05 && Number.isFinite(c) && c > want + 0.003) dz = Math.max(want - c, -0.08)
      if (Math.abs(dz) < 0.001) break
      wrist.z += dz
    }
    this.wristTarget.copy(wrist)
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

  private solveArm(a: ArmRig, T: Vector3, qHand: Quaternion | null) {
    a.upper.parent!.updateMatrixWorld(true)
    const S = worldP(a.upper, new Vector3())
    const d = T.clone().sub(S)
    const dist = Math.min(a.lenU + a.lenF - 1e-4, Math.max(Math.abs(a.lenU - a.lenF) + 1e-4, d.length()))
    const u = d.normalize()
    const cosA = (a.lenU * a.lenU + dist * dist - a.lenF * a.lenF) / (2 * a.lenU * dist)
    const ang = Math.acos(Math.min(1, Math.max(-1, cosA)))
    // Локоть вниз, наружу и назад.
    const pole = _v3.set(0.32 * a.sign, -1, -0.45)
    const v = pole.clone().addScaledVector(u, -pole.dot(u))
    if (v.lengthSq() < 1e-8) v.set(0, 0, -1).addScaledVector(u, -u.z)
    v.normalize()
    const E = S.clone().addScaledVector(u, Math.cos(ang) * a.lenU).addScaledVector(v, Math.sin(ang) * a.lenU)
    const reach = S.clone().addScaledVector(u, dist)

    // Плечо: направление на локоть и ось шарнира локтя поперёк плоскости руки.
    const t1 = E.clone().sub(S).normalize()
    const n = new Vector3().crossVectors(v, u)
    n.addScaledVector(t1, -n.dot(t1)).normalize()
    const local = new Matrix4().makeBasis(a.dirU, a.hingeU, new Vector3().crossVectors(a.dirU, a.hingeU))
    const world = new Matrix4().makeBasis(t1, n, new Vector3().crossVectors(t1, n))
    const qU = new Quaternion().setFromRotationMatrix(world.multiply(local.transpose()))
    setWorldQ(a.upper, qU)

    // Предплечье: сгиб в локте к запястью.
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
