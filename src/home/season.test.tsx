import { render } from '@testing-library/react'
import { startOfDay } from '@/schedule/date'
import { SeasonAccent } from './SeasonAccent'

describe('季節の庭木', () => {
  it.each([
    [3, 'winter', 'spring'],
    [6, 'spring', 'summer'],
    [9, 'summer', 'autumn'],
    [12, 'autumn', 'winter'],
  ] as const)('日本時間の %i 月1日0時に切り替える', (m, before, after) => {
    const now = startOfDay({ y: 2027, m, d: 1 })
    const { container, rerender } = render(<SeasonAccent now={now - 1} night />)
    const tree = container.querySelector('svg')
    expect(tree?.dataset.season).toBe(before)
    rerender(<SeasonAccent now={now} night />)
    expect(tree?.dataset.season).toBe(after)
    expect(tree?.getAttribute('aria-hidden')).toBe('true')
    rerender(<SeasonAccent now={now + 43200} night={false} />)
    expect(tree?.dataset.season).toBe(after)
    expect(tree?.classList.contains('is-night')).toBe(false)
  })
})
