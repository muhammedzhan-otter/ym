// Все казахские фразы Айгерим и слова жестов в JSON, для записи голоса: node scripts/voice-lines.mjs
globalThis.ISHARA_LANG = 'kk'
const { voiceLines } = await import('../src/meeting/lines.ts')
console.log(JSON.stringify(voiceLines(), null, 1))
