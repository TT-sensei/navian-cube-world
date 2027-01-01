import { LEVEL_INFO } from './data';
import type {
  ConstraintCheck,
  GeneratedQuestion,
  MissionType,
  ProjectionDir,
  ViewPreset,
  VoxelStructure,
} from './types';
import {
  cloneStructure,
  computeBackProjection,
  computeProjection,
  createEmptyStructure,
  findDiffCells,
  getColumnsAtLeastHeight,
  getExactHeightColumnCount,
  getLayerCubeCount,
  getMaxHeight,
  getTallestColumnCount,
  getTotalCubes,
  getVisibleAndHiddenCounts,
  gridsEqual,
  isAnyYRotationEqual,
  isFrontStaircase,
  isHorizontallySymmetric,
  isTopLShape,
  isTopUShape,
  mirrorStructureX,
  rotateStructureY,
  structureSignature,
  structuresEqual,
} from './voxel-math';

// Anti-repeat history: prevents repeating the same structure, shape archetype, or question mode consecutively
const recentSignatures: string[] = [];
const lastPatternByMission = new Map<string, string>();
const lastModeByMission = new Map<string, string>();

function rememberSignature(sig: string): void {
  recentSignatures.push(sig);
  if (recentSignatures.length > 48) recentSignatures.shift();
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickAvoiding<T extends string>(arr: readonly T[], key: string): T {
  const last = lastModeByMission.get(key);
  const filtered = arr.length > 1 && last ? arr.filter((item) => item !== last) : arr;
  const chosen = pick(filtered.length > 0 ? filtered : arr);
  lastModeByMission.set(key, chosen);
  return chosen;
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getLevelDims(level: number): { w: number; d: number; h: number } {
  const clamped = Math.max(1, Math.min(7, level));
  const info = LEVEL_INFO[clamped - 1];
  return { w: info.maxW, d: info.maxD, h: info.maxH };
}

type ShapeArchetype =
  | 'l-shape'
  | 'stairs'
  | 'arch-gate'
  | 'courtyard'
  | 'twin-towers'
  | 'stepped-pyramid'
  | 'zigzag'
  | 't-shape'
  | 'plus-cross'
  | 'corner-castle'
  | 'bridge-ridge'
  | 'organic-walk';

const ARCHETYPE_LABEL_JA: Partial<Record<ShapeArchetype, string>> = {
  'l-shape': 'L字のとりで',
  stairs: 'だんだん階段',
  'arch-gate': 'ふたごの門',
  courtyard: '中庭のあるおしろ',
  'twin-towers': 'ツインタワー',
  'stepped-pyramid': 'ピラミッド',
  zigzag: 'ジグザグの道',
  't-shape': 'T字のステージ',
  'plus-cross': '十字の神殿',
  'corner-castle': 'かどのおしろ',
  'bridge-ridge': 'でこぼこ橋',
};

function clampH(v: number, h: number): number {
  return Math.max(0, Math.min(h, Math.round(v)));
}

/**
 * Builds a structured architectural 3D voxel shape from one of 12 distinct archetypes,
 * then applies random 90-degree rotations and optional mirroring for huge visual variety.
 */
function buildArchetypeStructure(archetype: ShapeArchetype, w: number, d: number, h: number): VoxelStructure {
  let s = createEmptyStructure(w, d, h);

  if (archetype === 'l-shape') {
    const armX = randInt(Math.min(2, w), w);
    const armY = randInt(Math.min(2, d), d);
    const stepped = Math.random() < 0.55;
    for (let x = 0; x < armX; x++) {
      s.heights[0][x] = clampH(stepped ? Math.max(1, h - x) : randInt(1, h), h);
    }
    for (let y = 1; y < armY; y++) {
      s.heights[y][0] = clampH(stepped ? Math.max(1, h - y) : randInt(1, Math.max(1, h - 1)), h);
    }
  } else if (archetype === 'stairs') {
    const rows = randInt(1, Math.min(d, 3));
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < w; x++) {
        const stepH = Math.min(h, Math.max(1, Math.ceil(((x + 1) / w) * h) - (y > 0 && Math.random() < 0.4 ? 1 : 0)));
        s.heights[y][x] = clampH(stepH, h);
      }
    }
  } else if (archetype === 'arch-gate' && w >= 3) {
    // Two tall pillars connected by a lower central causeway/stepped ridge
    const row = randInt(0, Math.max(0, d - 2));
    s.heights[row][0] = h;
    s.heights[row][w - 1] = Math.max(2, h - (Math.random() < 0.4 ? 1 : 0));
    for (let x = 1; x < w - 1; x++) {
      s.heights[row][x] = 1;
    }
    if (d >= 2) {
      s.heights[row + 1][0] = Math.max(1, h - 1);
      if (Math.random() < 0.7) s.heights[row + 1][w - 1] = Math.max(1, h - 1);
    }
  } else if (archetype === 'courtyard' && w >= 3 && d >= 3) {
    // U-shaped or hollow courtyard fortress with an open center bay
    for (let x = 0; x < w; x++) {
      s.heights[0][x] = clampH(randInt(1, h), h);
    }
    for (let y = 1; y < d; y++) {
      s.heights[y][0] = clampH(randInt(1, Math.max(1, h - 1)), h);
      s.heights[y][w - 1] = clampH(randInt(1, h), h);
    }
    if (Math.random() < 0.4 && w >= 4) {
      s.heights[d - 1][1] = 1;
    }
  } else if (archetype === 'twin-towers') {
    // Two distinct towers of different heights joined by a low courtyard walkway
    s.heights[0][0] = h;
    s.heights[d - 1][w - 1] = Math.max(2, h - (Math.random() < 0.6 ? 1 : 0));
    for (let x = 0; x < w; x++) {
      if (s.heights[0][x] === 0 && (x === 1 || Math.random() < 0.65)) s.heights[0][x] = 1;
    }
    for (let y = 1; y < d; y++) {
      if (s.heights[y][w - 1] === 0) s.heights[y][w - 1] = randInt(1, Math.max(1, h - 1));
    }
  } else if (archetype === 'stepped-pyramid' && w >= 3 && d >= 3) {
    const cx = Math.floor(w / 2);
    const cy = Math.floor(d / 2);
    for (let y = 0; y < d; y++) {
      for (let x = 0; x < w; x++) {
        const dist = Math.max(Math.abs(x - cx), Math.abs(y - cy));
        const val = Math.max(0, h - dist);
        if (val > 0) s.heights[y][x] = val;
      }
    }
    // Add slight asymmetry on one corner so views are distinguishable
    if (Math.random() < 0.65) {
      s.heights[0][0] = clampH(s.heights[0][0] + 1, h);
    }
  } else if (archetype === 'zigzag' && w >= 3 && d >= 2) {
    // S/Z-shaped winding path with rising and dipping elevations
    const midX = Math.floor(w / 2);
    for (let x = 0; x <= midX; x++) {
      s.heights[0][x] = clampH(1 + (x % h), h);
    }
    for (let y = 0; y < d; y++) {
      s.heights[y][midX] = clampH(Math.max(1, h - (y % 2)), h);
    }
    for (let x = midX; x < w; x++) {
      s.heights[d - 1][x] = clampH(randInt(1, h), h);
    }
  } else if (archetype === 't-shape' && w >= 3 && d >= 2) {
    const midX = Math.floor(w / 2);
    for (let x = 0; x < w; x++) {
      s.heights[0][x] = clampH(x === midX ? h : randInt(1, Math.max(1, h - 1)), h);
    }
    for (let y = 1; y < d; y++) {
      s.heights[y][midX] = clampH(Math.max(1, h - y), h);
    }
  } else if (archetype === 'plus-cross' && w >= 3 && d >= 3) {
    const cx = Math.floor(w / 2);
    const cy = Math.floor(d / 2);
    for (let x = 0; x < w; x++) s.heights[cy][x] = clampH(x === cx ? h : randInt(1, Math.max(1, h - 1)), h);
    for (let y = 0; y < d; y++) s.heights[y][cx] = clampH(y === cy ? h : randInt(1, Math.max(1, h - 1)), h);
  } else if (archetype === 'corner-castle') {
    // Tall corner keep descending diagonally toward the opposite corner
    for (let y = 0; y < d; y++) {
      for (let x = 0; x < w; x++) {
        const dist = x + y;
        if (dist <= Math.max(w, d) - 1) {
          s.heights[y][x] = clampH(Math.max(1, h - Math.floor(dist * 0.7)), h);
        }
      }
    }
  } else if (archetype === 'bridge-ridge') {
    // Alternating high-low-high bumpy skyline along a ridge + side buttress
    for (let x = 0; x < w; x++) {
      s.heights[0][x] = x % 2 === 0 ? h : 1;
    }
    if (d >= 2) {
      const bx = randInt(0, w - 1);
      s.heights[1][bx] = clampH(randInt(1, h), h);
      if (w >= 3) s.heights[1][(bx + 1) % w] = 1;
    }
  } else {
    // Organic connected walk
    const targetCells = randInt(
      Math.min(w * d, Math.max(2, Math.floor(w * d * 0.42))),
      Math.min(w * d, Math.max(3, Math.ceil(w * d * 0.82))),
    );
    const visited = new Set<string>();
    const startX = randInt(0, w - 1);
    const startY = randInt(0, d - 1);
    const frontier: Array<[number, number]> = [[startX, startY]];
    visited.add(`${startX},${startY}`);
    const cells: Array<[number, number]> = [];

    while (cells.length < targetCells && frontier.length > 0) {
      const idx = randInt(0, frontier.length - 1);
      const [cx, cy] = frontier.splice(idx, 1)[0];
      cells.push([cx, cy]);
      for (const [nx, ny] of [
        [cx + 1, cy],
        [cx - 1, cy],
        [cx, cy + 1],
        [cx, cy - 1],
      ]) {
        if (nx >= 0 && nx < w && ny >= 0 && ny < d && !visited.has(`${nx},${ny}`)) {
          visited.add(`${nx},${ny}`);
          frontier.push([nx, ny]);
        }
      }
    }
    for (const [x, y] of cells) {
      s.heights[y][x] = randInt(1, h);
    }
  }

  // Randomly rotate & mirror (for square grids) so every archetype yields 4..8 distinct orientations
  if (w === d) {
    s = rotateStructureY(s, randInt(0, 3));
  }
  if (Math.random() < 0.5) {
    s = mirrorStructureX(s);
  }
  return s;
}

