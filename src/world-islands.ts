import * as THREE from 'three';
import type { IslandDef, WorldIslandId } from './types';

export interface IslandAmbientLights {
  fireLight: THREE.PointLight;
  lightIslandLight: THREE.PointLight;
}

export interface WorldIslandBuildResult {
  root: THREE.Group;
  landmarkAnchor: THREE.Vector3;
  navianAnchor: THREE.Vector3;
  hitMeshes: THREE.Object3D[];
  update(dt: number, elapsed: number): void;
}

type IslandMatKind = 'matte' | 'rock' | 'glossy' | 'glow' | 'water' | 'crystal';

interface IslandVoxel {
  x: number;
  y: number;
  z: number;
  color: number;
  mat: IslandMatKind;
}

/** Voxel unit size for grand, spacious world map islands (~7-unit-wide floating landmasses) */
const U = 0.34;

/** Reusable deduplicated 3D voxel builder for island terrain */
class IslandVoxelGrid {
  private map = new Map<string, IslandVoxel>();

  set(x: number, y: number, z: number, color: number, mat: IslandMatKind = 'matte'): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    this.map.set(`${ix},${iy},${iz}`, { x: ix, y: iy, z: iz, color, mat });
  }

  del(x: number, y: number, z: number): void {
    this.map.delete(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
  }

  has(x: number, y: number, z: number): boolean {
    return this.map.has(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
  }

  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    colorFn: number | ((x: number, y: number, z: number) => number),
    mat: IslandMatKind = 'matte',
  ): void {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const minZ = Math.min(z0, z1);
    const maxZ = Math.max(z0, z1);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          const col = typeof colorFn === 'function' ? colorFn(x, y, z) : colorFn;
          this.set(x, y, z, col, mat);
        }
      }
    }
  }

  /**
   * Builds a grand, spacious tapered floating island base with organic rounded edges
   * and a flat top plaza at y = 0 (world y = U * 0.5) so the central iconic monument
   * and resident Navian stand cleanly with plenty of breathing room.
   */
  floatingBase(opts: {
    radius: number;
    depth: number;
    topColors: number[];
    cliffColors: number[];
    deepColors: number[];
    seed: number;
    topMat?: IslandMatKind;
    magmaVeins?: boolean;
  }): void {
    const { radius, depth, topColors, cliffColors, deepColors, seed, topMat = 'matte', magmaVeins = false } = opts;
    const hash = (x: number, y: number, z: number): number => {
      const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 19.19) * 43758.5453;
      return n - Math.floor(n);
    };

    for (let y = 0; y >= -depth; y--) {
      const t = -y / depth; // 0 at top, 1 at bottom tip
      const layerRad = radius * Math.pow(Math.max(0.06, 1 - t * 0.88), 0.78);
      const rInt = Math.ceil(layerRad + 1);

      for (let x = -rInt; x <= rInt; x++) {
        for (let z = -rInt; z <= rInt; z++) {
          const dist = Math.hypot(x, z);
          const edgeJitter = (hash(x, y, z) - 0.5) * (y === 0 ? 0.65 : 1.05);
          // Keep the wide central monument plaza & Navian terrace reliably solid
          const inCorePad = y >= -1 && dist <= radius * 0.74;
          if (!inCorePad && dist > layerRad + edgeJitter) continue;

          if (y === 0) {
            const c = topColors[Math.floor(hash(x, 1, z) * topColors.length)];
            this.set(x, y, z, c, topMat);
          } else {
            // Only store shell voxels on deeper layers to keep instance count lean & fast
            const isInner = dist < layerRad - 1.35 && y < -1 && y > -depth + 1;
            if (isInner) continue;

            if (magmaVeins && y <= -1 && y >= -depth + 2 && hash(x, y * 2, z) > 0.84) {
              this.set(x, y, z, hash(x, y, z) > 0.5 ? 0xff6b00 : 0xffaa00, 'glow');
            } else {
              const palette = t < 0.45 ? cliffColors : deepColors;
              const c = palette[Math.floor(hash(x, y, z) * palette.length)];
              this.set(x, y, z, c, 'rock');
            }
          }
        }
      }
    }

    // Hanging bottom tip spire
    this.set(0, -depth - 1, 0, deepColors[0], 'rock');
    this.set(0, -depth - 2, 0, deepColors[deepColors.length - 1], 'rock');
  }

  /** Subtle flat central plaza ring to frame the one iconic central monument */
  centralPlaza(radius: number, colorA: number, colorB: number, rimColor: number, mat: IslandMatKind = 'matte'): void {
    const rInt = Math.ceil(radius);
    for (let x = -rInt; x <= rInt; x++) {
      for (let z = -rInt; z <= rInt; z++) {
        const d = Math.hypot(x, z);
        if (d > radius + 0.25) continue;
        if (d >= radius - 0.85) {
          this.set(x, 0, z, rimColor, mat);
        } else {
          this.set(x, 0, z, (x + z) % 2 === 0 ? colorA : colorB, mat);
        }
      }
    }
  }

  all(): IslandVoxel[] {
    return Array.from(this.map.values());
  }
}

