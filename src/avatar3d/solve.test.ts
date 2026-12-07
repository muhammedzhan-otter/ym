import { Bone, Euler, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import glb from '../../public/avatar/aigerim.glb?inline'
import { handPoints, type V3 } from '../demo/handModel.ts'
import { poseAt, rotate } from '../demo/motion.ts'
import { DEMOS } from '../demo/signDemos.ts'
import { handFrame } from '../demo/synth.ts'
import { ALL_SIGNS, SIGNS, type SignId } from '../signs/catalog.ts'
import { SignRecognizer } from '../signs/recognizer.ts'
import { FeatureExtractor } from '../vision/features.ts'
import { boneName, frameOf, MODEL_FRAME, Rig, rotMatrix, setWorldQ } from './solve.ts'

/*
 * 3D-Айгерим ставит руку по тем же ключевым кадрам, что и рисованная. Проверяем, что кисть
 * встаёт точно, пальцы смотрят как у модели кисти, ничего не уходит в лицо и грудь,
 * а 21 точка 3D-кисти распознаётся как свой жест: человек, повторивший Айгерим, будет понят.
 */

/** Скелет модели из JSON-части GLB, без WebGL: кости с исходными положениями. */
function skeleton(): Object3D {
  const bytes = Uint8Array.from(atob(glb.slice(glb.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  const len = new DataView(bytes.buffer).getUint32(12, true)
  type Node = { name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + len))) as {
    nodes: Node[]
    skins: { joints: number[] }[]
    scenes: { nodes: number[] }[]
  }
  const joints = new Set(json.skins.flatMap((s) => s.joints))
  const objs = json.nodes.map((n, i) => {
    const o = joints.has(i) ? new Bone() : new Object3D()
    o.name = boneName(n.name ?? '')
    if (n.translation) o.position.fromArray(n.translation)
    if (n.rotation) o.quaternion.fromArray(n.rotation)
    if (n.scale) o.scale.fromArray(n.scale)
    return o
  })
  json.nodes.forEach((n, i) => n.children?.forEach((c) => objs[i].add(objs[c])))
  const root = new Object3D()
  for (const i of json.scenes[0].nodes) root.add(objs[i])
  root.updateMatrixWorld(true)
  return root
}

const rig = new Rig(skeleton())
const shapes = (id: SignId) => DEMOS[id].keys.map((k) => handPoints(k.shape))
const angle = (a: Vector3, b: Vector3) => (Math.acos(Math.min(1, Math.max(-1, a.clone().normalize().dot(b.clone().normalize())))) * 180) / Math.PI
const vec = (p: V3) => new Vector3(...p)

/** Моменты показа через каждые 0,05 с на одном круге. */
function moments(id: SignId): number[] {
  const end = DEMOS[id].keys.at(-1)!.t
  return Array.from({ length: Math.floor(end / 0.05) }, (_, i) => i * 0.05)
}

describe('3D-Айгерим ставит кисть точно', () => {
  for (const id of ALL_SIGNS) {
    it(`«${SIGNS[id].word}»: запястье, поворот ладони, пальцы, без проникновения`, () => {
      const sh = shapes(id)
      let wrist = 0, palm = 0, finger = 0, inside = 0
      for (const t of moments(id)) {
        const pose = poseAt(DEMOS[id].keys, sh, t)
        rig.reset()
        rig.update()
        rig.pose(pose)
        const L = rig.landmarks('L')
        wrist = Math.max(wrist, rig.wristTarget.distanceTo(L[0]))
        // Оси ладони как у модели кисти, повёрнутой на rot.
        const got = frameOf(L[0], L[5], L[9], L[17])
        const want = new Matrix4().multiplyMatrices(rotMatrix(pose.rot), MODEL_FRAME)
        const err = new Quaternion().setFromRotationMatrix(got).angleTo(new Quaternion().setFromRotationMatrix(want))
        palm = Math.max(palm, (err * 180) / Math.PI)
        // Каждая фаланга указательного … мизинца смотрит туда же, куда у модели.
        for (let f = 1; f < 5; f++) {
          for (let k = 0; k < 3; k++) {
            const i = 1 + f * 4 + k
            const m = vec(rotate(pose.points[i + 1], pose.rot)).sub(vec(rotate(pose.points[i], pose.rot)))
            finger = Math.max(finger, angle(L[i + 1].clone().sub(L[i]), m))
          }
        }
        inside = Math.max(inside, -rig.clearance())
      }
      expect(wrist, 'запястье, м').toBeLessThan(0.002)
      expect(palm, 'поворот ладони, градусы').toBeLessThan(3)
      expect(finger, 'направление фаланг, градусы').toBeLessThan(3)
      expect(inside, 'кисть внутри лица или груди, м').toBeLessThan(0.004)
    })
  }

  it('при касании кисть у самой кожи, а не в воздухе', () => {
    const far: string[] = []
    for (const id of ALL_SIGNS) {
      const sh = shapes(id)
      DEMOS[id].keys.forEach((k, i) => {
        if ((k.touch ?? 0) < 1) return
        rig.reset()
        rig.update()
        rig.pose(poseAt(DEMOS[id].keys, sh, k.t + 1e-6))
        // Ближайшая к коже точка кисти: насколько она перед поверхностью.
        let gap = Infinity
        for (const p of rig.landmarks('L')) {
          const s = rig.surface.at(p.x, p.y)
          if (Number.isFinite(s)) gap = Math.min(gap, p.z - s)
        }
        if (gap > 0.025) far.push(`${id} ключ ${i}: ${(gap * 100).toFixed(1)} см`)
      })
    }
    expect(far).toEqual([])
  })
})

describe('3D-Айгерим: руки не проходят сквозь тело', () => {
  for (const id of ALL_SIGNS) {
    it(`«${SIGNS[id].word}»: плечо и предплечье снаружи, локоть без рывков`, () => {
      const keys = DEMOS[id].keys
      const sh = shapes(id)
      let upper = -1, fore = -1, right = -1, jerk = 0
      let prevE: Vector3 | null = null
      let prevW: Vector3 | null = null
      for (let i = 0; i / 30 < keys.at(-1)!.t; i++) {
        rig.reset()
        rig.update()
        rig.pose(poseAt(keys, sh, i / 30))
        const d = rig.depth('L')
        upper = Math.max(upper, d.upper)
        fore = Math.max(fore, d.fore)
        const r = rig.depth('R')
        right = Math.max(right, r.upper, r.fore, r.hand)
        const E = rig.arms.L.fore.getWorldPosition(new Vector3())
        const W = rig.arms.L.hand.getWorldPosition(new Vector3())
        // Рывок: за кадр локоть сдвинулся заметно больше, чем запястье.
        if (prevE && prevW) jerk = Math.max(jerk, E.distanceTo(prevE) - 1.5 * W.distanceTo(prevW))
        prevE = E
        prevW = W
      }
      // Плечо изнутри прижимается к боку, предплечье при касании лежит на груди: до сантиметра.
      expect(upper, 'плечо в теле, м').toBeLessThan(0.01)
      expect(fore, 'предплечье в теле, м').toBeLessThan(0.01)
      expect(right, 'опущенная правая рука в теле, м').toBeLessThan(0)
      expect(jerk, 'лишний сдвиг локтя за кадр, м').toBeLessThan(0.025)
    })
  }
})

/** Повернуть кость вокруг осей мира на градусы, как мимика (face.ts). */
function turn(b: Object3D, pitch: number, yaw: number, roll: number) {
  b.parent!.updateMatrixWorld(true)
  const q = b.getWorldQuaternion(new Quaternion())
  const r = new Euler((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, (roll * Math.PI) / 180, 'YXZ')
  setWorldQ(b, q.premultiply(new Quaternion().setFromEuler(r)))
}

describe('3D-Айгерим кивает, слушает и дышит, а кисть не уходит в лицо и грудь', () => {
  it('кисть у лица идёт за головой, кисть на груди за грудью', () => {
    const off: string[] = []
    let face = 0, chest = 0
    const head = rig.bone('Bip01 Head')
    const spine = rig.bone('Bip01 Spine2')
    for (const id of ALL_SIGNS) {
      const sh = shapes(id)
      DEMOS[id].keys.forEach((k, i) => {
        if ((k.touch ?? 0) < 1) return
        const pose = poseAt(DEMOS[id].keys, sh, k.t + 1e-6)
        rig.reset()
        rig.update()
        rig.pose(pose)
        const L0 = rig.landmarks('L')
        const rest = head.matrixWorld.clone()
        const restC = spine.matrixWorld.clone()
        // Где кисть касается: лицо выше подбородка, грудь ниже шеи.
        let gap = Infinity, y = 0
        for (const p of L0) {
          const s = rig.surface.at(p.x, p.y)
          if (Number.isFinite(s) && p.z - s < gap) {
            gap = p.z - s
            y = p.y
          }
        }
        const onFace = y > rig.chinY - 0.005
        if (!onFace && y > rig.chinY - 0.035) return
        // Вдох и покачивание корпуса, середина кивка (11°) и наклон головы при слушании.
        rig.reset()
        rig.update()
        turn(spine, -0.6, 1, 0.5)
        turn(rig.bone('Bip01 Neck'), (11 + 2.5) * 0.35, 0, 5.5 * 0.35)
        turn(head, (11 + 2.5) * 0.65, 0, 5.5 * 0.65)
        rig.update()
        rig.pose(pose)
        // Точки кисти обратно в исходную позу той части тела, которой она касается.
        const back = (onFace ? rest : restC).clone().multiply((onFace ? head : spine).matrixWorld.clone().invert())
        const err = Math.max(...rig.landmarks('L').map((p, j) => p.clone().applyMatrix4(back).distanceTo(L0[j])))
        if (onFace) face++
        else chest++
        if (err > 0.004) off.push(`${id} ключ ${i} (${onFace ? 'лицо' : 'грудь'}): ${(err * 100).toFixed(1)} см`)
      })
    }
    expect(off).toEqual([])
    expect(face, 'касаний лица').toBeGreaterThan(5)
    expect(chest, 'касаний груди').toBeGreaterThan(3)
  })
})

/** Кадры камеры, как если бы человек повторил 3D-Айгерим в точности. */
function frames3d(id: SignId): ReturnType<typeof handFrame>[] {
  const sh = shapes(id)
  const total = DEMOS[id].keys.at(-1)!.t * 2
  const out: ReturnType<typeof handFrame>[] = []
  for (let i = 0; i / 30 < total; i++) {
    const pose = poseAt(DEMOS[id].keys, sh, i / 30)
    rig.reset()
    rig.update()
    rig.pose(pose)
    const L = rig.landmarks('L')
    const body = L.map((p) => [(p.x - rig.nose.x) / rig.sw, (rig.nose.y - p.y) / rig.sw] as [number, number])
    const meters = L.map((p) => [p.x - L[0].x, p.y - L[0].y, p.z - L[0].z] as [number, number, number])
    out.push(handFrame(body, meters, 1000 + (i * 1000) / 30))
  }
  return out
}

describe('жест 3D-Айгерим проходит распознавание', () => {
  for (const id of ALL_SIGNS) {
    it(`«${SIGNS[id].word}» по 21 точке 3D-кисти`, () => {
      const features = new FeatureExtractor()
      const rec = new SignRecognizer()
      expect(frames3d(id).some((f) => rec.update(features.extract(f), [id]).recognized === id)).toBe(true)
    })
  }
})
