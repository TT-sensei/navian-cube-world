import type { IslandDef, IslandId, MissionType } from './types';

export const MISSION_META: Record<MissionType, { code: string; name: string; shortDesc: string }> = {
  count: {
    code: 'MISSION 01',
    name: 'キューブカウント',
    shortDesc: 'キューブのかずを かぞえよう！',
  },
  'top-view': {
    code: 'MISSION 02',
    name: 'トップビュー',
    shortDesc: '上・正面・横から みたかたちを あてよう！',
  },
  build: {
    code: 'MISSION 03',
    name: 'ビルドチャレンジ',
    shortDesc: 'おてほんと おなじ立体を つくろう！',
  },
  'view-change': {
    code: 'MISSION 04',
    name: 'ビューチェンジ',
    shortDesc: '立体をまわして おなじ見え方を さがそう！',
  },
  'find-difference': {
    code: 'MISSION 05',
    name: 'キューブさがし',
    shortDesc: '2つの立体を くらべて ちがう場所をタップ！',
  },
  construction: {
    code: 'MISSION 06',
    name: '建築ミッション',
    shortDesc: 'じょうけんに あう立体を じぶんでつくろう！',
  },
  'mirror-build': {
    code: 'MISSION 07',
    name: 'ミラービルド',
    shortDesc: 'かがみにうつした 反対がわの形を つくろう！',
  },
  'block-fit': {
    code: 'MISSION 08',
    name: 'パズルはめこみ',
    shortDesc: 'あいている場所に キューブをぴったりはめよう！',
  },
  'rotation-match': {
    code: 'MISSION 09',
    name: '回転マッチ',
    shortDesc: 'まわしたら おなじになる立体を みつけよう！',
  },
};

export const LEVEL_INFO: Array<{ level: number; label: string; grade: string; maxW: number; maxD: number; maxH: number }> = [
  { level: 1, label: 'Lv.1（2×2・高さ2）', grade: '1年生めやす', maxW: 2, maxD: 2, maxH: 2 },
  { level: 2, label: 'Lv.2（3×3・高さ2）', grade: '2年生めやす', maxW: 3, maxD: 3, maxH: 2 },
  { level: 3, label: 'Lv.3（3×3・高さ3）', grade: '3年生めやす', maxW: 3, maxD: 3, maxH: 3 },
  { level: 4, label: 'Lv.4（4×4・高さ3）', grade: '4年生めやす', maxW: 4, maxD: 4, maxH: 3 },
  { level: 5, label: 'Lv.5（4×4・高さ4）', grade: '5年生めやす', maxW: 4, maxD: 4, maxH: 4 },
  { level: 6, label: 'Lv.6（5×5・高さ4）', grade: '6年生めやす', maxW: 5, maxD: 5, maxH: 4 },
  { level: 7, label: 'Lv.7（5×5・高さ5）', grade: 'マスター', maxW: 5, maxD: 5, maxH: 5 },
];

