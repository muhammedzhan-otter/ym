import { type SignId, type Target } from '../signs/catalog.ts'
import type { RecognizerState, SignEval } from '../signs/recognizer.ts'
import type { FrameFeatures } from '../vision/features.ts'
import { loc, tr, word } from '../i18n.ts'

/*
 * Режим «ошибка»: решает, какую одну подсказку показать прямо сейчас.
 * Порядок: сначала то, без чего жест не увидеть вообще (лицо, рука в кадре), потом
 * путаница с другим жестом, потом первое невыполненное условие самого близкого жеста.
 * Подсказка держится на экране минимум полторы секунды, чтобы её успели прочитать.
 */

export type HintKind = 'info' | 'fix' | 'near'

export interface Hint {
  text: string
  kind: HintKind
  /** Куда поставить руку и откуда она сейчас: рисуется поверх видео. */
  guide?: Guide
}

export interface Guide {
  target: Target
  from: { x: number; y: number } | null
}

const HOLD_MS = 1500
/** Сколько человек должен пробовать, прежде чем мы начнём поправлять. */
const TRY_MS = 1200
const NO_HAND_MS = 2500
const NO_BODY_MS = 1000
/** Сколько помним чужой распознанный жест, чтобы сказать «это похоже на…». */
const NEAR_MS = 2500

export class Coach {
  /** Сколько разных подсказок-исправлений получил человек на этом шаге. */
  fixes = 0
  /** Тексты этих подсказок по порядку: из них итоги собирают «над чем поработать». */
  log: string[] = []
  private current: Hint | null = null
  private shownAt = 0
  private handSince: number | null = null
  private lastHand = 0
  private lastBody = 0
  private stepStart = 0
  private near: { id: SignId; t: number } | null = null
  /** Служебная надпись, когда руки долго нет в кадре: на каждом экране своя. */
  private readonly noHandText: string

  constructor(noHandText = tr('Ишарамен жауап беру үшін қолыңды кадрға көтер', 'Подними руку в кадр, чтобы ответить жестом')) {
    this.noHandText = noHandText
  }

  reset(t: number) {
    this.fixes = 0
    this.log = []
    this.current = null
    this.handSince = null
    this.lastHand = this.lastBody = this.stepStart = t
    this.near = null
  }

  /** Человек показал жест, которого сейчас не ждут. */
  noticeOther(id: SignId, t: number) {
    this.near = { id, t }
  }

  update(t: number, f: FrameFeatures, state: RecognizerState, expect: SignId[]): Hint | null {
    if (state.handVisible) {
      this.lastHand = t
      this.handSince ??= t
    } else if (t - this.lastHand > 300) {
      this.handSince = null
    }
    if (state.bodyVisible) this.lastBody = t

    const next = this.pick(t, f, state, expect)
    // Не дёргаем текст: исправление держится, пока его не успели прочитать.
    // Служебные надписи («подними руку в кадр») убираем сразу, как только они неверны.
    const holding = this.current?.kind !== 'info' && next?.kind !== 'info' && t - this.shownAt < HOLD_MS
    if (this.current && next?.text !== this.current.text && holding) return this.current
    if (next?.text !== this.current?.text) {
      this.shownAt = t
      if (next && next.kind !== 'info') {
        this.fixes++
        this.log.push(next.text)
      }
    }
    this.current = next
    return next
  }

  private pick(t: number, f: FrameFeatures, state: RecognizerState, expect: SignId[]): Hint | null {
    if (state.needBody && t - this.lastBody > NO_BODY_MS && t - this.stepStart > NO_BODY_MS) {
      return { kind: 'info', text: tr('Сәл шегін, бұл ишара үшін бет пен иық көрінуі керек', 'Отодвинься немного: для этого жеста нужно видеть лицо и плечи') }
    }
    if (!state.handVisible) {
      return t - this.lastHand > NO_HAND_MS ? { kind: 'info', text: this.noHandText } : null
    }
    const edge = f.hands.find((h) => h.screen.x < 0.06 || h.screen.x > 0.94 || h.screen.y > 0.94)
    // Это про посадку перед камерой, а не ошибка жеста: в «над чем поработать» не попадает.
    if (edge) return { kind: 'info', text: tr('Қол кадрдың шетінде, оны ортаға жақындат', 'Рука у края кадра, сдвинь её ближе к центру') }

    const best = bestEval(state.evals)
    const want = expect.map((id) => `«${word(id)}»`).join(tr(' немесе ', ' или '))
    if (this.near && t - this.near.t < NEAR_MS && !expect.includes(this.near.id)) {
      const fix = best?.failed ? ` ${loc(best.failed.hint)}.` : ''
      const seen = word(this.near.id)
      return { kind: 'near', text: tr(`Бұл «${seen}» ишарасы, ал керегі ${want}.${fix}`, `Это жест «${seen}», а нужен ${want}.${fix}`) }
    }
    if (this.handSince === null || t - this.handSince < TRY_MS || !best?.failed) return null
    const prefix = expect.length > 1 ? `«${word(best.id)}»: ` : ''
    const { target } = best.failed
    return { kind: 'fix', text: prefix + loc(best.failed.hint), guide: target && { target, from: best.palm } }
  }
}

export function bestEval(evals: SignEval[]): SignEval | null {
  return evals.reduce<SignEval | null>((a, e) => (!a || e.score > a.score ? e : a), null)
}
