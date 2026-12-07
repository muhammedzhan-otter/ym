import { Bone, CanvasTexture, Euler, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, type Scene, SkinnedMesh, SRGBColorSpace, Vector3 } from 'three'
import { speech } from '../audio/voice.ts'
import type { Avatar } from '../ui/avatar.ts'
import { setWorldQ, type Rig } from './solve.ts'

/*
 * Лицо и тело 3D-Айгерим вне жеста: дыхание, покачивание головы, моргание, взгляд в камеру,
 * губы по тексту фразы, улыбка и грусть, наклон головы, когда слушает, кивок.
 * Состояние берётся у рисованного Avatar (setMood, setSpeaking, setListening, nod), поэтому
 * экраны приложения управляют обеими Айгерим одинаково.
 */

const DEG = Math.PI / 180

/** Выражение лица одного показа: плавно догоняет состояние Avatar, без скачков. */
export class Expression {
  smile = 0.18
  frown = 0
  brow = 0
  tilt = 0
  talk = 0
  private last = -1

  update(fig: Avatar, now: number) {
    const target = {
      // Слушает: тёплая полуулыбка, а не поднятые брови (с ними лицо выглядело испуганным).
      smile: fig.mood === 'happy' ? 1 : fig.mood === 'sad' ? 0 : fig.listening ? 0.38 : 0.22,
      frown: fig.mood === 'sad' ? 1 : 0,
      brow: fig.listening ? 1 : 0,
      tilt: fig.listening ? 1 : 0,
      talk: fig.speaking ? 1 : 0,
    }
    // Стоп-кадр сразу в нужном выражении.
    const k = fig.still || this.last < 0 ? 1 : 1 - Math.exp(-Math.min(0.1, (now - this.last) / 1000) / 0.18)
    this.last = now
    this.smile += (target.smile - this.smile) * k
    this.frown += (target.frown - this.frown) * k
    this.brow += (target.brow - this.brow) * k
    this.tilt += (target.tilt - this.tilt) * k
    this.talk += (target.talk - this.talk) * k
  }
}

// Буква → визема модели (AA_VI_00_Sil … AA_VI_14_U).
const SIL = 0
const VISEME: Record<string, number> = {}
const put = (chars: string, v: number) => {
  for (const c of chars) VISEME[c] = v
}
put('аәя', 10)
put('еэ', 11)
put('иіый', 12)
put('оөё', 13)
put('уұүю', 14)
put('пбм', 1)
put('фв', 2)
put('тд', 4)
put('кгқғхһ', 5)
put('шщжч', 6)
put('сзц', 7)
put('нңл', 8)
put('р', 9)
const VOWELS = new Set([10, 11, 12, 13, 14])
/** Насколько открывается челюсть на гласной поверх виземы. */
const JAW: Record<number, number> = { 10: 0.07, 11: 0.04, 12: 0.015, 13: 0.05, 14: 0.015 }
/** Губы вперёд на «о» и «у»: у виземы модели они почти не видны. */
const ROUND: Record<number, [string, number][]> = {
  13: [['AK_32', 0.35]],
  14: [['AK_38', 0.5], ['AK_32', 0.2]],
}
/** Радиус глазного яблока модели (метры): центр в кости глаза. */
const EYE_R = 0.0147
/** Откуда «светит» блик в глазах: чуть справа сверху спереди, как софтбокс у фотографа.
 * Настоящий основной свет выше, и его блик прятался бы под веком. */
const GLINT_LIGHT = new Vector3(0.3, 0.28, 1).normalize()

interface Segment {
  v: number
  w: number
  amp: number
}

function segments(text: string): { segs: Segment[]; total: number } {
  const segs: Segment[] = []
  for (const ch of text.toLowerCase()) {
    const v = VISEME[ch]
    if (v !== undefined) segs.push({ v, w: VOWELS.has(v) ? 1 : 0.6, amp: VOWELS.has(v) ? 1 : 0.75 })
    else if (/[.!?…]/.test(ch)) segs.push({ v: SIL, w: 2.2, amp: 0 })
    else if (/[,;:—–-]/.test(ch)) segs.push({ v: SIL, w: 1.4, amp: 0 })
    else if (ch === ' ') segs.push({ v: SIL, w: 0.2, amp: 0 })
  }
  // Пауза в конце фразы не занимает времени речи.
  while (segs.length && segs[segs.length - 1].v === SIL) segs.pop()
  return { segs, total: segs.reduce((a, s) => a + s.w, 0) }
}