export const ISLANDS: IslandDef[] = [
  {
    id: 'fire',
    name: 'ほのおの島',
    attrLabel: '火の島',
    focusLabel: '個数・高さ・段数',
    description: 'あたたかい火山の島。キューブの数や高さをしっかり数えて、火山の塔と橋をなおそう！',
    accentColor: '#ff7043',
    terrainColor: '#e05a3a',
    rockColor: '#6b3b2e',
    navianId: 'fire',
    navianName: 'フレイ・ナビアン',
    navianImg: 'assets/navian/fire.png',
    landmarkName: '火山の展望塔',
    worldPos: [-10.4, 0.4, -4.6],
    missions: [
      { id: 'fire-1', missionType: 'count', title: 'キューブカウント ①', subtitle: 'ぜんぶで なんこ？（Lv.1）', defaultLevel: 1 },
      { id: 'fire-2', missionType: 'count', title: 'キューブカウント ②', subtitle: 'だんごとの かず（Lv.2）', defaultLevel: 2 },
      { id: 'fire-3', missionType: 'build', title: '火山のビルド', subtitle: 'おてほんどおりに つもう（Lv.2）', defaultLevel: 2 },
      { id: 'fire-4', missionType: 'block-fit', title: '火山のパズルはめこみ', subtitle: '欠けた岩を ぴったりうめよう（Lv.2）', defaultLevel: 2 },
      { id: 'fire-5', missionType: 'construction', title: 'ほのおの建築', subtitle: 'じょうけん建築に ちょうせん（Lv.3）', defaultLevel: 3 },
    ],
  },
  {
    id: 'water',
    name: 'みずの島',
    attrLabel: '水の島',
    focusLabel: '上・正面・横からの見え方',
    description: 'すきとおる泉の島。上や正面、横からの見え方を見ぬいて、水晶の泉をなおそう！',
    accentColor: '#38bdf8',
    terrainColor: '#29b6f6',
    rockColor: '#2c5373',
    navianId: 'water',
    navianName: 'アクア・ナビアン',
    navianImg: 'assets/navian/water.png',
    landmarkName: '水晶の泉神殿',
    worldPos: [0.0, 0.8, -9.8],
    missions: [
      { id: 'water-1', missionType: 'top-view', title: 'トップビュー ①', subtitle: '上から見た かたち（Lv.1）', defaultLevel: 1 },
      { id: 'water-2', missionType: 'top-view', title: 'トップビュー ②', subtitle: '正面・横からの 見え方（Lv.3）', defaultLevel: 3 },
      { id: 'water-3', missionType: 'mirror-build', title: '水面のミラービルド', subtitle: 'かがみにうつる 対称づくり（Lv.2）', defaultLevel: 2 },
      { id: 'water-4', missionType: 'view-change', title: 'ビューチェンジ', subtitle: 'まわして 見え方をさがそう（Lv.2）', defaultLevel: 2 },
      { id: 'water-5', missionType: 'build', title: '泉のビルド', subtitle: '立体を くみたてよう（Lv.3）', defaultLevel: 3 },
    ],
  },
  {
    id: 'leaf',
    name: 'みどりの島',
    attrLabel: '草の島',
    focusLabel: '立体の構成・隠れた部分',
    description: 'みどり豊かな森の島。見えない裏側のキューブまで想像して、森の広場をなおそう！',
    accentColor: '#4ade80',
    terrainColor: '#43b859',
    rockColor: '#6d543e',
    navianId: 'leaf',
    navianName: 'リーフ・ナビアン',
    navianImg: 'assets/navian/leaf.png',
    landmarkName: '古代の世界樹',
    worldPos: [10.4, 0.3, -4.6],
    missions: [
      { id: 'leaf-1', missionType: 'count', title: 'かくれキューブ', subtitle: 'かくれて見えない数も 数えよう（Lv.3）', defaultLevel: 3 },
      { id: 'leaf-2', missionType: 'build', title: '森のビルド ①', subtitle: 'タップで 立体づくり（Lv.2）', defaultLevel: 2 },
      { id: 'leaf-3', missionType: 'block-fit', title: '森のパズルはめこみ', subtitle: 'あいている形を うめよう（Lv.3）', defaultLevel: 3 },
      { id: 'leaf-4', missionType: 'find-difference', title: 'キューブさがし', subtitle: '2つの立体の ちがいを発見（Lv.3）', defaultLevel: 3 },
      { id: 'leaf-5', missionType: 'construction', title: '森の建築ミッション', subtitle: 'みんなで くふうして建築（Lv.3）', defaultLevel: 3 },
    ],
  },
  {
    id: 'light',
    name: 'ひかりの島',
    attrLabel: '光の島',
    focusLabel: '複数方向からの観察',
    description: 'きらめく太陽の神殿の島。いろんな方向から観察して、ひかりの神殿を復元しよう！',
    accentColor: '#facc15',
    terrainColor: '#f6c844',
    rockColor: '#8d744a',
    navianId: 'light',
    navianName: 'ルミ・ナビアン',
    navianImg: 'assets/navian/light.png',
    landmarkName: 'たいようの神殿',
    worldPos: [-9.8, -0.2, 5.8],
    missions: [
      { id: 'light-1', missionType: 'top-view', title: 'ひかりの投影図', subtitle: 'マスをタップして 図をつくろう（Lv.3）', defaultLevel: 3 },
      { id: 'light-2', missionType: 'mirror-build', title: 'ひかりのミラービルド', subtitle: '左右対称の 神殿づくり（Lv.3）', defaultLevel: 3 },
      { id: 'light-3', missionType: 'find-difference', title: 'きらめきキューブさがし', subtitle: '高さや奥行きの ちがい（Lv.4）', defaultLevel: 4 },
      { id: 'light-4', missionType: 'view-change', title: 'ひかりの視点', subtitle: 'ぴったりの角度を みつけよう（Lv.4）', defaultLevel: 4 },
      { id: 'light-5', missionType: 'construction', title: '神殿の建築', subtitle: '2つ以上の条件を クリア（Lv.4）', defaultLevel: 4 },
    ],
  },
  {
    id: 'dark',
    name: 'やみの島',
    attrLabel: '闇の島',
    focusLabel: '複雑な立体・推理',
    description: '星空がきれいなふしぎな島。ちょっとむずかしい推理パズルで、星見の塔を復元しよう！',
    accentColor: '#a78bfa',
    terrainColor: '#7c5cbf',
    rockColor: '#372b59',
    navianId: 'dark',
    navianName: 'ルナ・ナビアン',
    navianImg: 'assets/navian/dark.png',
    landmarkName: '星見の天文台',
    worldPos: [0.0, -0.5, 9.8],
    missions: [
      { id: 'dark-1', missionType: 'count', title: 'ほしぞらカウント', subtitle: '複雑な立体を 推理しよう（Lv.4）', defaultLevel: 4 },
      { id: 'dark-2', missionType: 'rotation-match', title: 'ほしぞら回転マッチ', subtitle: 'まわしても同じ 立体を推理（Lv.4）', defaultLevel: 4 },
      { id: 'dark-3', missionType: 'find-difference', title: 'ふしぎキューブさがし', subtitle: '2か所のちがいを 見抜こう（Lv.5）', defaultLevel: 5 },
      { id: 'dark-4', missionType: 'build', title: '星見のビルド', subtitle: '大きな立体に チャレンジ（Lv.4）', defaultLevel: 4 },
      { id: 'dark-5', missionType: 'construction', title: 'マスター建築', subtitle: '3つの条件で 自由に建築（Lv.5）', defaultLevel: 5 },
    ],
  },
  {
    id: 'wind',
    name: 'かぜの島',
    attrLabel: '風の島',
    focusLabel: '回転・向き・立体変化',
    description: 'さわやかな風がふく空の島。立体をくるくる回して、風車の灯台を復元しよう！',
    accentColor: '#2dd4bf',
    terrainColor: '#3ec7b4',
    rockColor: '#486b70',
    navianId: 'wind',
    navianName: 'エア・ナビアン',
    navianImg: 'assets/navian/wind.png',
    landmarkName: '天空の風車タワー',
    worldPos: [9.8, 0.2, 5.8],
    missions: [
      { id: 'wind-1', missionType: 'view-change', title: 'かぜのビューチェンジ ①', subtitle: '回転して 向きをあわせよう（Lv.2）', defaultLevel: 2 },
      { id: 'wind-2', missionType: 'rotation-match', title: 'かぜの回転マッチ', subtitle: 'ぐるっと回した おなじ形はどれ？（Lv.2）', defaultLevel: 2 },
      { id: 'wind-3', missionType: 'view-change', title: 'かぜのビューチェンジ ②', subtitle: 'うしろや横も さがそう（Lv.4）', defaultLevel: 4 },
      { id: 'wind-4', missionType: 'top-view', title: 'そらからの地図', subtitle: 'いろんな方向の 図をかこう（Lv.4）', defaultLevel: 4 },
      { id: 'wind-5', missionType: 'construction', title: 'かぜの塔づくり', subtitle: 'かっこいい立体を つくろう（Lv.4）', defaultLevel: 4 },
    ],
  },
];

