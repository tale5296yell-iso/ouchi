import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Guide from './Guide'
import guide from './guide.json'

/* 使い方ガイドの内容別アイコン：全項目に装飾のアイコンがあり、検索しても変わらない */

type Topic = { q: string; steps: (string | { screen: string; text: string })[] }
type Chapter = { id: string; title: string; topics: Topic[] }
const chapters = guide as Chapter[]
const hasScreen = (t: Topic) => t.steps.some((s) => typeof s !== 'string')

function checkButton(button: HTMLElement, topic: Topic) {
  const icons = button.querySelectorAll('.guide-topic-icon')
  expect(icons, topic.q).toHaveLength(1)
  expect(icons[0]).toHaveAttribute('aria-hidden', 'true')
  expect(icons[0].querySelector('svg'), topic.q).not.toBeNull()
  if (hasScreen(topic)) expect(button).toHaveAttribute('aria-description', '画面例あり')
  else expect(button).not.toHaveAttribute('aria-description')
}

it('8分類の全項目に、装飾のアイコンが1つずつある', async () => {
  const user = userEvent.setup()
  render(<Guide />)
  expect(chapters).toHaveLength(8)
  const icons = new Map<string, string>()
  for (const chapter of chapters) {
    await user.click(screen.getByRole('button', { name: chapter.title }))
    const list = document.querySelector('.guide-topics') as HTMLElement
    const buttons = within(list).getAllByRole('button')
    expect(buttons).toHaveLength(chapter.topics.length)
    chapter.topics.forEach((topic, i) => {
      expect(buttons[i]).toHaveAccessibleName(topic.q)
      checkButton(buttons[i], topic)
      icons.set(topic.q, buttons[i].querySelector('.guide-topic-icon svg')?.outerHTML ?? '')
    })
  }
  expect(icons.size).toBe(chapters.reduce((n, c) => n + c.topics.length, 0))

  // 検索の結果でも、同じアイコンと印を保つ
  const field = screen.getByRole('searchbox')
  for (const topic of chapters.flatMap((c) => c.topics)) {
    fireEvent.change(field, { target: { value: topic.q } })
    const button = screen.getAllByRole('button').find((b) => b.textContent?.trim() === topic.q)
    expect(button, topic.q).toBeDefined()
    checkButton(button as HTMLElement, topic)
    expect(button?.querySelector('.guide-topic-icon svg')?.outerHTML, topic.q).toBe(icons.get(topic.q))
  }
})