// Shared resources across all islands (minimal draw calls & shader permutations)
let sharedBoxGeo: THREE.BoxGeometry | null = null;
let sharedParticleGeo: THREE.BoxGeometry | null = null;
let sharedStreakGeo: THREE.BoxGeometry | null = null;
let sharedMats: Record<IslandMatKind, THREE.Material> | null = null;

function ensureSharedIslandResources(cubeTexture: THREE.Texture): {
  boxGeo: THREE.BoxGeometry;
  particleGeo: THREE.BoxGeometry;
  streakGeo: THREE.BoxGeometry;
  mats: Record<IslandMatKind, THREE.Material>;
} {
  if (!sharedBoxGeo) {
    sharedBoxGeo = new THREE.BoxGeometry(U * 0.99, U * 0.99, U * 0.99);
    sharedParticleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    sharedStreakGeo = new THREE.BoxGeometry(0.55, 0.065, 0.065);
  }
  if (!sharedMats) {
    sharedMats = {
      matte: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: cubeTexture,
        roughness: 0.62,
        metalness: 0.04,
      }),
      rock: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.05,
      }),
      glossy: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: cubeTexture,
        roughness: 0.24,
        metalness: 0.18,
      }),
      glow: new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
      water: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.14,
        metalness: 0.12,
        transparent: true,
        opacity: 0.86,
      }),
      crystal: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.16,
        metalness: 0.25,
        transparent: true,
        opacity: 0.9,
      }),
    };
  }
  return {
    boxGeo: sharedBoxGeo,
    particleGeo: sharedParticleGeo!,
    streakGeo: sharedStreakGeo!,
    mats: sharedMats,
  };
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/** Converts an IslandVoxelGrid into minimal InstancedMeshes grouped by material */
function bakeGridToGroup(
  grid: IslandVoxelGrid,
  islandId: WorldIslandId,
  cubeTexture: THREE.Texture,
  parent: THREE.Group,
  hitMeshes: THREE.Object3D[],
): void {
  const { boxGeo, mats } = ensureSharedIslandResources(cubeTexture);
  const byMat = new Map<IslandMatKind, IslandVoxel[]>();

  for (const v of grid.all()) {
    let arr = byMat.get(v.mat);
    if (!arr) {
      arr = [];
      byMat.set(v.mat, arr);
    }
    arr.push(v);
  }

  for (const [matKind, list] of byMat.entries()) {
    const inst = new THREE.InstancedMesh(boxGeo, mats[matKind], list.length);
    inst.castShadow = matKind !== 'glow' && matKind !== 'water';
    inst.receiveShadow = matKind !== 'glow';
    inst.userData.islandId = islandId;

    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      _dummy.position.set(v.x * U, v.y * U, v.z * U);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
      _color.setHex(v.color);
      inst.setColorAt(i, _color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    parent.add(inst);
    hitMeshes.push(inst);
  }
}

interface ParticleSeed {
  angle: number;
  radius: number;
  speed: number;
  phase: number;
  yOffset: number;
  scale: number;
}

function makeParticleSeeds(count: number, seedOffset: number): ParticleSeed[] {
  const arr: ParticleSeed[] = [];
  for (let i = 0; i < count; i++) {
    const h = (k: number) => {
      const v = Math.sin((i + 1) * 17.31 + k * 43.7 + seedOffset * 91.1) * 43758.5453;
      return v - Math.floor(v);
    };
    arr.push({
      angle: h(1) * Math.PI * 2,
      radius: 0.4 + h(2) * 1.85,
      speed: 0.55 + h(3) * 0.75,
      phase: h(4) * Math.PI * 2,
      yOffset: h(5),
      scale: 0.65 + h(6) * 0.75,
    });
  }
  return arr;
}

// Shared centered monument anchor & spacious front-right Navian terrace anchor
const MONUMENT_ANCHOR = () => new THREE.Vector3(0, U * 0.5, 0);
const NAVIAN_ANCHOR = () => new THREE.Vector3(2.25, U * 0.65, 1.95);

// =========================================================================
// 1. ほのおの島 (Fire Island — Spacious Basalt Landmass, Magma Veins & Edge Lava Fall)
// =========================================================================
function buildFireIsland(
  isl: IslandDef,
  cubeTexture: THREE.Texture,
  ambientLights: IslandAmbientLights,
): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  g.floatingBase({
    radius: 10.2,
    depth: 9,
    topColors: [0x422a2a, 0x52312d, 0x352226, 0x61362c],
    cliffColors: [0x2b2028, 0x38272e, 0x221a22],
    deepColors: [0x1c151d, 0x2a1e26, 0x161118],
    seed: 1,
    magmaVeins: true,
  });

  // Wide scorched-stone central plaza for the iconic Volcanic Forge Tower
  g.centralPlaza(5.8, 0x6e3b31, 0x5c3029, 0x3b2429, 'matte');

  // Subtle glowing magma channel along the far-left rim spilling off the cliff edge
  for (let x = -9; x <= -6; x++) {
    g.set(x, 0, 2, x % 2 === 0 ? 0xff7700 : 0xffaa00, 'glow');
  }
  for (let y = 0; y >= -6; y--) {
    g.set(-9, y, 2, y % 2 === 0 ? 0xff8800 : 0xff4400, 'glow');
    g.set(-9, y, 3, y % 2 === 1 ? 0xffaa00 : 0xff5500, 'glow');
  }

  // Low rocky ridge accents far out on the back rim (never competing with central monument)
  for (const [rx, rz, rh] of [
    [-7, -6, 2],
    [-6, -7, 2],
    [7, -6, 2],
  ] as Array<[number, number, number]>) {
    for (let y = 1; y <= rh; y++) {
      g.set(rx, y, rz, y === rh ? 0x34242b : 0x241b24, 'rock');
    }
  }

  bakeGridToGroup(g, isl.id, cubeTexture, root, hitMeshes);

  // Rising ember sparks drifting across the island
  const { particleGeo } = ensureSharedIslandResources(cubeTexture);
  const emberCount = 20;
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const embers = new THREE.InstancedMesh(particleGeo, emberMat, emberCount);
  const emberSeeds = makeParticleSeeds(emberCount, 1);
  const emberPalette = [0xffe066, 0xff9800, 0xff5722, 0xff3d00];
  for (let i = 0; i < emberCount; i++) {
    _color.setHex(emberPalette[i % emberPalette.length]);
    embers.setColorAt(i, _color);
  }
  if (embers.instanceColor) embers.instanceColor.needsUpdate = true;
  root.add(embers);

  const worldPos = new THREE.Vector3();

  return {
    root,
    landmarkAnchor: MONUMENT_ANCHOR(),
    navianAnchor: NAVIAN_ANCHOR(),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.4);
      root.getWorldPosition(worldPos);
      ambientLights.fireLight.position.set(worldPos.x, worldPos.y + 3.4, worldPos.z);
      ambientLights.fireLight.intensity = 7.2 + pulse * 2.6;

      for (let i = 0; i < emberCount; i++) {
        const s = emberSeeds[i];
        const cycle = (elapsed * (0.36 + s.speed * 0.22) + s.yOffset) % 1;
        const ang = s.angle + elapsed * (0.85 + s.speed * 0.45);
        const spread = 0.9 + s.radius * 1.15;
        _dummy.position.set(
          Math.cos(ang) * spread,
          0.35 + cycle * 3.6,
          Math.sin(ang) * spread,
        );
        _dummy.rotation.set(elapsed * 2 + i, elapsed * 2.8, 0);
        const sc = s.scale * Math.sin(cycle * Math.PI) * 1.1;
        _dummy.scale.setScalar(Math.max(0.01, sc));
        _dummy.updateMatrix();
        embers.setMatrixAt(i, _dummy.matrix);
      }
      embers.instanceMatrix.needsUpdate = true;
    },
  };
}

