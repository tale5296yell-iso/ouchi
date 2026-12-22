import { shoppingAisles } from '@/kondate/lib/aisles'

// 文字・写真・チャットで、画面と同じ選択肢を使う。
export const aislePrompt = `section は次の売り場のIDから1つ選ぶ: ${shoppingAisles.map(({ id, label }) => `${id}=${label}`).join('、')}。例: 豆腐はchilled、冷凍うどんはfreezer、パン粉はstaples、料理酒はgroceries。`
