import { z } from 'zod'

/*
 * アプリ全体のデータの形。画面・mock アダプタ・（後で）HTTP アダプタはここだけを参照する。
 * FastAPI を作った後は OpenAPI からの生成に移す予定（プラン「後回し」）。
 * 約束: キーは camelCase、日付は YYYY-MM-DD のローカル日付。
 */

export const memberColors = ['terracotta', 'sage', 'indigo', 'plum', 'ochre', 'teal'] as const
export const MemberColorSchema = z.enum(memberColors)
export type MemberColor = z.infer<typeof MemberColorSchema>

export const MemberSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(20),
  kind: z.enum(['adult', 'child']),
  /** 子どものときだけ。取り分けの提案に使う */
  age: z.number().int().min(0).max(17).nullable(),
  /** おうちの members の色（#rrggbb） */
  color: z.string(),
})
export type Member = z.infer<typeof MemberSchema>

export const NgSeveritySchema = z.enum(['allergy', 'dislike'])
export type NgSeverity = z.infer<typeof NgSeveritySchema>

export const NgFoodSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(20),
  severity: NgSeveritySchema,
})
export type NgFood = z.infer<typeof NgFoodSchema>

export const HouseholdSchema = z.object({
  members: z.array(MemberSchema),
  ngFoods: z.array(NgFoodSchema),
  /** 「NG食材はない」と明示したか（空のまま進ませないため） */
  noNgFoodsConfirmed: z.boolean(),
  /** 1週間の食費の目安。AI 提案の条件の初期値に使う */
  budget: z.enum(['save', 'normal', 'treat']).default('normal'),
  onboarded: z.boolean(),
})
export type Household = z.infer<typeof HouseholdSchema>

export const sectionIds = [
  'produce',
  'meat',
  'fish',
  'dairy',
  'bread',
  'seasoning',
  'pantry',
  'frozen',
  'household',
] as const
export const SectionIdSchema = z.enum(sectionIds)
export type SectionId = z.infer<typeof SectionIdSchema>

// 買い物・レシピ共通の11売り場。
// 旧端末の送信待ち、購入済みの印、レシピの材料は従来の値のまま読める。
export const aisleIds = [
  'vegetables',
  'meatFish',
  'chilled',
  'bakery',
  'freezer',
  'staples',
  'groceries',
  'snacks',
  'drinks',
  'supplies',
  'care',
] as const
export type AisleId = (typeof aisleIds)[number]
export const ShoppingSectionIdSchema = z.enum([...sectionIds, ...aisleIds])
export type ShoppingSectionId = z.infer<typeof ShoppingSectionIdSchema>

export const IngredientSchema = z.object({
  name: z.string(),
  quantity: z.number().nullable(),
  unit: z.string(),
  // 旧版の表示用に section を残す。登録済みで aisle がない材料は、表示時に変換する。
  section: SectionIdSchema,
  aisle: z.enum(aisleIds).optional(),
})
export type Ingredient = z.infer<typeof IngredientSchema>

/** 何人前か（2026-12-04 に必須にした）。1〜20 の整数 */
export const MAX_SERVINGS = 20
export const ServingsSchema = z.number().int().min(1).max(MAX_SERVINGS)

export const RecipeSchema = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string(),
  minutes: z.number().int(),
  /** 何人前か。null は「未登録」（2026-12-04 より前に登録したレシピ・古い版の画面から保存したレシピ） */
  servings: ServingsSchema.nullable(),
  tags: z.array(z.string()),
  rating: z.enum(['good', 'ok', 'bad']).nullable(),
  ingredients: z.array(IngredientSchema),
  /** 作り方（なければ空） */
  steps: z.array(z.string()).optional(),
  /** 子ども向けの取り分けメモ（AI の取り分け案 A6 の置き場所） */
  kidsNote: z.string().nullable().optional(),
  /** 取り込んだレシピなら true */
  imported: z.boolean().optional(),
})
export type Recipe = z.infer<typeof RecipeSchema>
export type Budget = Household['budget']