// =========================================================================
// 2. みずの島 (Water Island — Spacious Azure Landmass, Outer Ring Pool & Sky Waterfall)
// =========================================================================
function buildWaterIsland(isl: IslandDef, cubeTexture: THREE.Texture): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  g.floatingBase({
    radius: 10.2,
    depth: 9,
    topColors: [0x60c5f1, 0x38bdf8, 0x7dd3fc, 0x52b6e8],
    cliffColors: [0x33658a, 0x2c5373, 0x457b9d],
    deepColors: [0x1d3b54, 0x264b69, 0x172f45],
    seed: 2,
  });

  // Wide marble-and-aqua central plaza for the iconic Crystal Fountain Temple
  g.centralPlaza(5.8, 0xbae6fd, 0x7dd3fc, 0xe0f2fe, 'matte');

  // Shallow turquoise stream along front-left edge pouring off the cliff as a sky waterfall
  for (let x = -8; x <= -5; x++) {
    for (let z = 3; z <= 5; z++) {
      if (Math.hypot(x, z) <= 9.8) {
        g.set(x, 0, z, (x + z) % 2 === 0 ? 0x22d3ee : 0x67e8f9, 'water');
      }
    }
  }
  for (let y = 0; y >= -9; y--) {
    g.set(-7, y, 6, y % 2 === 0 ? 0x38e8ff : 0xbae6fd, 'water');
    g.set(-6, y, 6, y % 2 === 1 ? 0x22d3ee : 0x7dd3fc, 'water');
  }

  bakeGridToGroup(g, isl.id, cubeTexture, root, hitMeshes);

  // Rising water bubbles & waterfall mist droplets
  const { particleGeo } = ensureSharedIslandResources(cubeTexture);
  const bubbleCount = 20;
  const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const bubbles = new THREE.InstancedMesh(particleGeo, bubbleMat, bubbleCount);
  const seeds = makeParticleSeeds(bubbleCount, 2);
  const waterCols = [0xe0f2fe, 0x67e8f9, 0x38bdf8, 0xffffff];
  for (let i = 0; i < bubbleCount; i++) {
    _color.setHex(waterCols[i % waterCols.length]);
    bubbles.setColorAt(i, _color);
  }
  if (bubbles.instanceColor) bubbles.instanceColor.needsUpdate = true;
  root.add(bubbles);

  return {
    root,
    landmarkAnchor: MONUMENT_ANCHOR(),
    navianAnchor: NAVIAN_ANCHOR(),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      for (let i = 0; i < bubbleCount; i++) {
        const s = seeds[i];
        if (i < 8) {
          const fall = (elapsed * 1.05 + s.yOffset) % 1;
          _dummy.position.set(
            (-6.5 + (s.radius - 1) * 0.32) * U,
            (0.2 - fall * 9.5) * U,
            (6.4 + Math.sin(fall * Math.PI) * 0.45) * U,
          );
          _dummy.rotation.set(0, elapsed * 2, 0);
          _dummy.scale.setScalar(0.85 * Math.sin(fall * Math.PI));
        } else {
          const rise = (elapsed * (0.28 + s.speed * 0.16) + s.yOffset) % 1;
          const ang = s.angle + elapsed * 0.55;
          const rad = 1.0 + s.radius * 0.95;
          _dummy.position.set(Math.cos(ang) * rad, 0.35 + rise * 2.8, Math.sin(ang) * rad);
          _dummy.rotation.set(elapsed, elapsed * 1.4, 0);
          _dummy.scale.setScalar(s.scale * Math.sin(rise * Math.PI) * 0.85);
        }
        _dummy.updateMatrix();
        bubbles.setMatrixAt(i, _dummy.matrix);
      }
      bubbles.instanceMatrix.needsUpdate = true;
    },
  };
}

