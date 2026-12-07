import type { Expression, Stage } from '../avatar3d/stage.ts'
import type { SignId } from '../signs/catalog.ts'
import { Avatar } from '../ui/avatar.ts'
import { handPoints, type V3 } from './handModel.ts'
import { poseAt, rotate, type Pose } from './motion.ts'
import { DEMOS } from './signDemos.ts'

/*
 * Айгерим показывает жест. Обычно это 3D-модель (src/avatar3d): по тем же ключевым кадрам
 * ставятся рука, кисть и каждый палец. Если WebGL нет или модель не загрузилась (и с ?avatar=2d),
 * поверх рисунка персонажа на canvas рисуются рука в рукаве и кисть.
 * Координаты совпадают с SVG персонажа (viewBox 400×225): нос в (200, 117), ширина плеч 120.
 */

type Loaded = { stage: Stage; Expression: typeof Expression } | null
let loading: Promise<Loaded> | null = null

/** three.js и модель грузятся отдельно от приложения и один раз на страницу. */
function load3d(): Promise<Loaded> {
  if (!loading) {
    loading =
      new URLSearchParams(location.search).get('avatar') === '2d'
        ? Promise.resolve(null)
        : import('../avatar3d/stage.ts')
            .then(async (m) => {
              const stage = await m.loadStage()
              return stage ? { stage, Expression: m.Expression } : null
            })
            .catch((e: unknown) => {
              console.warn('3D-Айгерим недоступна', e)
              return null
            })
  }
  return loading
}

/** Нужна ли 3D-Айгерим: пока она грузится, рисованная фигура уже скрыта, видна только комната. */
const WANT_3D = typeof location !== 'undefined' && new URLSearchParams(location.search).get('avatar') !== '2d'

const NOSE = { x: 200, y: 117 }
const SW = 120
/** Длина ладони (запястье → основание среднего пальца) относительно ширины плеч. */
const PALM = 0.27 * SW
const SHOULDER = { x: NOSE.x + 0.55 * SW, y: NOSE.y + 0.64 * SW }
const ELBOW_DROP = 0.62 * SW

// Цвета кожи и рукава как у рисунка Айгерим, чтобы рука не выделялась.
const SKIN = '#eab38f'
const SKIN_EDGE = '#bf7a5c'
const SLEEVE = '#c4693f'
const SLEEVE_EDGE = '#8e4527'

/** Кадр для показа: от макушки до груди, чтобы жесты у груди помещались. */
export const DEMO_CROP: [number, number, number, number] = [0, 45, 400, 225]

/**
 * У 3D-Айгерим голова по-настоящему маленькая, а не как у рисунка, и в том же кадре кисти мельче.
 * Поэтому крупный показ снят ближе: от макушки до груди, кисти крупнее в 1,2 раза.
 */
const DEMO_CROP_3D: [number, number, number, number] = [33, 50, 334, 188]

/** Круглый значок с лицом Айгерим в субтитрах. */
export const FACE_CROP: [number, number, number, number] = [150, 58, 100, 100]
/** Лицо 3D-Айгерим меньше нарисованного: кадр от макушки до подбородка. */
const FACE_CROP_3D: [number, number, number, number] = [152, 62, 96, 96]

const CROP_3D = new Map<readonly number[], [number, number, number, number]>([
  [DEMO_CROP, DEMO_CROP_3D],
  [FACE_CROP, FACE_CROP_3D],
])

/** Кадр миниатюры 4:3 (карточка жеста, словарь): лицо, грудь и рука целиком при любом жесте. */
export const THUMB_CROP: [number, number, number, number] = [70, 46, 296, 222]

/** Момент показа, где жест узнаётся лучше всего: стоп-кадр миниатюры, demo.seek(KEY_MOMENT[id]). */
export const KEY_MOMENT: Record<SignId, number> = {
  privet: 1.0,
  poka: 1.0,
  spasibo: 1.7,
  da: 0.75,
  net: 0.8,
  khorosho: 1.5,
  otlichno: 1.5,
  plokho: 1.5,
  est: 0.75,
  pit: 1.4,
  spat: 0.8,
  khvatit: 1.2,
  tualet: 1.2,
  zuby: 0.85,
  mama: 1.4,
  papa: 0.8,
  liubliu: 0.8,
  strashno: 1.2,
  ia: 1.2,
  ty: 1.2,
  ponimat: 1.2,
}