export const MealSlotSchema = z.enum(['lunch', 'dinner'])
export type MealSlot = z.infer<typeof MealSlotSchema>

/** 1つの枠（昼・夜）に入れられる料理の数（2026-11-29 に1品から4品へ） */
export const MAX_DISHES = 4

/** 料理1品の中身。レシピか、レシピを使わないメモ（「外食」「残りご飯でおにぎり」など） */
export const MealDishSchema = z.object({
  recipeId: z.string().nullable(),
  freeText: z.string().max(100).nullable(),
})
export type MealDish = z.infer<typeof MealDishSchema>

export const MealEntrySchema = z.object({
  date: z.iso.date(),
  slot: MealSlotSchema,
  /** 枠の中の並び順（0〜3） */
  position: z.number().int().min(0).optional(),
  recipeId: z.string().nullable(),
  /** レシピを使わない献立（「外食」「残りご飯でおにぎり」など） */
  freeText: z.string().nullable(),
})
export type MealEntry = z.infer<typeof MealEntrySchema>

export const NgMatchSchema = z.object({
  ngFoodId: z.string(),
  ngName: z.string(),
  severity: NgSeveritySchema,
  ingredientName: z.string(),
})
export type NgMatch = z.infer<typeof NgMatchSchema>

/** 枠の中の料理1品。レシピの NG 照合結果つき */
export const PlanDishSchema = z.object({
  position: z.number().int(),
  entry: MealEntrySchema,
  recipe: RecipeSchema.nullable(),
  ngMatches: z.array(NgMatchSchema),
})
export type PlanDish = z.infer<typeof PlanDishSchema>

/*
 * entry・recipe・ngMatches は1品目の写し。2026-11-29 より前の版の画面（まだ更新していない端末）のために残す。
 * 新しい画面は dishes だけを使う。
 */
const legacyFirstDish = {
  entry: MealEntrySchema.nullable(),
  recipe: RecipeSchema.nullable(),
  ngMatches: z.array(NgMatchSchema),
}

export const TodayMealSchema = z.object({
  slot: MealSlotSchema,
  dishes: z.array(PlanDishSchema),
  ...legacyFirstDish,
})
export type TodayMeal = z.infer<typeof TodayMealSchema>

export const HomeDataSchema = z.object({
  date: z.iso.date(),
  meals: z.array(TodayMealSchema),
  /** 今週（月〜日）の献立に入っている料理の数。0 なら「未設定」カードを出す */
  weekPlannedCount: z.number().int(),
  /** 買い物リスト（いつでも用）の進み。ホームのカードに出す */
  shopping: z.object({ total: z.number().int(), checked: z.number().int() }).optional(),
})
export type HomeData = z.infer<typeof HomeDataSchema>

/** 買い物リストの変更 1件（outbox からサーバーへ送る単位） */
export const ShoppingOpSchema = z.object({
  opId: z.string(),
  itemId: z.string(),
  kind: z.enum(['check', 'uncheck', 'add', 'update', 'delete']),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.number(),
})
export type ShoppingOp = z.infer<typeof ShoppingOpSchema>

/** 献立の1枠（日付×昼夜）の中身。料理は最大4品（MAX_DISHES） */
export const PlanSlotSchema = z.object({
  date: z.iso.date(),
  slot: MealSlotSchema,
  dishes: z.array(PlanDishSchema),
  ...legacyFirstDish,
})
export type PlanSlot = z.infer<typeof PlanSlotSchema>

export const WeekPlanSchema = z.object({
  /** 週の始まり（月曜） */
  weekStart: z.iso.date(),
  days: z.array(z.object({ date: z.iso.date(), lunch: PlanSlotSchema, dinner: PlanSlotSchema })),
})
export type WeekPlan = z.infer<typeof WeekPlanSchema>

/**
 * 献立の変更 1件。その枠の料理を dishes（並び順どおり、最大4品）でまるごと置き換える。空の配列なら枠を空にする。
 * 足す・外す・変える・移動・コピー・入れ替え・取り消しは、すべてこの組み合わせ。
 * entry は古い版の画面の形（その枠を1品だけにする。null なら空にする）。dishes があればそちらを使う。
 */
