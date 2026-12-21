import { parseSentence } from './quickEntry'

const today = '2026-12-21' // 月曜
const tomorrow = '2026-12-22'
const selected = '2027-01-07' // 今日と選択日を区別する

function orders(parts: string[]): string[][] {
  if (!parts.length) return [[]]
  return parts.flatMap((part, index) =>
    orders(parts.filter((_, i) => i !== index)).map((rest) => [part, ...rest]),
  )
}

describe('かんたん予定登録の時刻と件名', () => {
  it('件名100文字、入力全体300文字までは切り詰めずに読む', () => {
    const title = 'あ'.repeat(100)
    const raw = `14時${title.padStart(297)}`
    expect(parseSentence(raw, today)).toMatchObject({ title })
    expect(parseSentence(`14時 ${title.padStart(297)}`, today)).toMatchObject({
      error: expect.stringMatching(/\S/),
    })
  })

  it.each(orders(['明日', '14-16時', '買い物', '車あり']).map((parts) => parts.join('、')))(
    '語順によらず同じ下書きになる %s',
    (raw) => {
      expect(parseSentence(raw, today, selected)).toEqual({
        title: '買い物',
        date: tomorrow,
        endDate: tomorrow,
        start: '14:00',
        end: '16:00',
        car: true,
        suggestedEnd: false,
        allDay: false,
        implicitDate: false,
      })
    },
  )

  it.each([
    '14-16時、買い物、車あり',
    '１４－１６時，買い物，車あり',
    '１４：００～１６：００　買い物　車を使う',
    '買い物 14時から16時まで 車も使う',
    '買い物,14:00〜16:00,🚗',
  ])('日付を省くと選択日にする %s', (raw) => {
    expect(parseSentence(raw, today, selected)).toEqual({
      title: '買い物',
      date: selected,
      endDate: selected,
      start: '14:00',
      end: '16:00',
      car: true,
      suggestedEnd: false,
      allDay: false,
      implicitDate: true,
    })
  })

  it.each([
    ['明日15時から16時まで歯医者、車使う', '歯医者', tomorrow, '15:00', '16:00', true],
    ['明後日 10:30〜12:00 公園', '公園', '2026-12-23', '10:30', '12:00', false],
    [
      '12月28日 午後3時から午後4時まで 美容院、車なし',
      '美容院',
      '2026-12-28',
      '15:00',
      '16:00',
      false,
    ],
    ['今日　１５：００～１６：３０　洗車', '洗車', today, '15:00', '16:30', false],
    ['1/2 午前10時半から12時 電車で公園', '電車で公園', '2027-01-02', '10:30', '12:00', false],
    ['明日午前10時から午後1時まで 車検', '車検', tomorrow, '10:00', '13:00', false],
    ['公園 午後3時から午後4時まで 明日', '公園', tomorrow, '15:00', '16:00', false],
    ['明日10時から1時間 会議 車を使う予定', '会議', tomorrow, '10:00', '11:00', true],
    ['明日15時から1時間半 会議', '会議', tomorrow, '15:00', '16:30', false],
    ['明日 午後2時〜4時 会議', '会議', tomorrow, '14:00', '16:00', false],
    ['明日 9:30-11 病院', '病院', tomorrow, '09:30', '11:00', false],
    ['車なし、明日、面談、午後2時から30分', '面談', tomorrow, '14:00', '14:30', false],
  ] as const)('時間帯または所要時間を読む %s', (raw, title, date, start, end, car) => {
    expect(parseSentence(raw, today, selected)).toEqual({
      title,
      date,
      endDate: date,
      start,
      end,
      car,
      suggestedEnd: false,
      allDay: false,
      implicitDate: false,
    })
  })

  it.each([
    ['明日15時から歯医者、車も使う', '歯医者', tomorrow, '15:00', '16:00', true],
    ['月曜 8時15分 かいもの、車は使わない', 'かいもの', today, '08:15', '09:15', false],
    ['明日15時から歯医者', '歯医者', tomorrow, '15:00', '16:00', false],
    ['美容院 土曜10時 車使う', '美容院', '2026-12-26', '10:00', '11:00', true],
    ['12/25 9:30 病院 🚗', '病院', '2026-12-25', '09:30', '10:30', true],
    ['今日 10時半 送迎', '送迎', today, '10:30', '11:30', false],
    ['公園 月曜 8時15分', '公園', today, '08:15', '09:15', false],
    ['明日 9時 帰省', '帰省', '2027-01-01', '09:00', '10:00', false, '2026-12-31'],
    ['明日の10時に車で買い物', '買い物', tomorrow, '10:00', '11:00', true],
    ['明日の10時に電車で買い物', '電車で買い物', tomorrow, '10:00', '11:00', false],
    ['2026-12-27 10時 予定', '予定', '2026-12-27', '10:00', '11:00', false],
    ['来週の金曜日に15時から打ち合わせ', '打ち合わせ', '2027-01-01', '15:00', '16:00', false],
    ['明日10時 買い物 車 無し', '買い物', tomorrow, '10:00', '11:00', false],
  ] as const)(
    '開始だけなら終了を1時間後と仮置きする %s',
    (raw, title, date, start, end, car, base: string = today) => {
      expect(parseSentence(raw, base, selected)).toEqual({
        title,
        date,
        endDate: date,
        start,
        end,
        car,
        suggestedEnd: true,
        allDay: false,
        implicitDate: false,
      })
    },
  )

  it.each([
    ['10時から会議', '会議', '10:00', '11:00', false, true],
    ['14時〜16時 病院（車あり）', '病院', '14:00', '16:00', true, false],
    ['14時 買い物 車なしで', '買い物', '14:00', '15:00', false, true],
    ['買い物 10時 🚗なし', '買い物', '10:00', '11:00', false, true],
    ['会議 14時から30分', '会議', '14:00', '14:30', false, false],
    ['１４：００〜１６：００ ＡＢＣ教室２ 車', 'ＡＢＣ教室２', '14:00', '16:00', true, false],
    ['買い物 14-16 車あり', '買い物', '14:00', '16:00', true, false],
  ] as const)('ホームで日付を省くと今日にする %s', (raw, title, start, end, car, suggestedEnd) => {
    expect(parseSentence(raw, today)).toEqual({
      title,
      date: today,
      endDate: today,
      start,
      end,
      car,
      suggestedEnd,
      allDay: false,
      implicitDate: true,
    })
  })

  it.each(['電車で移動', '電車', '自転車', '洗車', '車検', '駐車場の契約', '納車', '新車の見学'])(
    '件名の「車」で車を予約しない %s',
    (title) => {
      expect(parseSentence(`${title} 14-16時`, today, selected)).toEqual({
        title,
        date: selected,
        endDate: selected,
        start: '14:00',
        end: '16:00',
        car: false,
        suggestedEnd: false,
        allDay: false,
        implicitDate: true,
      })
    },
  )
  it.each(['車なし', '車を使わない', '車は使わない', '車不要', '車を使いません'])(
    '否定なら車を予約しない %s',
    (negation) => {
      expect(parseSentence(`買い物 14-16時 ${negation}`, today, selected)).toEqual({
        title: '買い物',
        date: selected,
        endDate: selected,
        start: '14:00',
        end: '16:00',
        car: false,
        suggestedEnd: false,
        allDay: false,
        implicitDate: true,
      })
    },
  )
})