/**
 * Generates a connected, pedagogically clean 3D voxel structure with rich architectural variety
 * and anti-repeat protection.
 */
function generateValidStructure(
  level: number,
  opts?: {
    missionKey?: string;
    requireHidden?: boolean;
    minCubes?: number;
    maxCubes?: number;
    asymmetric?: boolean;
    preferredArchetypes?: ShapeArchetype[];
  },
): { structure: VoxelStructure; archetype: ShapeArchetype } {
  const { w, d, h } = getLevelDims(level);
  const minCubes = opts?.minCubes ?? Math.max(3, level + 2);
  const maxCubes = opts?.maxCubes ?? Math.min(w * d * h - 1, level * 4 + 6);

  const defaultPool: ShapeArchetype[] =
    w <= 2
      ? ['l-shape', 'stairs', 'corner-castle', 'twin-towers', 'organic-walk']
      : [
          'l-shape',
          'stairs',
          'arch-gate',
          'courtyard',
          'twin-towers',
          'stepped-pyramid',
          'zigzag',
          't-shape',
          'plus-cross',
          'corner-castle',
          'bridge-ridge',
          'organic-walk',
        ];
  const pool = opts?.preferredArchetypes ?? defaultPool;
  const missionKey = opts?.missionKey ?? 'global';
  const lastArch = lastPatternByMission.get(missionKey);

  for (let attempt = 0; attempt < 96; attempt++) {
    const candidates = attempt < 40 && lastArch && pool.length > 1 ? pool.filter((p) => p !== lastArch) : pool;
    const archetype = pick(candidates);
    const s = buildArchetypeStructure(archetype, w, d, h);

    if (opts?.requireHidden) {
      // Ensure at least one hidden cube in the default front-right-top view
      s.heights[0][0] = Math.max(2, Math.min(h, Math.max(s.heights[0][0], 2)));
      if (w > 1) s.heights[0][1] = Math.max(1, s.heights[0][1]);
      if (d > 1) s.heights[1][0] = Math.max(1, s.heights[1][0]);
      if (w > 1 && d > 1) s.heights[1][1] = Math.max(1, s.heights[1][1]);
    }

    const total = getTotalCubes(s);
    if (total < minCubes || total > maxCubes) continue;
    if (getMaxHeight(s) < Math.min(2, h)) continue;

    if (opts?.requireHidden) {
      const { hidden } = getVisibleAndHiddenCounts(s);
      if (hidden < 1) continue;
    }

    if (opts?.asymmetric) {
      const f = computeProjection(s, 'front');
      const r = computeProjection(s, 'right');
      const l = computeProjection(s, 'left');
      const b = computeBackProjection(s);
      if (gridsEqual(f, r) || gridsEqual(f, l) || gridsEqual(f, b)) continue;
    }

    const sig = structureSignature(s);
    if (recentSignatures.includes(sig) && attempt < 72) continue;
    rememberSignature(sig);
    lastPatternByMission.set(missionKey, archetype);
    return { structure: s, archetype };
  }

  // Fallback guaranteed valid structure
  const fallback = createEmptyStructure(w, d, h);
  fallback.heights[0][0] = h;
  if (w > 1) fallback.heights[0][1] = Math.max(1, h - 1);
  if (d > 1) fallback.heights[1][0] = 1;
  if (w > 1 && d > 1) fallback.heights[1][1] = 1;
  return { structure: fallback, archetype: 'corner-castle' };
}

