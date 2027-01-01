import * as THREE from 'three';
import type { IslandId } from './types';
import { NAVIAN_VOXEL_DATA, VOXEL_ALPHA } from './navian-voxel-data';

export type VoxelMatKind = 'matte' | 'glossy' | 'cloud' | 'glow';
export type VoxelPartKind = 'body' | 'flame' | 'tail' | 'orbit';

interface VoxelSpec {
  x: number;
  y: number;
  z: number;
  color: number;
  mat: VoxelMatKind;
  part: VoxelPartKind;
}

export interface VoxelNavianHandle {
  id: IslandId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  update(elapsed: number, celebrating?: boolean): void;
  setSilhouette(isSilhouette: boolean): void;
}

export interface NavianVoxelMeta {
  id: IslandId;
  traitTitle: string;
  traitDesc: string;
  voxelCount: number;
}

export const NAVIAN_VOXEL_TRAITS: Record<IslandId, { traitTitle: string; traitDesc: string }> = {
  wind: {
    traitTitle: 'ふわふわ雲の精霊',
    traitDesc: 'ミントと白のふわふわ雲ボディ。くるんとした巻き毛と羽根で、さわやかな風をはこぶよ！',
  },
  leaf: {
    traitTitle: '森のきのこ冒険家',
    traitDesc: '水玉もようの赤いキノコ傘と2枚の葉っぱがチャームポイント。金のブーツで元気いっぱいはしるよ！',
  },
  light: {
    traitTitle: 'いなずまの黄金ギツネ',
    traitDesc: '大きな耳と尻尾にいなずま模様をもつキツネのナビアン。青い瞳でどんな立体も見ぬくよ！',
  },
  water: {
    traitTitle: 'しずくの宝石スライム',
    traitDesc: 'つやつやの水色ボディに紫のマントと宝石ブローチ。いろんな角度から見るのが得意だよ！',
  },
  fire: {
    traitTitle: 'マグマ岩の元気っこ',
    traitDesc: 'ゴツゴツした溶岩岩の体から光るマグマと炎がメラメラ！数えるパワーはだれにも負けないよ！',
  },
  dark: {
    traitTitle: 'ほしぞらの漆黒スライム',
    traitDesc: '紫にきらめく漆黒のしずくボディ。大きな瞳とくるんとした尻尾でむずかしい謎をときあかすよ！',
  },
};

// =========================================================================
// キャラのボクセルは、こちらで制作した6体のナビアン（目が面一の修正版）に
// 置き換え済み。元データの座標系（x:左右 / y:奥行き0=正面 / z:上）を
// アプリの座標系（x:左右 / y:上 / z:正面が+）へ変換する。
// =========================================================================
function buildVoxels(id: IslandId): VoxelSpec[] {
  const src = NAVIAN_VOXEL_DATA[id];
  const specs: VoxelSpec[] = [];
  const cx = (src.w - 1) / 2;
  const cz = (src.d - 1) / 2;
  for (let i = 0; i + 3 < src.data.length; i += 4) {
    const x = VOXEL_ALPHA.indexOf(src.data[i]);
    const zUp = VOXEL_ALPHA.indexOf(src.data[i + 1]);
    const yDepth = VOXEL_ALPHA.indexOf(src.data[i + 2]);
    const ci = VOXEL_ALPHA.indexOf(src.data[i + 3]);
    specs.push({
      x: x - cx,
      y: zUp,
      z: cz - yDepth,
      color: src.palette[ci],
      mat: src.mat,
      part: 'body',
    });
  }
  return specs;
}

const VOXEL_SPECS_CACHE: Partial<Record<IslandId, VoxelSpec[]>> = {};

export function getNavianVoxelSpecs(id: IslandId): VoxelSpec[] {
  if (!VOXEL_SPECS_CACHE[id]) {
    VOXEL_SPECS_CACHE[id] = buildVoxels(id);
  }
  return VOXEL_SPECS_CACHE[id]!;
}

