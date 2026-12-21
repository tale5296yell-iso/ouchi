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

it('別の名前の画面例に同じ画像を誤って入れていない', () => {
  const images = import.meta.glob<string>('./guide-images/*.webp', {
    eager: true,
    query: '?inline',
    import: 'default',
  })
  const seen = new Map<string, string>()
  for (const [name, image] of Object.entries(images)) {
    expect(image.startsWith('data:image/webp;base64,')).toBe(true)
    expect(seen.get(image), name).toBeUndefined()
    seen.set(image, name)
  }
})