const CHAINS: { idx: number[]; width: number }[] = [
  { idx: [1, 2, 3, 4], width: 0.25 },
  { idx: [5, 6, 7, 8], width: 0.21 },
  { idx: [9, 10, 11, 12], width: 0.21 },
  { idx: [13, 14, 15, 16], width: 0.2 },
  { idx: [17, 18, 19, 20], width: 0.17 },
]
// Контур ладони: края запястья, основание большого пальца, основания остальных.
const PALM_OUTLINE: V3[] = [[-0.34, 0.02, 0], [0.34, 0.08, 0]]

export class SignDemo {
  readonly el: HTMLDivElement
  private canvas = document.createElement('canvas')
  private ctx = this.canvas.getContext('2d')!
  private avatar = new Avatar()
  private sign: SignId | null = null
  private shapes: V3[][] = []
  private started = 0
  private frozen: number | null = null
  private queue: SignId[] = []
  private raf = 0
  private destroyed = false
  private readonly resize: ResizeObserver
  /** Область SVG, которую видно в плитке: [x, y, ширина, высота]. */
  private readonly crop: [number, number, number, number]
  private stage: Stage | null = null
  private expr: Expression | null = null
  /** Когда нарисован последний 3D-кадр. */
  private drawnAt = -Infinity

  constructor(sign: SignId | null = null, crop: [number, number, number, number] = DEMO_CROP) {
    this.crop = crop
    this.el = document.createElement('div')
    this.el.className = 'sign-demo'
    this.avatar.setMood('happy')
    this.avatar.el.querySelector('svg')!.setAttribute('viewBox', crop.join(' '))
    this.canvas.className = 'sign-demo__canvas'
    this.el.append(this.avatar.el, this.canvas)
    // Стоп-кадр рисуется один раз и заново только при смене размера: восемь миниатюр словаря
    // не должны перерисовываться 60 раз в секунду на школьном ноутбуке.
    this.resize = new ResizeObserver(() => this.wake())
    this.resize.observe(this.canvas)
    if (sign) this.play(sign)
    if (WANT_3D) {
      this.el.classList.add('is-3d')
      void load3d().then((got) => {
        if (this.destroyed) return
        if (got) {
          this.stage = got.stage
          this.expr = new got.Expression()
        } else this.el.classList.remove('is-3d')
        this.wake()
      })
    }
    this.wake()
  }

  /** Запустить отрисовку, если она остановлена (стоп-кадр уже нарисован или руки нет). */
  private wake() {
    if (!this.raf && !this.destroyed) this.raf = requestAnimationFrame(this.frame)
  }

  play(sign: SignId) {
    this.queue = []
    this.show(sign)
  }

  /** Показывать жесты по очереди, каждый один раз за круг: когда подходят несколько ответов. */
  playAll(signs: SignId[]) {
    this.queue = signs
    this.show(signs[0])
  }

  /** Убрать руку: Айгерим просто сидит и говорит. */
  stop() {
    this.queue = []
    this.sign = null
    this.wake()
  }

  private show(sign: SignId) {
    this.sign = sign
    this.shapes = DEMOS[sign].keys.map((k) => handPoints(k.shape))
    this.started = performance.now()
    this.wake()
  }

  /** Остановить показ на моменте t секунд (стоп-кадр миниатюры); null продолжает анимацию. */
  seek(t: number | null) {
    this.frozen = t
    this.wake()
  }

  get figure(): Avatar {
    return this.avatar
  }