let cached = { text: '', segs: [] as Segment[], total: 0 }

/** Веса визем в момент progress (0..1) фразы: текущий звук плавно перетекает в следующий. */
export function visemesAt(text: string, progress: number): Map<number, number> {
  if (cached.text !== text) cached = { text, ...segments(text) }
  const out = new Map<number, number>()
  const { segs, total } = cached
  if (!segs.length || progress >= 1 || progress < 0) return out
  let pos = progress * total
  let i = 0
  while (i < segs.length - 1 && pos >= segs[i].w) pos -= segs[i++].w
  const f = Math.min(1, pos / segs[i].w)
  const blend = f > 0.5 ? smooth((f - 0.5) / 0.5) : 0
  // Первый звук фразы открывает рот плавно.
  const fadeIn = Math.min(1, progress * total * 2)
  const add = (s: Segment | undefined, w: number) => {
    if (!s || s.v === SIL || w <= 0) return
    out.set(s.v, (out.get(s.v) ?? 0) + s.amp * w * fadeIn)
  }
  add(segs[i], 1 - blend)
  add(segs[i + 1], blend)
  return out
}

const smooth = (k: number) => k * k * (3 - 2 * k)

/** Детерминированный шум от целого числа. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Моргание: раз в 2,5–5,5 с, закрытие 70 мс, открытие 110 мс. 0 открыт, 1 закрыт. */
function blinkAt(t: number): number {
  const slot = Math.floor(t / 4)
  const at = slot * 4 + 0.3 + hash(slot) * 3.2
  const d = t - at
  if (d < 0 || d > 0.18) return 0
  return d < 0.07 ? smooth(d / 0.07) : 1 - smooth((d - 0.07) / 0.11)
}

/** Взгляд: смотрит в камеру, изредка чуть уводит глаза и возвращает. Градусы [вбок, вниз]. */
function glanceAt(t: number): [number, number] {
  const slot = Math.floor(t / 2.3)
  const d = t - slot * 2.3
  if (hash(slot + 17) < 0.55 || d > 0.9) return [0, 0]
  const k = d < 0.08 ? smooth(d / 0.08) : d > 0.75 ? 1 - smooth((d - 0.75) / 0.15) : 1
  return [(hash(slot + 3) - 0.5) * 7 * k, (hash(slot + 5) - 0.5) * 4 * k]
}

/** Мягкое светлое пятно: яркая середина и размытый край. */
function glintTexture(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.28, 'rgba(255,255,255,0.85)')
  grad.addColorStop(0.55, 'rgba(255,255,255,0.18)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  return tex
}

const _q = new Quaternion()
const _e = new Euler()
const _p = new Vector3()
const _want = new Vector3()
const Y = new Vector3(0, 1, 0)
const X = new Vector3(1, 0, 0)

export class Face {
  private readonly meshes: SkinnedMesh[]
  /** Морфы по коротким ключам: AK_44 (улыбка слева), VI10 (визема «а»). */
  private readonly index = new Map<string, number>()
  private readonly head: Bone
  private readonly neck: Bone
  private readonly spine: Bone
  private readonly eyes: { bone: Bone; fwd: Vector3; glint: Mesh }[]
  private readonly values: Float32Array