describe('かんたん予定登録の終日と期間', () => {
  it.each([
    ['土曜日 終日 家族でおでかけ、車を使う', '家族でおでかけ', '2026-12-26', true],
    ['明後日 終日 旅行 車', '旅行', '2026-12-23', true],
    ['1月2日 終日 初詣', '初詣', '2027-01-02', false],
    ['2/29 終日 遠足', '遠足', '2028-02-29', false, '2028-02-01'],
  ] as const)(
    '単日の終日は初日と最終日が同じ %s',
    (raw, title, date, car, base: string = today) => {
      expect(parseSentence(raw, base, selected)).toEqual({
        title,
        date,
        endDate: date,
        car,
        start: '00:00',
        end: '00:00',
        allDay: true,
        suggestedEnd: false,
        implicitDate: false,
      })
    },
  )

  it.each([
    '明後日から3日間 旅行 車',
    '明後日から３日間　旅行　車あり',
    '明後日から2泊3日 旅行 🚗',
    '明後日から２泊３日、旅行、車を使う',
    '旅行 明後日から3日間 車あり',
  ])('明後日を初日として3日数える %s', (raw) => {
    expect(parseSentence(raw, today, selected)).toMatchObject({
      title: '旅行',
      date: '2026-12-23',
      endDate: '2026-12-25',
      car: true,
      allDay: true,
      implicitDate: false,
    })
  })

  it.each([
    ['2泊3日 旅行 車', '旅行', selected, '2027-01-09', true, selected],
    ['旅行 3日間 車なし', '旅行', selected, '2027-01-09', false, selected],
    ['2泊3日 帰省 車あり', '帰省', today, '2026-12-23', true],
    ['3日間 研修', '研修', today, '2026-12-23', false],
    ['旅行 2泊3日 車', '旅行', '2026-12-31', '2027-01-02', true, '2026-12-31'],
    ['2泊3日 帰省 🚗', '帰省', '2026-12-31', '2027-01-02', true, '2026-12-31'],
    ['6泊7日 合宿 車', '合宿', today, '2026-12-27', true],
    ['7泊8日 合宿', '合宿', today, '2026-12-28', false],
  ] as const)(
    '日数だけなら選択日か今日から始める %s',
    (raw, title, date, endDate, car, day?: string) => {
      expect(parseSentence(raw, today, day)).toMatchObject({
        title,
        date,
        endDate,
        car,
        allDay: true,
        implicitDate: true,
      })
    },
  )

  it.each([
    ['明日から2日間 通院 車なし', '通院', tomorrow, '2026-12-23', false],
    ['今日から1泊2日 電車で帰省', '電車で帰省', today, tomorrow, false],
    ['今日から3日間 洗車', '洗車', today, '2026-12-23', false],
    ['金曜から日曜まで 旅行 車', '旅行', '2026-12-25', '2026-12-27', true],
    ['金曜から日曜まで キャンプ 車あり', 'キャンプ', '2026-12-25', '2026-12-27', true],
    ['金曜日から日曜日まで 帰省 車なし', '帰省', '2026-12-25', '2026-12-27', false],
    ['金曜から日曜まで 旅行 車', '旅行', '2026-12-25', '2026-12-27', true, '2026-12-25'],
    ['土曜から月曜まで 帰省 車', '帰省', '2026-12-26', '2026-12-28', true],
    ['12/25〜27 旅行 車', '旅行', '2026-12-25', '2026-12-27', true],
    ['12/25〜27 旅行 車なし', '旅行', '2026-12-25', '2026-12-27', false],
    ['１２／２５～２７　旅行　車', '旅行', '2026-12-25', '2026-12-27', true],
    ['12/25〜12/27 旅行 車あり', '旅行', '2026-12-25', '2026-12-27', true],
    ['12/30〜1/2 帰省 車', '帰省', '2026-12-30', '2027-01-02', true],
    ['12/31〜1/1 旅行 車なし', '旅行', '2026-12-31', '2027-01-01', false],
    ['明後日から3日間 旅行 車', '旅行', '2026-12-31', '2027-01-02', true, '2026-12-29'],
    ['12/25〜27 旅行 車', '旅行', '2027-12-25', '2027-12-27', true, '2026-12-28'],
    ['2/28〜3/1 研修 車', '研修', '2028-02-28', '2028-03-01', true, '2028-02-01'],
    ['2/28〜3/1 研修 車', '研修', '2027-02-28', '2027-03-01', true, '2027-02-01'],
    ['2/29〜3/1 旅行 車', '旅行', '2028-02-29', '2028-03-01', true, '2028-02-01'],
    ['明日から2泊3日 旅行 車', '旅行', '2028-02-28', '2028-03-01', true, '2028-02-27'],
    ['今日から7日間 帰省 車', '帰省', today, '2026-12-27', true],
    ['12/25〜31 旅行 車', '旅行', '2026-12-25', '2026-12-31', true],
    ['明日から8日間 研修 車なし', '研修', tomorrow, '2026-12-29', false],
    ['12/25〜1/1 帰省 車なし', '帰省', '2026-12-25', '2027-01-01', false],
    ['今日から366日間 研修', '研修', '2028-01-01', '2028-12-31', false, '2028-01-01'],
  ] as const)(
    '初日と最終日を両方含める %# %s → %s %s〜%s',
    (raw, title, date, endDate, car, base: string = today) => {
      expect(parseSentence(raw, base, selected)).toMatchObject({
        title,
        date,
        endDate,
        car,
        allDay: true,
        implicitDate: false,
      })
    },
  )
})