// =========================================================================
// 3. みどりの島 (Grass Island — Spacious Emerald Meadow, Hanging Cliff Vines, Fluttering Leaves)
// =========================================================================
function buildLeafIsland(isl: IslandDef, cubeTexture: THREE.Texture): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  g.floatingBase({
    radius: 10.2,
    depth: 9,
    topColors: [0x4ade80, 0x38b85c, 0x5cd673, 0x2ea84f],
    cliffColors: [0x78593d, 0x6b4e35, 0x876445],
    deepColors: [0x543c29, 0x453121, 0x614630],
    seed: 3,
  });

  // Soft mossy meadow ring framing the central Ancient World Tree
  g.centralPlaza(5.8, 0x5cd673, 0x4ade80, 0x86efac, 'matte');

  // Hanging moss vines draping off the outer cliff rim
  const vines: Array<[number, number, number]> = [
    [-9, 3, 4],
    [-7, 6, 5],
    [7, 5, 4],
    [9, -2, 5],
    [-3, 9, 4],
    [4, -8, 4],
  ];
  for (const [vx, vz, len] of vines) {
    for (let y = 0; y >= -len; y--) {
      g.set(vx, y, vz, y % 2 === 0 ? 0x22c55e : 0x4ade80, 'matte');
    }
  }

  // Subtle low blossom tufts along the far outer meadow edge
  for (const [fx, fz, col] of [
    [-7, -5, 0xfacc15],
    [7, -5, 0xf472b6],
    [-8, 2, 0xfb923c],
  ] as Array<[number, number, number]>) {
    g.set(fx, 1, fz, col, 'matte');
  }

  bakeGridToGroup(g, isl.id, cubeTexture, root, hitMeshes);

  // Floating sunlit leaves drifting around the island
  const { particleGeo } = ensureSharedIslandResources(cubeTexture);
  const leafCount = 18;
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const leaves = new THREE.InstancedMesh(particleGeo, leafMat, leafCount);
  const seeds = makeParticleSeeds(leafCount, 3);
  const leafCols = [0x4ade80, 0x86efac, 0x22c55e, 0xbef264];
  for (let i = 0; i < leafCount; i++) {
    _color.setHex(leafCols[i % leafCols.length]);
    leaves.setColorAt(i, _color);
  }
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
  root.add(leaves);

  return {
    root,
    landmarkAnchor: MONUMENT_ANCHOR(),
    navianAnchor: NAVIAN_ANCHOR(),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      for (let i = 0; i < leafCount; i++) {
        const s = seeds[i];
        const fall = (elapsed * (0.22 + s.speed * 0.12) + s.yOffset) % 1;
        const swayX = Math.sin(elapsed * 2.0 + s.phase) * 0.45;
        const swayZ = Math.cos(elapsed * 1.6 + s.phase) * 0.38;
        const rad = 1.0 + s.radius * 1.05;
        _dummy.position.set(
          Math.cos(s.angle) * rad + swayX,
          3.6 - fall * 3.1,
          Math.sin(s.angle) * rad + swayZ,
        );
        _dummy.rotation.set(elapsed * 2.1 + i, elapsed * 1.7, Math.sin(elapsed * 2.8 + i));
        const sc = s.scale * Math.sin(fall * Math.PI);
        _dummy.scale.set(sc * 1.25, sc * 0.35, sc * 0.9);
        _dummy.updateMatrix();
        leaves.setMatrixAt(i, _dummy.matrix);
      }
      leaves.instanceMatrix.needsUpdate = true;
    },
  };
}

