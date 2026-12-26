import { expect, test } from 'vitest'
import { recentTurns, type ChatMessage } from './history'

const exchange = (i: number, question: string, answer: string): ChatMessage[] => [
  { id: `u${i}`, role: 'user', text: question },
  { id: `a${i}`, role: 'assistant', text: answer },
]
const many = (count: number, answer: string) => Array.from({ length: count }, (_, i) => exchange(i, `q${i}`, answer)).flat()

test('leaves out exchanges that got no reply', () => {
  const messages = [...exchange(1, 'kept', 'yes'), ...exchange(2, 'refused', '')]
  expect(recentTurns(messages, 'new').map((turn) => turn.content)).toEqual(['kept', 'yes', 'new'])
})

test('keeps only the newest turns', () => {
  const turns = recentTurns(many(30, 'a'), 'new')

  expect(turns).toHaveLength(19)
  expect(turns[0]).toEqual({ role: 'user', content: 'q21' })
  expect(turns.at(-1)).toEqual({ role: 'user', content: 'new' })
})

test('stays inside the size limit with long multibyte replies', () => {
  const turns = recentTurns(many(9, '€'.repeat(9_000)), 'new')

  expect(new TextEncoder().encode(JSON.stringify({ messages: turns })).length).toBeLessThanOrEqual(32 * 1024)
  expect(turns.length % 2).toBe(1)
  expect(turns.every((turn) => turn.content.length <= 8_000)).toBe(true)
})
