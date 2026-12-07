import type { SignId } from '../signs/catalog.ts'

/*
 * Какие жесты родитель уже повторил хотя бы раз. Хранится только в этом браузере,
 * чтобы на экране тем было видно, что пройдено, а что ещё нет.
 */

const KEY = 'ishara.learned'

export function learned(): Set<SignId> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(raw) ? (raw as SignId[]) : [])
  } catch {
    return new Set()
  }
}

export function markLearned(id: SignId) {
  const s = learned()
  if (s.has(id)) return
  s.add(id)
  localStorage.setItem(KEY, JSON.stringify([...s]))
}