  constructor(rig: Rig, meshes: SkinnedMesh[], scene: Scene) {
    this.meshes = meshes.filter((m) => m.morphTargetDictionary && m.morphTargetInfluences)
    const dict = this.meshes[0]?.morphTargetDictionary ?? {}
    for (const [name, i] of Object.entries(dict)) {
      const vis = /^AA_VI_(\d+)/.exec(name)
      this.index.set(vis ? `VI${Number(vis[1])}` : name.slice(0, 5), i)
    }
    this.values = new Float32Array(this.meshes[0]?.morphTargetInfluences?.length ?? 0)
    this.head = rig.bone('Bip01 Head')
    this.neck = rig.bone('Bip01 Neck')
    this.spine = rig.bone('Bip01 Spine2')
    rig.reset()
    rig.update()
    // Направление взгляда в исходной позе: прямо вперёд (+z), в осях кости глаза.
    // Блик на роговице: без него глаза выглядят неживыми, как у куклы.
    const glintMat = new MeshBasicMaterial({ map: glintTexture(), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false })
    const glintGeo = new PlaneGeometry(0.003, 0.003)
    this.eyes = ['Bip01 LEye', 'Bip01 REye'].map((n) => {
      const bone = rig.bone(n)
      const fwd = new Vector3(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(new Quaternion()).invert())
      const glint = new Mesh(glintGeo, glintMat)
      glint.renderOrder = 2
      scene.add(glint)
      return { bone, fwd, glint }
    })
  }

  /** Дыхание, покачивание и наклон головы, кивок. До постановки рук: ключицы на позвоночнике. */
  body(fig: Avatar, expr: Expression, now: number) {
    const t = now / 1000 + fig.phase
    const idle = fig.still ? 0 : 1
    const breath = Math.sin((2 * Math.PI * t) / 5.2) * idle
    let yaw = (1.6 * Math.sin((2 * Math.PI * t) / 9 + 0.3) + 0.8 * Math.sin((2 * Math.PI * t) / 4.1)) * idle
    let pitch = (0.9 * Math.sin((2 * Math.PI * t) / 7.3) + 0.5 * breath) * idle
    let roll = 1.0 * Math.sin((2 * Math.PI * t) / 11 + 1.1) * idle
    // Слушает: голова набок и чуть вперёд.
    roll += 5.5 * expr.tilt
    pitch += 2.5 * expr.tilt
    // Грусть: голова чуть опущена.
    pitch += 4 * expr.frown
    // Говорит: голова немного двигается в такт фразе.
    if (expr.talk > 0.01 && idle) {
      pitch += expr.talk * 1.2 * Math.sin((2 * Math.PI * t) / 0.9)
      yaw += expr.talk * 1.0 * Math.sin((2 * Math.PI * t) / 1.7)
    }
    const nod = (now - fig.nodAt) / 550
    if (nod >= 0 && nod < 1) pitch += 11 * Math.sin(Math.PI * nod) * (1 - 0.35 * nod)

    // Грудь при вдохе чуть раскрывается; корпус еле заметно переносит вес, как у живого человека,
    // который стоит и не замирает.
    const swayYaw = (0.7 * Math.sin((2 * Math.PI * t) / 8.7 + 0.4) + 0.3 * Math.sin((2 * Math.PI * t) / 3.9)) * idle
    const swayRoll = 0.5 * Math.sin((2 * Math.PI * t) / 11.3 + 2.1) * idle
    this.turn(this.spine, -0.6 * breath, swayYaw, swayRoll)
    // Шея берёт треть поворота, голова остальное.
    this.turn(this.neck, pitch * 0.35, yaw * 0.35, roll * 0.35)
    this.turn(this.head, pitch * 0.65, yaw * 0.65, roll * 0.65)
  }

  /** Повернуть кость вокруг осей мира, градусы: pitch кивок вниз, yaw влево от неё, roll к её правому плечу. */
  private turn(bone: Bone, pitch: number, yaw: number, roll: number) {
    if (!pitch && !yaw && !roll) return
    bone.parent!.updateMatrixWorld(true)
    const q = bone.getWorldQuaternion(new Quaternion())
    _q.setFromEuler(_e.set(pitch * DEG, yaw * DEG, roll * DEG, 'YXZ'))
    setWorldQ(bone, q.premultiply(_q))
  }

