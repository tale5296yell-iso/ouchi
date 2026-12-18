/** キーは家族で共有する保存値。表示名や並び順が変わっても変えない。 */
export const avatarGroups = {
  動物: {
    cat: 'ねこ',
    dog: 'いぬ',
    rabbit: 'うさぎ',
    bear: 'くま',
    panda: 'パンダ',
    fox: 'きつね',
    koala: 'コアラ',
    lion: 'ライオン',
    penguin: 'ペンギン',
    owl: 'ふくろう',
    hamster: 'ハムスター',
    frog: 'かえる',
  },
  かわいい: {
    'cute-1': 'ツインお団子',
    'cute-2': '黄色のニット帽',
    'cute-3': '花飾りのボブ',
    'cute-4': 'くせ毛と青いニット',
    'cute-5': 'カチューシャ',
    'cute-6': 'ちょびひげ',
    'cute-7': 'お団子と赤い眼鏡',
    'cute-8': '白い口ひげ',
  },
  かっこいい: {
    'cool-1': 'ぱっつんとヘアピン',
    'cool-2': 'キャップ',
    'cool-3': 'ポニーテール',
    'cool-4': 'ツンツンヘア',
    'cool-5': 'ボブと角眼鏡',
    'cool-6': 'かき上げとあごひげ',
    'cool-7': '銀髪のショート',
    'cool-8': '白ひげとサングラス',
  },
}

export const avatarNames: Record<string, string> = {
  ...avatarGroups.動物,
  ...avatarGroups.かわいい,
  ...avatarGroups.かっこいい,
}

export function isAvatarKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(avatarNames, value)
}
