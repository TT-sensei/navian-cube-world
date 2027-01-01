import type { IslandId } from './types';

export type StampCategory = 'mission' | 'monument' | 'explore';

export interface StampProgressContext {
  totalClears: number;
  maxIslandPct: number;
  fullIslandCount: number;
  distinctMissionTypes: number;
  metNavians: number;
  sandboxCubes: number;
  galleryWorks: number;
}

export interface StampDef {
  id: string;
  category: StampCategory;
  title: string;
  condition: string;
  navianId: IslandId;
  icon: string;
  color: string;
  cheer: string;
  getProgress: (ctx: StampProgressContext) => { current: number; target: number };
}

export interface StampMilestoneRewardDef {
  id: string;
  requiredStamps: number;
  icon: string;
  titleBadge: string;
  shortLabel: string;
  desc: string;
  bonusSandboxCap: number;
  unlockBlockId?: string;
}

export const STAMP_CATEGORY_LABELS: Record<'all' | StampCategory, string> = {
  all: '✨ ぜんぶ',
  mission: '⭐ ミッション',
  monument: '🏛️ モニュメント',
  explore: '🧭 ぼうけん',
};

export const STAMPS: StampDef[] = [
  // ===== Mission Clear Milestones (4) =====
  {
    id: 'mission_1',
    category: 'mission',
    title: 'はじめてのクリア！',
    condition: 'ミッションを 1かい クリアしよう',
    navianId: 'fire',
    icon: '⭐',
    color: '#ff7043',
    cheer: 'さいしょの一歩おめでとう！ぼくからスタンプをプレゼント！',
    getProgress: (ctx) => ({ current: Math.min(ctx.totalClears, 1), target: 1 }),
  },
  {
    id: 'mission_5',
    category: 'mission',
    title: 'キューブたんけんか',
    condition: 'ミッションを 5かい クリアしよう',
    navianId: 'water',
    icon: '🌟',
    color: '#38bdf8',
    cheer: '5かいクリアすごいね！いろんな角度から見るのがじょうずだよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.totalClears, 5), target: 5 }),
  },
  {
    id: 'mission_10',
    category: 'mission',
    title: 'キューブめいじん',
    condition: 'ミッションを 10かい クリアしよう',
    navianId: 'leaf',
    icon: '🏅',
    color: '#4ade80',
    cheer: '10かいもクリアしたんだね！きみはもうキューブめいじんだよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.totalClears, 10), target: 10 }),
  },
  {
    id: 'mission_20',
    category: 'mission',
    title: 'キューブはかせ',
    condition: 'ミッションを 20かい クリアしよう',
    navianId: 'light',
    icon: '🎓',
    color: '#facc15',
    cheer: 'なんと20かいクリア！ピカッとひかるキューブはかせのスタンプだよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.totalClears, 20), target: 20 }),
  },

  // ===== Monument Evolution Milestones (6) =====
  {
    id: 'monument_25',
    category: 'monument',
    title: 'めざめるモニュメント',
    condition: 'どれかの島の 復元率を 25% にしよう',
    navianId: 'fire',
    icon: '🌱',
    color: '#fb923c',
    cheer: 'モニュメントが目をさましたよ！これからどんどん大きくなるね！',
    getProgress: (ctx) => ({ current: Math.min(ctx.maxIslandPct, 25), target: 25 }),
  },
  {
    id: 'monument_50',
    category: 'monument',
    title: 'そびえる塔と柱',
    condition: 'どれかの島の 復元率を 50% にしよう',
    navianId: 'wind',
    icon: '🧱',
    color: '#2dd4bf',
    cheer: 'はんぶん復元できたね！かっこいい塔がそらにのびてきたよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.maxIslandPct, 50), target: 50 }),
  },
  {
    id: 'monument_75',
    category: 'monument',
    title: 'きらめく大しんか',
    condition: 'どれかの島の 復元率を 75% にしよう',
    navianId: 'light',
    icon: '🏛️',
    color: '#fde047',
    cheer: '75%の大しんか！まぶしい光があふれてるよ！あとすこし！',
    getProgress: (ctx) => ({ current: Math.min(ctx.maxIslandPct, 75), target: 75 }),
  },
  {
    id: 'monument_100',
    category: 'monument',
    title: 'かんぜん復元マスター',
    condition: 'どれかの島を 100% 復元しよう',
    navianId: 'water',
    icon: '👑',
    color: '#60a5fa',
    cheer: '100%かんぜん復元おめでとう！おうかんスタンプをおくるよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.fullIslandCount, 1), target: 1 }),
  },
  {
    id: 'monument_3_full',
    category: 'monument',
    title: 'みっつの島のえいゆう',
    condition: '3つの島を 100% 復元しよう',
    navianId: 'dark',
    icon: '💎',
    color: '#a78bfa',
    cheer: '3つの島がピカピカにかがやいてるよ！すごい冒険のきろくだね！',
    getProgress: (ctx) => ({ current: Math.min(ctx.fullIslandCount, 3), target: 3 }),
  },
  {
    id: 'monument_all_full',
    category: 'monument',
    title: 'せかい復元チャンピオン',
    condition: 'ぜんぶの島（6つ）を 100% 復元しよう',
    navianId: 'light',
    icon: '🏆',
    color: '#f59e0b',
    cheer: 'ぜんぶの島をかんぜん復元！ナビアンみんなからの最高スタンプだよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.fullIslandCount, 6), target: 6 }),
  },

  // ===== Exploration, Variety & Sandbox Milestones (5) =====
  {
    id: 'variety_3',
    category: 'explore',
    title: 'いろいろチャレンジャー',
    condition: '3しゅるいの ミッションを クリアしよう',
    navianId: 'wind',
    icon: '🎯',
    color: '#34d399',
    cheer: 'いろんなミッションに挑戦してすごいね！ビューンとかっこいいよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.distinctMissionTypes, 3), target: 3 }),
  },
  {
    id: 'variety_6',
    category: 'explore',
    title: 'ぜんしゅるいマスター',
    condition: '6しゅるい以上の ミッションを クリアしよう',
    navianId: 'dark',
    icon: '🧩',
    color: '#c084fc',
    cheer: '6しゅるい以上のパズルをときあかしたね！ひらめきバツグンだよ！',
    getProgress: (ctx) => ({ current: Math.min(ctx.distinctMissionTypes, 6), target: 6 }),
  },
  {
    id: 'navian_all',
    category: 'explore',
    title: 'ナビアンともだち',
    condition: '6にんの ナビアンぜんいんと 出会おう',
    navianId: 'leaf',
    icon: '🤝',
    color: '#22c55e',
    cheer: '6にんみんなと友だちになれたね！これからもいっしょに冒険しよう！',
    getProgress: (ctx) => ({ current: Math.min(ctx.metNavians, 6), target: 6 }),
  },
  {
    id: 'sandbox_visit',
    category: 'explore',
    title: 'まっさらな島の建築家',
    condition: 'まっさらな島に キューブを 10こ以上おこう',
    navianId: 'leaf',
    icon: '🏝️',
    color: '#86efac',
    cheer: 'まっさらな島がすてきになってきたね！じぶんだけの世界をつくろう！',
    getProgress: (ctx) => ({ current: Math.min(ctx.sandboxCubes, 10), target: 10 }),
  },
  {
    id: 'gallery_save',
    category: 'explore',
    title: 'はじめての作品',
    condition: '建築ギャラリーに 作品を 1つほぞんしよう',
    navianId: 'water',
    icon: '🎨',
    color: '#f472b6',
    cheer: 'すてきな作品ができたね！ギャラリーに飾ってくれてありがとう！',
    getProgress: (ctx) => ({ current: Math.min(ctx.galleryWorks, 1), target: 1 }),
  },
];

