import type { SignId } from '../signs/catalog.ts'
import type { Mood } from '../ui/avatar.ts'
import { tr } from '../i18n.ts'

/** Одна реплика Айгерим и жесты, которыми на неё можно ответить. */
export interface Step {
  say: string
  mood: Mood
  expect: SignId[]
  /** Что Айгерим скажет в ответ на каждый жест. */
  react: Partial<Record<SignId, { say: string; mood: Mood }>>
}

export const PARTNER_NAME = tr('Айгерім', 'Айгерим')

export const SCRIPT: Step[] = [
  {
    say: tr('Сәлем! Мен Айгеріммін. Сені көргеніме қуаныштымын!', 'Привет! Я Айгерим. Рада тебя видеть!'),
    mood: 'happy',
    expect: ['privet'],
    react: { privet: { say: tr('Келгенің қандай жақсы!', 'Здорово, что ты здесь!'), mood: 'happy' } },
  },
  {
    say: tr('Қалың қалай?', 'Как у тебя дела?'),
    mood: 'neutral',
    expect: ['khorosho', 'otlichno', 'plokho'],
    react: {
      khorosho: { say: tr('Жақсы, бұл керемет!', 'Хорошо, это здорово!'), mood: 'happy' },
      otlichno: { say: tr('Тамаша! Көңіл күйің маған да жұғып тұр.', 'Отлично! Ты прямо заряжаешь энергией.'), mood: 'happy' },
      plokho: { say: tr('Ой, түсінемін. Жақында жақсы болып кетеді деп ойлаймын.', 'Ой, сочувствую. Надеюсь, скоро станет лучше.'), mood: 'sad' },
    },
  },
  {
    say: tr('Саған бірдеңеге көмектесейін бе?', 'Тебе чем-нибудь помочь?'),
    mood: 'neutral',
    expect: ['da', 'net'],
    react: {
      da: { say: tr('Әрине! Саған материалдарды чатқа жібердім.', 'Конечно! Я отправила тебе материалы в чат.'), mood: 'happy' },
      net: { say: tr('Жарайды. Керек болсам, мен әрқашан байланыстамын.', 'Хорошо. Если что, я всегда на связи.'), mood: 'neutral' },
    },
  },
  {
    say: tr('Айтпақшы, ишараларың өте жақсы шығып жатыр!', 'Кстати, у тебя здорово получаются жесты!'),
    mood: 'happy',
    expect: ['spasibo'],
    react: { spasibo: { say: tr('Оқасы жоқ!', 'Пожалуйста!'), mood: 'happy' } },
  },
  {
    say: tr('Маған кететін уақыт болды. Сау бол!', 'Мне пора бежать. Пока!'),
    mood: 'happy',
    expect: ['poka'],
    react: { poka: { say: tr('Сау бол! Кездескенше!', 'Пока! До встречи!'), mood: 'happy' } },
  },
]

/** Если ответа нет столько времени, Айгерим мягко идёт дальше: сценарий нельзя застрять. */
export const STEP_TIMEOUT_MS = 40_000
export const SKIP_LINE = tr('Ештеңе етпейді, әрі қарай жүрейік.', 'Ничего страшного, давай дальше.')