// Shared unit voxel geometry & materials (low draw calls, fast shader compile)
const VOXEL_SIZE = 0.052; // 高さ約29ボクセルで旧モデル（約13×0.115）と同程度の大きさ
let sharedGeo: THREE.BoxGeometry | null = null;
let sharedMats: Record<VoxelMatKind, THREE.Material> | null = null;
let sharedSilhouetteMat: THREE.MeshStandardMaterial | null = null;

function ensureSharedResources(): {
  geo: THREE.BoxGeometry;
  mats: Record<VoxelMatKind, THREE.Material>;
  silhouetteMat: THREE.MeshStandardMaterial;
} {
  if (!sharedGeo) {
    sharedGeo = new THREE.BoxGeometry(VOXEL_SIZE * 0.96, VOXEL_SIZE * 0.96, VOXEL_SIZE * 0.96);
  }
  if (!sharedMats) {
    sharedMats = {
      matte: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.62,
        metalness: 0.04,
      }),
      glossy: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.18,
        metalness: 0.12,
      }),
      cloud: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.0,
      }),
      glow: new THREE.MeshBasicMaterial({
        color: 0xffffff,
      }),
    };
  }
  if (!sharedSilhouetteMat) {
    sharedSilhouetteMat = new THREE.MeshStandardMaterial({
      color: 0x162238,
      emissive: 0x0b1220,
      emissiveIntensity: 0.25,
      roughness: 0.85,
      metalness: 0.05,
    });
  }
  return { geo: sharedGeo, mats: sharedMats, silhouetteMat: sharedSilhouetteMat };
}

/**
 * Builds a complete animated 3D Voxel Navian model using InstancedMeshes.
 * Grounded so minY = 0 in local space, facing +Z.
 */