export const MealChangeSchema = z.object({
  date: z.iso.date(),
  slot: MealSlotSchema,
  dishes: z.array(MealDishSchema).max(MAX_DISHES).optional(),
  entry: MealDishSchema.nullable().optional(),
  /** 画面が読んだときの、その枠の料理。あれば、保存済みの中身と違うとき（ほかの端末が先に変えた）は断る（409） */
  base: z.array(MealDishSchema).max(MAX_DISHES).optional(),
})
export type MealChange = z.infer<typeof MealChangeSchema>

/** 変更で、その枠に入る料理（新しい形と古い形のどちらでも） */
export function changeDishes(change: MealChange): MealDish[] {
  if (change.dishes) return change.dishes.slice(0, MAX_DISHES)
  return change.entry ? [change.entry] : []
}

/** レシピを削除したあと、献立に残すメモ（MealChange の freeText は100文字まで） */
export function memoFor(recipe: { name: string }): string {
  return recipe.name.slice(0, 100)
}

/** レシピと、家族の NG 食材との照合結果。useCount は献立に入った回数（「よく作る順」に使う） */
export type RecipeWithNg = Recipe & { ngMatches: NgMatch[]; useCount?: number }

/* ---------- レシピ取り込み（いまはアプリ内の簡易な読み取り） ---------- */

/** 取り込みプレビューの材料1つ。raw は貼り付けた文字のまま、name は正規化した名前 */
export type ImportedIngredient = Ingredient & { raw: string }

export type RecipeImportPreview = {
  name: string
  minutes: number | null
  /** 何人前か。読み取れなければ null（確認画面で必ず入れてもらう） */
  servings: number | null
  /** レシピに書いていなかったので、AI が材料の量から推し量った（確認画面で「推定です」と出す） */
  servingsEstimated?: boolean
  ingredients: ImportedIngredient[]
  steps: string[]
  ngMatches: NgMatch[]
  /** 提案するタグ（確認画面で選び直せる） */
  tags?: string[]
  /** 'ai' は Claude が読み取ったもの、'rule' はアプリ内の簡易な読み取り */
  source?: 'ai' | 'rule'
}

/** 写真からの取り込み（JPEG/PNG/WebP を base64 で送る。端末で長い辺 1568px まで縮める） */
export const ParseRecipeImageSchema = z.object({
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z.string().min(1).max(8_000_000),
})
export type RecipeImage = z.infer<typeof ParseRecipeImageSchema>

/** 1つのレシピとして一緒に読み取る写真の枚数の上限（材料と作り方が別の写しになっているときなど） */
export const MAX_RECIPE_IMAGES = 5

/** 写真からの取り込みの送り方。古い版の画面（写真1枚をそのまま送る）も受け付ける */
export const ParseRecipeImagesSchema = z.union([
  z.object({ images: z.array(ParseRecipeImageSchema).min(1).max(MAX_RECIPE_IMAGES) }),
  ParseRecipeImageSchema.transform((image) => ({ images: [image] })),
])

/** 新しいレシピ（いまの画面から登録するもの）。何人前は必須 */
export const NewRecipeSchema = RecipeSchema.omit({ id: true }).extend({ servings: ServingsSchema })
export type NewRecipe = z.infer<typeof NewRecipeSchema>

/**
 * サーバーが受け取るレシピ（POST・PUT）。何人前は省略・null も受ける。
 * 古い版の画面（Service Worker で古いまま動いている端末）は servings を送らないため（2026-12-04。
 * 家族の端末がすべて新しい版になったら、POST は NewRecipeSchema にしてよい）。
 * - POST: 省略・null なら「未登録」で保存する（「何人前か未登録」から入れ直せる）
 * - PUT: 省略・null なら今の値のまま（未登録のレシピの☆や、古い版の画面の編集で消さないため）
 */
export const RecipeInputSchema = NewRecipeSchema.extend({
  servings: ServingsSchema.nullable().optional(),
})
export type RecipeInput = z.infer<typeof RecipeInputSchema>