export const SANDBOX_ISLAND_META = {
  id: 'sandbox' as const,
  name: 'まっさらな島',
  attrLabel: 'じゆう建築',
  description: 'すきな建物や景色を じゆうにつくれる じぶんだけの島！',
  accentColor: '#86efac',
  worldPos: [0.0, 0.4, 0.2] as [number, number, number],
  gridSize: 10,
  maxHeight: 10,
};

export const SANDBOX_COLORS: Array<{ name: string; hex: string; group: 'nature' | 'build' }> = [
  // けしき・しぜん (Landscape colors)
  { name: 'しばふ', hex: '#4ade80', group: 'nature' },
  { name: 'もり', hex: '#16a34a', group: 'nature' },
  { name: 'みず', hex: '#38bdf8', group: 'nature' },
  { name: 'いし', hex: '#94a3b8', group: 'nature' },
  { name: 'き', hex: '#a16207', group: 'nature' },
  { name: 'すな', hex: '#fde047', group: 'nature' },
  // たてもの・カラフル (Bright building colors)
  { name: 'あか', hex: '#ef4444', group: 'build' },
  { name: 'オレンジ', hex: '#fb923c', group: 'build' },
  { name: 'ピンク', hex: '#f472b6', group: 'build' },
  { name: 'あお', hex: '#3b82f6', group: 'build' },
  { name: 'むらさき', hex: '#a855f7', group: 'build' },
  { name: 'しろ', hex: '#f8fafc', group: 'build' },
];

