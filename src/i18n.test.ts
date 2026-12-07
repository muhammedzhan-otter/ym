import { describe, expect, it } from 'vitest'
import catalogSrc from './signs/catalog.ts?raw'
import manifestRaw from '../public/voice/kk/manifest.json?raw'

// Казахский интерфейс собирается так же, как в браузере с ?lang=kk.
;(globalThis as { ISHARA_LANG?: string }).ISHARA_LANG = 'kk'
const { KK, word } = await import('./i18n.ts')
const { SIGNS } = await import('./signs/catalog.ts')
const { voiceLines } = await import('./meeting/lines.ts')

describe('казахский язык', () => {
  it('у каждого описания жеста и подсказки распознавания есть перевод', () => {
    const texts = [...catalogSrc.matchAll(/\b(?:hint|how): '([^']+)'/g)].map((m) => m[1])
    expect(texts.length).toBeGreaterThan(90)
    expect(texts.filter((t) => !(t in KK))).toEqual([])
  })

  it('у каждого жеста есть казахское слово', () => {
    for (const id of Object.keys(SIGNS) as (keyof typeof SIGNS)[]) expect(word(id)).toMatch(/\S/)
  })

  it('каждая реплика Айгерим записана голосом (иначе запустить scripts/prerender-voice.py)', () => {
    const manifest = JSON.parse(manifestRaw)
    const lines = voiceLines()
    expect(lines.partner.filter((t) => !manifest.partner[t])).toEqual([])
    expect(lines.user.filter((t) => !manifest.user[t])).toEqual([])
  })
})