function buildNumberChoices(correct: number): number[] {
  const set = new Set<number>([correct]);
  const offsets = [-3, -2, -1, 1, 2, 3, 4, -4];
  for (const off of shuffle(offsets)) {
    if (set.size >= 6) break;
    const candidate = correct + off;
    if (candidate >= 0) set.add(candidate);
  }
  while (set.size < 6) {
    set.add(correct + set.size);
  }
  return Array.from(set).sort((a, b) => a - b);
}

/** MISSION 01: キューブカウント (8 distinct counting angles!) */
function genCountQuestion(level: number): GeneratedQuestion {
  type CountMode = 'total' | 'visible' | 'hidden' | 'layer' | 'heightCol' | 'tallestCols' | 'topLayer' | 'atLeast2' | 'maxHeight';
  const modes: CountMode[] =
    level === 1
      ? ['total', 'layer', 'heightCol', 'topLayer']
      : level === 2
        ? ['total', 'hidden', 'layer', 'heightCol', 'tallestCols', 'topLayer', 'atLeast2', 'maxHeight']
        : ['total', 'visible', 'hidden', 'hidden', 'layer', 'heightCol', 'tallestCols', 'topLayer', 'atLeast2', 'maxHeight'];

  let mode = pickAvoiding(modes, 'count-mode');
  const askHidden = mode === 'hidden' || (level >= 2 && Math.random() < 0.4);
  const { structure: s } = generateValidStructure(level, {
    missionKey: 'count',
    requireHidden: askHidden,
  });
  const { visible, hidden, total } = getVisibleAndHiddenCounts(s);

  if (mode === 'hidden' && hidden === 0) mode = 'total';

  let promptText = '';
  let hintText = '';
  let correctNumber = total;
  const maxH = getMaxHeight(s);

  if (mode === 'total') {
    correctNumber = total;
    promptText = 'この立体には、キューブが ぜんぶで なんこ つかわれているかな？';
    hintText = '下の段にも、かくれて見えないキューブがあるかもしれないよ！立体をまわして確認しよう！';
  } else if (mode === 'visible') {
    correctNumber = visible;
    promptText = 'さいしょの向き（リセット視点）から 見えているキューブは なんこかな？';
    hintText = 'リセットボタンを押して、前・右・上から 少しでも見えているキューブを数えてみよう！';
  } else if (mode === 'hidden') {
    correctNumber = hidden;
    promptText = 'さいしょの向きから かくれて見えないキューブは なんこあるかな？';
    hintText = '高い列のうしろや下の段に かくれているよ！横やうしろに回して確かめてみよう！';
  } else if (mode === 'layer') {
    const layer = randInt(1, maxH);
    correctNumber = getLayerCubeCount(s, layer);
    promptText = `下から ${layer}だん目 にあるキューブは なんこかな？`;
    hintText = `「横」や「上」から見て、${layer}だん目の高さまであるマスを数えてみよう！`;
  } else if (mode === 'topLayer') {
    correctNumber = getLayerCubeCount(s, maxH);
    promptText = `いちばん上の段（${maxH}だん目）にあるキューブは なんこかな？`;
    hintText = '「正面」や「横」から見て、いちばん高いところにあるキューブだけを数えてみよう！';
  } else if (mode === 'tallestCols') {
    correctNumber = getTallestColumnCount(s);
    promptText = `いちばん高い柱（高さ ${maxH}だん）は ぜんぶで なん本あるかな？`;
    hintText = '立体をぐるっと回して、いちばん高い場所がいくつあるか見くらべよう！';
  } else if (mode === 'atLeast2') {
    const minH = Math.min(2, maxH);
    correctNumber = getColumnsAtLeastHeight(s, minH);
    promptText = `高さが ${minH}だん以上 つまれている場所は いくつあるかな？`;
    hintText = `1だんだけの場所はのぞいて、${minH}だん以上に積み上がっているマスを数えよう！`;
  } else if (mode === 'maxHeight') {
    correctNumber = maxH;
    promptText = 'この立体は、いちばん高いところで 何だん あるかな？';
    hintText = '横から見てみよう。いちばん高い柱を、下から上まで数えてみよう！';
  } else {
    const targetH = randInt(1, maxH);
    correctNumber = getExactHeightColumnCount(s, targetH);
    promptText = `高さが ちょうど ${targetH}だん の場所は いくつあるかな？`;
    hintText = 'それぞれのマスが何だん積み上がっているか、正面や横からくらべてみよう！';
  }

  return {
    missionType: 'count',
    level,
    promptText,
    hintText,
    structure: s,
    correctNumber,
    countMode: mode,
    numberChoices: buildNumberChoices(correctNumber),
  };
}