export interface SpecialSandboxBlock {
  id: string;
  name: string;
  icon: string;
  hex: string;
  unlockClears: number;
  unlockByFullIsland?: boolean;
  unlockByStampRewardId?: string;
  unlockHint: string;
  emissiveHex?: number;
  emissiveIntensity?: number;
  roughness: number;
  metalness: number;
}

export const SANDBOX_SPECIAL_BLOCKS: SpecialSandboxBlock[] = [
  {
    id: 'magma',
    name: 'マグマ',
    icon: '🔥',
    hex: '#ff5722',
    unlockClears: 1,
    unlockHint: 'ミッションを 1回クリアで解放',
    emissiveHex: 0xff4500,
    emissiveIntensity: 0.72,
    roughness: 0.28,
    metalness: 0.08,
  },
  {
    id: 'crystal',
    name: '水晶',
    icon: '💧',
    hex: '#67e8f9',
    unlockClears: 2,
    unlockHint: 'ミッションを 2回クリアで解放',
    emissiveHex: 0x22d3ee,
    emissiveIntensity: 0.45,
    roughness: 0.14,
    metalness: 0.28,
  },
  {
    id: 'emerald',
    name: '宝石',
    icon: '🌿',
    hex: '#10b981',
    unlockClears: 4,
    unlockHint: 'ミッションを 4回クリアで解放',
    emissiveHex: 0x059669,
    emissiveIntensity: 0.42,
    roughness: 0.18,
    metalness: 0.32,
  },
  {
    id: 'starlight',
    name: 'ひかり',
    icon: '⚡',
    hex: '#fef08a',
    unlockClears: 6,
    unlockHint: 'ミッションを 6回クリアで解放',
    emissiveHex: 0xfacc15,
    emissiveIntensity: 0.85,
    roughness: 0.16,
    metalness: 0.15,
  },
  {
    id: 'amethyst',
    name: 'ほし紫',
    icon: '🔮',
    hex: '#c084fc',
    unlockClears: 10,
    unlockHint: 'ミッションを 10回クリアで解放',
    emissiveHex: 0x9333ea,
    emissiveIntensity: 0.62,
    roughness: 0.16,
    metalness: 0.26,
  },
  {
    id: 'gold',
    name: 'おうごん',
    icon: '👑',
    hex: '#ffd54f',
    unlockClears: 15,
    unlockByFullIsland: true,
    unlockHint: '島を1つ100%復元 または 15回クリアで解放',
    emissiveHex: 0xf59e0b,
    emissiveIntensity: 0.52,
    roughness: 0.2,
    metalness: 0.68,
  },
  {
    id: 'sakura',
    name: 'さくら',
    icon: '🌸',
    hex: '#f9a8d4',
    unlockClears: 999,
    unlockByStampRewardId: 'reward_6',
    unlockHint: 'スタンプてちょう 6こごほうびで解放',
    emissiveHex: 0xf472b6,
    emissiveIntensity: 0.52,
    roughness: 0.22,
    metalness: 0.18,
  },
  {
    id: 'rainbow',
    name: 'にじいろ',
    icon: '🌈',
    hex: '#5eead4',
    unlockClears: 999,
    unlockByStampRewardId: 'reward_10',
    unlockHint: 'スタンプてちょう 10こごほうびで解放',
    emissiveHex: 0x2dd4bf,
    emissiveIntensity: 0.66,
    roughness: 0.14,
    metalness: 0.42,
  },
  {
    id: 'starry',
    name: 'ほしぞら',
    icon: '🌠',
    hex: '#818cf8',
    unlockClears: 999,
    unlockByStampRewardId: 'reward_15',
    unlockHint: 'スタンプてちょう コンプリートごほうびで解放',
    emissiveHex: 0x6366f1,
    emissiveIntensity: 0.78,
    roughness: 0.14,
    metalness: 0.55,
  },
];

