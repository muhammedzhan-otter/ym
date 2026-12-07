import { MotionTrack } from '../vision/features.ts'
import type { Body, HandFeatures } from '../vision/features.ts'

/*
 * Словарь жестов РЖЯ (источники в docs/signs.md).
 * Каждый жест описан списком условий по порядку важности. Условие возвращает степень
 * выполнения 0..1 и подсказку, что исправить, если оно не выполнено. Из этих подсказок
 * и складывается режим «ошибка».
 */

export type SignId =
  | 'privet' | 'poka' | 'spasibo' | 'da' | 'net' | 'khorosho' | 'otlichno' | 'plokho'
  // Домашний словарь для семьи (Qoldau): еда, сон, туалет, чувства, семья, местоимения.
  | 'est' | 'pit' | 'spat' | 'khvatit' | 'tualet' | 'zuby' | 'mama' | 'papa' | 'liubliu' | 'strashno' | 'ia' | 'ty' | 'ponimat'

export interface Check {
  ok: number
  hint: string
  /** Куда поставить руку, если условие про место: круг в координатах тела (зеркально). */
  target?: Target
}

export interface Target {
  x: number
  y: number
  r: number
}

export interface Sample {
  t: number
  f: HandFeatures
}

export interface SignContext {
  f: HandFeatures
  /** История этой руки за последние ~2 секунды, от старых кадров к новым. */
  hist: Sample[]
  /** null, когда лица и плеч не видно: тогда проверяются только жесты без needsBody. */
  body: Body | null
  t: number
}

export interface SignDef {
  id: SignId
  word: string
  /** Как выполнить жест, одной фразой: показывается в обучении. */
  how: string
  /** Статичный жест нужно подержать, динамичный засчитывается в момент завершения движения. */
  kind: 'static' | 'dynamic'
  /** Жесту важно место относительно лица и плеч, без них его не проверить. */
  needsBody: boolean
  checks(ctx: SignContext): Check[]
}

/** Плавный переход: 0 при значении bad, 1 при good (работает в обе стороны). */
export function ramp(v: number, bad: number, good: number): number {
  const k = (v - bad) / (good - bad)
  return Math.max(0, Math.min(1, k))
}

const recent = (ctx: SignContext, ms: number) => ctx.hist.filter((s) => ctx.t - s.t <= ms)

function track(samples: Sample[], pick: (f: HandFeatures) => { x: number; y: number } | null): MotionTrack {
  const m = new MotionTrack(3000)
  for (const s of samples) {
    const p = pick(s.f)
    if (p) m.push(s.t, p)
  }
  return m
}

/** Самый разогнутый из четырёх пальцев: у кулака он всё равно согнут. */
const maxExt4 = (f: HandFeatures) => Math.max(f.ext.index, f.ext.middle, f.ext.ring, f.ext.pinky)

/** Кисть поднята примерно до уровня плеча. */
const atShoulder = (ctx: SignContext): Check => ({
  ok: ramp(ctx.f.palmPos!.y, ctx.body!.shoulderY + 0.7, ctx.body!.shoulderY + 0.35),
  hint: 'Подними кисть до уровня плеча',
  target: { x: side(ctx) * 0.55, y: ctx.body!.shoulderY - 0.1, r: 0.2 },
})

/** +1 для правой руки (справа на зеркальном экране), -1 для левой. */
const side = (ctx: SignContext) => (ctx.f.side === 'Right' ? 1 : -1)

const palmToPartner = (ctx: SignContext, from = 0.2, to = 0.5): Check => ({
  ok: ramp(ctx.f.palm.toCamera, from, to),
  hint: 'Разверни ладонь к собеседнику',
})