  /** Глаза и мимика: после постановки рук, когда известно место камеры. */
  details(fig: Avatar, expr: Expression, now: number, camera: Vector3, light?: Vector3) {
    const t = now / 1000 + fig.phase
    const idle = !fig.still
    // Глаза смотрят в камеру; при грусти чуть вниз.
    const [gx, gy] = idle ? glanceAt(t) : [0, 0]
    for (const eye of this.eyes) {
      const b = eye.bone
      b.parent!.updateMatrixWorld(true)
      b.getWorldPosition(_p)
      _want.copy(camera).sub(_p).normalize()
      _want.applyAxisAngle(Y, gx * DEG).applyAxisAngle(X, (gy + 6 * expr.frown) * DEG)
      const q = b.getWorldQuaternion(new Quaternion())
      const cur = eye.fwd.clone().applyQuaternion(q)
      const turn = new Quaternion().setFromUnitVectors(cur, _want)
      // Не дальше 20°: дальше глаз смотрел бы белком.
      const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)))
      if (angle > 20 * DEG) turn.slerp(new Quaternion(), 1 - (20 * DEG) / angle)
      setWorldQ(b, q.premultiply(turn))
      // Блик там, где роговица отражает основной свет в камеру; веко и рука закрывают его по глубине.
      const toCam = _want.copy(camera).sub(_p).normalize()
      const half = toCam.clone().add(light ?? GLINT_LIGHT).normalize()
      eye.glint.position.copy(_p).addScaledVector(half, EYE_R + 0.0012)
      eye.glint.lookAt(camera)
    }

    const v = this.values
    v.fill(0)
    const set = (key: string, w: number) => {
      const i = this.index.get(key)
      if (i !== undefined) v[i] = Math.min(1, v[i] + Math.max(0, w))
    }
    // Улыбка слабее, пока говорит: иначе губы растягиваются поверх звуков.
    const smile = expr.smile * (1 - 0.45 * expr.talk)
    // Улыбка в модели слабая: добавляем щёки, прищур и верхнюю губу, как у живой улыбки.
    set('AK_44', smile)
    set('AK_45', smile)
    set('AK_07', smile * 0.7)
    set('AK_08', smile * 0.7)
    set('AK_19', smile * 0.35)
    set('AK_20', smile * 0.35)
    set('AK_28', smile * 0.3)
    set('AK_29', smile * 0.3)
    set('AK_48', smile * 0.3)
    set('AK_49', smile * 0.3)
    set('AK_25', smile * 0.04)
    // Грусть мягкая, сочувствие, а не горе: уголки рта чуть вниз, брови слегка домиком.
    set('AK_30', expr.frown * 0.55)
    set('AK_31', expr.frown * 0.55)
    set('AK_03', expr.frown * 0.5 + expr.brow * 0.12)
    set('AK_36', expr.frown * 0.25)
    set('AK_37', expr.frown * 0.25)
    set('AK_40', expr.frown * 0.1)
    // Слушает: взгляд внимательный, глаза чуть прищурены.
    set('AK_19', expr.brow * 0.12)
    set('AK_20', expr.brow * 0.12)

    // Веки чуть опущены и прищур еле заметен: с широко открытыми глазами взгляд выглядит испуганным.
    const blink = idle ? blinkAt(t) : 0
    set('AK_09', 0.15 + 0.85 * blink)
    set('AK_10', 0.15 + 0.85 * blink)
    set('AK_19', 0.15)
    set('AK_20', 0.15)

    if (expr.talk > 0.01) {
      let weights: Map<number, number>
      if (speech.who === 'partner' && speech.text) weights = visemesAt(speech.text, speech.progress())
      else {
        // Голоса нет: просто ритм слогов.
        const s = 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 0.22)
        weights = new Map([
          [10, 0.55 * s],
          [8, 0.35 * (1 - s)],
        ])
      }
      let jaw = 0
      for (const [vis, w] of weights) {
        set(`VI${vis}`, w * 0.5 * expr.talk)
        jaw += (JAW[vis] ?? 0) * w
        for (const [key, k] of ROUND[vis] ?? []) set(key, k * w * expr.talk)
      }
      set('AK_25', jaw * expr.talk)
    }

    // Для проверок: ?morph=AK_44:1 в avatar.html.
    const force = (globalThis as { __morphs?: Record<string, number> }).__morphs
    if (force) for (const [k, w] of Object.entries(force)) set(k, w)
    for (const m of this.meshes) {
      const out = m.morphTargetInfluences!
      for (let i = 0; i < v.length; i++) out[i] = v[i]
    }
  }
}