// =========================================================================
// 4. ひかりの島 (Light Island — Spacious Ivory & Gold Sanctuary Plaza, Starlight Particles)
// =========================================================================
function buildLightIsland(
  isl: IslandDef,
  cubeTexture: THREE.Texture,
  ambientLights: IslandAmbientLights,
): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  g.floatingBase({
    radius: 10.2,
    depth: 9,
    topColors: [0xfef9c3, 0xfef3c7, 0xf8fafc, 0xfde68a],
    cliffColors: [0xe2d4b7, 0xcab894, 0xf1f5f9],
    deepColors: [0x9e8860, 0x8a744e, 0xb59e72],
    seed: 4,
    topMat: 'glossy',
  });

  // Grand ivory & gold temple plaza with golden inlaid sun-compass lines
  g.centralPlaza(6.0, 0xffffff, 0xfef9c3, 0xfacc15, 'glossy');
  for (let i = -8; i <= 8; i++) {
    if (Math.abs(i) > 5) {
      g.set(i, 0, 0, 0xfacc15, 'glossy');
      g.set(0, 0, i, 0xfacc15, 'glossy');
    }
  }

  bakeGridToGroup(g, isl.id, cubeTexture, root, hitMeshes);

  // Twinkling starlight particles floating gently over the sanctuary
  const { particleGeo } = ensureSharedIslandResources(cubeTexture);
  const starCount = 20;
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const stars = new THREE.InstancedMesh(particleGeo, starMat, starCount);
  const seeds = makeParticleSeeds(starCount, 4);
  const starCols = [0xffffff, 0xfef08a, 0xfacc15, 0xfffbeb];
  for (let i = 0; i < starCount; i++) {
    _color.setHex(starCols[i % starCols.length]);
    stars.setColorAt(i, _color);
  }
  if (stars.instanceColor) stars.instanceColor.needsUpdate = true;
  root.add(stars);

  const worldPos = new THREE.Vector3();

  return {
    root,
    landmarkAnchor: MONUMENT_ANCHOR(),
    navianAnchor: NAVIAN_ANCHOR(),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      root.getWorldPosition(worldPos);
      ambientLights.lightIslandLight.position.set(worldPos.x, worldPos.y + 3.6, worldPos.z);
      ambientLights.lightIslandLight.intensity = 4.8 + Math.sin(elapsed * 2.4) * 1.1;

      for (let i = 0; i < starCount; i++) {
        const s = seeds[i];
        const twinkle = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * (3.0 + s.speed * 1.8) + s.phase), 2);
        const ang = s.angle + elapsed * 0.24;
        const rad = 1.0 + s.radius * 1.1;
        _dummy.position.set(
          Math.cos(ang) * rad,
          0.65 + s.yOffset * 3.1 + Math.sin(elapsed * 1.4 + s.phase) * 0.16,
          Math.sin(ang) * rad,
        );
        _dummy.rotation.set(Math.PI / 4, elapsed * 1.5 + i, Math.PI / 4);
        _dummy.scale.setScalar(s.scale * twinkle * 0.92);
        _dummy.updateMatrix();
        stars.setMatrixAt(i, _dummy.matrix);
      }
      stars.instanceMatrix.needsUpdate = true;
    },
  };
}