/** MISSION 02: トップビュー */
function genTopViewQuestion(level: number): GeneratedQuestion {
  const { structure: s } = generateValidStructure(level, { missionKey: 'top-view' });
  const dirs: ProjectionDir[] =
    level === 1 ? ['top'] : level === 2 ? ['top', 'front', 'right'] : ['top', 'front', 'right', 'left'];
  const dir = pickAvoiding(dirs, 'top-view-dir');
  const dirLabel: Record<ProjectionDir, string> = {
    top: '真上（上から）',
    front: '正面（前から）',
    right: '右（右側面）',
    left: '左（左側面）',
  };

  const correctGrid = computeProjection(s, dir);
  const drawMode = level >= 3;

  // Build 4 distinct grid choices for selection mode
  const choices: boolean[][][] = [correctGrid];
  const rows = correctGrid.length;
  const cols = correctGrid[0].length;

  for (let attempt = 0; attempt < 120 && choices.length < 4; attempt++) {
    const mutated = correctGrid.map((r) => [...r]);
    const flips = randInt(1, 2);
    for (let f = 0; f < flips; f++) {
      const rr = randInt(0, rows - 1);
      const cc = randInt(0, cols - 1);
      mutated[rr][cc] = !mutated[rr][cc];
    }
    if (dir !== 'top') {
      for (let c = 0; c < cols; c++) {
        let seenFilled = false;
        for (let r = 0; r < rows; r++) {
          if (mutated[r][c]) seenFilled = true;
          else if (seenFilled) mutated[r][c] = true;
        }
      }
    }
    if (!choices.some((g) => gridsEqual(g, mutated))) {
      choices.push(mutated);
    }
  }

  return {
    missionType: 'top-view',
    level,
    promptText: drawMode
      ? `この立体を「${dirLabel[dir]}」から見た形を、下のマスをタップしてつくろう！`
      : `この立体を「${dirLabel[dir]}」から見た形は どれかな？`,
    hintText: `「${dirLabel[dir]}」の視点ボタンをおして、見える形をじっくり見くらべてみよう！`,
    structure: s,
    projectionDir: dir,
    correctGrid,
    gridChoices: shuffle(choices),
    drawMode,
  };
}

