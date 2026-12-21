import guide from './guide.json'

it('各手順で参照する画面例だけを、すべて同梱する', () => {
  const files = Object.keys(import.meta.glob('./guide-images/*.webp'))
  const examples = new Set<string>()
  for (const group of guide) {
    for (const topic of group.topics) {
      for (const step of topic.steps) {
        if (typeof step === 'string') continue
        expect(step.text.trim()).not.toBe('')
        examples.add(`./guide-images/${step.screen}.webp`)
      }
    }
  }
  expect(examples.size).toBeGreaterThan(0)
  expect(files.sort()).toEqual([...examples].sort())
})