// =========================================================================
// 5. やみの島 (Darkness Island — Spacious Twilight Landmass, Inlaid Violet Rune Ring, Mist)
// =========================================================================
function buildDarkIsland(isl: IslandDef, cubeTexture: THREE.Texture): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  g.floatingBase({
    radius: 10.2,
    depth: 9,
    topColors: [0x4c3575, 0x5c3f8f, 0x3b285e, 0x6747a1],
    cliffColors: [0x261b3d, 0x1d1430, 0x31234f],
    deepColors: [0x140d24, 0x1c1330, 0x0f0a1c],
    seed: 5,
  });

  // Wide obsidian-violet observatory plaza with glowing rune accents on the cardinal edge
  g.centralPlaza(5.8, 0x3b285e, 0x2f1f4d, 0x6d47a8, 'matte');
  for (const [rx, rz] of [
    [-6, 0],
    [6, 0],
    [0, -6],
    [0, 6],
    [-4, -4],
    [4, -4],
    [-4, 4],
    [4, 4],
  ] as Array<[number, number]>) {
    g.set(rx, 0, rz, 0xc084fc, 'glow');
  }

  // Subtle low amethyst crystal clusters near the far outer rim
  for (const [cx, cz, ch] of [
    [-8, -3, 3],
    [8, -4, 3],
    [-7, 5, 2],
  ] as Array<[number, number, number]>) {
    for (let y = 1; y <= ch; y++) {
      g.set(cx, y, cz, y === ch ? 0xe9d5ff : 0x9333ea, y === ch ? 'glow' : 'crystal');
    }
  }

  bakeGridToGroup(g, isl.id, cubeTexture, root, hitMeshes);

  // Drifting violet starlight mist particles
  const { particleGeo } = ensureSharedIslandResources(cubeTexture);
  const mistCount = 18;
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
  });
  const mist = new THREE.InstancedMesh(particleGeo, mistMat, mistCount);
  const seeds = makeParticleSeeds(mistCount, 5);
  const mistCols = [0x4c1d95, 0x7e22ce, 0xa855f7, 0xd8b4fe];
  for (let i = 0; i < mistCount; i++) {
    _color.setHex(mistCols[i % mistCols.length]);
    mist.setColorAt(i, _color);
  }
  if (mist.instanceColor) mist.instanceColor.needsUpdate = true;
  root.add(mist);

  return {
    root,
    landmarkAnchor: MONUMENT_ANCHOR(),
    navianAnchor: NAVIAN_ANCHOR(),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      for (let i = 0; i < mistCount; i++) {
        const s = seeds[i];
        const rise = (elapsed * (0.2 + s.speed * 0.12) + s.yOffset) % 1;
        const ang = s.angle + elapsed * (0.42 + s.speed * 0.22);
        const rad = 1.0 + s.radius * 1.1;
        _dummy.position.set(
          Math.cos(ang) * rad,
          0.4 + rise * 2.9,
          Math.sin(ang) * rad,
        );
        _dummy.rotation.set(elapsed * 0.7, ang, elapsed * 0.5);
        const sc = s.scale * Math.sin(rise * Math.PI) * 1.15;
        _dummy.scale.setScalar(Math.max(0.01, sc));
        _dummy.updateMatrix();
        mist.setMatrixAt(i, _dummy.matrix);
      }
      mist.instanceMatrix.needsUpdate = true;
    },
  };
}

