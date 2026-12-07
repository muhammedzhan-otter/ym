import { learned } from '../app/progress.ts'
import { KEY_MOMENT, SignDemo, THUMB_CROP } from '../demo/signDemo.ts'
import { countSigns, lang, setLang, tr, word } from '../i18n.ts'
import { GROUPS } from '../signs/catalog.ts'
import { h } from './dom.ts'
import { icon } from './icons.ts'
import type { Group } from './training.ts'

/** Какой стоп-кадр показать на карточке темы. */
const COVER: Record<string, (typeof GROUPS)[number]['signs'][number]> = { meet: 'privet', needs: 'est', family: 'liubliu' }

/** Переключатель языка: казахский и русский. Выбор запоминается, экран строится заново. */
export function langSwitch(): HTMLElement {
  const btn = (l: 'kk' | 'ru', text: string, label: string) => {
    const b = h('button', { class: 'lang__btn', type: 'button', lang: l, 'aria-pressed': String(lang === l), 'aria-label': label }, text)
    b.addEventListener('click', () => {
      if (lang !== l) setLang(l)
    })
    return b
  }
  return h('div', { class: 'lang', role: 'group', 'aria-label': tr('Тіл', 'Язык') },
    btn('kk', 'Қаз', 'Қазақша'),
    btn('ru', 'Рус', 'Русский'),
  )
}

/**
 * Темы домашнего словаря после проверки камеры: знакомство (потом встреча с Айгерим),
 * каждый день и семья. На карточке видно, какие жесты родитель уже повторил.
 */
export class Topics {
  readonly el: HTMLElement
  private demos: SignDemo[] = []

  constructor(onPick: (group: Group) => void) {
    const done = learned()
    const total = GROUPS.reduce((n, g) => n + g.signs.length, 0)
    const doneAll = GROUPS.reduce((n, g) => n + g.signs.filter((id) => done.has(id)).length, 0)

    const card = (g: Group) => {
      const demo = new SignDemo(COVER[g.id], THUMB_CROP)
      demo.seek(KEY_MOMENT[COVER[g.id]])
      demo.figure.el.classList.add('still')
      this.demos.push(demo)
      const n = g.signs.filter((id) => done.has(id)).length
      const full = n === g.signs.length
      const pct = Math.round((n / g.signs.length) * 100)
      const btn = h('button', { class: `topic${full ? ' is-done' : ''}`, type: 'button', 'data-group': g.id },
        h('div', { class: 'topic__demo', 'aria-hidden': true }, demo.el),
        h('div', { class: 'topic__body' },
          h('strong', { class: 'topic__title' }, tr(g.kk, g.ru)),
          h('span', { class: 'topic__count' },
            full ? icon('check') : null,
            tr(`${countSigns(g.signs.length)}, ${n} үйренілді`, `${countSigns(g.signs.length)}, выучено ${n}`),
          ),
          h('div', { class: 'topic__bar', role: 'progressbar', 'aria-label': tr('Үйренілгені', 'Выучено'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct },
            h('i', { style: `width:${pct}%` }),
          ),
          h('ul', { class: 'topic__words' },
            ...g.signs.map((id) => h('li', { class: done.has(id) ? 'chip chip--green' : 'chip' }, word(id))),
          ),
          g.id === 'meet' ? h('p', { class: 'topic__note' }, icon('chat'), tr('Соңында Айгеріммен кездесу', 'В конце встреча с Айгерим')) : null,
        ),
        h('span', { class: 'topic__go btn btn--primary' }, full ? tr('Қайталау', 'Повторить') : n > 0 ? tr('Жалғастыру', 'Продолжить') : tr('Бастау', 'Начать')),
      )
      btn.addEventListener('click', () => onPick(g))
      return h('li', {}, btn)
    }

    this.el = h('section', { class: 'screen topics' },
      h('header', { class: 'brand' },
        h('span', { class: 'brand__mark', 'aria-hidden': true }, icon('hand')),
        h('span', { class: 'brand__name' }, 'Ishara'),
        h('span', { class: 'brand__tag' }, tr('үйдегі ым-ишара тілі', 'жестовый язык дома')),
        langSwitch(),
      ),
      h('div', { class: 'topics__head' },
        h('p', { class: 'overline' }, tr('Тақырыптар', 'Темы')),
        h('h1', { class: 'display topics__title' }, tr('Бүгін қай ишараларды үйренеміз?', 'Какие жесты учим сегодня?')),
        h('p', { class: 'topics__lead' },
          tr(`Барлығы ${countSigns(total)}, оның ${doneAll} үйренілді. Ретімен өту міндетті емес.`, `Всего ${countSigns(total)}, выучено ${doneAll}. Проходить по порядку не обязательно.`),
        ),
      ),
      h('ul', { class: 'topics__grid' }, ...GROUPS.map(card)),
    )
  }

  destroy() {
    for (const d of this.demos) d.destroy()
  }
}