  private frame = (now: number) => {
    this.raf = 0
    const { canvas, ctx, crop } = this
    const w = canvas.clientWidth
    const hgt = canvas.clientHeight
    // Пока canvas без размера (ещё не на странице), ждём: ResizeObserver разбудит.
    if (!w || !hgt) return
    const is3d = this.el.classList.contains('is-3d')
    // 3D-модель ещё грузится: видна комната, кадр нарисуем, когда она будет готова.
    if (is3d && !this.stage) return
    // Анимация идёт, только пока есть что двигать: без руки и на стоп-кадре кадр один.
    // 3D-Айгерим вне стоп-кадра дышит и моргает, поэтому её кадры идут всегда.
    const moving = this.sign !== null && this.frozen === null
    if (moving || (is3d && !this.avatar.still)) this.raf = requestAnimationFrame(this.frame)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = Math.round(w * dpr)
    const H = Math.round(hgt * dpr)
    const resized = canvas.width !== W || canvas.height !== H
    // Живую 3D-Айгерим рисуем не чаще 30 раз в секунду: для жестов хватает,
    // а видеокарта остаётся распознаванию. Прошлый кадр пока остаётся на canvas.
    if (is3d && !resized && this.raf && now - this.drawnAt < 30) return
    if (resized) {
      canvas.width = W
      canvas.height = H
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, W, H)
    let pose: Pose | null = null
    if (this.sign) {
      let time = this.frozen ?? (now - this.started) / 1000
      const loop = DEMOS[this.sign].keys.at(-1)!.t
      if (this.queue.length > 1 && time >= loop) {
        this.show(this.queue[(this.queue.indexOf(this.sign) + 1) % this.queue.length])
        time = 0
      }
      pose = poseAt(DEMOS[this.sign].keys, this.shapes, time)
      // Стоп-кадру (миниатюре) путь локтя по всему жесту не нужен: на удержании поза та же,
      // а словарь с двадцатью миниатюрами открывается без задержки.
      if (this.frozen !== null) pose.keys = undefined
    }
    if (is3d && this.stage && this.expr) {
      this.drawnAt = now
      const crop3d = CROP_3D.get(crop) ?? crop
      if (this.stage.draw(ctx, W, H, { crop: crop3d, pose, figure: this.avatar, expr: this.expr, now })) return
      // WebGL потерян (например, браузер забрал память у вкладки): дальше рисованная Айгерим.
      this.stage = null
      this.el.classList.remove('is-3d')
      this.wake()
      return
    }
    if (!pose) return
    // Как у SVG с preserveAspectRatio="xMidYMid slice": заполняем плитку и центрируем,
    // чтобы рука совпадала с рисунком при любых пропорциях плитки.
    const s = Math.max(W / crop[2], H / crop[3])
    const ox = (W - crop[2] * s) / 2 - crop[0] * s
    const oy = (H - crop[3] * s) / 2 - crop[1] * s
    ctx.setTransform(s, 0, 0, s, ox, oy)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.globalAlpha = pose.alpha
    this.drawArm(pose)
    this.drawHand(pose)
    ctx.globalAlpha = 1
  }

  /** Точка кисти в координатах SVG и её глубина (больше значит ближе к зрителю). */
  private project(pose: Pose, p: V3): { x: number; y: number; z: number } {
    const r = rotate(p, pose.rot)
    const wx = NOSE.x + pose.pos[0] * SW
    const wy = NOSE.y + pose.pos[1] * SW
    return { x: wx + r[0] * PALM, y: wy - r[1] * PALM, z: r[2] }
  }

  private drawArm(pose: Pose) {
    const { ctx } = this
    const w = this.project(pose, [0, -0.05, 0])
    // Локоть висит внизу у туловища и лишь немного следует за кистью: на плоском рисунке
    // так выглядит естественнее, чем точная схема из двух звеньев, где локоть задирается вверх.
    const elbow = {
      x: SHOULDER.x + 0.1 * SW + 0.35 * (w.x - SHOULDER.x),
      y: Math.min(SHOULDER.y + ELBOW_DROP + 0.15 * (w.y - SHOULDER.y), (SHOULDER.y + Math.max(w.y, SHOULDER.y + ELBOW_DROP)) / 2 + 0.3 * SW),
    }
    for (const [color, width] of [[SLEEVE_EDGE, 0.19 * SW], [SLEEVE, 0.16 * SW]] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(SHOULDER.x, SHOULDER.y)
      ctx.lineTo(elbow.x, elbow.y)
      ctx.lineTo(w.x, w.y)
      ctx.stroke()
    }
  }

  private drawHand(pose: Pose) {
    const { ctx } = this
    const P = pose.points.map((p) => this.project(pose, p))
    const edge = PALM_OUTLINE.map((p) => this.project(pose, p))
    const palm = [edge[0], P[1], P[5], P[9], P[13], P[17], edge[1]]

    type Part = { z: number; draw: () => void }
    const parts: Part[] = [
      {
        z: palm.reduce((a, p) => a + p.z, 0) / palm.length - 0.02,
        draw: () => {
          ctx.beginPath()
          palm.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
          ctx.closePath()
          ctx.fillStyle = SKIN
          ctx.strokeStyle = SKIN_EDGE
          ctx.lineWidth = 0.06 * PALM
          ctx.fill()
          ctx.stroke()
        },
      },
      ...CHAINS.map(({ idx, width }) => ({
        z: idx.reduce((a, i) => a + P[i].z, 0) / idx.length,
        draw: () => {
          for (const [color, extra] of [[SKIN_EDGE, 0.07], [SKIN, 0]] as const) {
            ctx.strokeStyle = color
            ctx.lineWidth = (width + extra) * PALM
            ctx.beginPath()
            idx.forEach((i, j) => (j ? ctx.lineTo(P[i].x, P[i].y) : ctx.moveTo(P[i].x, P[i].y)))
            ctx.stroke()
          }
        },
      })),
    ]
    parts.sort((a, b) => a.z - b.z)
    for (const part of parts) part.draw()
  }

  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.resize.disconnect()
  }
}
