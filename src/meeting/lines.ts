import { tr, word } from '../i18n.ts'
import { GROUPS, SIGNS, type SignId } from '../signs/catalog.ts'
import { SCRIPT, SKIP_LINE } from './script.ts'

/*
 * Реплики Айгерим в обучении по темам. Модуль без DOM: его же читает scripts/voice-lines.mjs,
 * чтобы заранее записать казахский голос для всех фраз.
 */

export type Group = (typeof GROUPS)[number]

/** Что Айгерим говорит в начале и в конце каждой темы. Тема «Знакомство» ведёт во встречу. */
export const LINES: Record<string, { intro: [string, string]; end: [string, string]; missed: [string, string] }> = {
  meet: {
    intro: ['Сәлем! Мен Айгеріммін. Алдымен кездесуімізге керек сегіз ишараны үйренеміз.', 'Привет! Я Айгерим. Сначала выучим восемь жестов для нашей встречи.'],
    end: ['Жарайсың! Енді сөйлесейік.', 'Молодец! Теперь давай поговорим.'],
    missed: ['Ештеңе етпейді, кездесу кезінде тағы жаттығамыз.', 'Ничего, потренируемся ещё во время встречи.'],
  },
  needs: {
    intro: ['Енді күнделікті алты ишара. Олармен бала жегісі, ішкісі не ұйықтағысы келетінін айта алады.', 'Теперь шесть жестов на каждый день. Ими ребёнок скажет, что хочет есть, пить или спать.'],
    end: ['Жарайсың! Бұл ишараларды балаңмен күн сайын қолдан.', 'Молодец! Показывай эти жесты ребёнку каждый день.'],
    missed: ['Ештеңе етпейді, келесі жолы қайталаймыз.', 'Ничего, повторим в следующий раз.'],
  },
  family: {
    intro: ['Енді отбасы мен сезім туралы жеті ишара. Ана, әке және «жақсы көремін» деп айтуды үйренеміз.', 'Теперь семь жестов о семье и чувствах. Научимся говорить «мама», «папа» и «люблю».'],
    end: ['Жарайсың! Енді балаңа «жақсы көремін» деп қолмен айта аласың.', 'Молодец! Теперь ты можешь сказать ребёнку «люблю» руками.'],
    missed: ['Ештеңе етпейді, келесі жолы қайталаймыз.', 'Ничего, повторим в следующий раз.'],
  },
}

export const PRAISE: [string, string][] = [['Шықты!', 'Получилось!'], ['Тамаша!', 'Отлично!'], ['Керемет!', 'Здорово!']]

/** Все реплики Айгерим в обучении. */
function trainingLines(): string[] {
  const out = new Set<string>()
  for (const g of GROUPS) {
    const l = LINES[g.id]
    for (const pair of [l.intro, l.end, l.missed]) out.add(tr(...pair))
    for (const id of g.signs) out.add(stepLine(id))
  }
  for (const p of PRAISE) out.add(tr(...p))
  return [...out]
}

export const stepLine = (id: SignId) => tr(`«${word(id)}» ишарасы. Менен кейін қайтала.`, `Жест «${word(id)}». Повтори за мной.`)

/** Всё, что звучит на языке интерфейса: реплики Айгерим и слова жестов, которые произносятся за человека. */
export function voiceLines(): { partner: string[]; user: string[] } {
  const partner = new Set(trainingLines())
  for (const step of SCRIPT) {
    partner.add(step.say)
    for (const r of Object.values(step.react)) if (r) partner.add(r.say)
  }
  partner.add(SKIP_LINE)
  const user = (Object.keys(SIGNS) as SignId[]).map((id) => word(id))
  return { partner: [...partner], user }
}
