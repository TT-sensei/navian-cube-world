import type { ProjectionDir, VoxelStructure } from './types';

export function createEmptyStructure(width: number, depth: number, maxHeight: number): VoxelStructure {
  const heights: number[][] = [];
  for (let y = 0; y < depth; y++) {
    heights.push(new Array<number>(width).fill(0));
  }
  return { width, depth, maxHeight, heights, colors: {} };
}

export function cloneStructure(s: VoxelStructure): VoxelStructure {
  return {
    width: s.width,
    depth: s.depth,
    maxHeight: s.maxHeight,
    heights: s.heights.map((row) => [...row]),
    colors: s.colors ? { ...s.colors } : {},
  };
}

export function getTotalCubes(s: VoxelStructure): number {
  let total = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      total += s.heights[y][x];
    }
  }
  return total;
}

export function getMaxHeight(s: VoxelStructure): number {
  let m = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.heights[y][x] > m) m = s.heights[y][x];
    }
  }
  return m;
}

/** 1-indexed layer (1 = bottom layer z=0, 2 = z=1, ...) */
export function getLayerCubeCount(s: VoxelStructure, layer1Based: number): number {
  let count = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.heights[y][x] >= layer1Based) count++;
    }
  }
  return count;
}

/** Number of columns with exact height h */
export function getExactHeightColumnCount(s: VoxelStructure, h: number): number {
  let count = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.heights[y][x] === h) count++;
    }
  }
  return count;
}

/**
 * Exact geometric visibility from default front-right-top isometric angle (+X, +Y_up, +Z_front).
 * A cube (x, y, z) is visible iff at least one of its 3 camera-facing neighbors:
 *   right: (x+1, y, z), front: (x, y+1, z), top: (x, y, z+1)
 * is empty (outside grid or height <= z).
 */
export function getVisibleAndHiddenCounts(s: VoxelStructure): { visible: number; hidden: number; total: number } {
  let visible = 0;
  let total = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      const h = s.heights[y][x];
      for (let z = 0; z < h; z++) {
        total++;
        const hasRight = x + 1 < s.width && s.heights[y][x + 1] > z;
        const hasFront = y + 1 < s.depth && s.heights[y + 1][x] > z;
        const hasTop = z + 1 < h;
        if (!hasRight || !hasFront || !hasTop) {
          visible++;
        }
      }
    }
  }
  return { visible, hidden: total - visible, total };
}

/**
 * Orthographic projection grid [row][col] (row 0 = top of 2D diagram).
 * - top: rows = depth (y=0 back at top -> y=depth-1 front at bottom), cols = width (x=0..W-1)
 * - front: looking from +Z toward -Z: cols = x (0..W-1), rows = maxHeight-1 down to 0
 * - right: looking from +X toward -X: cols = front(y=depth-1) on left -> back(y=0) on right
 * - left: looking from -X toward +X: cols = back(y=0) on left -> front(y=depth-1) on right
 */
export function computeProjection(s: VoxelStructure, dir: ProjectionDir): boolean[][] {
  if (dir === 'top') {
    const grid: boolean[][] = [];
    for (let y = 0; y < s.depth; y++) {
      const row: boolean[] = [];
      for (let x = 0; x < s.width; x++) {
        row.push(s.heights[y][x] > 0);
      }
      grid.push(row);
    }
    return grid;
  }

  const H = s.maxHeight;
  if (dir === 'front') {
    const colMax: number[] = [];
    for (let x = 0; x < s.width; x++) {
      let m = 0;
      for (let y = 0; y < s.depth; y++) m = Math.max(m, s.heights[y][x]);
      colMax.push(m);
    }
    const grid: boolean[][] = [];
    for (let z = H - 1; z >= 0; z--) {
      grid.push(colMax.map((m) => z < m));
    }
    return grid;
  }

  if (dir === 'right') {
    const colMax: number[] = [];
    for (let c = 0; c < s.depth; c++) {
      const y = s.depth - 1 - c;
      let m = 0;
      for (let x = 0; x < s.width; x++) m = Math.max(m, s.heights[y][x]);
      colMax.push(m);
    }
    const grid: boolean[][] = [];
    for (let z = H - 1; z >= 0; z--) {
      grid.push(colMax.map((m) => z < m));
    }
    return grid;
  }

  // left
  const colMax: number[] = [];
  for (let y = 0; y < s.depth; y++) {
    let m = 0;
    for (let x = 0; x < s.width; x++) m = Math.max(m, s.heights[y][x]);
    colMax.push(m);
  }
  const grid: boolean[][] = [];
  for (let z = H - 1; z >= 0; z--) {
    grid.push(colMax.map((m) => z < m));
  }
  return grid;
}

export function computeBackProjection(s: VoxelStructure): boolean[][] {
  const H = s.maxHeight;
  const colMax: number[] = [];
  // Looking from -Z toward +Z: x=width-1 is on the left, x=0 on the right
  for (let c = 0; c < s.width; c++) {
    const x = s.width - 1 - c;
    let m = 0;
    for (let y = 0; y < s.depth; y++) m = Math.max(m, s.heights[y][x]);
    colMax.push(m);
  }
  const grid: boolean[][] = [];
  for (let z = H - 1; z >= 0; z--) {
    grid.push(colMax.map((m) => z < m));
  }
  return grid;
}

export function gridsEqual(a: boolean[][], b: boolean[][]): boolean {
  if (a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) return false;
    for (let c = 0; c < a[r].length; c++) {
      if (a[r][c] !== b[r][c]) return false;
    }
  }
  return true;
}

