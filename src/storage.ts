import { deleteState, loadState, registerAutoSave, saveState } from './platform';
import { ISLANDS, SANDBOX_ISLAND_META } from './data';
import {
  getBonusSandboxCapFromRewards,
  STAMP_MILESTONE_REWARDS,
  STAMPS,
  type StampDef,
  type StampMilestoneRewardDef,
  type StampProgressContext,
} from './stamps';
import type {
  EarnedStampRecord,
  GalleryCube,
  GalleryWork,
  IslandId,
  MissionType,
  SandboxIslandData,
  SaveData,
  StampBookSaveData,
} from './types';

const STORAGE_KEY = 'navian_cube_world_save_v1';
const SCHEMA_VERSION = 1;

export function createDefaultSandbox(): SandboxIslandData {
  return {
    gridSize: SANDBOX_ISLAND_META.gridSize,
    maxHeight: SANDBOX_ISLAND_META.maxHeight,
    cubes: [],
  };
}

export function createDefaultStampBook(): StampBookSaveData {
  return {
    earned: {},
    unseen: [],
    claimedRewards: [],
    activeTitle: '',
  };
}

export function createDefaultSave(): SaveData {
  return {
    version: SCHEMA_VERSION,
    clearedMissions: {},
    navians: {
      fire: { met: false, firstMetDate: '', timesMet: 0 },
      water: { met: false, firstMetDate: '', timesMet: 0 },
      leaf: { met: false, firstMetDate: '', timesMet: 0 },
      light: { met: false, firstMetDate: '', timesMet: 0 },
      dark: { met: false, firstMetDate: '', timesMet: 0 },
      wind: { met: false, firstMetDate: '', timesMet: 0 },
    },
    gallery: [],
    sandbox: createDefaultSandbox(),
    stats: {
      count: { attempts: 0, correct: 0 },
      'top-view': { attempts: 0, correct: 0 },
      build: { attempts: 0, correct: 0 },
      'view-change': { attempts: 0, correct: 0 },
      'find-difference': { attempts: 0, correct: 0 },
      construction: { attempts: 0, correct: 0 },
      'mirror-build': { attempts: 0, correct: 0 },
      'block-fit': { attempts: 0, correct: 0 },
      'rotation-match': { attempts: 0, correct: 0 },
    },
    stamps: createDefaultStampBook(),
    skills: {},
    tutorialSeen: false,
    settings: {
      bgmEnabled: true,
      sfxEnabled: true,
    },
  };
}

function formatTodayDate(): string {
  const now = new Date();
  return `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}`;
}

function hydrateStampBook(raw: unknown): StampBookSaveData {
  const def = createDefaultStampBook();
  if (!raw || typeof raw !== 'object') return def;
  const s = raw as Partial<StampBookSaveData>;
  const validStampIds = new Set(STAMPS.map((st) => st.id));
  const validRewardIds = new Set(STAMP_MILESTONE_REWARDS.map((rw) => rw.id));

  const earned: Record<string, EarnedStampRecord> = {};
  if (s.earned && typeof s.earned === 'object') {
    for (const [id, rec] of Object.entries(s.earned)) {
      if (!validStampIds.has(id) || !rec || typeof rec !== 'object') continue;
      const earnedAt = typeof rec.earnedAt === 'string' && rec.earnedAt.length > 0 ? rec.earnedAt : formatTodayDate();
      earned[id] = { earnedAt };
    }
  }

  const unseen: string[] = Array.isArray(s.unseen)
    ? Array.from(new Set(s.unseen.filter((id): id is string => typeof id === 'string' && Boolean(earned[id]))))
    : [];

  const claimedRewards: string[] = Array.isArray(s.claimedRewards)
    ? Array.from(
        new Set(s.claimedRewards.filter((id): id is string => typeof id === 'string' && validRewardIds.has(id))),
      )
    : [];

  const activeTitle = typeof s.activeTitle === 'string' ? s.activeTitle.slice(0, 32) : '';

  return { earned, unseen, claimedRewards, activeTitle };
}

