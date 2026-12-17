import { render, screen } from '@testing-library/react'

import { Button, Card, Row, Section, SectionAction } from '@/ui/ui'
import { jstLabels } from './Layout'

/* 画面の枠と、見た目の共通の部品（段階U の U-1） */

describe('画面の枠', () => {
  it('日本時間の日付と時刻（夜中の境も日本時間で）', () => {
    expect(jstLabels(Date.UTC(2026, 11, 19, 1, 0))).toEqual({
      date: '12月19日（土）',
      time: '10:00',
    })
    expect(jstLabels(Date.UTC(2026, 11, 19, 15, 5))).toEqual({
      date: '12月20日（日）',
      time: '0:05',
    })
  })
})

describe('共通の部品', () => {
  it('見出しと操作、行と補足、ボタンを、読み上げでも分かる形で出す', () => {
    const onAdd = vi.fn()
    const onOpen = vi.fn()
    render(
      <Section
        id="s"
        title="今日の予定"
        action={
          <SectionAction icon="add" onClick={onAdd}>
            追加
          </SectionAction>
        }
      >
        <Card>
          <Row aside="ママ" onClick={onOpen}>
            スイミング
          </Row>
        </Card>
        <Button>保存する</Button>
      </Section>,
    )
    expect(screen.getByRole('region', { name: '今日の予定' })).toBeInTheDocument()
    screen.getByRole('button', { name: '追加' }).click()
    screen.getByRole('button', { name: /スイミング/ }).click()
    expect(onAdd).toHaveBeenCalled()
    expect(onOpen).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '保存する' })).toHaveAttribute('type', 'button')
  })
})
