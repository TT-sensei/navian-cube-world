export type ScreenMode = 'title' | 'world' | 'play' | 'gallery' | 'sandbox';

export type IslandId = 'fire' | 'water' | 'leaf' | 'light' | 'dark' | 'wind';
export type WorldIslandId = IslandId | 'sandbox';

export type MissionType =
  | 'count'
  | 'top-view'
  | 'build'
  | 'view-change'
  | 'find-difference'
  | 'construction'
  | 'mirror-build'
  | 'block-fit'
  | 'rotation-match';

export type ProjectionDir = 'top' | 'front' | 'right' | 'left';
export type ViewPreset = 'top' | 'front' | 'right' | 'left' | 'back' | 'reset';

export interface VoxelStructure {
  width: number;  // X size
  depth: number;  // Y size (0 = back, depth-1 = front)
  maxHeight: number; // Z max
  /** heights[y][x] = column height (0..maxHeight) */
  heights: number[][];
  /** optional color override per "x,y,z" */
  colors?: Record<string, string>;
}

export interface IslandMissionDef {
  id: string;
  missionType: MissionType;
  title: string;
  subtitle: string;
  defaultLevel: number;
}

export interface IslandDef {
  id: IslandId;
  name: string;
  attrLabel: string;
  focusLabel: string;
  description: string;
  accentColor: string;
  terrainColor: string;
  rockColor: string;
  navianId: IslandId;
  navianName: string;
  navianImg: string;
  landmarkName: string;
  worldPos: [number, number, number];
  missions: IslandMissionDef[];
}

export interface NavianRecord {
  met: boolean;
  firstMetDate: string;
  timesMet: number;
}

export interface GalleryCube {
  x: number;
  y: number;
  z: number;
  color: string;
}

export interface GalleryWork {
  id: string;
  name: string;
  gridSize: number;
  cubes: GalleryCube[];
  updatedAt: string;
  favorite?: boolean;
}

export interface SkillRecord {
  count: number;
  firstAt: string;
}

export interface SandboxIslandData {
  gridSize: number;
  maxHeight: number;
  cubes: GalleryCube[];
}

export interface MissionStat {
  attempts: number;
  correct: number;
}

export interface EarnedStampRecord {
  earnedAt: string;
}

export interface StampBookSaveData {
  earned: Record<string, EarnedStampRecord>;
  unseen: string[];
  claimedRewards: string[];
  activeTitle: string;
}

export interface SaveData {
  version: number;
  clearedMissions: Record<string, number>; // missionId -> best stars (1..3)
  navians: Record<IslandId, NavianRecord>;
  gallery: GalleryWork[];
  sandbox: SandboxIslandData;
  stats: Record<MissionType, MissionStat>;
  stamps: StampBookSaveData;
  skills: Record<string, SkillRecord>;
  tutorialSeen: boolean;
  settings: {
    bgmEnabled: boolean;
    sfxEnabled: boolean;
  };
}

export interface ConstraintCheck {
  id: string;
  label: string;
  check: (s: VoxelStructure) => boolean;
}

export interface GeneratedQuestion {
  missionType: MissionType;
  level: number;
  promptText: string;
  hintText: string;
  structure: VoxelStructure;
  // Mission 01: count
  correctNumber?: number;
  countMode?: string;
  numberChoices?: number[];
  // Mission 02: top-view
  projectionDir?: ProjectionDir;
  correctGrid?: boolean[][];
  gridChoices?: boolean[][][];
  drawMode?: boolean;
  // Mission 04: view-change
  targetView?: Exclude<ViewPreset, 'reset'>;
  // Mission 05: find-difference
  structureB?: VoxelStructure;
  diffCells?: Array<{ x: number; y: number }>;
  // Mission 06: construction
  constraints?: ConstraintCheck[];
  gridSize?: number;
  // Mission 07: mirror-build & Mission 08: block-fit
  targetStructure?: VoxelStructure;
  // Mission 09: rotation-match
  candidateStructures?: VoxelStructure[];
  correctCandidateIndex?: number;
}

export interface GameHandle {
  state: {
    screen: 'title' | 'playing' | 'gameover';
    subscreen: ScreenMode;
    score: number;
    lives: number;
    player: { x: number; y: number; z: number };
    islandId: WorldIslandId | null;
    missionType: MissionType | null;
    totalCleared: number;
    restorationAvg: number;
    sandboxCubeCount: number;
    stampsEarned: number;
    stampsTotal: number;
    stampsUnseen: number;
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  openIsland(id: WorldIslandId): void;
  startMission(islandId: IslandId, missionType: MissionType, level?: number): void;
  openGallery(): void;
  openSandbox(): void;
  openDex(unlockAll?: boolean): void;
  openStamps(unlockDemo?: boolean): void;
  previewStampToast(stampId?: string): void;
  previewClear(islandId: IslandId): void;
  previewRestore(islandId: IslandId, prevPct?: number, newPct?: number): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