/** MISSION 03: ビルドチャレンジ */
function genBuildQuestion(level: number): GeneratedQuestion {
  const effectiveLevel = Math.min(level, 5);
  const { structure: s, archetype } = generateValidStructure(effectiveLevel, {
    missionKey: 'build',
    minCubes: Math.max(3, effectiveLevel + 1),
    maxCubes: Math.min(18, effectiveLevel * 3 + 5),
  });
  const shapeName = ARCHETYPE_LABEL_JA[archetype];
  const promptText = shapeName
    ? `左のおてほん「${shapeName}」と おなじ立体を、右のマスをタップしてつくろう！`
    : '左のおてほんと おなじ立体を、右のマスをタップしてつくろう！';

  return {
    missionType: 'build',
    level,
    promptText,
    hintText: '同じマスをもういちどタップすると高くなるよ！いろんな方向から見くらべよう！',
    structure: s,
    gridSize: Math.max(s.width, s.depth),
  };
}

/** MISSION 04: ビューチェンジ */
function genViewChangeQuestion(level: number): GeneratedQuestion {
  const { structure: s } = generateValidStructure(Math.max(2, level), {
    missionKey: 'view-change',
    asymmetric: true,
    preferredArchetypes: ['l-shape', 'stairs', 'zigzag', 'corner-castle', 'twin-towers', 'bridge-ridge', 'organic-walk'],
  });
  const views: Array<Exclude<ViewPreset, 'reset'>> =
    level <= 2 ? ['top', 'front', 'right'] : ['top', 'front', 'right', 'left', 'back'];
  const targetView = pickAvoiding(views, 'view-change-dir');

  const correctGrid =
    targetView === 'back' ? computeBackProjection(s) : computeProjection(s, targetView);

  return {
    missionType: 'view-change',
    level,
    promptText: '立体をくるくる回して、下の図と おなじ見え方になる向きを さがそう！',
    hintText: '指でドラッグしたり、下の視点ボタンを使って、図とぴったり同じ形になる向きを見つけてね！',
    structure: s,
    targetView,
    correctGrid,
  };
}

/** MISSION 05: キューブさがし */
function genFindDifferenceQuestion(level: number): GeneratedQuestion {
  const effectiveLevel = Math.min(level, 5);
  const { structure: sA } = generateValidStructure(effectiveLevel, { missionKey: 'find-difference' });
  const sB = cloneStructure(sA);
  const numDiffs = level >= 5 ? 3 : level >= 4 ? 2 : 1;

  const allCoords: Array<[number, number]> = [];
  for (let y = 0; y < sA.depth; y++) {
    for (let x = 0; x < sA.width; x++) {
      allCoords.push([x, y]);
    }
  }
  const picked = shuffle(allCoords).slice(0, numDiffs);
  for (const [x, y] of picked) {
    const cur = sB.heights[y][x];
    if (cur === 0) {
      sB.heights[y][x] = 1;
    } else if (cur >= sB.maxHeight) {
      sB.heights[y][x] = cur - 1;
    } else {
      sB.heights[y][x] = Math.random() < 0.5 ? cur + 1 : cur - 1;
    }
  }

  const diffCells = findDiffCells(sA, sB);

  return {
    missionType: 'find-difference',
    level,
    promptText: `左と右の立体をくらべて、ちがう場所を ${diffCells.length}か所 タップしよう！`,
    hintText: '立体を回して、上・正面・横から高さやキューブの位置をくらべてみよう！',
    structure: sA,
    structureB: sB,
    diffCells,
  };
}