export const SIGNS: Record<SignId, SignDef> = {
  privet: {
    id: 'privet',
    word: 'Привет',
    how: 'Открытая ладонь у плеча смотрит на собеседника, покачай ею влево и вправо',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const last = recent(ctx, 1500)
      const tips = track(last, (f) => f.tipPos)
      const minOpen = Math.min(...recent(ctx, 1000).map((s) => s.f.open))
      return [
        { ok: ramp(ctx.f.open, 0.45, 0.65), hint: 'Выпрями пальцы, ладонь открыта' },
        palmToPartner(ctx),
        atShoulder(ctx),
        { ok: ramp(minOpen, 0.3, 0.5), hint: 'Пальцы не сгибай, качай всей ладонью' },
        { ok: ramp(tips.swings(1500, 'x', 0.08), 0, 2), hint: 'Покачай ладонью влево и вправо' },
      ]
    },
  },

  poka: {
    id: 'poka',
    word: 'Пока',
    how: 'Ладонь у плеча смотрит на собеседника, все пальцы разом сгибаются и разгибаются, как будто сжимаешь мячик',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const last = recent(ctx, 1500)
      const openTrack = track(last, (f) => ({ x: f.open, y: 0 }))
      const palms = track(recent(ctx, 1000), (f) => f.palmPos)
      return [
        palmToPartner(ctx, 0.15, 0.4),
        atShoulder(ctx),
        { ok: ramp(palms.range(1000, 'x'), 0.35, 0.2), hint: 'Держи кисть на месте, двигаются только пальцы' },
        { ok: ramp(openTrack.swings(1500, 'x', 0.1), 0, 2), hint: 'Сгибай и разгибай все пальцы разом, как будто сжимаешь мячик' },
      ]
    },
  },

  spasibo: {
    id: 'spasibo',
    word: 'Спасибо',
    how: 'Кулак касается лба, затем опускается и костяшками касается подбородка',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const last = recent(ctx, 2500)
      // Этап 1: кулак у лба (кончики пальцев выше линии глаз, у лица).
      const i = last.findIndex(
        (s) => s.f.tipPos && s.f.tipPos.y <= body.eyeY + 0.02 && Math.abs(s.f.tipPos.x) <= 0.5 && maxExt4(s.f) < 0.55,
      )
      const forehead = i >= 0
      const highest = Math.min(...last.map((s) => s.f.tipPos?.y ?? 9))
      // Этап 2: после лба кулак опустился к подбородку и сейчас там.
      // Меряем от самой высокой точки ладони после касания лба, а не от первого кадра у лба.
      const p = ctx.f.palmPos!
      const top = forehead ? Math.min(...last.slice(i).map((s) => s.f.palmPos?.y ?? 9)) : p.y
      const nearChin = p.y >= body.mouthY - 0.05 && p.y <= body.chinY + 0.3 && Math.abs(p.x) <= 0.45
      return [
        { ok: ramp(maxExt4(ctx.f), 0.55, 0.35), hint: 'Сожми кулак' },
        {
          ok: forehead ? 1 : ramp(highest, body.chinY, body.eyeY),
          hint: 'Начни с касания лба кулаком',
          target: { x: 0, y: body.eyeY - 0.12, r: 0.14 },
        },
        {
          ok: forehead && nearChin ? ramp(p.y - top, 0.08, 0.18) : 0,
          hint: 'Теперь опусти кулак ко рту и коснись подбородка',
          target: { x: 0, y: body.chinY + 0.12, r: 0.14 },
        },
      ]
    },
  },

  da: {
    id: 'da',
    word: 'Да',
    how: 'Перед грудью вытянутые указательный и средний пальцы сгибаются в кулак, кисть коротко кивает вниз',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const { f, t } = ctx
      const body = ctx.body!
      // Последний кадр с вытянутыми пальцами: от него до кулака должно пройти не больше секунды.
      const start = recent(ctx, 1200)
        .filter((s) => t - s.t >= 150 && s.f.ext.index >= 0.55 && s.f.ext.middle >= 0.55)
        .at(-1)
      const dy = start?.f.palmPos ? f.palmPos!.y - start.f.palmPos.y : 0
      // Кулак должен задержаться на месте: так «да» не путается с рукой, которую просто опускают.
      const tail = recent(ctx, 200)
      const tailYs = tail.map((s) => s.f.palmPos?.y ?? 0)
      const steady = tail.length >= 3 && Math.max(...tailYs) - Math.min(...tailYs) <= 0.08
      return [
        {
          ok: ramp(f.palmPos!.y, body.chinY - 0.15, body.chinY + 0.05),
          hint: 'Опусти руку ниже, к груди',
          target: { x: side(ctx) * 0.35, y: body.shoulderY + 0.35, r: 0.22 },
        },
        {
          ok: ramp(f.palmPos!.y, body.shoulderY + 1.3, body.shoulderY + 0.9),
          hint: 'Подними руку выше, к груди',
          target: { x: side(ctx) * 0.35, y: body.shoulderY + 0.35, r: 0.22 },
        },
        { ok: start ? 1 : 0, hint: 'Начни с вытянутых указательного и среднего пальцев' },
        { ok: ramp(Math.max(f.ext.index, f.ext.middle), 0.5, 0.3), hint: 'Согни эти пальцы в кулак' },
        { ok: start ? ramp(dy, 0.02, 0.06) : 0, hint: 'Сгибая пальцы, чуть опусти кисть, как кивок' },
        { ok: steady ? 1 : 0, hint: 'Задержи кулак перед грудью' },
      ]
    },
  },

  net: {
    id: 'net',
    word: 'Нет',
    how: 'Открытая ладонь одним движением отмахивается от середины груди в сторону',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const last = recent(ctx, 900)
      // Наружу для правой руки это вправо по зеркальному экрану, для левой влево.
      const out = ctx.f.side === 'Right' ? 1 : -1
      const xs = last.filter((s) => s.f.palmPos).map((s) => s.f.palmPos!.x * out)
      const sweep = xs.length ? xs[xs.length - 1] - Math.min(...xs) : 0
      const startX = xs.length ? Math.min(...xs) : 9
      const back = track(recent(ctx, 1500), (f) => f.palmPos).swings(1500, 'x', 0.15)
      return [
        { ok: ramp(ctx.f.open, 0.4, 0.6), hint: 'Раскрой ладонь, пальцы держи вместе' },
        {
          ok: ramp(startX, 0.7, 0.4),
          hint: 'Начни движение от середины груди',
          target: { x: 0, y: ctx.body!.shoulderY + 0.4, r: 0.2 },
        },
        {
          ok: ramp(sweep, 0.2, 0.45),
          hint: 'Одним движением отведи ладонь в сторону',
          target: { x: out * 0.95, y: (ctx.f.palmPos?.y ?? ctx.body!.shoulderY + 0.4), r: 0.2 },
        },
        { ok: ramp(back, 2, 1), hint: 'Без возврата: только одно движение в сторону' },
      ]
    },
  },

  khorosho: {
    id: 'khorosho',
    word: 'Хорошо',
    how: 'Кулак перед грудью, большой палец поднят вверх',
    kind: 'static',
    needsBody: false,
    checks: (ctx) => [
      { ok: ramp(maxExt4(ctx.f), 0.55, 0.35), hint: 'Сожми четыре пальца в кулак' },
      { ok: ramp(ctx.f.thumbDir.up, 0.3, 0.6), hint: 'Большой палец направь вверх' },
      { ok: ramp(ctx.f.thumbAbove, 0.15, 0.4), hint: 'Отставь большой палец от кулака' },
    ],
  },

  otlichno: {
    id: 'otlichno',
    word: 'Отлично',
    how: 'Большой и указательный пальцы соединены в колечко, остальные три пальца прямые',
    kind: 'static',
    needsBody: false,
    checks: (ctx) => [
      {
        ok: ramp(Math.min(ctx.f.ext.middle, ctx.f.ext.ring, ctx.f.ext.pinky), 0.4, 0.6),
        hint: 'Выпрями средний, безымянный и мизинец',
      },
      { ok: ramp(ctx.f.pinch, 0.7, 0.5), hint: 'Соедини кончики большого и указательного в колечко' },
      palmToPartner(ctx, 0, 0.3),
    ],
  },

  plokho: {
    id: 'plokho',
    word: 'Плохо',
    how: 'Кулак, поднят только мизинец',
    kind: 'static',
    needsBody: false,
    checks: (ctx) => [
      { ok: ramp(ctx.f.ext.pinky, 0.4, 0.6), hint: 'Подними мизинец' },
      {
        ok: ramp(Math.max(ctx.f.ext.index, ctx.f.ext.middle, ctx.f.ext.ring), 0.5, 0.3),
        hint: 'Согни указательный, средний и безымянный пальцы',
      },
      { ok: ramp(ctx.f.thumbAbove, 0.45, 0.25), hint: 'Прижми большой палец к кулаку' },
    ],
  },

  // ── Домашний словарь. Места и формы кисти сняты в lab.html с видео Spreadthesign (docs/signs.md).

  est: {
    id: 'est',
    word: 'Есть',
    how: 'Пальцы собраны в щепоть, ладонь к себе, кисть подносится ко рту',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const f = ctx.f
      const t = f.tipPos!
      const nearMouth = (x: HandFeatures) => !!x.tipPos && Math.hypot(x.tipPos.x, x.tipPos.y - body.mouthY) <= 0.28 && x.pinch <= 0.7
      // Щепоть должна побыть у рта, а не пролететь мимо: так «есть» не путается с рукой, идущей ко лбу.
      const at = recent(ctx, 1200).filter((x) => nearMouth(x.f))
      const stay = at.length >= 2 ? at.at(-1)!.t - at[0].t : 0
      const others = Math.min(f.ext.middle, f.ext.ring, f.ext.pinky)
      return [
        { ok: ramp(f.open, 0.72, 0.58), hint: 'Согни пальцы и собери их в щепоть' },
        { ok: ramp(f.pinch, 0.8, 0.58), hint: 'Сведи кончики пальцев вместе, как будто держишь кусочек еды' },
        { ok: ramp(f.ext.index - others, 0.3, 0.15), hint: 'Указательный не выпрямляй, все пальцы вместе' },
        {
          ok: ramp(Math.hypot(t.x, t.y - body.mouthY), 0.38, 0.22),
          hint: 'Поднеси щепоть ко рту',
          target: { x: 0, y: body.mouthY, r: 0.14 },
        },
        { ok: ramp(stay, 150, 450), hint: 'Подержи щепоть у рта, как будто ешь' },
      ]
    },
  },

  pit: {
    id: 'pit',
    word: 'Пить',
    how: 'Кисть полусогнута, как будто держит стакан, и стоит у рта',
    kind: 'static',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const p = ctx.f.palmPos!
      return [
        { ok: ramp(ctx.f.open, 0.35, 0.5), hint: 'Раскрой кисть, как будто держишь стакан' },
        { ok: ramp(maxExt4(ctx.f), 1.0, 0.9), hint: 'Чуть согни пальцы, как вокруг стакана' },
        { ok: ramp(ctx.f.pinch, 0.7, 0.9), hint: 'Отведи большой палец, между ним и пальцами стакан' },
        {
          ok: ramp(Math.hypot(p.x - side(ctx) * 0.22, p.y - body.chinY), 0.38, 0.22),
          hint: 'Поднеси «стакан» ко рту',
          target: { x: side(ctx) * 0.22, y: body.chinY, r: 0.15 },
        },
      ]
    },
  },

  spat: {
    id: 'spat',
    word: 'Спать',
    how: 'Раскрытая ладонь у глаз опускается вниз к подбородку, как будто закрывает глаза',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const last = recent(ctx, 2000)
      const i = last.findIndex((s) => s.f.tipPos && s.f.tipPos.y <= body.eyeY + 0.05 && s.f.open >= 0.5 && s.f.palm.toCamera <= -0.3)
      const atEyes = i >= 0
      const top = atEyes ? Math.min(...last.slice(i).map((s) => s.f.palmPos?.y ?? 9)) : 9
      const p = ctx.f.palmPos!
      return [
        { ok: ramp(ctx.f.open, 0.45, 0.6), hint: 'Раскрой ладонь' },
        { ok: ramp(-ctx.f.palm.toCamera, 0.2, 0.5), hint: 'Поверни ладонь к лицу' },
        {
          ok: atEyes ? 1 : 0,
          hint: 'Начни у глаз, ладонь перед лицом, пальцы вверх',
          target: { x: side(ctx) * 0.3, y: body.eyeY - 0.05, r: 0.16 },
        },
        {
          ok: atEyes && p.y <= body.shoulderY + 0.15 ? ramp(p.y - top, 0.1, 0.2) : 0,
          hint: 'Теперь опусти ладонь к подбородку, как будто закрываешь глаза',
          target: { x: side(ctx) * 0.25, y: body.chinY, r: 0.15 },
        },
      ]
    },
  },

  khvatit: {
    id: 'khvatit',
    word: 'Хватит',
    how: 'Прямая ладонь смотрит вниз и стоит под подбородком',
    kind: 'static',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const p = ctx.f.palmPos!
      return [
        { ok: ramp(ctx.f.open, 0.55, 0.72), hint: 'Выпрями пальцы' },
        { ok: ramp(-ctx.f.palm.up, 0.45, 0.7), hint: 'Поверни ладонь вниз, к полу' },
        {
          ok: ramp(Math.hypot(p.x, p.y - (body.chinY + 0.08)), 0.36, 0.22),
          hint: 'Поднеси ладонь под подбородок',
          target: { x: 0, y: body.chinY + 0.08, r: 0.15 },
        },
      ]
    },
  },

  tualet: {
    id: 'tualet',
    word: 'Туалет',
    how: 'Указательный и средний пальцы вместе у виска, остальные согнуты',
    kind: 'static',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const f = ctx.f
      const t = f.tipPos!
      return [
        { ok: ramp(Math.min(f.ext.index, f.ext.middle), 0.5, 0.68), hint: 'Выпрями указательный и средний пальцы' },
        { ok: ramp(Math.max(f.ext.ring, f.ext.pinky), 0.62, 0.45), hint: 'Согни безымянный палец и мизинец' },
        { ok: ramp(f.pointing.up, 0.5, 0.75), hint: 'Пальцы смотрят вверх' },
        {
          ok: ramp(Math.hypot(t.x - side(ctx) * 0.25, t.y - (body.eyeY - 0.22)), 0.36, 0.2),
          hint: 'Подними пальцы к виску',
          target: { x: side(ctx) * 0.25, y: body.eyeY - 0.2, r: 0.15 },
        },
      ]
    },
  },

  zuby: {
    id: 'zuby',
    word: 'Зубы',
    how: 'Указательный палец у рта проводит по зубам влево и вправо',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const f = ctx.f
      const t = f.tipPos!
      const tips = track(recent(ctx, 1500), (x) => x.tipPos)
      return [
        { ok: ramp(f.ext.index, 0.45, 0.6), hint: 'Выпрями указательный палец' },
        { ok: ramp(Math.max(f.ext.middle, f.ext.ring, f.ext.pinky), 0.5, 0.35), hint: 'Остальные пальцы согни' },
        {
          ok: ramp(Math.hypot(t.x, t.y - body.mouthY), 0.32, 0.18),
          hint: 'Поднеси палец к зубам',
          target: { x: 0, y: body.mouthY, r: 0.13 },
        },
        { ok: ramp(f.pointing.toCamera, 0.6, 0.4), hint: 'Палец смотрит вверх, вдоль губ' },
        { ok: ramp(tips.range(1500, 'x'), 0.06, 0.14), hint: 'Проведи пальцем по зубам в сторону, как щёткой' },
      ]
    },
  },

  mama: {
    id: 'mama',
    word: 'Мама',
    how: 'Раскрытая ладонь, пальцы вверх, проходит перед лицом и прижимается к другой щеке',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const p = ctx.f.palmPos!
      const t = ctx.f.tipPos!
      const s = side(ctx)
      const fromOwn = recent(ctx, 1500).some((x) => x.f.palmPos && s * x.f.palmPos.x >= 0.15)
      return [
        { ok: ramp(ctx.f.open, 0.5, 0.68), hint: 'Раскрой ладонь, пальцы вместе' },
        { ok: ramp(-ctx.f.palm.toCamera, 0.2, 0.5), hint: 'Поверни ладонь к лицу' },
        { ok: fromOwn ? 1 : 0, hint: 'Начни сбоку от лица, со своей стороны' },
        {
          ok: ramp(-s * p.x, -0.02, 0.12) * ramp(Math.abs(t.y - body.mouthY), 0.28, 0.15),
          hint: 'Проведи ладонь к другой щеке',
          target: { x: -s * 0.25, y: body.mouthY, r: 0.15 },
        },
      ]
    },
  },

  papa: {
    id: 'papa',
    word: 'Папа',
    how: 'Ладонь вниз касается лба, как козырёк, затем опускается под подбородок',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const last = recent(ctx, 2500)
      const i = last.findIndex((s) => s.f.tipPos && s.f.tipPos.y <= body.eyeY - 0.08 && s.f.palm.up <= -0.3 && s.f.open >= 0.45)
      const forehead = i >= 0
      const p = ctx.f.palmPos!
      const top = forehead ? Math.min(...last.slice(i).map((s) => s.f.palmPos?.y ?? 9)) : 9
      return [
        { ok: ramp(ctx.f.open, 0.45, 0.6), hint: 'Выпрями пальцы' },
        { ok: ramp(-ctx.f.palm.up, 0.25, 0.45), hint: 'Поверни ладонь вниз' },
        {
          ok: forehead ? 1 : 0,
          hint: 'Начни у лба, ладонь как козырёк',
          target: { x: side(ctx) * 0.1, y: body.eyeY - 0.2, r: 0.15 },
        },
        {
          ok: forehead && Math.abs(p.y - (body.chinY + 0.08)) <= 0.2 ? ramp(p.y - top, 0.25, 0.4) : 0,
          hint: 'Теперь опусти ладонь под подбородок',
          target: { x: side(ctx) * 0.15, y: body.chinY + 0.08, r: 0.15 },
        },
      ]
    },
  },

  liubliu: {
    id: 'liubliu',
    word: 'Люблю',
    how: 'Ладонь касается губ, как воздушный поцелуй, затем прижимается к груди',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const last = recent(ctx, 2500)
      const i = last.findIndex((s) => s.f.tipPos && Math.hypot(s.f.tipPos.x, s.f.tipPos.y - body.mouthY) <= 0.3 && s.f.palm.toCamera <= -0.3)
      const lips = i >= 0
      const p = ctx.f.palmPos!
      const chest = (x: HandFeatures) => !!x.palmPos && Math.hypot(x.palmPos.x, x.palmPos.y - (body.shoulderY + 0.4)) <= 0.27
      // Ладонь лежит на груди, а не проходит мимо по пути вниз.
      const tail = recent(ctx, 300)
      const steady = lips && tail.length >= 2 && tail.every((x) => chest(x.f))
      return [
        { ok: ramp(ctx.f.open, 0.4, 0.55), hint: 'Раскрой ладонь' },
        { ok: ramp(-ctx.f.palm.toCamera, 0.2, 0.5), hint: 'Поверни ладонь к себе' },
        {
          ok: lips ? 1 : 0,
          hint: 'Начни с ладони у губ',
          target: { x: 0, y: body.mouthY, r: 0.14 },
        },
        {
          ok: lips ? ramp(Math.hypot(p.x, p.y - (body.shoulderY + 0.4)), 0.4, 0.25) : 0,
          hint: 'Теперь прижми ладонь к груди',
          target: { x: 0, y: body.shoulderY + 0.4, r: 0.2 },
        },
        { ok: steady ? 1 : 0, hint: 'Подержи ладонь на груди' },
      ]
    },
  },

  strashno: {
    id: 'strashno',
    word: 'Страшно',
    how: 'Согнутые пальцы прижаты к груди, ладонь к себе',
    kind: 'dynamic',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const p = ctx.f.palmPos!
      const chest = (x: HandFeatures) => !!x.palmPos && Math.hypot(x.palmPos.x, x.palmPos.y - (body.shoulderY + 0.2)) <= 0.3
      // Рука лежит на груди, а не проходит мимо: последние 250 мс все кадры у груди.
      const tail = recent(ctx, 250)
      const steady = tail.length >= 2 && tail.every((x) => chest(x.f))
      return [
        { ok: ramp(ctx.f.open, 0.62, 0.45), hint: 'Согни пальцы, как будто сжимаешь сердце' },
        { ok: ramp(ctx.f.open, 0.05, 0.15), hint: 'Не сжимай кулак, пальцы только согнуты' },
        { ok: ramp(ctx.f.pointing.toCamera, -0.35, -0.1), hint: 'Пальцы смотрят вверх, не на себя' },
        { ok: ramp(ctx.f.palm.up, -0.15, 0.15), hint: 'Ладонь на груди, пальцы согнуты вверх' },
        { ok: ramp(-ctx.f.palm.toCamera, 0.1, 0.4), hint: 'Поверни ладонь к груди' },
        {
          ok: ramp(Math.hypot(p.x, p.y - (body.shoulderY + 0.2)), 0.4, 0.25),
          hint: 'Прижми руку к груди',
          target: { x: 0, y: body.shoulderY + 0.2, r: 0.18 },
        },
        { ok: steady ? 1 : 0, hint: 'Подержи руку на груди' },
      ]
    },
  },

  ia: {
    id: 'ia',
    word: 'Я',
    how: 'Указательный палец показывает себе на грудь',
    kind: 'static',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const f = ctx.f
      const p = f.palmPos!
      return [
        { ok: ramp(p.y - f.tipPos!.y, 0.05, 0.12), hint: 'Выпрями указательный палец' },
        { ok: ramp(Math.max(f.ext.middle, f.ext.ring, f.ext.pinky), 0.5, 0.35), hint: 'Остальные пальцы согни' },
        { ok: ramp(-f.pointing.toCamera, 0.1, 0.3), hint: 'Направь палец на себя' },
        {
          ok: ramp(Math.hypot(p.x, p.y - (body.shoulderY + 0.3)), 0.45, 0.3),
          hint: 'Покажи пальцем себе на грудь',
          target: { x: 0, y: body.shoulderY + 0.3, r: 0.18 },
        },
      ]
    },
  },

  ty: {
    id: 'ty',
    word: 'Ты',
    how: 'Указательный палец показывает на собеседника',
    kind: 'static',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const f = ctx.f
      return [
        { ok: ramp(f.ext.index, 0.45, 0.6), hint: 'Выпрями указательный палец' },
        { ok: ramp(Math.max(f.ext.middle, f.ext.ring, f.ext.pinky), 0.4, 0.22), hint: 'Остальные пальцы согни в кулак' },
        { ok: ramp(f.pointing.toCamera, 0.3, 0.5), hint: 'Направь палец на собеседника' },
        {
          ok: ramp(f.palmPos!.y, body.shoulderY + 0.9, body.shoulderY + 0.6),
          hint: 'Подними руку до груди',
          target: { x: side(ctx) * 0.2, y: body.shoulderY, r: 0.2 },
        },
      ]
    },
  },

  ponimat: {
    id: 'ponimat',
    word: 'Понимаю',
    how: 'Указательный палец касается виска',
    kind: 'static',
    needsBody: true,
    checks: (ctx) => {
      const body = ctx.body!
      const f = ctx.f
      const t = f.tipPos!
      return [
        { ok: ramp(f.ext.index, 0.45, 0.6), hint: 'Выпрями указательный палец' },
        { ok: ramp(Math.max(f.ext.middle, f.ext.ring, f.ext.pinky), 0.45, 0.3), hint: 'Остальные пальцы согни' },
        { ok: ramp(f.pointing.up, 0.45, 0.7), hint: 'Палец смотрит вверх' },
        {
          ok: ramp(Math.hypot(t.x - side(ctx) * 0.28, t.y - (body.eyeY + 0.08)), 0.3, 0.16),
          hint: 'Коснись пальцем виска',
          target: { x: side(ctx) * 0.28, y: body.eyeY + 0.08, r: 0.13 },
        },
      ]
    },
  },
}

export const ALL_SIGNS = Object.keys(SIGNS) as SignId[]

/** Наборы для обучения: «Знакомство» из первой версии Ishara и домашний словарь семьи. */
export const GROUPS: { id: string; kk: string; ru: string; signs: SignId[] }[] = [
  { id: 'meet', kk: 'Танысу', ru: 'Знакомство', signs: ['privet', 'poka', 'spasibo', 'da', 'net', 'khorosho', 'otlichno', 'plokho'] },
  { id: 'needs', kk: 'Күнделікті қажеттер', ru: 'Каждый день', signs: ['est', 'pit', 'spat', 'tualet', 'zuby', 'khvatit'] },
  { id: 'family', kk: 'Отбасы және сезім', ru: 'Семья и чувства', signs: ['mama', 'papa', 'ia', 'ty', 'liubliu', 'strashno', 'ponimat'] },
]