export function isSpecialBlockUnlocked(
  block: SpecialSandboxBlock,
  totalCleared: number,
  fullIslandCount: number,
  claimedStampRewards: string[] = [],
): boolean {
  if (block.unlockByStampRewardId) {
    return claimedStampRewards.includes(block.unlockByStampRewardId);
  }
  if (totalCleared >= block.unlockClears) return true;
  if (block.unlockByFullIsland && fullIslandCount > 0) return true;
  return false;
}

export function getSpecialBlockByHex(hex: string): SpecialSandboxBlock | undefined {
  const lower = hex.toLowerCase();
  return SANDBOX_SPECIAL_BLOCKS.find((b) => b.hex.toLowerCase() === lower);
}

/**
 * Returns the player's current maximum cube capacity in 「まっさらな島」.
 * Starts at 60 cubes and grows by +15 per cleared mission + 30 per 100%-restored island + stamp reward bonus!
 */
export function getSandboxCubeCapacity(
  totalCleared: number,
  fullIslandCount: number,
  stampBonusCap = 0,
): number {
  return Math.min(700, 60 + totalCleared * 15 + fullIslandCount * 30 + stampBonusCap);
}

export const GALLERY_COLORS = [
  { name: 'あか', hex: '#ef4444' },
  { name: 'オレンジ', hex: '#f97316' },
  { name: 'きいろ', hex: '#facc15' },
  { name: 'みどり', hex: '#22c55e' },
  { name: 'みずいろ', hex: '#38bdf8' },
  { name: 'あお', hex: '#3b82f6' },
  { name: 'むらさき', hex: '#a855f7' },
  { name: 'しろ', hex: '#f1f5f9' },
];

export const GALLERY_PRESET_NAMES = [
  'ぼくのおしろ',
  'キューブタワー',
  'ひみつきち',
  'にじのはし',
  'ナビアンハウス',
];

export const NAVIAN_REACTIONS: Record<IslandId, { first: string; repeat: string }> = {
  fire: {
    first: 'はじめまして！ほのおのナビアンだよ！きみの数える力、あついね！',
    repeat: 'また会えたね！火山の塔がどんどんカッコよくなってるよ！',
  },
  water: {
    first: 'こんにちは！みずのナビアンだよ！いろんな方向から見るの、じょうずだね！',
    repeat: 'きらきら大せいかい！泉の水もよろこんでるよ！',
  },
  leaf: {
    first: 'やっほー！みどりのナビアンだよ！かくれたキューブまで見えてすごい！',
    repeat: 'やったね！森のツリーハウスにキューブがふえたよ！',
  },
  light: {
    first: 'ピカッと登場！ひかりのナビアンだよ！するどい観察力だね！',
    repeat: 'まぶしい大せいかい！たいようの神殿がかがやいてるよ！',
  },
  dark: {
    first: 'こんばんは！やみのナビアンだよ！むずかしい推理もとけちゃったね！',
    repeat: 'すごいひらめき！星空の天文台がまた復元したよ！',
  },
  wind: {
    first: 'ビューンと到着！かぜのナビアンだよ！くるくる回転マスターだね！',
    repeat: 'さわやか大せいかい！かぜの灯台がどんどん高くなるよ！',
  },
};

export const NAVIAN_CHEERS: Record<IslandId, { perfect: string[]; great: string[] }> = {
  fire: {
    perfect: ['かんぺき！アツいぜ！', 'メラメラ大せいかい！', 'やったー！さいこうだ！'],
    great: ['やったー！', 'すごいパワーだ！', 'ナイス！'],
  },
  water: {
    perfect: ['かんぺき！きらきら！', 'やったー！すごいよ！', 'みずのようにクリア！'],
    great: ['やったー！', 'すごい！', 'せいかいだよ！'],
  },
  leaf: {
    perfect: ['やっほー！かんぺき！', 'やったー！てんさいだね！', '森のみんなも大よろこび！'],
    great: ['やったー！', 'すごいね！', 'よくがんばったね！'],
  },
  light: {
    perfect: ['ピカッとかんぺき！', 'まぶしい大せいかい！', 'やったー！キラキラだね！'],
    great: ['やったー！', 'すごい！', 'ピカッとせいかい！'],
  },
  dark: {
    perfect: ['おみごと！かんぺき！', 'ほしぞら級にすごいよ！', 'やったー！ひらめいたね！'],
    great: ['やったー！', 'すごい推理だね！', 'せいかい！'],
  },
  wind: {
    perfect: ['ビューンとかんぺき！', 'やったー！さいこうだよ！', 'さわやか大せいかい！'],
    great: ['やったー！', 'すごい！', 'ナイス回転！'],
  },
};