export function structuresEqual(a: VoxelStructure, b: VoxelStructure): boolean {
  if (a.width !== b.width || a.depth !== b.depth) return false;
  for (let y = 0; y < a.depth; y++) {
    for (let x = 0; x < a.width; x++) {
      if (a.heights[y][x] !== b.heights[y][x]) return false;
    }
  }
  return true;
}

export function findDiffCells(a: VoxelStructure, b: VoxelStructure): Array<{ x: number; y: number }> {
  const diffs: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < a.depth; y++) {
    for (let x = 0; x < a.width; x++) {
      if (a.heights[y][x] !== b.heights[y][x]) {
        diffs.push({ x, y });
      }
    }
  }
  return diffs;
}

export function structureSignature(s: VoxelStructure): string {
  return s.heights.map((r) => r.join(',')).join('|');
}

/** Check if front view is a rising staircase (strictly increasing across occupied columns, >= 2 steps) */
export function isFrontStaircase(s: VoxelStructure): boolean {
  const colMax: number[] = [];
  for (let x = 0; x < s.width; x++) {
    let m = 0;
    for (let y = 0; y < s.depth; y++) m = Math.max(m, s.heights[y][x]);
    if (m > 0) colMax.push(m);
  }
  if (colMax.length < 2) return false;
  let asc = true;
  let desc = true;
  for (let i = 1; i < colMax.length; i++) {
    if (colMax[i] <= colMax[i - 1]) asc = false;
    if (colMax[i] >= colMax[i - 1]) desc = false;
  }
  return asc || desc;
}

/** Check if top view forms an L-shape (occupied cells in >=2 rows and >=2 cols, not a full rectangle, connected) */
export function isTopLShape(s: VoxelStructure): boolean {
  const occ: Array<[number, number]> = [];
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.heights[y][x] > 0) occ.push([x, y]);
    }
  }
  if (occ.length < 3) return false;
  let minX = 99, maxX = -1, minY = 99, maxY = -1;
  for (const [x, y] of occ) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const spanW = maxX - minX + 1;
  const spanD = maxY - minY + 1;
  if (spanW < 2 || spanD < 2) return false;
  // Must have exactly one full bar along minX or maxX and one full bar along minY or maxY, and nothing outside those two bars
  const corners: Array<[number, number]> = [
    [minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY],
  ];
  for (const [cx, cy] of corners) {
    let valid = true;
    for (const [x, y] of occ) {
      if (x !== cx && y !== cy) { valid = false; break; }
    }
    if (valid && occ.length === spanW + spanD - 1) return true;
  }
  return false;
}

/** Returns left-right (X-axis) mirror reflection of a voxel structure */
export function mirrorStructureX(s: VoxelStructure): VoxelStructure {
  const out = createEmptyStructure(s.width, s.depth, s.maxHeight);
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      out.heights[y][s.width - 1 - x] = s.heights[y][x];
    }
  }
  return out;
}

/** Rotates a voxel structure clockwise around the Y (vertical) axis by quarterTurns * 90 degrees */
export function rotateStructureY(s: VoxelStructure, quarterTurns: number): VoxelStructure {
  const turns = ((quarterTurns % 4) + 4) % 4;
  let cur = cloneStructure(s);
  for (let t = 0; t < turns; t++) {
    const next = createEmptyStructure(cur.depth, cur.width, cur.maxHeight);
    for (let y = 0; y < cur.depth; y++) {
      for (let x = 0; x < cur.width; x++) {
        next.heights[x][cur.depth - 1 - y] = cur.heights[y][x];
      }
    }
    cur = next;
  }
  return cur;
}

/** Returns true if structure b equals any 0/90/180/270-degree Y-rotation of structure a */
export function isAnyYRotationEqual(a: VoxelStructure, b: VoxelStructure): boolean {
  for (let t = 0; t < 4; t++) {
    if (structuresEqual(rotateStructureY(a, t), b)) return true;
  }
  return false;
}

/** Returns true if structure is left-right mirror symmetric (and has at least 1 cube) */
export function isHorizontallySymmetric(s: VoxelStructure): boolean {
  return getTotalCubes(s) > 0 && structuresEqual(s, mirrorStructureX(s));
}

/** Returns number of columns that reach at least minH cubes */
export function getColumnsAtLeastHeight(s: VoxelStructure, minH: number): number {
  let count = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.heights[y][x] >= minH) count++;
    }
  }
  return count;
}

/** Returns number of columns tied for the maximum height (0 if empty) */
export function getTallestColumnCount(s: VoxelStructure): number {
  const maxH = getMaxHeight(s);
  if (maxH <= 0) return 0;
  return getExactHeightColumnCount(s, maxH);
}

/** Check if top view has a U-shape / open courtyard (at least 5 occupied cells with an empty inner bay) */
export function isTopUShape(s: VoxelStructure): boolean {
  if (s.width < 3 || s.depth < 2) return false;
  let occ = 0;
  for (let y = 0; y < s.depth; y++) {
    for (let x = 0; x < s.width; x++) {
      if (s.heights[y][x] > 0) occ++;
    }
  }
  if (occ < 5) return false;
  // Check any 3x2 or 3x3 U-pattern along back, front, left, or right
  const hasBackU =
    s.heights[0][0] > 0 &&
    s.heights[0][1] > 0 &&
    s.heights[0][2] > 0 &&
    s.heights[1][0] > 0 &&
    s.heights[1][1] === 0 &&
    s.heights[1][2] > 0;
  const hasFrontU =
    s.heights[s.depth - 1][0] > 0 &&
    s.heights[s.depth - 1][1] > 0 &&
    s.heights[s.depth - 1][2] > 0 &&
    s.heights[s.depth - 2][0] > 0 &&
    s.heights[s.depth - 2][1] === 0 &&
    s.heights[s.depth - 2][2] > 0;
  return hasBackU || hasFrontU;
}