function hydrateSandbox(raw: unknown): SandboxIslandData {
  const def = createDefaultSandbox();
  if (!raw || typeof raw !== 'object') return def;
  const s = raw as Partial<SandboxIslandData>;
  const gridSize =
    typeof s.gridSize === 'number' && Number.isFinite(s.gridSize)
      ? Math.max(def.gridSize, Math.min(12, Math.round(s.gridSize)))
      : def.gridSize;
  const maxHeight =
    typeof s.maxHeight === 'number' && Number.isFinite(s.maxHeight)
      ? Math.max(def.maxHeight, Math.min(12, Math.round(s.maxHeight)))
      : def.maxHeight;

  const cubes: GalleryCube[] = [];
  if (Array.isArray(s.cubes)) {
    const seen = new Set<string>();
    for (const item of s.cubes) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Partial<GalleryCube>;
      if (
        typeof c.x !== 'number' ||
        typeof c.y !== 'number' ||
        typeof c.z !== 'number' ||
        !Number.isFinite(c.x) ||
        !Number.isFinite(c.y) ||
        !Number.isFinite(c.z)
      ) {
        continue;
      }
      const x = Math.round(c.x);
      const y = Math.round(c.y);
      const z = Math.round(c.z);
      if (x < 0 || x >= gridSize || y < 0 || y >= gridSize || z < 0 || z >= maxHeight) continue;
      const key = `${x},${y},${z}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const color = typeof c.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : '#4ade80';
      cubes.push({ x, y, z, color });
    }
  }
  return { gridSize, maxHeight, cubes };
}

function hydrateSave(raw: unknown): SaveData {
  const def = createDefaultSave();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<SaveData>;

  const clearedMissions: Record<string, number> = {};
  if (r.clearedMissions && typeof r.clearedMissions === 'object') {
    for (const [k, v] of Object.entries(r.clearedMissions)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clearedMissions[k] = Math.min(3, Math.max(1, Math.round(v)));
      }
    }
  }

  const navians = { ...def.navians };
  if (r.navians && typeof r.navians === 'object') {
    for (const id of Object.keys(def.navians) as IslandId[]) {
      const n = r.navians[id];
      if (n && typeof n === 'object') {
        navians[id] = {
          met: Boolean(n.met),
          firstMetDate: typeof n.firstMetDate === 'string' ? n.firstMetDate : '',
          timesMet: Number.isFinite(n.timesMet) ? Math.max(0, Math.floor(n.timesMet)) : 0,
        };
      }
    }
  }

  const stats = { ...def.stats };
  if (r.stats && typeof r.stats === 'object') {
    for (const m of Object.keys(def.stats) as MissionType[]) {
      const s = r.stats[m];
      if (s && typeof s === 'object') {
        stats[m] = {
          attempts: Number.isFinite(s.attempts) ? Math.max(0, Math.floor(s.attempts)) : 0,
          correct: Number.isFinite(s.correct) ? Math.max(0, Math.floor(s.correct)) : 0,
        };
      }
    }
  }

  const gallery: GalleryWork[] = Array.isArray(r.gallery)
    ? r.gallery.slice(0, 24).filter((w) => w && typeof w.id === 'string' && Array.isArray(w.cubes))
    : [];

  const skills: Record<string, { count: number; firstAt: string }> = {};
  if (r.skills && typeof r.skills === 'object') {
    for (const [k, v] of Object.entries(r.skills)) {
      if (v && typeof v === 'object' && Number.isFinite(v.count)) {
        skills[k] = {
          count: Math.max(0, Math.floor(v.count)),
          firstAt: typeof v.firstAt === 'string' ? v.firstAt : '',
        };
      }
    }
  }

  return {
    version: SCHEMA_VERSION,
    clearedMissions,
    navians,
    gallery,
    sandbox: hydrateSandbox(r.sandbox),
    stats,
    stamps: hydrateStampBook(r.stamps),
    skills,
    tutorialSeen: Boolean(r.tutorialSeen),
    settings: {
      bgmEnabled: r.settings?.bgmEnabled ?? true,
      sfxEnabled: r.settings?.sfxEnabled ?? true,
    },
  };
}

export class SaveManager {
  data: SaveData = createDefaultSave();
  private unsubAutoSave: (() => void) | null = null;

  async init(): Promise<SaveData> {
    try {
      const raw = await loadState<unknown>(STORAGE_KEY, null);
      this.data = hydrateSave(raw);
    } catch {
      this.data = createDefaultSave();
    }
    // Retroactively grant any stamps already earned by returning players
    this.evaluateStamps(true);
    this.unsubAutoSave = registerAutoSave(() => ({ [STORAGE_KEY]: this.data }), { intervalMs: 12000 });
    return this.data;
  }

  async persist(): Promise<void> {
    try {
      await saveState(STORAGE_KEY, this.data);
    } catch {
      // ignore quota/sandbox errors gracefully
    }
  }

  async resetAll(): Promise<void> {
    this.data = createDefaultSave();
    try {
      await deleteState(STORAGE_KEY);
      await saveState(STORAGE_KEY, this.data);
    } catch {
      // ignore
    }
  }

  getIslandRestorationPct(islandId: IslandId): number {
    const island = ISLANDS.find((i) => i.id === islandId);
    if (!island || island.missions.length === 0) return 0;
    let cleared = 0;
    for (const m of island.missions) {
      if ((this.data.clearedMissions[m.id] ?? 0) > 0) cleared++;
    }
    return Math.round((cleared / island.missions.length) * 100);
  }

  getTotalStars(): number {
    return Object.values(this.data.clearedMissions).reduce((sum, s) => sum + s, 0);
  }

  getTotalClearedCount(): number {
    return Object.values(this.data.clearedMissions).filter((s) => s > 0).length;
  }

  getTotalCorrectCount(): number {
    return Object.values(this.data.stats).reduce((sum, st) => sum + st.correct, 0);
  }

  getDistinctClearedMissionTypesCount(): number {
    const types = new Set<MissionType>();
    for (const [mType, st] of Object.entries(this.data.stats) as Array<[MissionType, { correct: number }]>) {
      if (st.correct > 0) types.add(mType);
    }
    for (const isl of ISLANDS) {
      for (const m of isl.missions) {
        if ((this.data.clearedMissions[m.id] ?? 0) > 0) {
          types.add(m.missionType);
        }
      }
    }
    return types.size;
  }

  getMaxIslandRestorationPct(): number {
    let best = 0;
    for (const isl of ISLANDS) {
      best = Math.max(best, this.getIslandRestorationPct(isl.id));
    }
    return best;
  }

  getMetNavianCount(): number {
    return Object.values(this.data.navians).filter((n) => n.met).length;
  }

  getOverallRestorationPct(): number {
    const sum = ISLANDS.reduce((acc, isl) => acc + this.getIslandRestorationPct(isl.id), 0);
    return Math.round(sum / ISLANDS.length);
  }

  getFullIslandCount(): number {
    let count = 0;
    for (const isl of ISLANDS) {
      if (this.getIslandRestorationPct(isl.id) >= 100) count++;
    }
    return count;
  }

  getStampProgressContext(): StampProgressContext {
    return {
      totalClears: Math.max(this.getTotalClearedCount(), this.getTotalCorrectCount()),
      maxIslandPct: this.getMaxIslandRestorationPct(),
      fullIslandCount: this.getFullIslandCount(),
      distinctMissionTypes: this.getDistinctClearedMissionTypesCount(),
      metNavians: this.getMetNavianCount(),
      sandboxCubes: this.getSandboxCubeCount(),
      galleryWorks: this.data.gallery.length,
    };
  }

  evaluateStamps(markUnseen = true): StampDef[] {
    const ctx = this.getStampProgressContext();
    const newlyEarned: StampDef[] = [];
    const today = formatTodayDate();

    for (const st of STAMPS) {
      if (this.data.stamps.earned[st.id]) continue;
      const prog = st.getProgress(ctx);
      if (prog.current >= prog.target) {
        this.data.stamps.earned[st.id] = { earnedAt: today };
        if (markUnseen && !this.data.stamps.unseen.includes(st.id)) {
          this.data.stamps.unseen.push(st.id);
        }
        newlyEarned.push(st);
      }
    }

    if (newlyEarned.length > 0) {
      void this.persist();
    }
    return newlyEarned;
  }

  getEarnedStampCount(): number {
    return Object.keys(this.data.stamps.earned).length;
  }

  getUnclaimedRewardCount(): number {
    const earnedCount = this.getEarnedStampCount();
    let count = 0;
    for (const rw of STAMP_MILESTONE_REWARDS) {
      if (earnedCount >= rw.requiredStamps && !this.data.stamps.claimedRewards.includes(rw.id)) {
        count++;
      }
    }
    return count;
  }

  getStampBadgeCount(): number {
    return this.data.stamps.unseen.length + this.getUnclaimedRewardCount();
  }

  markAllStampsSeen(): void {
    if (this.data.stamps.unseen.length === 0) return;
    this.data.stamps.unseen = [];
    void this.persist();
  }

  claimStampReward(rewardId: string): StampMilestoneRewardDef | null {
    const rw = STAMP_MILESTONE_REWARDS.find((r) => r.id === rewardId);
    if (!rw) return null;
    if (this.getEarnedStampCount() < rw.requiredStamps) return null;
    if (this.data.stamps.claimedRewards.includes(rewardId)) return null;

    this.data.stamps.claimedRewards.push(rewardId);
    this.data.stamps.activeTitle = rw.titleBadge;
    void this.persist();
    return rw;
  }

  setActiveTitle(title: string): void {
    this.data.stamps.activeTitle = title;
    void this.persist();
  }

  getBonusSandboxCap(): number {
    return getBonusSandboxCapFromRewards(this.data.stamps.claimedRewards);
  }

  recordMissionResult(
    islandId: IslandId,
    missionId: string | null,
    missionType: MissionType,
    isCorrect: boolean,
    stars = 3,
  ): { isNewNavian: boolean; prevPct: number; newPct: number } {
    const prevPct = this.getIslandRestorationPct(islandId);
    this.data.stats[missionType].attempts += 1;

    if (!isCorrect) {
      void this.persist();
      return { isNewNavian: false, prevPct, newPct: prevPct };
    }

    this.data.stats[missionType].correct += 1;
    if (missionId) {
      const prevStars = this.data.clearedMissions[missionId] ?? 0;
      this.data.clearedMissions[missionId] = Math.max(prevStars, stars);
    }

    const nav = this.data.navians[islandId];
    const isNewNavian = !nav.met;
    nav.met = true;
    nav.timesMet += 1;
    if (!nav.firstMetDate) {
      nav.firstMetDate = formatTodayDate();
    }

    const newPct = this.getIslandRestorationPct(islandId);
    void this.persist();
    return { isNewNavian, prevPct, newPct };
  }

  saveGalleryWork(work: GalleryWork): void {
    const idx = this.data.gallery.findIndex((w) => w.id === work.id);
    if (idx >= 0) {
      this.data.gallery[idx] = work;
    } else {
      this.data.gallery.unshift(work);
      if (this.data.gallery.length > 24) this.data.gallery.pop();
    }
    void this.persist();
  }

  recordSkill(skillId: string): void {
    const cur = this.data.skills[skillId];
    if (cur) {
      cur.count += 1;
    } else {
      this.data.skills[skillId] = { count: 1, firstAt: formatTodayDate() };
    }
    void this.persist();
  }

  markTutorialSeen(): void {
    if (!this.data.tutorialSeen) {
      this.data.tutorialSeen = true;
      void this.persist();
    }
  }

  toggleGalleryFavorite(id: string): void {
    const w = this.data.gallery.find((g) => g.id === id);
    if (w) {
      w.favorite = !w.favorite;
      void this.persist();
    }
  }

  deleteGalleryWork(id: string): void {
    this.data.gallery = this.data.gallery.filter((w) => w.id !== id);
    void this.persist();
  }

  saveSandboxData(sandbox: SandboxIslandData): void {
    this.data.sandbox = {
      gridSize: sandbox.gridSize,
      maxHeight: sandbox.maxHeight,
      cubes: sandbox.cubes.map((c) => ({ x: c.x, y: c.y, z: c.z, color: c.color })),
    };
    void this.persist();
  }

  getSandboxCubeCount(): number {
    return this.data.sandbox.cubes.length;
  }

  dispose(): void {
    this.unsubAutoSave?.();
    this.unsubAutoSave = null;
  }
}