export function createVoxelNavian(
  id: IslandId,
  opts?: { scale?: number; silhouette?: boolean; castShadow?: boolean },
): VoxelNavianHandle {
  const specs = getNavianVoxelSpecs(id);
  const { geo, mats, silhouetteMat } = ensureSharedResources();
  const scale = opts?.scale ?? 1.0;
  const castShadow = opts?.castShadow ?? true;

  const root = new THREE.Group();
  root.scale.setScalar(scale);

  const bodyGroup = new THREE.Group();
  const flameGroup = new THREE.Group();
  const tailGroup = new THREE.Group();
  const orbitGroup = new THREE.Group();

  // Pivot adjustments for natural animations
  flameGroup.position.set(0, 9.5 * VOXEL_SIZE, 0);
  tailGroup.position.set(0, 3.8 * VOXEL_SIZE, -2.5 * VOXEL_SIZE);

  bodyGroup.add(flameGroup, tailGroup);
  root.add(bodyGroup, orbitGroup);

  // Bucket voxels by (part, mat)
  const buckets = new Map<string, VoxelSpec[]>();
  let minY = Infinity;
  for (const v of specs) {
    if (v.part === 'body' && v.y < minY) minY = v.y;
    const key = `${v.part}:${v.mat}`;
    const arr = buckets.get(key);
    if (arr) arr.push(v);
    else buckets.set(key, [v]);
  }
  if (!Number.isFinite(minY)) minY = 0;

  const meshEntries: Array<{ mesh: THREE.InstancedMesh; normalMat: THREE.Material }> = [];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  for (const [key, list] of buckets.entries()) {
    const [part, matKind] = key.split(':') as [VoxelPartKind, VoxelMatKind];
    const normalMat = mats[matKind];
    const inst = new THREE.InstancedMesh(geo, opts?.silhouette ? silhouetteMat : normalMat, list.length);
    inst.castShadow = castShadow && part !== 'orbit';
    inst.receiveShadow = castShadow && part === 'body';

    const pivot =
      part === 'flame'
        ? flameGroup.position
        : part === 'tail'
          ? tailGroup.position
          : new THREE.Vector3(0, 0, 0);

    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      const wx = v.x * VOXEL_SIZE - pivot.x;
      const wy = (v.y - minY + 0.5) * VOXEL_SIZE - pivot.y;
      const wz = v.z * VOXEL_SIZE - pivot.z;
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHex(v.color);
      inst.setColorAt(i, col);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.userData.islandId = id;

    if (part === 'flame') flameGroup.add(inst);
    else if (part === 'tail') tailGroup.add(inst);
    else if (part === 'orbit') orbitGroup.add(inst);
    else bodyGroup.add(inst);

    meshEntries.push({ mesh: inst, normalMat });
  }

  const phaseOffset =
    id === 'fire' ? 0 : id === 'water' ? 1.1 : id === 'leaf' ? 2.2 : id === 'light' ? 3.3 : id === 'dark' ? 4.4 : 5.5;

  return {
    id,
    root,
    bodyGroup,
    update(elapsed: number, celebrating = false): void {
      const t = elapsed + phaseOffset;
      if (celebrating) {
        // Lively celebratory jump with squash-and-stretch, joyful wiggle & periodic 360° spin!
        const hopWave = Math.abs(Math.sin(t * 6.2));
        const jump = Math.pow(hopWave, 0.72) * 0.42;
        bodyGroup.position.y = jump;

        // Elastic squash at landing, stretch at mid-air peak
        const stretch = (hopWave - 0.35) * 0.22;
        bodyGroup.scale.set(1 - stretch * 0.45, 1 + stretch, 1 - stretch * 0.45);

        // Excited side-to-side tilt + playful spin burst every ~1.8s
        bodyGroup.rotation.z = Math.sin(t * 6.2) * 0.16;
        const spinCycle = (elapsed * 0.65) % 1;
        const spinEase = spinCycle < 0.45 ? Math.sin((spinCycle / 0.45) * Math.PI * 0.5) * Math.PI * 2 : 0;
        bodyGroup.rotation.y = spinEase + Math.sin(t * 3.1) * 0.32;
      } else {
        // Gentle floating bob & playful tilt
        bodyGroup.position.y = Math.sin(t * 2.4) * 0.08 + 0.08;
        bodyGroup.scale.set(1, 1, 1);
        bodyGroup.rotation.z = Math.sin(t * 1.5) * 0.05;
        bodyGroup.rotation.y = Math.sin(t * 1.1) * 0.14;
      }

      // Animated erupting flame (fire)
      if (flameGroup.children.length > 0) {
        const boost = celebrating ? 1.24 : 1.0;
        const flick = boost + Math.sin(t * 14) * 0.16 + Math.cos(t * 9) * 0.09;
        flameGroup.scale.set(1 + Math.sin(t * 11) * 0.08, flick, 1 + Math.cos(t * 11) * 0.08);
        flameGroup.rotation.y = Math.sin(t * 7) * 0.18;
      }

      // Animated wagging/swaying tail (light fox & dark slime)
      if (tailGroup.children.length > 0) {
        const wagSpeed = celebrating ? 12.5 : 4.2;
        const wagAmp = celebrating ? 0.32 : 0.22;
        tailGroup.rotation.y = Math.sin(t * wagSpeed) * wagAmp;
        tailGroup.rotation.z = Math.cos(t * wagSpeed * 0.7) * 0.1;
      }

      // Orbiting voxel accents (feathers, spores, sparks, droplets, embers, stars)
      if (orbitGroup.children.length > 0) {
        orbitGroup.rotation.y = t * (celebrating ? 3.2 : 0.75);
        orbitGroup.position.y = Math.sin(t * (celebrating ? 5.2 : 3.0)) * (celebrating ? 0.16 : 0.07) + (celebrating ? 0.14 : 0.06);
      }
    },
    setSilhouette(isSilhouette: boolean): void {
      for (const entry of meshEntries) {
        entry.mesh.material = isSilhouette ? silhouetteMat : entry.normalMat;
      }
    },
  };
}