describe('誤って下書きにせず確認を求める入力', () => {
  it.each([
    '明日23時から旅行',
    '4/31 終日 公園',
    '明日12:64 会議',
    '明日13時から12時 公園',
    '今日15時から16時まで',
    '明日12時 公園、車かも',
    '明日15時 公園 車使わないかも',
    '明日15時 歯医者、18時 買い物',
    '明日 終日 旅行、明後日 映画',
    '明日13時〜歯医者',
    '明日25時用事',
    '今日19時 車で行く',
    '13月1日 終日 旅行',
    '今日15時から16:7 公園',
    '明日10時半から11時まで 公園、車なし、車を使う',
    '明日15時まで歯医者',
    '明日12:300 公園',
    '14時 買い物 車ではなく徒歩',
    '14時 買い物 車で行かない',
    '10時 会議 車なし🚗',
    '10時 会議 車は不要かも',
    '12/25(土) 会議 10時',
    '14時 会議 🚗❌',
    '14時~15:99 会議',
    '2026-02-29 10時 会議',
    '両親 9:30 会食 車ありではない',
    '14時 受取り 1-2-3',
    '14時 相談 車は無理',
    '14時 買い物 車あり、車なし',
    '2/30 10時 相談',
    `14時 ${'あ'.repeat(101)}`,
  ])('ホームで情報が不足・不正・曖昧 %s', (raw) => {
    expect(parseSentence(raw, today)).toMatchObject({ error: expect.stringMatching(/\S/) })
  })

  it.each([
    '買い物、車あり',
    '明日、14-16時、車あり',
    '14-16時 公園 車あり 車なし',
    '明日 15時 買い物 車かも',
    '明日 15時 買い物 車使わないかも',
    '明日 明後日 15時 歯医者',
    '12/25 15時 買い物、12/26 16時 公園',
    '14-16時 買い物、18時 映画',
    '午前9時 公園 15時 美容院',
    '明日 終日 10時 旅行',
    '4/31 15時 公園',
    '2/29 終日 旅行',
    '13/1 15時 買い物',
    '明日25時 会議',
    '明日 14:61 買い物',
    '16-14時、買い物',
    '15-15時 会議',
    '毎週土曜 15時 公園',
  ])('日付を選択していても補えない %s', (raw) => {
    expect(parseSentence(raw, today, selected)).toMatchObject({
      error: expect.stringMatching(/\S/),
    })
  })

  it.each([
    '明日から0日間 研修',
    '０日間 旅行 車',
    '明日から2泊2日 旅行 車',
    '明日から2泊4日 旅行 車',
    '1泊0日 旅行',
    '3泊2日 旅行',
    '12/25〜24 研修',
    '12/25〜32 研修 車',
    '4/30〜31 研修',
    '4/31〜5/2 研修',
    '明日から8日間 帰省 車',
    '7泊8日 合宿 車あり',
    '12/25〜1/1 帰省 🚗',
    '明後日から3日間 14時 旅行 車',
    '2泊3日 14-16時 研修',
    '12/25〜27 9:30 帰省',
    '金曜から日曜まで 10時から11時 会議',
    '明後日から3日間 車',
    '2泊3日 旅行 車あり 車なし',
    '明日から3日間 帰省 車かも',
    '明日から2日間 研修 3日間',
    '明日から3日間 旅行、明後日から2日間 研修',
    '今日から367日間 研修',
  ])('複数日の期間が不正またはほかの指定と矛盾 %s', (raw) => {
    expect(parseSentence(raw, today, selected)).toMatchObject({
      error: expect.stringMatching(/\S/),
    })
  })

  it.each([
    ['2/28〜29 研修', '2027-02-01'],
    ['2/29〜3/1 合宿', '2026-02-01'],
  ])('平年の2月29日を含む %s', (raw, base) => {
    expect(parseSentence(raw, base, selected)).toMatchObject({ error: expect.stringMatching(/\S/) })
  })
})