/* ---------- サーバーとのやり取りだけで使う形 ---------- */

export const LoginSchema = z.object({ passcode: z.string().min(1).max(200) })

export const ParseRecipeSchema = z.object({ text: z.string().min(1).max(8000) })

/** 今月の AI の使用額（設定に表示） */
export type AiUsage = { monthYen: number; limitYen: number; enabled: boolean }

/* ---------- AI に頼む（チャット）。登録は人が「登録する」を押してから ---------- */

export const CHAT_MAX_MESSAGES = 12

export const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(2000),
})
export type ChatMessage = z.infer<typeof ChatMessageSchema>

/** 端末にある品目（変更・削除の案で、どの品目かを id で指すため） */
export const ChatListItemSchema = z.object({
  id: z.string().max(100),
  name: z.string().max(60),
  quantity: z.number().nullable(),
  unit: z.string().max(20),
  checked: z.boolean().optional(),
})
export type ChatListItem = z.infer<typeof ChatListItemSchema>

/**
 * 家にあるもの・買い物リストは端末の中（Dexie）にあるので、端末から送る。
 * pantryNames・shoppingNames は前の版の画面との互換のため（品目の一覧があればそちらを使う）
 */
export const ChatRequestSchema = z.object({
  messages: z.array(ChatMessageSchema).min(1).max(CHAT_MAX_MESSAGES),
  today: z.iso.date(),
  pantryNames: z.array(z.string().max(40)).max(300),
  shoppingNames: z.array(z.string().max(60)).max(300),
  pantryItems: z.array(ChatListItemSchema).max(300).optional(),
  shoppingItems: z.array(ChatListItemSchema).max(300).optional(),
})
export type ChatRequest = z.infer<typeof ChatRequestSchema>

/** 家にあるもの・買い物リストに入れる品目 */
export type ChatItem = Ingredient & {
  /** 献立の材料から作った品目なら、どの料理の材料か */
  forRecipes?: string[]
}

/**
 * 献立の案1つ。add はその枠に足す、remove はその枠から外す（「〇〇を△△に変えて」は外す＋足す）。
 * action がないものは 2026-11-29 より前の版の案（足すとして扱う）。
 */
export type ChatMeal = {
  date: string
  slot: MealSlot
  action?: 'add' | 'remove'
  recipeId: string | null
  freeText: string | null
  title: string
  ngMatches: NgMatch[]
}

/** 家にあるもの・買い物リストの品目の変更1つ。before は今の値（取り消しと、画面の「→」の表示に使う） */
export type ChatItemChange = {
  id: string
  name: string
  action: 'update' | 'delete' | 'check' | 'uncheck'
  before: { name: string; quantity: number | null; unit: string }
  after?: { name: string; quantity: number | null; unit: string }
}

/** レシピの変更1つ。update は書き換えたあとのレシピ全部と、何が変わるかの短い説明 */
export type ChatRecipeChange =
  | { id: string; name: string; action: 'delete' }
  | {
      id: string
      name: string
      action: 'update'
      before: Recipe
      after: RecipeWithNg
      summary: string[]
    }

/** AI が出した「登録・変更の案」。種類ごとに1つのカードにまとめ、人が確かめてから反映する */
export type ChatAction =
  | { id: string; kind: 'pantry'; items: ChatItem[] }
  | { id: string; kind: 'shopping'; items: ChatItem[] }
  | { id: string; kind: 'meals'; meals: ChatMeal[] }
  | { id: string; kind: 'recipes'; recipes: RecipeWithNg[] }
  | { id: string; kind: 'pantryChanges'; changes: ChatItemChange[] }
  | { id: string; kind: 'shoppingChanges'; changes: ChatItemChange[] }
  | { id: string; kind: 'recipeChanges'; changes: ChatRecipeChange[] }

export type ChatReply = {
  text: string
  actions: ChatAction[]
  /** 'ai' は Claude、'rule' は AI を使わない簡易な読み取り（キーがない・上限に達したなど） */
  source: 'ai' | 'rule'
}
