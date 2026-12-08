import { lang } from '../i18n.ts'

/*
 * Русская озвучка через встроенный синтез речи браузера: ничего не скачивается и работает офлайн.
 * Казахского голоса в браузерах обычно нет, поэтому казахские фразы записаны заранее голосом Piper
 * (public/voice/kk, scripts/prerender-voice.py). Фразы без записи говорит казахский голос системы, если он есть.
 * Если голоса нет или браузер не разрешил звук, фраза просто показывается субтитрами,
 * а сценарий ждёт примерно столько, сколько заняла бы речь.
 */

type Clips = Record<Speaker, Record<string, string>>
const CLIPS_URL = `${import.meta.env.BASE_URL}voice/kk/`

export type Speaker = 'partner' | 'user'

/**
 * Что сейчас звучит. 3D-Айгерим (src/avatar3d/face.ts) двигает губами по тексту фразы:
 * progress() говорит, какая доля фразы уже сказана.
 */
export const speech: { who: Speaker | null; text: string; progress: () => number } = {
  who: null,
  text: '',
  progress: () => 0,
}
let speechToken = 0

/** Отметить начало фразы; возвращает функцию, которая отметит её конец. */
function begin(text: string, who: Speaker, progress: () => number): () => void {
  const token = ++speechToken
  speech.who = who
  speech.text = text
  speech.progress = () => Math.min(1, Math.max(0, progress()))
  return () => {
    if (speechToken === token) speech.who = null
  }
}

// Женские русские голоса в разных системах; первый найденный станет голосом Айгерим.
const PARTNER_VOICES = ['Milena', 'Google русский', 'Irina', 'Svetlana', 'Katya', 'Alena', 'Dariya']
const USER_VOICES = ['Yuri', 'Pavel', 'Dmitri', 'Maxim']

/** Пауза между cancel() и новой фразой, иначе Chrome её молча пропускает. */
const STOP_GAP_MS = 250

/**
 * Текст для синтеза речи без знаков, которые голос читает вслух: русская Милена в macOS
 * называет кавычки «» и „“ и обратную косую черту («Жест бэкслэш Привет бэкслэш»).
 * Оставляем буквы, цифры и знаки, которые голос слышит как паузу. Субтитры не меняются.
 */
export function speakable(text: string): string {
  return text
    .replace(/[^\p{L}\p{M}\p{N}\s.,!?;:…—–()-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,!?;:…)])/g, '')
    .replace(/\( /g, '(')
    .trim()
}

export class Voice {
  enabled = true
  private stoppedAt = -Infinity
  private voices: SpeechSynthesisVoice[] = []
  private readonly synth = 'speechSynthesis' in window ? window.speechSynthesis : null
  /** Один элемент на все записи: Safari разрешает звук элементу, который уже играл после клика. */
  private readonly audio = new Audio()
  private clips: Promise<Clips | null> | null = null
  /** Чем закончить текущую запись, если её прервали. */
  private finishClip: (() => void) | null = null

  constructor() {
    if (lang === 'kk') {
      this.clips = fetch(`${CLIPS_URL}manifest.json`)
        .then((r) => (r.ok ? (r.json() as Promise<Clips>) : null))
        .catch(() => null)
    }
    if (!this.synth) return
    const load = () => (this.voices = this.synth!.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang)))
    load()
    this.synth.addEventListener('voiceschanged', load)
  }

  private pick(who: Speaker): SpeechSynthesisVoice | undefined {
    if (lang === 'kk') return this.voices[0]
    const names = who === 'partner' ? PARTNER_VOICES : USER_VOICES
    for (const name of names) {
      const v = this.voices.find((v) => v.name.includes(name))
      if (v) return v
    }
    return this.voices[0]
  }

  /** Произносит фразу и ждёт её окончания. Никогда не зависает дольше, чем заняла бы речь. */
  async say(text: string, who: Speaker): Promise<void> {
    const estimate = 700 + text.length * 65
    const file = this.clips ? (await this.clips)?.[who][text] : undefined
    if (file && this.enabled) {
      const a = this.audio
      // В записях Piper около 0,1 с тишины в начале и в конце.
      const end = begin(text, who, () => (a.duration > 0.3 && isFinite(a.duration) ? (a.currentTime - 0.08) / (a.duration - 0.2) : 0))
      return this.play(CLIPS_URL + file, estimate).finally(end)
    }
    const voice = this.pick(who)
    if (!this.synth || !this.enabled || !voice) {
      const t0 = performance.now()
      const end = begin(text, who, () => (performance.now() - t0) / estimate)
      return wait(estimate).finally(end)
    }

    // Синтез речи присылает начало каждого слова (не во всех браузерах): между ними идём по оценке.
    const spoken = speakable(text)
    let anchor = 0
    let at = performance.now()
    let last = 0
    const end = begin(spoken, who, () => (last = Math.max(last, Math.min(1, anchor + (performance.now() - at) / estimate))))
    return new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(spoken)
      u.onstart = () => (at = performance.now())
      u.onboundary = (e) => {
        anchor = e.charIndex / Math.max(1, spoken.length)
        at = performance.now()
      }
      u.voice = voice
      u.lang = voice.lang
      u.rate = 1.02
      // Если голос для человека совпал с голосом Айгерим, делаем его ниже.
      u.pitch = who === 'user' && voice === this.pick('partner') ? 0.7 : 1
      const done = () => {
        clearTimeout(guard)
        resolve()
      }
      // Safari иногда не присылает onend: страховка по времени.
      const guard = setTimeout(done, estimate + 2500)
      u.onend = done
      // Браузер запретил звук (не было клика) или голос сломался: даём время прочитать субтитры.
      u.onerror = () => {
        clearTimeout(guard)
        setTimeout(resolve, estimate)
      }
      // Chrome теряет фразу, если её запустить сразу после cancel(): например, когда
      // «Пропустить обучение» оборвал Айгерим и встреча тут же начала новую реплику.
      const sinceStop = performance.now() - this.stoppedAt
      if (sinceStop < STOP_GAP_MS) setTimeout(() => this.synth!.speak(u), STOP_GAP_MS - sinceStop)
      else this.synth!.speak(u)
    }).finally(end)
  }

  /** Готовая запись: ждём конца, при ошибке даём время прочитать субтитры. */
  private play(src: string, estimate: number): Promise<void> {
    this.finishClip?.()
    return new Promise((resolve) => {
      const a = this.audio
      const done = () => {
        clearTimeout(guard)
        a.onended = a.onerror = null
        if (this.finishClip === done) this.finishClip = null
        resolve()
      }
      const guard = setTimeout(done, estimate + 4000)
      this.finishClip = done
      a.onended = done
      a.onerror = () => {
        clearTimeout(guard)
        a.onended = a.onerror = null
        setTimeout(done, estimate)
      }
      a.src = src
      a.play().catch(() => {
        if (this.finishClip === done) a.onerror?.(new Event('error'))
      })
    })
  }

  /** Safari разрешает звук и синтез речи только после действия человека: вызываем из обработчика клика. */
  unlock() {
    if (lang === 'kk') {
      this.audio.src = `${import.meta.env.BASE_URL}voice/silence.mp3`
      this.audio.play().catch(() => {})
    }
    if (!this.synth) return
    const u = new SpeechSynthesisUtterance(' ')
    u.volume = 0
    this.synth.speak(u)
  }

  stop() {
    speech.who = null
    this.audio.pause()
    this.finishClip?.()
    this.synth?.cancel()
    this.stoppedAt = performance.now()
  }
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
