-- 旧こんだて（kondate-ui d0ef68d）の本番の D1 の表の形。移し替えの台本の単体テストで使う（migrations/ を順に当てた結果）
CREATE TABLE `aiCalls` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`model` text NOT NULL,
	`status` text NOT NULL,
	`inputTokens` integer DEFAULT 0 NOT NULL,
	`outputTokens` integer DEFAULT 0 NOT NULL,
	`costYen` real NOT NULL,
	`month` text NOT NULL,
	`createdAt` integer NOT NULL
, `error` text, `durationMs` integer);
CREATE TABLE `counters` (
	`k` text PRIMARY KEY NOT NULL,
	`v` integer NOT NULL
);
CREATE TABLE `household` (
	`id` integer PRIMARY KEY NOT NULL,
	`budget` text DEFAULT 'normal' NOT NULL,
	`noNgFoodsConfirmed` integer DEFAULT false NOT NULL,
	`onboarded` integer DEFAULT false NOT NULL,
	`updatedAt` integer NOT NULL
);
CREATE TABLE `loginAttempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ip` text NOT NULL,
	`at` integer NOT NULL
);
CREATE TABLE "mealEntries" (
	`date` text NOT NULL,
	`slot` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`recipeId` text,
	`freeText` text,
	`updatedAt` integer NOT NULL,
	PRIMARY KEY(`date`, `slot`, `position`)
);
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`age` integer,
	`color` text NOT NULL,
	`sortOrder` integer NOT NULL
);
CREATE TABLE `ngFoods` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`severity` text NOT NULL,
	`sortOrder` integer NOT NULL
);
CREATE TABLE `recipes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`emoji` text NOT NULL,
	`minutes` integer NOT NULL,
	`tags` text NOT NULL,
	`rating` text,
	`ingredients` text NOT NULL,
	`steps` text NOT NULL,
	`kidsNote` text,
	`imported` integer DEFAULT false NOT NULL,
	`createdAt` integer NOT NULL
, `servings` integer);
CREATE TABLE `shoppingItems` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`quantity` real,
	`unit` text NOT NULL,
	`section` text NOT NULL,
	`forRecipes` text NOT NULL,
	`manual` integer NOT NULL,
	`checked` integer NOT NULL,
	`checkedBy` text,
	`checkedAt` integer,
	`createdAt` integer NOT NULL,
	`checkClock` integer NOT NULL,
	`fieldsClock` integer NOT NULL,
	`deletedAt` integer,
	`seq` integer NOT NULL
, `list` text DEFAULT 'buy' NOT NULL);
CREATE INDEX `aiCalls_month` ON `aiCalls` (`month`);
CREATE INDEX `loginAttempts_ip_at` ON `loginAttempts` (`ip`,`at`);
CREATE INDEX `shoppingItems_seq` ON `shoppingItems` (`seq`);