/** MISSION 06: 建築ミッション (7 distinct spatial constraint blueprints, always guaranteed solvable via witness) */
function genConstructionQuestion(level: number): GeneratedQuestion {
  const gridSize = level <= 3 ? 3 : 4;
  const maxH = level <= 2 ? 2 : level <= 4 ? 3 : 4;

  type ConstructionBlueprint =
    | 'l-shape'
    | 'stairs'
    | 'symmetric'
    | 'twin-towers'
    | 'u-courtyard'
    | 'layer-count'
    | 'footprint';

  const pool: ConstructionBlueprint[] =
    level <= 1
      ? ['footprint', 'symmetric', 'layer-count']
      : level === 2
        ? ['l-shape', 'symmetric', 'twin-towers', 'footprint', 'layer-count']
        : ['l-shape', 'stairs', 'symmetric', 'twin-towers', 'u-courtyard', 'layer-count', 'footprint'];

  const blueprint = pickAvoiding(pool, 'construction-bp');
  const witness = createEmptyStructure(gridSize, gridSize, maxH);

  if (blueprint === 'l-shape') {
    const armLen = Math.min(gridSize, 3);
    for (let x = 0; x < armLen; x++) witness.heights[0][x] = randInt(1, maxH);
    for (let y = 1; y < armLen; y++) witness.heights[y][0] = randInt(1, Math.max(1, maxH - 1));
    witness.heights[0][0] = maxH;
  } else if (blueprint === 'stairs') {
    const steps = Math.min(gridSize, maxH);
    for (let x = 0; x < steps; x++) {
      witness.heights[0][x] = x + 1;
      if (Math.random() < 0.55) witness.heights[1][x] = Math.max(1, x);
    }
  } else if (blueprint === 'symmetric') {
    const halfCols = Math.ceil(gridSize / 2);
    for (let y = 0; y < Math.min(2, gridSize); y++) {
      for (let x = 0; x < halfCols; x++) {
        const val = y === 0 ? randInt(1, maxH) : Math.random() < 0.55 ? randInt(1, Math.max(1, maxH - 1)) : 0;
        witness.heights[y][x] = val;
        witness.heights[y][gridSize - 1 - x] = val;
      }
    }
    witness.heights[0][0] = maxH;
    witness.heights[0][gridSize - 1] = maxH;
  } else if (blueprint === 'twin-towers') {
    witness.heights[0][0] = maxH;
    witness.heights[0][gridSize - 1] = maxH;
    for (let x = 1; x < gridSize - 1; x++) witness.heights[0][x] = 1;
    witness.heights[1][0] = Math.max(1, maxH - 1);
  } else if (blueprint === 'u-courtyard') {
    for (let x = 0; x < 3; x++) witness.heights[0][x] = randInt(1, maxH);
    witness.heights[1][0] = randInt(1, Math.max(1, maxH - 1));
    witness.heights[1][2] = randInt(1, Math.max(1, maxH - 1));
    witness.heights[0][1] = maxH;
  } else {
    const count = randInt(3, gridSize + 3);
    for (let i = 0; i < count; i++) {
      witness.heights[randInt(0, gridSize - 1)][randInt(0, gridSize - 1)] = randInt(1, maxH);
    }
    witness.heights[0][0] = maxH;
  }

  if (getTotalCubes(witness) < 4) {
    witness.heights[0][0] = maxH;
    witness.heights[0][1] = Math.max(1, witness.heights[0][1]);
    witness.heights[1][0] = Math.max(1, witness.heights[1][0]);
  }

  const actualTotal = getTotalCubes(witness);
  const actualMaxH = getMaxHeight(witness);

  const constraints: ConstraintCheck[] = [
    {
      id: 'total',
      label: `キューブを ぜんぶで ${actualTotal}こ つかう`,
      check: (s) => getTotalCubes(s) === actualTotal,
    },
    {
      id: 'maxH',
      label: `いちばん高い場所を ${actualMaxH}だん にする`,
      check: (s) => getMaxHeight(s) === actualMaxH,
    },
  ];

  if (blueprint === 'l-shape' && isTopLShape(witness)) {
    constraints.push({
      id: 'lshape',
      label: '上から見た形を「L字型」にする',
      check: (s) => isTopLShape(s),
    });
  } else if (blueprint === 'stairs' && isFrontStaircase(witness)) {
    constraints.push({
      id: 'stairs',
      label: '正面から見た形を「かいだん（段々）」にする',
      check: (s) => isFrontStaircase(s),
    });
  } else if (blueprint === 'symmetric' && isHorizontallySymmetric(witness)) {
    constraints.push({
      id: 'symmetric',
      label: '左右対称（かがみのように同じ形）にする',
      check: (s) => isHorizontallySymmetric(s),
    });
  } else if (blueprint === 'twin-towers') {
    const tallestCount = getTallestColumnCount(witness);
    constraints.push({
      id: 'twin',
      label: `いちばん高い柱（${actualMaxH}だん）を ${tallestCount}本 つくる`,
      check: (s) => getMaxHeight(s) === actualMaxH && getTallestColumnCount(s) === tallestCount,
    });
  } else if (blueprint === 'u-courtyard' && isTopUShape(witness)) {
    constraints.push({
      id: 'ushape',
      label: '上から見た形を「コの字（まんなかをあける）」にする',
      check: (s) => isTopUShape(s),
    });
  } else if (blueprint === 'layer-count' && actualMaxH >= 2) {
    const layer2 = getLayerCubeCount(witness, 2);
    constraints.push({
      id: 'layer2',
      label: `2だん目に キューブを ${layer2}こ 置く`,
      check: (s) => getLayerCubeCount(s, 2) === layer2,
    });
  } else {
    const occupied = getLayerCubeCount(witness, 1);
    constraints.push({
      id: 'footprint',
      label: `上から見たときに ${occupied}マス つかう`,
      check: (s) => getLayerCubeCount(s, 1) === occupied,
    });
  }

  return {
    missionType: 'construction',
    level,
    promptText: '下のじょうけんを ぜんぶみたす立体を 自由に建築しよう！',
    hintText: '答えはひとつじゃないよ！チェックが全部みどりになったら「かんせい！」をおそう！',
    structure: witness,
    constraints,
    gridSize,
  };
}