export const STAMP_MILESTONE_REWARDS: StampMilestoneRewardDef[] = [
  {
    id: 'reward_3',
    requiredStamps: 3,
    icon: '📦',
    titleBadge: 'キューブみならい',
    shortLabel: '箱＋20こ＆しょうごう',
    desc: 'しょうごう「キューブみならい」と、まっさらな島の使える箱＋20こ！',
    bonusSandboxCap: 20,
  },
  {
    id: 'reward_6',
    requiredStamps: 6,
    icon: '🌸',
    titleBadge: 'スタンプコレクター',
    shortLabel: '🌸さくらブロック解放',
    desc: 'まっさらな島に とくべつブロック「🌸さくら」解放＆しょうごう「スタンプコレクター」！',
    bonusSandboxCap: 0,
    unlockBlockId: 'sakura',
  },
  {
    id: 'reward_10',
    requiredStamps: 10,
    icon: '🌈',
    titleBadge: 'ナビアンのしんゆう',
    shortLabel: '🌈にじいろ＋箱30こ',
    desc: 'とくべつブロック「🌈にじいろ」解放＆使える箱＋30こ＆しょうごう「ナビアンのしんゆう」！',
    bonusSandboxCap: 30,
    unlockBlockId: 'rainbow',
  },
  {
    id: 'reward_15',
    requiredStamps: 15,
    icon: '🌠',
    titleBadge: 'キューブワールドでんせつ',
    shortLabel: '🌠ほしぞら＋箱50こ',
    desc: 'コンプリート！とくべつブロック「🌠ほしぞら」＆使える箱＋50こ＆でんせつのしょうごう！',
    bonusSandboxCap: 50,
    unlockBlockId: 'starry',
  },
];

export function getStampById(id: string): StampDef | undefined {
  return STAMPS.find((s) => s.id === id);
}

export function getBonusSandboxCapFromRewards(claimedRewards: string[]): number {
  let bonus = 0;
  for (const r of STAMP_MILESTONE_REWARDS) {
    if (claimedRewards.includes(r.id)) {
      bonus += r.bonusSandboxCap;
    }
  }
  return bonus;
}
