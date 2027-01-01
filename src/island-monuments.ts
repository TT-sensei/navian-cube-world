import * as THREE from 'three';
import type { IslandId } from './types';

export interface MonumentBlockEntry {
  mesh: THREE.Mesh;
  tier: number;
  baseScale: THREE.Vector3;
  baseY: number;
  mat: THREE.MeshStandardMaterial;
  baseEmissiveHex: number;
  baseEmissiveIntensity: number;
}

export interface MonumentMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  tier: number;
  baseEmissiveHex: number;
  baseEmissiveIntensity: number;
}

export interface MonumentBuildResult {
  hitMeshes: THREE.Object3D[];
  blocks: MonumentBlockEntry[];
  materialEntries: MonumentMaterialEntry[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  update(elapsed: number): void;
}

interface MatSpec {
  color: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  useTexture?: boolean;
}

/**
 * Builds one clear, iconic central voxel monument for each of the 6 attribute islands,
 * starting from a humble/ruined base at 0% and growing progressively grander & more
 * luxurious at 25%, 50%, 75%, and 100% restoration.
 */
export function buildIconicIslandMonument(
  islandId: IslandId,
  pct: number,
  parent: THREE.Group,
  unitBoxGeo: THREE.BoxGeometry,
  cubeTexture: THREE.Texture,
): MonumentBuildResult {
  const hitMeshes: THREE.Object3D[] = [];
  const blocks: MonumentBlockEntry[] = [];
  const materialEntries: MonumentMaterialEntry[] = [];
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const animators: Array<(elapsed: number) => void> = [];

  const octGeo = new THREE.OctahedronGeometry(0.5, 0);
  geometries.push(octGeo);

  // Cache materials per (tier + spec key) so each tier can pulse independently during celebration
  const matCache = new Map<string, { mat: THREE.MeshStandardMaterial; baseHex: number; baseInt: number }>();

  const getMat = (tier: number, key: string, spec: MatSpec) => {
    const cacheKey = `${tier}:${key}`;
    const existing = matCache.get(cacheKey);
    if (existing) return existing;

    const baseHex = spec.emissive ?? 0x000000;
    const baseInt = spec.emissiveIntensity ?? 0;
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      map: spec.useTexture !== false ? cubeTexture : null,
      roughness: spec.roughness ?? 0.44,
      metalness: spec.metalness ?? 0.08,
      emissive: new THREE.Color(baseHex),
      emissiveIntensity: baseInt,
      transparent: spec.transparent ?? false,
      opacity: spec.opacity ?? 1,
    });
    materials.push(mat);
    materialEntries.push({
      mat,
      tier,
      baseEmissiveHex: baseHex,
      baseEmissiveIntensity: baseInt,
    });
    const entry = { mat, baseHex, baseInt };
    matCache.set(cacheKey, entry);
    return entry;
  };

  const addBox = (
    tier: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    matKey: string,
    spec: MatSpec,
    target: THREE.Object3D = parent,
  ): THREE.Mesh => {
    const { mat, baseHex, baseInt } = getMat(tier, matKey, spec);
    const m = new THREE.Mesh(unitBoxGeo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = !spec.transparent;
    m.receiveShadow = true;
    m.userData.islandId = islandId;
    target.add(m);
    hitMeshes.push(m);
    if (target === parent) {
      blocks.push({
        mesh: m,
        tier,
        baseScale: new THREE.Vector3(sx, sy, sz),
        baseY: y,
        mat,
        baseEmissiveHex: baseHex,
        baseEmissiveIntensity: baseInt,
      });
    }
    return m;
  };

  const addCrystal = (
    tier: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    matKey: string,
    spec: MatSpec,
    target: THREE.Object3D = parent,
  ): THREE.Mesh => {
    const { mat, baseHex, baseInt } = getMat(tier, matKey, { ...spec, useTexture: false });
    const m = new THREE.Mesh(octGeo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.userData.islandId = islandId;
    target.add(m);
    hitMeshes.push(m);
    if (target === parent) {
      blocks.push({
        mesh: m,
        tier,
        baseScale: new THREE.Vector3(sx, sy, sz),
        baseY: y,
        mat,
        baseEmissiveHex: baseHex,
        baseEmissiveIntensity: baseInt,
      });
    }
    return m;
  };

  const GOLD: MatSpec = {
    color: 0xffd54f,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.42,
    roughness: 0.24,
    metalness: 0.55,
    useTexture: false,
  };
  const GOLD_BRIGHT: MatSpec = {
    color: 0xfff3a0,
    emissive: 0xffc107,
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.4,
    useTexture: false,
  };

  // =========================================================================
  // 1. ほのおの島 — 火山の展望塔 (Volcanic Forge Tower)
  // =========================================================================
  if (islandId === 'fire') {
    const BASALT: MatSpec = { color: 0x3b282c, roughness: 0.78, metalness: 0.08 };
    const STONE: MatSpec = { color: 0x5c3732, roughness: 0.62 };
    const CRIMSON: MatSpec = { color: 0xe64a19, roughness: 0.42 };
    const MAGMA: MatSpec = {
      color: 0xff9100,
      emissive: 0xff5722,
      emissiveIntensity: 1.05,
      roughness: 0.2,
      useTexture: false,
    };
    const FLAME: MatSpec = {
      color: 0xffe066,
      emissive: 0xff8f00,
      emissiveIntensity: 1.25,
      roughness: 0.15,
      useTexture: false,
    };

    // 0%: Ruined basalt hearth & crumbled stones
    addBox(0, 0, 0.14, 0, 1.85, 0.28, 1.85, 'basalt', BASALT);
    addBox(0, -0.58, 0.42, -0.45, 0.52, 0.38, 0.52, 'stone', STONE);
    addBox(0, 0.62, 0.34, 0.48, 0.44, 0.26, 0.44, 'stone', STONE);
    addBox(0, 0, 0.3, 0, 0.72, 0.08, 0.72, 'magmaDim', {
      color: 0xc2410c,
      emissive: 0x9a3412,
      emissiveIntensity: 0.45,
      useTexture: false,
    });

    if (pct >= 25) {
      // 25%: Grand stepped obsidian plinth, magma channels & front stairway
      addBox(25, 0, 0.22, 0, 2.55, 0.44, 2.55, 'basalt', BASALT);
      addBox(25, 0, 0.52, 0, 1.95, 0.24, 1.95, 'stone', STONE);
      // Glowing magma inlay cross
      addBox(25, 0, 0.46, 0, 2.38, 0.08, 0.22, 'magma', MAGMA);
      addBox(25, 0, 0.46, 0, 0.22, 0.08, 2.38, 'magma', MAGMA);
      // Front grand stairs
      addBox(25, 0, 0.14, 1.5, 1.15, 0.26, 0.52, 'stone', STONE);
      addBox(25, 0, 0.34, 1.28, 0.92, 0.22, 0.36, 'crimson', CRIMSON);
    }

    if (pct >= 50) {
      // 50%: Rising volcanic forge tower & 4 armored corner buttresses
      addBox(50, 0, 1.32, 0, 1.38, 1.4, 1.38, 'basalt', BASALT);
      for (const sx of [-0.74, 0.74]) {
        for (const sz of [-0.74, 0.74]) {
          addBox(50, sx, 1.22, sz, 0.38, 1.32, 0.38, 'stone', STONE);
          addBox(50, sx, 1.94, sz, 0.44, 0.16, 0.44, 'crimson', CRIMSON);
        }
      }
      // Glowing forge windows on all 4 sides
      addBox(50, 0, 1.26, 0.72, 0.44, 0.64, 0.1, 'magma', MAGMA);
      addBox(50, 0, 1.26, -0.72, 0.44, 0.64, 0.1, 'magma', MAGMA);
      addBox(50, 0.72, 1.26, 0, 0.1, 0.64, 0.44, 'magma', MAGMA);
      addBox(50, -0.72, 1.26, 0, 0.1, 0.64, 0.44, 'magma', MAGMA);
    }

    if (pct >= 75) {
      // 75%: Flared upper battlements, crimson banners & 4 corner fire braziers
      addBox(75, 0, 2.22, 0, 1.72, 0.36, 1.72, 'crimson', CRIMSON);
      addBox(75, 0, 2.72, 0, 1.06, 0.74, 1.06, 'basalt', BASALT);
      // Crenellations
      for (const sx of [-0.72, 0.72]) {
        for (const sz of [-0.72, 0.72]) {
          addBox(75, sx, 2.52, sz, 0.32, 0.32, 0.32, 'stone', STONE);
        }
      }
      // 4 outer fire-brazier pillars around the plaza
      for (const sx of [-1.42, 1.42]) {
        for (const sz of [-1.42, 1.42]) {
          addBox(75, sx, 0.48, sz, 0.34, 0.96, 0.34, 'basalt', BASALT);
          addBox(75, sx, 1.02, sz, 0.48, 0.16, 0.48, 'crimson', CRIMSON);
          addCrystal(75, sx, 1.28, sz, 0.38, 0.56, 0.38, 'flame', FLAME);
        }
      }
    }

    if (pct >= 100) {
      // 100%: Golden forge crown, gilded arches & hovering blazing magma core
      addBox(100, 0, 3.16, 0, 1.24, 0.2, 1.24, 'gold', GOLD);
      for (const sx of [-0.52, 0.52]) {
        for (const sz of [-0.52, 0.52]) {
          addBox(100, sx, 3.52, sz, 0.2, 0.62, 0.2, 'gold', GOLD);
        }
      }
      // Floating spinning flame-diamond beacon
      const crownPivot = new THREE.Group();
      crownPivot.position.set(0, 3.85, 0);
      parent.add(crownPivot);
      const core = addCrystal(100, 0, 0, 0, 0.85, 1.25, 0.85, 'flameCore', FLAME, crownPivot);
      // Orbiting golden ember ring
      const ringGroup = new THREE.Group();
      crownPivot.add(ringGroup);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addBox(100, Math.cos(a) * 0.85, 0, Math.sin(a) * 0.85, 0.18, 0.18, 0.18, 'goldBright', GOLD_BRIGHT, ringGroup);
      }
      animators.push((elapsed) => {
        core.rotation.y = elapsed * 1.4;
        core.position.y = Math.sin(elapsed * 2.5) * 0.14;
        ringGroup.rotation.y = -elapsed * 1.1;
        ringGroup.rotation.z = Math.sin(elapsed * 1.2) * 0.22;
      });
    }
  }

  // =========================================================================
  // 2. みずの島 — 水晶の泉神殿 (Crystal Fountain Temple)
  // =========================================================================
  else if (islandId === 'water') {
    const MARBLE: MatSpec = { color: 0xf0f9ff, roughness: 0.34, metalness: 0.08 };
    const AQUA: MatSpec = { color: 0x38bdf8, roughness: 0.26, metalness: 0.14 };
    const POOL: MatSpec = {
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.55,
      roughness: 0.12,
      transparent: true,
      opacity: 0.88,
      useTexture: false,
    };
    const CRYSTAL: MatSpec = {
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.78,
      roughness: 0.14,
      metalness: 0.25,
      useTexture: false,
    };

    // 0%: Cracked marble fountain basin & small spring pool
    addBox(0, 0, 0.14, 0, 1.9, 0.28, 1.9, 'marble', MARBLE);
    addBox(0, 0, 0.28, 0, 1.35, 0.08, 1.35, 'pool', POOL);
    addBox(0, -0.65, 0.42, -0.55, 0.4, 0.34, 0.4, 'marble', MARBLE);
    addBox(0, 0.6, 0.36, 0.55, 0.36, 0.24, 0.36, 'aqua', AQUA);

    if (pct >= 25) {
      // 25%: Wide tiered crystal fountain basin & 4 cardinal stone bridges
      addBox(25, 0, 0.22, 0, 2.65, 0.44, 2.65, 'marble', MARBLE);
      addBox(25, 0, 0.48, 0, 2.1, 0.12, 2.1, 'pool', POOL);
      addBox(25, 0, 0.58, 0, 0.86, 0.48, 0.86, 'aqua', AQUA);
      // 4 walkways
      addBox(25, 0, 0.16, 1.56, 0.88, 0.28, 0.55, 'marble', MARBLE);
      addBox(25, 0, 0.16, -1.56, 0.88, 0.28, 0.55, 'marble', MARBLE);
      addBox(25, 1.56, 0.16, 0, 0.55, 0.28, 0.88, 'marble', MARBLE);
      addBox(25, -1.56, 0.16, 0, 0.55, 0.28, 0.88, 'marble', MARBLE);
    }

    if (pct >= 50) {
      // 50%: 4 temple columns + tiered fountain spout
      for (const sx of [-0.95, 0.95]) {
        for (const sz of [-0.95, 0.95]) {
          addBox(50, sx, 1.25, sz, 0.36, 1.65, 0.36, 'marble', MARBLE);
          addBox(50, sx, 2.14, sz, 0.48, 0.18, 0.48, 'aqua', AQUA);
        }
      }
      // Central tiered water column
      addBox(50, 0, 1.22, 0, 0.48, 1.05, 0.48, 'pool', POOL);
      addBox(50, 0, 1.58, 0, 1.15, 0.18, 1.15, 'marble', MARBLE);
    }

    if (pct >= 75) {
      // 75%: Crystal temple canopy dome & 4 corner crystal obelisks
      addBox(75, 0, 2.34, 0, 2.25, 0.26, 2.25, 'aqua', AQUA);
      addBox(75, 0, 2.66, 0, 1.56, 0.42, 1.56, 'crystal', CRYSTAL);
      addBox(75, 0, 3.02, 0, 0.9, 0.34, 0.9, 'marble', MARBLE);
      for (const sx of [-1.52, 1.52]) {
        for (const sz of [-1.52, 1.52]) {
          addBox(75, sx, 0.52, sz, 0.32, 0.95, 0.32, 'marble', MARBLE);
          addCrystal(75, sx, 1.25, sz, 0.42, 0.72, 0.42, 'crystal', CRYSTAL);
        }
      }
    }

    if (pct >= 100) {
      // 100%: Golden trim crown + hovering rotating sapphire crystal prism
      addBox(100, 0, 2.48, 0, 2.36, 0.12, 2.36, 'gold', GOLD);
      addBox(100, 0, 3.24, 0, 0.98, 0.16, 0.98, 'gold', GOLD);
      const prismPivot = new THREE.Group();
      prismPivot.position.set(0, 3.92, 0);
      parent.add(prismPivot);
      const prism = addCrystal(100, 0, 0, 0, 0.85, 1.35, 0.85, 'crystalTop', CRYSTAL, prismPivot);
      const orbit = new THREE.Group();
      prismPivot.add(orbit);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addCrystal(100, Math.cos(a) * 0.92, 0, Math.sin(a) * 0.92, 0.26, 0.42, 0.26, 'goldBright', GOLD_BRIGHT, orbit);
      }
      animators.push((elapsed) => {
        prism.rotation.y = elapsed * 1.2;
        prism.position.y = Math.sin(elapsed * 2.1) * 0.14;
        orbit.rotation.y = -elapsed * 0.9;
      });
    }
  }

  // =========================================================================
  // 3. みどりの島 — 古代の世界樹サンクチュアリ (Ancient World Tree Sanctuary)
  // =========================================================================
  else if (islandId === 'leaf') {
    const BARK: MatSpec = { color: 0x6b4226, roughness: 0.78 };
    const WOOD: MatSpec = { color: 0x9a6536, roughness: 0.65 };
    const LEAF_DARK: MatSpec = { color: 0x16a34a, roughness: 0.56 };
    const LEAF_MID: MatSpec = { color: 0x4ade80, roughness: 0.5 };
    const LEAF_LIGHT: MatSpec = { color: 0x86efac, roughness: 0.46 };
    const BLOSSOM: MatSpec = {
      color: 0xf9a8d4,
      emissive: 0xf472b6,
      emissiveIntensity: 0.35,
      roughness: 0.38,
    };
    const MOSS_STONE: MatSpec = { color: 0x94a3b8, roughness: 0.74 };

    // 0%: Ancient weathered stump & mossy stones
    addBox(0, 0, 0.22, 0, 1.45, 0.44, 1.45, 'bark', BARK);
    addBox(0, -0.78, 0.16, 0.38, 0.56, 0.32, 0.42, 'bark', BARK);
    addBox(0, 0.75, 0.16, -0.32, 0.52, 0.32, 0.42, 'bark', BARK);
    addBox(0, 0, 0.5, 0, 0.42, 0.24, 0.42, 'leafMid', LEAF_MID);

    if (pct >= 25) {
      // 25%: Mossy sanctuary stone ring & sturdy rising trunk
      addBox(25, 0, 0.16, 0, 2.55, 0.32, 2.55, 'mossStone', MOSS_STONE);
      addBox(25, 0, 0.96, 0, 1.12, 1.45, 1.12, 'bark', BARK);
      // 4 spreading roots
      addBox(25, 0, 0.36, 0.85, 0.48, 0.38, 0.72, 'bark', BARK);
      addBox(25, 0, 0.36, -0.85, 0.48, 0.38, 0.72, 'bark', BARK);
      addBox(25, 0.85, 0.36, 0, 0.72, 0.38, 0.48, 'bark', BARK);
      addBox(25, -0.85, 0.36, 0, 0.72, 0.38, 0.48, 'bark', BARK);
    }

    if (pct >= 50) {
      // 50%: Treehouse wooden deck, upper trunk & first lush canopy tier
      addBox(50, 0, 1.56, 0, 2.05, 0.22, 2.05, 'wood', WOOD);
      addBox(50, 0, 2.08, 0, 0.9, 0.9, 0.9, 'bark', BARK);
      // First wide lush canopy
      addBox(50, 0, 2.48, 0, 2.65, 0.72, 2.65, 'leafDark', LEAF_DARK);
      addBox(50, 0, 2.72, 0, 2.15, 0.48, 2.15, 'leafMid', LEAF_MID);
      // Cute hanging warm lanterns under deck
      for (const sx of [-0.92, 0.92]) {
        for (const sz of [-0.92, 0.92]) {
          addBox(50, sx, 1.32, sz, 0.2, 0.26, 0.2, 'goldBright', GOLD_BRIGHT);
        }
      }
    }

    if (pct >= 75) {
      // 75%: Second & third grand canopy tiers with blossoms + 4 spirit stones
      addBox(75, 0, 3.22, 0, 2.1, 0.68, 2.1, 'leafMid', LEAF_MID);
      addBox(75, 0, 3.76, 0, 1.38, 0.56, 1.38, 'leafLight', LEAF_LIGHT);
      // Blossom clusters dotted across the canopy
      addBox(75, -1.18, 2.62, 0.75, 0.42, 0.42, 0.42, 'blossom', BLOSSOM);
      addBox(75, 1.15, 2.55, -0.7, 0.42, 0.42, 0.42, 'blossom', BLOSSOM);
      addBox(75, 0.78, 3.35, 0.85, 0.38, 0.38, 0.38, 'blossom', BLOSSOM);
      addBox(75, -0.78, 3.35, -0.82, 0.38, 0.38, 0.38, 'blossom', BLOSSOM);
      // 4 mossy spirit pillars
      for (const sx of [-1.52, 1.52]) {
        for (const sz of [-1.52, 1.52]) {
          addBox(75, sx, 0.52, sz, 0.36, 0.96, 0.36, 'mossStone', MOSS_STONE);
          addBox(75, sx, 1.08, sz, 0.42, 0.22, 0.42, 'leafMid', LEAF_MID);
        }
      }
    }

    if (pct >= 100) {
      // 100%: Golden world-tree summit crown + floating forest spirit crystal
      addBox(100, 0, 4.18, 0, 0.92, 0.38, 0.92, 'gold', GOLD);
      // Golden fruit orbs hanging around canopy
      for (const [gx, gy, gz] of [
        [-1.12, 2.02, 0],
        [1.12, 2.02, 0],
        [0, 2.02, 1.12],
        [0, 2.02, -1.12],
      ]) {
        addCrystal(100, gx, gy, gz, 0.32, 0.36, 0.32, 'goldBright', GOLD_BRIGHT);
      }
      const spiritPivot = new THREE.Group();
      spiritPivot.position.set(0, 4.78, 0);
      parent.add(spiritPivot);
      const orb = addCrystal(100, 0, 0, 0, 0.72, 1.05, 0.72, 'goldBright', GOLD_BRIGHT, spiritPivot);
      animators.push((elapsed) => {
        orb.rotation.y = elapsed * 1.3;
        orb.position.y = Math.sin(elapsed * 2.2) * 0.14;
      });
    }
  }

  // =========================================================================
  // 4. ひかりの島 — たいようのプリズム神殿 (Sun Prism Beacon)
  // =========================================================================
  else if (islandId === 'light') {
    const IVORY: MatSpec = { color: 0xfefce8, roughness: 0.28, metalness: 0.1 };
    const SUN_STONE: MatSpec = { color: 0xfde68a, roughness: 0.32, metalness: 0.16 };
    const WHITE_GLOW: MatSpec = {
      color: 0xffffff,
      emissive: 0xfef08a,
      emissiveIntensity: 1.15,
      roughness: 0.12,
      useTexture: false,
    };

    // 0%: Broken alabaster altar steps & dim prism pedestal
    addBox(0, 0, 0.14, 0, 1.85, 0.28, 1.85, 'ivory', IVORY);
    addBox(0, 0, 0.42, 0, 0.78, 0.34, 0.78, 'sunStone', SUN_STONE);
    addBox(0, -0.68, 0.36, -0.52, 0.34, 0.28, 0.34, 'ivory', IVORY);

    if (pct >= 25) {
      // 25%: Grand tiered sun dais with gold inlays & 4 cardinal stairs
      addBox(25, 0, 0.22, 0, 2.65, 0.44, 2.65, 'ivory', IVORY);
      addBox(25, 0, 0.52, 0, 2.02, 0.24, 2.02, 'sunStone', SUN_STONE);
      addBox(25, 0, 0.66, 0, 2.1, 0.08, 0.24, 'gold', GOLD);
      addBox(25, 0, 0.66, 0, 0.24, 0.08, 2.1, 'gold', GOLD);
      addBox(25, 0, 0.14, 1.54, 1.1, 0.26, 0.52, 'ivory', IVORY);
    }

    if (pct >= 50) {
      // 50%: 4 marble-and-gold temple pillars & central sun obelisk
      for (const sx of [-0.92, 0.92]) {
        for (const sz of [-0.92, 0.92]) {
          addBox(50, sx, 1.38, sz, 0.34, 1.62, 0.34, 'ivory', IVORY);
          addBox(50, sx, 0.68, sz, 0.46, 0.16, 0.46, 'gold', GOLD);
          addBox(50, sx, 2.24, sz, 0.46, 0.16, 0.46, 'gold', GOLD);
        }
      }
      addBox(50, 0, 1.56, 0, 0.68, 1.85, 0.68, 'sunStone', SUN_STONE);
    }

    if (pct >= 75) {
      // 75%: Golden temple crown entablature, 4 sunlit corner beacons & rotating sun-halo
      addBox(75, 0, 2.48, 0, 2.28, 0.28, 2.28, 'ivory', IVORY);
      addBox(75, 0, 2.72, 0, 1.48, 0.24, 1.48, 'gold', GOLD);
      for (const sx of [-1.52, 1.52]) {
        for (const sz of [-1.52, 1.52]) {
          addBox(75, sx, 0.55, sz, 0.3, 1.05, 0.3, 'ivory', IVORY);
          addCrystal(75, sx, 1.3, sz, 0.36, 0.55, 0.36, 'whiteGlow', WHITE_GLOW);
        }
      }
      const haloPivot = new THREE.Group();
      haloPivot.position.set(0, 3.65, 0);
      parent.add(haloPivot);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        addBox(
          75,
          Math.cos(a) * 1.05,
          Math.sin(a) * 1.05,
          0,
          0.22,
          0.22,
          0.22,
          i % 3 === 0 ? 'whiteGlow' : 'gold',
          i % 3 === 0 ? WHITE_GLOW : GOLD,
          haloPivot,
        );
      }
      animators.push((elapsed) => {
        haloPivot.rotation.z = elapsed * 0.72;
        haloPivot.rotation.y = Math.sin(elapsed * 0.55) * 0.38;
        haloPivot.position.y = 3.65 + Math.sin(elapsed * 2.0) * 0.12;
      });
    }

    if (pct >= 100) {
      // 100%: Blazing floating sun prism core + horizontal golden orbit ring
      const prismPivot = new THREE.Group();
      prismPivot.position.set(0, 3.65, 0);
      parent.add(prismPivot);
      const core = addCrystal(100, 0, 0, 0, 0.85, 1.35, 0.85, 'whiteGlow', WHITE_GLOW, prismPivot);
      const ring2 = new THREE.Group();
      prismPivot.add(ring2);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addCrystal(100, Math.cos(a) * 1.45, 0, Math.sin(a) * 1.45, 0.24, 0.44, 0.24, 'goldBright', GOLD_BRIGHT, ring2);
      }
      animators.push((elapsed) => {
        core.rotation.y = elapsed * 1.6;
        core.rotation.x = elapsed * 0.8;
        ring2.rotation.y = -elapsed * 0.95;
      });
    }
  }

  // =========================================================================
  // 5. やみの島 — 黒曜の星見天文台 (Obsidian Spire Observatory)
  // =========================================================================
  else if (islandId === 'dark') {
    const OBSIDIAN: MatSpec = { color: 0x261a40, roughness: 0.52, metalness: 0.22 };
    const VIOLET_STONE: MatSpec = { color: 0x4c3282, roughness: 0.46, metalness: 0.14 };
    const RUNE: MatSpec = {
      color: 0xd8b4fe,
      emissive: 0xa855f7,
      emissiveIntensity: 1.05,
      roughness: 0.15,
      useTexture: false,
    };
    const AMETHYST: MatSpec = {
      color: 0xc084fc,
      emissive: 0x9333ea,
      emissiveIntensity: 0.72,
      roughness: 0.16,
      metalness: 0.25,
      useTexture: false,
    };

    // 0%: Crumbled obsidian foundation & cracked star dial
    addBox(0, 0, 0.14, 0, 1.85, 0.28, 1.85, 'obsidian', OBSIDIAN);
    addBox(0, 0, 0.3, 0, 0.92, 0.08, 0.92, 'runeDim', {
      color: 0x7e22ce,
      emissive: 0x6b21a8,
      emissiveIntensity: 0.45,
      useTexture: false,
    });
    addBox(0, -0.62, 0.4, -0.5, 0.38, 0.36, 0.38, 'violetStone', VIOLET_STONE);

    if (pct >= 25) {
      // 25%: Raised obsidian star terrace with glowing rune lines & steps
      addBox(25, 0, 0.22, 0, 2.6, 0.44, 2.6, 'obsidian', OBSIDIAN);
      addBox(25, 0, 0.5, 0, 1.96, 0.22, 1.96, 'violetStone', VIOLET_STONE);
      addBox(25, 0, 0.62, 0, 2.08, 0.06, 0.2, 'rune', RUNE);
      addBox(25, 0, 0.62, 0, 0.2, 0.06, 2.08, 'rune', RUNE);
      addBox(25, 0, 0.14, 1.52, 1.05, 0.26, 0.5, 'obsidian', OBSIDIAN);
    }

    if (pct >= 50) {
      // 50%: Rising obsidian observatory spire & 4 corner crystal buttresses
      addBox(50, 0, 1.44, 0, 1.32, 1.72, 1.32, 'obsidian', OBSIDIAN);
      for (const sx of [-0.78, 0.78]) {
        for (const sz of [-0.78, 0.78]) {
          addBox(50, sx, 1.24, sz, 0.34, 1.35, 0.34, 'violetStone', VIOLET_STONE);
          addCrystal(50, sx, 2.12, sz, 0.32, 0.52, 0.32, 'amethyst', AMETHYST);
        }
      }
      // Glowing starlight slit windows
      addBox(50, 0, 1.48, 0.68, 0.28, 0.92, 0.08, 'rune', RUNE);
      addBox(50, 0, 1.48, -0.68, 0.28, 0.92, 0.08, 'rune', RUNE);
      addBox(50, 0.68, 1.48, 0, 0.08, 0.92, 0.28, 'rune', RUNE);
      addBox(50, -0.68, 1.48, 0, 0.08, 0.92, 0.28, 'rune', RUNE);
    }

    if (pct >= 75) {
      // 75%: Observatory dome, star-telescope & 4 floating amethyst pylons
      addBox(75, 0, 2.48, 0, 1.66, 0.36, 1.66, 'violetStone', VIOLET_STONE);
      addBox(75, 0, 2.86, 0, 1.18, 0.44, 1.18, 'obsidian', OBSIDIAN);
      addBox(75, 0, 3.2, 0, 0.72, 0.28, 0.72, 'violetStone', VIOLET_STONE);
      // Angled star-telescope silhouette
      const scope = addBox(75, 0.48, 2.95, 0.42, 0.26, 0.26, 1.05, 'gold', GOLD);
      scope.rotation.set(-0.48, 0.45, 0);
      // 4 outer crystal pylons
      for (const sx of [-1.52, 1.52]) {
        for (const sz of [-1.52, 1.52]) {
          addBox(75, sx, 0.52, sz, 0.32, 0.96, 0.32, 'obsidian', OBSIDIAN);
          addCrystal(75, sx, 1.28, sz, 0.4, 0.7, 0.4, 'amethyst', AMETHYST);
        }
      }
    }

    if (pct >= 100) {
      // 100%: Rotating gilded armillary ring & levitating astral crystal orb
      addBox(100, 0, 2.68, 0, 1.76, 0.1, 1.76, 'gold', GOLD);
      const astralPivot = new THREE.Group();
      astralPivot.position.set(0, 4.05, 0);
      parent.add(astralPivot);
      const orb = addCrystal(100, 0, 0, 0, 0.78, 1.18, 0.78, 'rune', RUNE, astralPivot);
      const armillary = new THREE.Group();
      astralPivot.add(armillary);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        addBox(100, Math.cos(a) * 0.98, 0, Math.sin(a) * 0.98, 0.16, 0.16, 0.16, 'goldBright', GOLD_BRIGHT, armillary);
      }
      animators.push((elapsed) => {
        orb.rotation.y = elapsed * 1.5;
        orb.position.y = Math.sin(elapsed * 2.3) * 0.14;
        armillary.rotation.y = elapsed * 0.95;
        armillary.rotation.x = 0.45 + Math.sin(elapsed * 0.7) * 0.18;
      });
    }
  }

  // =========================================================================
  // 6. かぜの島 — 天空の風車タワー (Sky Windmill Aero-Tower)
  // =========================================================================
  else if (islandId === 'wind') {
    const WHITE: MatSpec = { color: 0xf8fafc, roughness: 0.38 };
    const TEAL: MatSpec = { color: 0x2dd4bf, roughness: 0.36 };
    const SKY_BLUE: MatSpec = { color: 0x0284c7, roughness: 0.3, metalness: 0.14 };
    const AERO_GLOW: MatSpec = {
      color: 0x99f6e4,
      emissive: 0x2dd4bf,
      emissiveIntensity: 0.92,
      roughness: 0.15,
      useTexture: false,
    };

    // 0%: Weathered windmill foundation & fallen sail beam
    addBox(0, 0, 0.14, 0, 1.85, 0.28, 1.85, 'white', WHITE);
    addBox(0, -0.58, 0.38, -0.45, 0.48, 0.32, 0.48, 'teal', TEAL);
    addBox(0, 0.45, 0.32, 0.48, 0.85, 0.14, 0.22, 'skyBlue', SKY_BLUE);

    if (pct >= 25) {
      // 25%: Sturdy tiered cloud-stone foundation with teal trim & arched entrance
      addBox(25, 0, 0.22, 0, 2.55, 0.44, 2.55, 'white', WHITE);
      addBox(25, 0, 0.52, 0, 1.92, 0.24, 1.92, 'teal', TEAL);
      addBox(25, 0, 0.14, 1.5, 1.05, 0.26, 0.5, 'white', WHITE);
    }

    if (pct >= 50) {
      // 50%: Tall tapered white-and-teal windmill tower + spinning 4-blade voxel rotor!
      addBox(50, 0, 1.52, 0, 1.36, 1.85, 1.36, 'white', WHITE);
      for (const sx of [-0.66, 0.66]) {
        for (const sz of [-0.66, 0.66]) {
          addBox(50, sx, 1.52, sz, 0.24, 1.85, 0.24, 'teal', TEAL);
        }
      }
      // Warm glowing tower window
      addBox(50, 0, 1.18, 0.7, 0.38, 0.46, 0.08, 'goldBright', GOLD_BRIGHT);

      // Spinning 4-blade voxel windmill rotor mounted on the front
      const rotorPivot = new THREE.Group();
      rotorPivot.position.set(0, 2.08, 0.86);
      parent.add(rotorPivot);
      addBox(50, 0, 0, 0, 0.36, 0.36, 0.32, 'skyBlue', SKY_BLUE, rotorPivot);
      const bladeLen = pct >= 100 ? 1.52 : 1.28;
      for (let b = 0; b < 4; b++) {
        const bladeGroup = new THREE.Group();
        bladeGroup.rotation.z = (b * Math.PI) / 2;
        addBox(50, 0, bladeLen * 0.52, 0, 0.14, bladeLen, 0.1, 'teal', TEAL, bladeGroup);
        addBox(
          50,
          0.22,
          bladeLen * 0.6,
          0.02,
          0.42,
          bladeLen * 0.74,
          0.06,
          pct >= 100 ? 'goldSail' : 'white',
          pct >= 100 ? { color: 0xfffbeb, roughness: 0.3 } : WHITE,
          bladeGroup,
        );
        if (pct >= 100) {
          addBox(100, 0.42, bladeLen * 0.6, 0.03, 0.08, bladeLen * 0.74, 0.08, 'gold', GOLD, bladeGroup);
        }
        rotorPivot.add(bladeGroup);
      }
      animators.push((elapsed) => {
        rotorPivot.rotation.z = -elapsed * (pct >= 100 ? 2.25 : 1.75);
      });
    }

    if (pct >= 75) {
      // 75%: Observation balcony, cerulean pitched spire roof & 4 corner aero-pillars
      addBox(75, 0, 2.52, 0, 1.76, 0.22, 1.76, 'teal', TEAL);
      addBox(75, 0, 2.86, 0, 1.48, 0.48, 1.48, 'skyBlue', SKY_BLUE);
      addBox(75, 0, 3.28, 0, 0.96, 0.42, 0.96, 'skyBlue', SKY_BLUE);
      addBox(75, 0, 3.64, 0, 0.48, 0.36, 0.48, 'aeroGlow', AERO_GLOW);
      for (const sx of [-1.52, 1.52]) {
        for (const sz of [-1.52, 1.52]) {
          addBox(75, sx, 0.52, sz, 0.3, 0.96, 0.3, 'white', WHITE);
          addCrystal(75, sx, 1.24, sz, 0.36, 0.62, 0.36, 'aeroGlow', AERO_GLOW);
        }
      }
    }

    if (pct >= 100) {
      // 100%: Golden weathervane spire + orbiting sky-wind crystal ring
      addBox(100, 0, 2.66, 0, 1.84, 0.1, 1.84, 'gold', GOLD);
      addBox(100, 0, 4.02, 0, 0.18, 0.62, 0.18, 'gold', GOLD);
      const aeroPivot = new THREE.Group();
      aeroPivot.position.set(0, 4.38, 0);
      parent.add(aeroPivot);
      const topStar = addCrystal(100, 0, 0, 0, 0.62, 0.92, 0.62, 'goldBright', GOLD_BRIGHT, aeroPivot);
      const windRing = new THREE.Group();
      windRing.position.set(0, -0.58, 0);
      aeroPivot.add(windRing);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addBox(100, Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12, 0.34, 0.1, 0.12, 'aeroGlow', AERO_GLOW, windRing);
      }
      animators.push((elapsed) => {
        topStar.rotation.y = elapsed * 1.8;
        windRing.rotation.y = elapsed * 1.45;
      });
    }
  }

  return {
    hitMeshes,
    blocks,
    materialEntries,
    materials,
    geometries,
    update(elapsed: number) {
      for (const fn of animators) fn(elapsed);
    },
  };
}