/** MISSION 07: ミラービルド (Left-Right Mirror Symmetry Build) */
function genMirrorBuildQuestion(level: number): GeneratedQuestion {
  const effectiveLevel = Math.min(level, 5);
  const mirrorPool: ShapeArchetype[] = ['l-shape', 'stairs', 'zigzag', 'corner-castle', 'twin-towers', 'bridge-ridge', 'organic-walk'];
  let s = generateValidStructure(effectiveLevel, {
    missionKey: 'mirror-build',
    minCubes: Math.max(3, effectiveLevel + 1),
    maxCubes: Math.min(16, effectiveLevel * 3 + 4),
    preferredArchetypes: mirrorPool,
  }).structure;

  for (let attempt = 0; attempt < 24; attempt++) {
    if (!structuresEqual(s, mirrorStructureX(s))) break;
    s = generateValidStructure(effectiveLevel, {
      missionKey: 'mirror-build',
      minCubes: Math.max(3, effectiveLevel + 1),
      maxCubes: Math.min(16, effectiveLevel * 3 + 4),
      preferredArchetypes: mirrorPool,
    }).structure;
  }
  if (structuresEqual(s, mirrorStructureX(s))) {
    s.heights[0][0] = Math.min(s.maxHeight, s.heights[0][0] + 1);
  }

  const target = mirrorStructureX(s);
  return {
    missionType: 'mirror-build',
    level,
    promptText: '左の立体を「かがみ」にうつしたように、左右反対の立体を右につくろう！',
    hintText: 'まんなかの青い「かがみ」に近い場所どうし、遠い場所どうしが同じ高さになるよ！上から見るとわかりやすいよ！',
    structure: s,
    targetStructure: target,
    gridSize: Math.max(s.width, s.depth),
  };
}

/** MISSION 08: パズルはめこみ (6 distinct target silhouettes!) */
function genBlockFitQuestion(level: number): GeneratedQuestion {
  const effectiveLevel = Math.min(level, 5);
  const w = effectiveLevel <= 1 ? 2 : effectiveLevel <= 3 ? 3 : 4;
  const d = effectiveLevel <= 1 ? 2 : effectiveLevel <= 3 ? 3 : 4;
  const maxH = effectiveLevel <= 2 ? 2 : 3;

  type FitSilhouette = 'prism' | 'stepped' | 'pyramid' | 'u-fortress' | 'twin-block' | 'l-monument';
  const silPool: FitSilhouette[] =
    w <= 2 ? ['prism', 'l-monument'] : ['prism', 'stepped', 'pyramid', 'u-fortress', 'twin-block', 'l-monument'];
  const silhouette = pickAvoiding(silPool, 'block-fit-sil');

  const target = createEmptyStructure(w, d, maxH);
  for (let y = 0; y < d; y++) {
    for (let x = 0; x < w; x++) {
      if (silhouette === 'stepped') {
        target.heights[y][x] = Math.max(1, maxH - (y >= d - 1 ? 1 : 0));
      } else if (silhouette === 'pyramid') {
        const cx = (w - 1) / 2;
        const cy = (d - 1) / 2;
        const dist = Math.round(Math.max(Math.abs(x - cx), Math.abs(y - cy)));
        target.heights[y][x] = Math.max(1, maxH - dist);
      } else if (silhouette === 'u-fortress') {
        const isCenterBay = x > 0 && x < w - 1 && y === d - 1;
        target.heights[y][x] = isCenterBay ? 0 : maxH;
      } else if (silhouette === 'twin-block') {
        target.heights[y][x] = x === 0 || x === w - 1 ? maxH : 1;
      } else if (silhouette === 'l-monument') {
        target.heights[y][x] = x === 0 || y === 0 ? maxH : 1;
      } else {
        target.heights[y][x] = maxH;
      }
    }
  }

  // Carve out a connected cavity of missing cubes (2..7 cubes depending on level)
  const base = cloneStructure(target);
  const totalTargetCubes = getTotalCubes(target);
  const missingTarget = Math.min(Math.max(2, totalTargetCubes - 3), Math.max(2, effectiveLevel + 2));
  let removed = 0;
  let cx = randInt(0, w - 1);
  let cy = randInt(0, d - 1);

  for (let step = 0; step < 50 && removed < missingTarget; step++) {
    if (base.heights[cy][cx] > 0) {
      base.heights[cy][cx] -= 1;
      removed++;
    }
    const [dx, dy] = pick([
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [0, 0],
    ] as Array<[number, number]>);
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx >= 0 && nx < w && ny >= 0 && ny < d) {
      cx = nx;
      cy = ny;
    }
  }

  return {
    missionType: 'block-fit',
    level,
    promptText: `光るわくのあいている場所に、キューブを ${removed}こ はめこんで立体を完成させよう！`,
    hintText: '半とうめいに光っている場所にタップでキューブを積もう！いろんな角度から見てすきまがないか確かめてね！',
    structure: base,
    targetStructure: target,
    gridSize: Math.max(w, d),
  };
}