let cheerCursor = 0;

export function getNavianCheer(islandId: IslandId, stars: number): string {
  const pool = stars >= 3 ? NAVIAN_CHEERS[islandId].perfect : NAVIAN_CHEERS[islandId].great;
  const text = pool[cheerCursor % pool.length];
  cheerCursor += 1;
  return text;
}

export type MonumentStage = 0 | 25 | 50 | 75 | 100;
export type MonumentUpgradeStage = 25 | 50 | 75 | 100;

export function getMonumentStage(pct: number): MonumentStage {
  if (pct >= 100) return 100;
  if (pct >= 75) return 75;
  if (pct >= 50) return 50;
  if (pct >= 25) return 25;
  return 0;
}

/**
 * Detects whether an island's restoration crossed into a higher monument stage
 * (0% -> 25% -> 50% -> 75% -> 100%). Returns the newly reached stage, or null.
 */
export function detectMonumentUpgrade(prevPct: number, newPct: number): MonumentUpgradeStage | null {
  const prevStage = getMonumentStage(prevPct);
  const newStage = getMonumentStage(newPct);
  if (newStage > prevStage && newStage > 0) {
    return newStage as MonumentUpgradeStage;
  }
  return null;
}

export interface RestorationMilestoneInfo {
  milestone: MonumentUpgradeStage | null;
  headline: string;
  cheer: string;
}

export function getRestorationMilestoneInfo(
  islandId: IslandId,
  prevPct: number,
  newPct: number,
): RestorationMilestoneInfo {
  const isl = getIslandById(islandId);
  const upgradedStage = detectMonumentUpgrade(prevPct, newPct);
  if (upgradedStage === 100) {
    return {
      milestone: 100,
      headline: `👑 モニュメント完全進化！「${isl.landmarkName}」が 100% かんせい！`,
      cheer: 'やったー！まぶしい黄金のかがやきだよ！かんぜん復元おめでとう！',
    };
  }
  if (upgradedStage === 75) {
    return {
      milestone: 75,
      headline: `✨ モニュメント進化！「${isl.landmarkName}」が ぐんと豪華になったよ！（${newPct}%）`,
      cheer: 'すごいすごい！キラキラかがやいてるね！あとすこしで完成だよ！',
    };
  }
  if (upgradedStage === 50) {
    return {
      milestone: 50,
      headline: `✨ モニュメント進化！「${isl.landmarkName}」の 塔と柱が 立ち上がったよ！（${newPct}%）`,
      cheer: 'やったー！かっこいい姿にパワーアップしたね！',
    };
  }
  if (upgradedStage === 25) {
    return {
      milestone: 25,
      headline: `✨ モニュメント進化！「${isl.landmarkName}」の 土台が きらめき出したよ！（${newPct}%）`,
      cheer: 'わーい！モニュメントが目をさましたよ！島が元気になるね！',
    };
  }
  return {
    milestone: null,
    headline: `✨ ${isl.name}の「${isl.landmarkName}」に キューブの力があつまった！（${newPct}%）`,
    cheer: 'やったね！もう少しでモニュメントが進化するよ！',
  };
}

export function getIslandById(id: IslandId): IslandDef {
  return ISLANDS.find((i) => i.id === id) ?? ISLANDS[0];
}

export function getRestorationStageText(pct: number): string {
  if (pct >= 100) return '✨ 100% 完全復元！おめでとう！';
  if (pct >= 75) return '🏛️ 75% だいぶ完成してきたよ！あと少し！';
  if (pct >= 50) return '🧱 50% 建物の形が見えてきたよ！';
  if (pct >= 25) return '🌱 25% 基礎部分が完成したよ！';
  return '💫 0% ミッションをクリアして建物を復元しよう！';
}