// =========================================================================
// 6. かぜの島 (Wind Island — Spacious Sky-Teal Landmass, Edge Cloud Tufts & Swirling Wind Rings)
// =========================================================================
function buildWindIsland(isl: IslandDef, cubeTexture: THREE.Texture): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  g.floatingBase({
    radius: 10.2,
    depth: 9,
    topColors: [0x5eead4, 0x2dd4bf, 0x7dd3fc, 0x67e8f9],
    cliffColors: [0x38bdf8, 0x0ea5e9, 0x5ea8c4],
    deepColors: [0x2b6e8a, 0x3b82a0, 0x1e536b],
    seed: 6,
  });

  // Bright cloud-stone central plaza for the iconic Sky Windmill Aero-Tower
  g.centralPlaza(5.8, 0xf0fdfa, 0xccfbf1, 0x5eead4, 'matte');

  // Fluffy white voxel cloud tufts clinging to the outer cliff edges
  const cloudTufts: Array<[number, number, number]> = [
    [-9, 0, 3], [-10, 0, 3], [-9, 1, 3],
    [9, 0, -3], [9, 1, -3], [8, 0, -4],
    [-5, -2, 8], [-4, -2, 8],
    [4, -2, -8], [5, -2, -8],
  ];
  for (const [cx, cy, cz] of cloudTufts) {
    g.set(cx, cy, cz, 0xf0fdfa, 'matte');
  }

  bakeGridToGroup(g, isl.id, cubeTexture, root, hitMeshes);

  // Swirling Cloud / Wind Rings orbiting the grand island perimeter
  const windRingsGroup = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.48,
  });
  for (let r = 0; r < 2; r++) {
    const ringRadius = r === 0 ? 3.85 : 4.2;
    const arcCount = 12;
    const arcGroup = new THREE.Group();
    arcGroup.position.y = r === 0 ? 0.65 : -0.45;
    arcGroup.rotation.x = r === 0 ? 0.12 : -0.1;
    for (let i = 0; i < arcCount; i++) {
      if (i % 4 === 3) continue;
      const a = (i / arcCount) * Math.PI * 2;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.14), ringMat);
      seg.position.set(Math.cos(a) * ringRadius, 0, Math.sin(a) * ringRadius);
      seg.rotation.y = -a + Math.PI / 2;
      arcGroup.add(seg);
    }
    windRingsGroup.add(arcGroup);
  }
  root.add(windRingsGroup);

  // Fast-drifting wind-streak particles
  const { streakGeo } = ensureSharedIslandResources(cubeTexture);
  const streakCount = 18;
  const streakMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.78,
  });
  const streaks = new THREE.InstancedMesh(streakGeo, streakMat, streakCount);
  const seeds = makeParticleSeeds(streakCount, 6);
  const windCols = [0xffffff, 0xcffafe, 0x99f6e4, 0xbae6fd];
  for (let i = 0; i < streakCount; i++) {
    _color.setHex(windCols[i % windCols.length]);
    streaks.setColorAt(i, _color);
  }
  if (streaks.instanceColor) streaks.instanceColor.needsUpdate = true;
  root.add(streaks);

  return {
    root,
    landmarkAnchor: MONUMENT_ANCHOR(),
    navianAnchor: NAVIAN_ANCHOR(),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      windRingsGroup.children[0].rotation.y = elapsed * 0.72;
      windRingsGroup.children[1].rotation.y = -elapsed * 0.52;

      for (let i = 0; i < streakCount; i++) {
        const s = seeds[i];
        const ang = s.angle + elapsed * (1.55 + s.speed * 0.95);
        const rad = 2.4 + s.radius * 0.95;
        const y = 0.35 + s.yOffset * 2.8 + Math.sin(elapsed * 2.2 + s.phase) * 0.2;
        _dummy.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
        _dummy.rotation.set(0, -ang + Math.PI / 2, 0);
        const pulse = 0.55 + 0.45 * Math.sin(elapsed * 4.5 + s.phase);
        _dummy.scale.set(s.scale * (0.8 + pulse * 0.7), 1, 1);
        _dummy.updateMatrix();
        streaks.setMatrixAt(i, _dummy.matrix);
      }
      streaks.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * Builds the spacious 3D voxel floating island for any of the 6 attribute worlds.
 */
export function buildThemedWorldIsland(
  isl: IslandDef,
  cubeTexture: THREE.Texture,
  ambientLights: IslandAmbientLights,
): WorldIslandBuildResult {
  switch (isl.id) {
    case 'fire':
      return buildFireIsland(isl, cubeTexture, ambientLights);
    case 'water':
      return buildWaterIsland(isl, cubeTexture);
    case 'leaf':
      return buildLeafIsland(isl, cubeTexture);
    case 'light':
      return buildLightIsland(isl, cubeTexture, ambientLights);
    case 'dark':
      return buildDarkIsland(isl, cubeTexture);
    case 'wind':
      return buildWindIsland(isl, cubeTexture);
  }
}

// =========================================================================
// 7. まっさらな島 (Blank / Sandbox Island — Grand Pastel Grassy Platform & Open Build Pad)
// =========================================================================
export function buildSandboxWorldIsland(cubeTexture: THREE.Texture): WorldIslandBuildResult {
  const root = new THREE.Group();
  const hitMeshes: THREE.Object3D[] = [];
  const g = new IslandVoxelGrid();

  // Grand, inviting pastel-meadow floating island with warm cream-sandstone cliffs
  g.floatingBase({
    radius: 9.4,
    depth: 8,
    topColors: [0x86efac, 0x6ee7b7, 0xa7f3d0, 0x74e59e],
    cliffColors: [0xe6d5b8, 0xd8c3a5, 0xf2e6cf],
    deepColors: [0xb08968, 0x9c7355, 0xc49c78],
    seed: 7,
  });

  // Expansive clean central building lawn pad (-5..5, z: -5..5) with soft checkerboard
  g.box(-5, 0, -5, 5, 0, 5, (x, _y, z) => ((x + z) % 2 === 0 ? 0xa7f3d0 : 0x86efac), 'matte');

  // Subtle cream-stone corner border markers framing the spacious build canvas
  for (const [cx, cz] of [
    [-6, -6],
    [6, -6],
    [-6, 6],
    [6, 6],
  ] as Array<[number, number]>) {
    g.set(cx, 0, cz, 0xfef3c7, 'matte');
  }

  // Cute wooden craft signpost on far front-right rim (keeps center totally clear)
  g.set(6, 1, 5, 0x92400e, 'matte');
  g.set(6, 2, 5, 0x92400e, 'matte');
  g.set(6, 3, 5, 0xfef3c7, 'matte');
  g.set(7, 3, 5, 0xfef3c7, 'matte');
  g.set(5, 3, 5, 0xfef3c7, 'matte');
  g.set(6, 4, 5, 0xfde047, 'glow');

  // Colorful toy-block stack beside the signpost
  g.set(7, 1, 2, 0xef4444, 'glossy');
  g.set(7, 1, 3, 0x38bdf8, 'glossy');
  g.set(7, 2, 2, 0xfacc15, 'glossy');

  // Small pastel flower tufts on far outer rim
  g.set(-7, 1, -3, 0xf9a8d4, 'matte');
  g.set(-6, 1, -6, 0xfef08a, 'matte');
  g.set(-7, 1, 3, 0x93c5fd, 'matte');

  bakeGridToGroup(g, 'sandbox', cubeTexture, root, hitMeshes);

  // Gentle floating pastel creative sparkles orbiting the island
  const { particleGeo } = ensureSharedIslandResources(cubeTexture);
  const sparkCount = 16;
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sparks = new THREE.InstancedMesh(particleGeo, sparkMat, sparkCount);
  const seeds = makeParticleSeeds(sparkCount, 7);
  const pastelCols = [0xfef08a, 0xf9a8d4, 0x7dd3fc, 0x86efac, 0xffffff];
  for (let i = 0; i < sparkCount; i++) {
    _color.setHex(pastelCols[i % pastelCols.length]);
    sparks.setColorAt(i, _color);
  }
  if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  root.add(sparks);

  return {
    root,
    landmarkAnchor: new THREE.Vector3(0, U * 0.5, 0),
    navianAnchor: new THREE.Vector3(0, U * 0.65, 0),
    hitMeshes,
    update(_dt: number, elapsed: number) {
      for (let i = 0; i < sparkCount; i++) {
        const s = seeds[i];
        const rise = (elapsed * (0.24 + s.speed * 0.14) + s.yOffset) % 1;
        const ang = s.angle + elapsed * 0.38;
        const rad = 2.0 + s.radius * 0.65;
        _dummy.position.set(
          Math.cos(ang) * rad,
          0.4 + rise * 2.2,
          Math.sin(ang) * rad,
        );
        _dummy.rotation.set(elapsed * 1.4 + i, elapsed * 1.8, 0);
        const sc = s.scale * Math.sin(rise * Math.PI) * 0.88;
        _dummy.scale.setScalar(Math.max(0.01, sc));
        _dummy.updateMatrix();
        sparks.setMatrixAt(i, _dummy.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
    },
  };
}