/** MISSION 09: 回転マッチ (3D Rotation Match) */
function genRotationMatchQuestion(level: number): GeneratedQuestion {
  const effectiveLevel = Math.min(level, 5);
  const rotPool: ShapeArchetype[] = ['l-shape', 'stairs', 'zigzag', 'corner-castle', 'twin-towers', 'arch-gate', 'bridge-ridge', 'organic-walk'];
  let base = generateValidStructure(Math.max(2, effectiveLevel), {
    missionKey: 'rotation-match',
    asymmetric: true,
    minCubes: Math.max(4, effectiveLevel + 2),
    maxCubes: Math.min(16, effectiveLevel * 3 + 5),
    preferredArchetypes: rotPool,
  }).structure;

  for (let attempt = 0; attempt < 25; attempt++) {
    const rot90 = rotateStructureY(base, 1);
    const mir = mirrorStructureX(base);
    if (!structuresEqual(base, rot90) && !isAnyYRotationEqual(base, mir)) break;
    base = generateValidStructure(Math.max(2, effectiveLevel), {
      missionKey: 'rotation-match',
      asymmetric: true,
      minCubes: Math.max(4, effectiveLevel + 2),
      maxCubes: Math.min(16, effectiveLevel * 3 + 5),
      preferredArchetypes: rotPool,
    }).structure;
  }

  const correctRot = rotateStructureY(base, pick([1, 2, 3]));
  const distractors: VoxelStructure[] = [];

  const mirCandidate = rotateStructureY(mirrorStructureX(base), pick([0, 1, 2, 3]));
  if (!isAnyYRotationEqual(base, mirCandidate)) {
    distractors.push(mirCandidate);
  }

  for (let attempt = 0; attempt < 80 && distractors.length < 2; attempt++) {
    const mut = rotateStructureY(cloneStructure(base), pick([1, 2, 3]));
    const tweaks = randInt(1, 2);
    for (let t = 0; t < tweaks; t++) {
      const rx = randInt(0, mut.width - 1);
      const ry = randInt(0, mut.depth - 1);
      const cur = mut.heights[ry][rx];
      if (cur === 0) mut.heights[ry][rx] = 1;
      else if (cur >= mut.maxHeight) mut.heights[ry][rx] = cur - 1;
      else mut.heights[ry][rx] = Math.random() < 0.5 ? cur + 1 : cur - 1;
    }
    if (
      getTotalCubes(mut) >= 3 &&
      !isAnyYRotationEqual(base, mut) &&
      !distractors.some((d) => structuresEqual(d, mut))
    ) {
      distractors.push(mut);
    }
  }

  while (distractors.length < 2) {
    const fb = cloneStructure(correctRot);
    fb.heights[0][0] = fb.heights[0][0] > 0 ? fb.heights[0][0] - 1 : 1;
    distractors.push(fb);
  }

  const tagged = shuffle([
    { s: correctRot, ok: true },
    { s: distractors[0], ok: false },
    { s: distractors[1], ok: false },
  ]);

  const correctCandidateIndex = tagged.findIndex((item) => item.ok);

  return {
    missionType: 'rotation-match',
    level,
    promptText: '左の立体を ぐるっと回したときに、まったく同じ形になるのは A・B・C のどれかな？',
    hintText: 'A・B・Cボタンで右の立体をきりかえて、上から見た形や いちばん高い柱の位置をくらべてみよう！',
    structure: base,
    candidateStructures: tagged.map((item) => item.s),
    correctCandidateIndex,
  };
}

export function generateQuestion(missionType: MissionType, level: number): GeneratedQuestion {
  switch (missionType) {
    case 'count':
      return genCountQuestion(level);
    case 'top-view':
      return genTopViewQuestion(level);
    case 'build':
      return genBuildQuestion(level);
    case 'view-change':
      return genViewChangeQuestion(level);
    case 'find-difference':
      return genFindDifferenceQuestion(level);
    case 'construction':
      return genConstructionQuestion(level);
    case 'mirror-build':
      return genMirrorBuildQuestion(level);
    case 'block-fit':
      return genBlockFitQuestion(level);
    case 'rotation-match':
      return genRotationMatchQuestion(level);
  }
}
