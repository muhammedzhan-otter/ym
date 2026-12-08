import { describe, expect, it, vi } from 'vitest'
import { speakable } from './voice.ts'

/*
 * Голос не читает знаки вслух: русская Милена в macOS называет кавычки «» «бэкслэшем».
 * Проверяем очистку и все реплики обоих языков, которые могут уйти в синтез речи.
 */

const letters = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '')

describe('голос не читает знаки', () => {
  it('убирает кавычки и косые черты, слова и паузы остаются', () => {
    expect(speakable('Жест «Привет». Повтори за мной.')).toBe('Жест Привет. Повтори за мной.')
    expect(speakable('«Сәлем» ишарасы. Менен кейін қайтала.')).toBe('Сәлем ишарасы. Менен кейін қайтала.')
    expect(speakable('Тебе чем-нибудь помочь?')).toBe('Тебе чем-нибудь помочь?')
    expect(speakable('Да \\ нет / „да“ "нет" (тихо) — ладно…')).toBe('Да нет да нет (тихо) — ладно…')
  })

  for (const l of ['kk', 'ru']) {
    it(`все реплики (${l}): только буквы и паузы, ни одно слово не пропало`, async () => {
      ;(globalThis as { ISHARA_LANG?: string }).ISHARA_LANG = l
      vi.resetModules()
      const { voiceLines } = await import('../meeting/lines.ts')
      const { partner, user } = voiceLines()
      expect(partner.length).toBeGreaterThan(40)
      for (const t of [...partner, ...user]) {
        const s = speakable(t)
        expect(s, t).toMatch(/^[\p{L}\p{M}\p{N} .,!?;:…—–()-]+$/u)
        expect(letters(s), t).toBe(letters(t))
      }
    })
  }
})
