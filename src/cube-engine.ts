import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { detectMonumentUpgrade, getSpecialBlockByHex, ISLANDS, SANDBOX_ISLAND_META } from './data';
import { createVoxelNavian, type VoxelNavianHandle } from './navian-voxel';
import type { IslandId, SandboxIslandData, ViewPreset, VoxelStructure, WorldIslandId } from './types';
import {
  buildIconicIslandMonument,
  type MonumentBlockEntry,
  type MonumentMaterialEntry,
} from './island-monuments';
import { buildSandboxWorldIsland, buildThemedWorldIsland, type IslandAmbientLights } from './world-islands';

export interface StudioInteractionCallbacks {
  onIslandClick?: (id: WorldIslandId) => void;
  onCellTap?: (x: number, y: number, structureIndex: 0 | 1) => void;
}

interface IslandVisual {
  id: IslandId;
  root: THREE.Group;
  baseY: number;
  phase: number;
  landmarkGroup: THREE.Group;
  landmarkBaseY: number;
  landmarkHitMeshes: THREE.Object3D[];
  landmarkBlocks: MonumentBlockEntry[];
  landmarkMaterialEntries: MonumentMaterialEntry[];
  landmarkMaterials: THREE.Material[];
  landmarkGeometries: THREE.BufferGeometry[];
  updateMonument: (elapsed: number) => void;
  navian: VoxelNavianHandle;
  restorationPct: number;
  celebrateTimer: number;
  restoreGlowTimer: number;
  restoreTotalDur: number;
  restoreHighlightTier: number;
  restoreIsUpgrade: boolean;
  restoreSparkAccum: number;
  updateEffect: (dt: number, elapsed: number) => void;
}

interface SandboxIslandVisual {
  root: THREE.Group;
  baseY: number;
  phase: number;
  previewGroup: THREE.Group;
  previewMesh: THREE.InstancedMesh | null;
  previewMat: THREE.MeshStandardMaterial;
  updateEffect: (dt: number, elapsed: number) => void;
}

interface CubeEntry {
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  x: number;
  y: number;
  z: number;
  structureIndex: 0 | 1;
}

interface CelebrationParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
  kind: 'star' | 'confetti' | 'rise';
  phase: number;
  swirlCenter?: THREE.Vector3;
  swirlRadius?: number;
  swirlAngle?: number;
}

interface PulseRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  startRadius: number;
  endRadius: number;
  riseSpeed: number;
}

interface UpgradeBeam {
  outerMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  outerMat: THREE.ShaderMaterial;
  innerMat: THREE.ShaderMaterial;
  active: boolean;
  islandId: IslandId | null;
  life: number;
  maxLife: number;
  baseHeight: number;
  baseRadius: number;
}

interface ScheduledUpgradeEffect {
  delay: number;
  islandId: IslandId;
  yOffset: number;
  ringColor: number;
  ringStart: number;
  ringEnd: number;
  ringRise: number;
  accentHex: number;
  burstStars: number;
  burstRise: number;
  burstSpread: number;
}

const CELEBRATION_PALETTE = [
  0xffe066, // warm gold
  0xff6b8b, // cheerful coral-pink
  0x38bdf8, // bright sky blue
  0x4ade80, // lively mint green
  0xc084fc, // soft starlight purple
  0xfffbeb, // sparkling white-gold
];

export class CubeEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private worldGroup = new THREE.Group();
  private studioGroup = new THREE.Group();
  private studioNavianGroup = new THREE.Group();
  private cloudsGroup = new THREE.Group();
  private particlesGroup = new THREE.Group();

  private islands: IslandVisual[] = [];
  private sandboxIsland: SandboxIslandVisual | null = null;
  private islandHitMeshes: THREE.Object3D[] = [];
  private ambientLights!: IslandAmbientLights;
  private studioNavianCache = new Map<IslandId, VoxelNavianHandle>();
  private activeStudioNavian: VoxelNavianHandle | null = null;

  private studioCubes: CubeEntry[] = [];
  private interactiveTiles: THREE.Mesh[] = [];
  private diffRings: THREE.Mesh[] = [];
  private hoverTile: THREE.Mesh | null = null;
  private studioBaseDistance = 7.2;

  private cubeGeo: THREE.BoxGeometry;
  private unitBoxGeo: THREE.BoxGeometry;
  private cubeEdgeGeo: THREE.EdgesGeometry;
  private cubeTexture: THREE.CanvasTexture;
  private edgeMat: THREE.LineBasicMaterial;
  private tileGeo: THREE.BoxGeometry;

  // Shared particle geometries & cached materials (zero per-burst allocations/leaks)
  private sparkStarGeo: THREE.OctahedronGeometry;
  private sparkCubeGeo: THREE.BoxGeometry;
  private confettiGeo: THREE.BoxGeometry;
  private pulseRingGeo: THREE.TorusGeometry;
  private beamGeo: THREE.CylinderGeometry;
  private particleMatCache = new Map<number, THREE.MeshBasicMaterial>();
  private pulseRings: PulseRing[] = [];
  private upgradeBeam!: UpgradeBeam;
  private scheduledUpgradeEffects: ScheduledUpgradeEffect[] = [];
  private celebrationParticles: CelebrationParticle[] = [];

  private mode: 'world' | 'studio' = 'world';
  private elapsed = 0;
  private explodeFactor = 0;
  private explodeTarget = 0;
  private celebrateTimer = 0;

  // Smooth camera transition
  private camLerpActive = false;
  private camTargetPos = new THREE.Vector3();
  private camTargetLook = new THREE.Vector3();

  // Pointer tap vs drag disambiguation
  private pointerDownPos = new THREE.Vector2();
  private pointerDownTime = 0;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  private callbacks: StudioInteractionCallbacks = {};

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9fd8fb, 0.006);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 240);
    this.camera.position.set(0, 17.0, 27.0);

    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = isCoarsePointer ? 0.075 : 0.08;
    this.controls.rotateSpeed = isCoarsePointer ? 0.78 : 0.85;
    this.controls.zoomSpeed = isCoarsePointer ? 0.85 : 0.9;
    this.controls.enablePan = false;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    this.controls.minDistance = 12;
    this.controls.maxDistance = 48;
    this.controls.maxPolarAngle = Math.PI * 0.47;

    // Shared crisp voxel geometry & subtle bevel face texture
    this.cubeGeo = new THREE.BoxGeometry(0.96, 0.96, 0.96);
    this.unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.cubeEdgeGeo = new THREE.EdgesGeometry(this.cubeGeo);
    this.edgeMat = new THREE.LineBasicMaterial({ color: 0x16243d, transparent: true, opacity: 0.42 });
    this.cubeTexture = this.createVoxelBevelTexture();
    this.tileGeo = new THREE.BoxGeometry(0.94, 0.14, 0.94);

    // Shared celebration VFX geometries & pooled expanding/ascending magic rings + light pillar
    this.sparkStarGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.sparkCubeGeo = new THREE.BoxGeometry(0.13, 0.13, 0.13);
    this.confettiGeo = new THREE.BoxGeometry(0.22, 0.04, 0.13);
    this.pulseRingGeo = new THREE.TorusGeometry(1.0, 0.055, 8, 28);
    this.beamGeo = new THREE.CylinderGeometry(0.85, 1.15, 1.0, 24, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
    for (const hex of CELEBRATION_PALETTE) {
      this.getParticleMat(hex);
    }
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.pulseRingGeo, mat);
      mesh.rotation.x = Math.PI / 2;
      mesh.visible = false;
      this.particlesGroup.add(mesh);
      this.pulseRings.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 1,
        startRadius: 0.4,
        endRadius: 2.8,
        riseSpeed: 0,
      });
    }

    const createBeamMat = (colorA: number, colorB: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColorA: { value: new THREE.Color(colorA) },
          uColorB: { value: new THREE.Color(colorB) },
          uOpacity: { value: 0.0 },
          uTime: { value: 0.0 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          uniform float uOpacity;
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            float vFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
            float rays = 0.62 + 0.38 * sin(vUv.x * 37.699 + uTime * 3.8) * sin(vUv.y * 10.0 - uTime * 5.2);
            float shimmer = 0.78 + 0.22 * sin(vUv.x * 18.849 - uTime * 2.4);
            vec3 col = mix(uColorA, uColorB, clamp(vUv.y * 1.15, 0.0, 1.0));
            float alpha = vFade * rays * shimmer * uOpacity;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

    const outerBeamMat = createBeamMat(0xffe066, 0x38bdf8);
    const innerBeamMat = createBeamMat(0xfffbeb, 0xffe066);
    const outerBeamMesh = new THREE.Mesh(this.beamGeo, outerBeamMat);
    const innerBeamMesh = new THREE.Mesh(this.beamGeo, innerBeamMat);
    outerBeamMesh.visible = false;
    innerBeamMesh.visible = false;
    this.particlesGroup.add(outerBeamMesh, innerBeamMesh);
    this.upgradeBeam = {
      outerMesh: outerBeamMesh,
      innerMesh: innerBeamMesh,
      outerMat: outerBeamMat,
      innerMat: innerBeamMat,
      active: false,
      islandId: null,
      life: 0,
      maxLife: 1,
      baseHeight: 5.5,
      baseRadius: 1.85,
    };

    this.setupLightingAndSky();
    this.buildClouds();
    this.buildWorldIslands();

    this.scene.add(this.cloudsGroup);
    this.scene.add(this.worldGroup);
    this.scene.add(this.studioGroup);
    this.scene.add(this.studioNavianGroup);
    this.scene.add(this.particlesGroup);
    this.studioGroup.visible = false;
    this.studioNavianGroup.visible = false;

    this.bindEvents();
    this.resize();
  }

  setCallbacks(cb: StudioInteractionCallbacks): void {
    this.callbacks = cb;
  }

  private createVoxelBevelTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    // Base light surface
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 128, 128);
    // Subtle inner bevel highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 116, 116);
    // Subtle outer border shadow so stacked cubes separate cleanly
    ctx.strokeStyle = 'rgba(15,23,42,0.22)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 122, 122);
    // Soft center gloss
    const grad = ctx.createRadialGradient(44, 40, 6, 64, 64, 70);
    grad.addColorStop(0, 'rgba(255,255,255,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0.06)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private setupLightingAndSky(): void {
    // Atmospheric sky dome shader
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#38bdf8') },
        uHorizon: { value: new THREE.Color('#93ddff') },
        uGround: { value: new THREE.Color('#7dd3fc') },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(mat3(modelMatrix) * position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, -1.0, 1.0);
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(max(h, 1e-4), 0.58))
            : mix(uHorizon, uGround, pow(max(-h, 1e-4), 0.5));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(140, 24, 16), skyMat);
    this.scene.add(skyDome);

    // Balanced 3-point lighting rig (kept constant — never toggled)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x9fc7e8, 1.65);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7e6, 2.45);
    sun.position.set(16, 28, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x93c5fd, 0.72);
    rim.position.set(-14, 12, -14);
    this.scene.add(rim);

    // Pooled world-map elemental PointLights (always visible under scene to avoid shader recompiles;
    // intensity is set to 0 in studio mode)
    const fireLight = new THREE.PointLight(0xff5e1a, 7.5, 15.0, 1.5);
    fireLight.position.set(-10.4, 3.8, -4.6);
    this.scene.add(fireLight);

    const lightIslandLight = new THREE.PointLight(0xffe066, 4.8, 14.0, 1.5);
    lightIslandLight.position.set(-9.8, 3.6, 5.8);
    this.scene.add(lightIslandLight);

    this.ambientLights = { fireLight, lightIslandLight };
  }

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.0,
    });
    const positions: Array<[number, number, number, number]> = [
      [-26, 8.5, -22, 2.0],
      [24, 9.2, -20, 2.2],
      [-29, 3.2, 9, 1.6],
      [28, 4.8, 11, 1.8],
      [0, 11.0, -28, 2.4],
      [-16, -4.8, -16, 1.6],
      [18, -4.2, -12, 1.4],
    ];
    for (const [cx, cy, cz, sc] of positions) {
      const g = new THREE.Group();
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.6), cloudMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.3), cloudMat);
      b2.position.set(0.3, 0.45, 0);
      const b3 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.75, 1.2), cloudMat);
      b3.position.set(-0.9, 0.15, 0.2);
      g.add(b1, b2, b3);
      g.position.set(cx, cy, cz);
      g.scale.setScalar(sc);
      this.cloudsGroup.add(g);
    }
  }

  private buildWorldIslands(): void {
    this.islands = [];
    this.islandHitMeshes = [];

    for (let idx = 0; idx < ISLANDS.length; idx++) {
      const isl = ISLANDS[idx];
      const built = buildThemedWorldIsland(isl, this.cubeTexture, this.ambientLights);
      const root = built.root;
      root.position.set(...isl.worldPos);

      for (const hit of built.hitMeshes) {
        this.islandHitMeshes.push(hit);
      }

      // Iconic central monument group that grows grander from 0% -> 25% -> 50% -> 75% -> 100%
      const landmarkGroup = new THREE.Group();
      landmarkGroup.position.copy(built.landmarkAnchor);
      root.add(landmarkGroup);

      // 3D Voxel Navian resident sitting naturally on each island's spacious front-right terrace
      const navian = createVoxelNavian(isl.id, { scale: 1.05, castShadow: true });
      navian.root.position.copy(built.navianAnchor);
      // Angle gently toward the world camera
      navian.root.rotation.y = Math.atan2(-isl.worldPos[0] * 0.45, 24 - isl.worldPos[2]);
      root.add(navian.root);
      navian.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.userData.islandId = isl.id;
          this.islandHitMeshes.push(obj);
        }
      });

      this.worldGroup.add(root);
      this.islands.push({
        id: isl.id,
        root,
        baseY: isl.worldPos[1],
        phase: idx * 1.05,
        landmarkGroup,
        landmarkBaseY: built.landmarkAnchor.y,
        landmarkHitMeshes: [],
        landmarkBlocks: [],
        landmarkMaterialEntries: [],
        landmarkMaterials: [],
        landmarkGeometries: [],
        updateMonument: () => {},
        navian,
        restorationPct: -1,
        celebrateTimer: 0,
        restoreGlowTimer: 0,
        restoreTotalDur: 3.2,
        restoreHighlightTier: 0,
        restoreIsUpgrade: false,
        restoreSparkAccum: 0,
        updateEffect: built.update,
      });
    }

    // 7th floating island: 「まっさらな島」 (Blank / Sandbox Island)
    const sbBuilt = buildSandboxWorldIsland(this.cubeTexture);
    sbBuilt.root.position.set(...SANDBOX_ISLAND_META.worldPos);
    for (const hit of sbBuilt.hitMeshes) {
      this.islandHitMeshes.push(hit);
    }
    const previewGroup = new THREE.Group();
    previewGroup.position.copy(sbBuilt.landmarkAnchor);
    sbBuilt.root.add(previewGroup);
    const previewMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.cubeTexture,
      roughness: 0.42,
      metalness: 0.04,
    });
    this.worldGroup.add(sbBuilt.root);
    this.sandboxIsland = {
      root: sbBuilt.root,
      baseY: SANDBOX_ISLAND_META.worldPos[1],
      phase: 6.3,
      previewGroup,
      previewMesh: null,
      previewMat,
      updateEffect: sbBuilt.update,
    };
  }

  /** Dynamically renders a miniature 3D voxel preview of the player's saved sandbox island on the world map */
  updateSandboxWorldPreview(data: SandboxIslandData): void {
    const sb = this.sandboxIsland;
    if (!sb) return;

    if (sb.previewMesh) {
      sb.previewGroup.remove(sb.previewMesh);
      this.islandHitMeshes = this.islandHitMeshes.filter((m) => m !== sb.previewMesh);
      sb.previewMesh.dispose();
      sb.previewMesh = null;
    }

    const cubes = data.cubes;
    if (!cubes || cubes.length === 0) return;

    const gridSize = Math.max(4, data.gridSize || SANDBOX_ISLAND_META.gridSize);
    // Fit comfortably inside the expanded central flat lawn pad (~3.35 world units wide)
    const miniUnit = 3.35 / gridSize;
    const half = (gridSize - 1) / 2;

    const inst = new THREE.InstancedMesh(this.unitBoxGeo, sb.previewMat, cubes.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.userData.islandId = 'sandbox';

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const cubeSize = miniUnit * 0.96;

    for (let i = 0; i < cubes.length; i++) {
      const c = cubes[i];
      dummy.position.set((c.x - half) * miniUnit, (c.z + 0.5) * miniUnit, (c.y - half) * miniUnit);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(cubeSize, cubeSize, cubeSize);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.set(c.color);
      inst.setColorAt(i, col);
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();

    sb.previewGroup.add(inst);
    sb.previewMesh = inst;
    this.islandHitMeshes.push(inst);
  }

  /** Updates each island's iconic central 3D voxel monument according to its restoration percentage */
  updateWorldRestorations(pctMap: Record<IslandId, number>): void {
    for (const iv of this.islands) {
      const pct = pctMap[iv.id] ?? 0;
      if (iv.restorationPct === pct) continue;
      iv.restorationPct = pct;

      // Remove old landmark hit meshes from raycast list
      if (iv.landmarkHitMeshes.length > 0) {
        const oldSet = new Set(iv.landmarkHitMeshes);
        this.islandHitMeshes = this.islandHitMeshes.filter((m) => !oldSet.has(m));
        iv.landmarkHitMeshes = [];
      }

      // Clear old landmark children & dispose previous per-island monument resources
      while (iv.landmarkGroup.children.length > 0) {
        iv.landmarkGroup.remove(iv.landmarkGroup.children[0]);
      }
      for (const m of iv.landmarkMaterials) {
        m.dispose();
      }
      for (const geo of iv.landmarkGeometries) {
        geo.dispose();
      }
      iv.landmarkMaterials = [];
      iv.landmarkMaterialEntries = [];
      iv.landmarkGeometries = [];
      iv.landmarkBlocks = [];
      iv.landmarkGroup.scale.set(1, 1, 1);
      iv.landmarkGroup.position.y = iv.landmarkBaseY;

      const built = buildIconicIslandMonument(
        iv.id,
        pct,
        iv.landmarkGroup,
        this.unitBoxGeo,
        this.cubeTexture,
      );
      iv.landmarkHitMeshes = built.hitMeshes;
      for (const hit of built.hitMeshes) {
        this.islandHitMeshes.push(hit);
      }
      iv.landmarkBlocks = built.blocks;
      iv.landmarkMaterialEntries = built.materialEntries;
      iv.landmarkMaterials = built.materials;
      iv.landmarkGeometries = built.geometries;
      iv.updateMonument = built.update;
    }
  }

  async warmup(): Promise<void> {
    await this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  setMode(mode: 'world' | 'studio'): void {
    this.mode = mode;
    this.worldGroup.visible = mode === 'world';
    this.studioGroup.visible = mode === 'studio';
    this.studioNavianGroup.visible = mode === 'studio' && this.activeStudioNavian !== null;
    this.explodeFactor = 0;
    this.explodeTarget = 0;
    this.celebrateTimer = 0;
    this.clearParticles();

    if (mode === 'world') {
      this.controls.minDistance = 12;
      this.controls.maxDistance = 48;
      this.controls.maxPolarAngle = Math.PI * 0.47;
      this.lerpCameraTo(new THREE.Vector3(0, 16.5, 26.0), new THREE.Vector3(0, -0.8, 0.4));
    } else {
      this.ambientLights.fireLight.intensity = 0;
      this.ambientLights.lightIslandLight.intensity = 0;
      this.controls.minDistance = 4.2;
      this.controls.maxDistance = 36;
      this.controls.maxPolarAngle = Math.PI * 0.49;
    }
    this.resize();
  }

  /** Shows or hides the active island's 3D Voxel Navian as a floating guide mascot in Play mode */
  setStudioNavian(id: IslandId | null, isDual = false): void {
    for (const h of this.studioNavianCache.values()) {
      h.root.visible = false;
    }
    if (!id) {
      this.activeStudioNavian = null;
      this.studioNavianGroup.visible = false;
      return;
    }

    let handle = this.studioNavianCache.get(id);
    if (!handle) {
      handle = createVoxelNavian(id, { scale: 0.72, castShadow: true });
      this.studioNavianGroup.add(handle.root);
      this.studioNavianCache.set(id, handle);
    }
    handle.root.visible = true;
    // Float cleanly beside the puzzle pedestal without blocking cubes
    handle.root.position.set(isDual ? 0 : -3.45, 0.55, isDual ? -3.4 : -1.55);
    handle.root.rotation.y = isDual ? 0 : 0.48;
    this.activeStudioNavian = handle;
    this.studioNavianGroup.visible = this.mode === 'studio';
  }

  clearStudio(): void {
    while (this.studioGroup.children.length > 0) {
      this.studioGroup.remove(this.studioGroup.children[0]);
    }
    this.studioCubes = [];
    this.interactiveTiles = [];
    this.diffRings = [];
    this.hoverTile = null;
  }

  /**
   * Renders one or two voxel structures in the 3D studio.
   */
  renderStudio(opts: {
    structureA: VoxelStructure;
    structureB?: VoxelStructure;
    interactiveIndex?: 0 | 1 | 'both' | 'none';
    accentColor?: string;
    labelA?: string;
    labelB?: string;
    foundDiffs?: Array<{ x: number; y: number }>;
    showMirrorPlane?: boolean;
    ghostTarget?: VoxelStructure;
    islandTheme?: 'default' | 'sandbox';
    keepCamera?: boolean;
  }): void {
    this.clearStudio();
    const dual = Boolean(opts.structureB);
    const gap = dual ? Math.max(opts.structureA.width, opts.structureB!.width) * 0.58 + 1.45 : 0;
    const isSandbox = opts.islandTheme === 'sandbox';
    this.studioBaseDistance = dual ? 11.8 : isSandbox ? Math.max(14.0, opts.structureA.width * 1.55) : 7.2;

    this.buildSingleStructureInStudio(
      opts.structureA,
      dual ? -gap : 0,
      0,
      opts.interactiveIndex === 0 || opts.interactiveIndex === 'both',
      opts.accentColor ?? '#38bdf8',
      opts.foundDiffs ?? [],
      opts.ghostTarget,
      opts.islandTheme ?? 'default',
    );

    if (opts.structureB) {
      this.buildSingleStructureInStudio(
        opts.structureB,
        gap,
        1,
        opts.interactiveIndex === 1 || opts.interactiveIndex === 'both',
        '#f59e0b',
        opts.foundDiffs ?? [],
        undefined,
        'default',
      );
    }

    if (opts.showMirrorPlane && dual) {
      const mirrorH = Math.max(opts.structureA.maxHeight, opts.structureB?.maxHeight ?? 2) + 0.9;
      const mirrorD = Math.max(opts.structureA.depth, opts.structureB?.depth ?? 2) + 0.8;
      const paneMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        roughness: 0.1,
        metalness: 0.35,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.08, mirrorH, mirrorD), paneMat);
      pane.position.set(0, mirrorH * 0.5 - 0.2, 0);
      this.studioGroup.add(pane);

      const frameMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.7,
        roughness: 0.25,
      });
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, mirrorD + 0.14), frameMat);
      topBar.position.set(0, mirrorH - 0.2, 0);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, mirrorD + 0.14), frameMat);
      botBar.position.set(0, -0.2, 0);
      this.studioGroup.add(topBar, botBar);
    }

    if (!opts.keepCamera) {
      this.applyViewPreset('reset', dual);
    }
  }

  private buildSingleStructureInStudio(
    s: VoxelStructure,
    offsetX: number,
    structureIndex: 0 | 1,
    interactive: boolean,
    defaultColor: string,
    foundDiffs: Array<{ x: number; y: number }>,
    ghostTarget?: VoxelStructure,
    islandTheme: 'default' | 'sandbox' = 'default',
  ): void {
    const group = new THREE.Group();
    group.position.set(offsetX, 0, 0);
    this.studioGroup.add(group);

    const halfW = (s.width - 1) / 2;
    const halfD = (s.depth - 1) / 2;
    const isSandbox = islandTheme === 'sandbox';

    // Pedestal base
    const pedW = s.width + (isSandbox ? 1.5 : 0.6);
    const pedD = s.depth + (isSandbox ? 1.5 : 0.6);

    if (isSandbox) {
      // Bright pastel grassy floating island platform with tapered warm earth underside
      const grassRimMat = new THREE.MeshStandardMaterial({ color: 0x6ee7b7, roughness: 0.62 });
      const upperEarthMat = new THREE.MeshStandardMaterial({ color: 0xe6d5b8, roughness: 0.82 });
      const lowerEarthMat = new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.88 });

      const rim = new THREE.Mesh(new THREE.BoxGeometry(pedW, 0.36, pedD), grassRimMat);
      rim.position.set(0, -0.25, 0);
      rim.receiveShadow = true;
      group.add(rim);

      const tier1 = new THREE.Mesh(new THREE.BoxGeometry(pedW * 0.84, 0.85, pedD * 0.84), upperEarthMat);
      tier1.position.set(0, -0.82, 0);
      group.add(tier1);

      const tier2 = new THREE.Mesh(new THREE.BoxGeometry(pedW * 0.56, 0.85, pedD * 0.56), lowerEarthMat);
      tier2.position.set(0, -1.58, 0);
      group.add(tier2);

      const tip = new THREE.Mesh(new THREE.BoxGeometry(pedW * 0.24, 0.65, pedD * 0.24), lowerEarthMat);
      tip.position.set(0, -2.24, 0);
      group.add(tip);

      // Cute wooden signpost on the outer front-right rim (outside the buildable grid)
      const postMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.72 });
      const boardMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 });
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.9, 0.22), postMat);
      post.position.set(halfW + 0.92, 0.35, halfD + 0.75);
      post.castShadow = true;
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.14), boardMat);
      board.position.set(halfW + 0.92, 0.78, halfD + 0.75);
      board.castShadow = true;
      group.add(post, board);
    } else {
      const pedMat = new THREE.MeshStandardMaterial({
        color: structureIndex === 0 ? 0x7dd3fc : 0xfcd9a8,
        roughness: 0.72,
      });
      const pedestal = new THREE.Mesh(new THREE.BoxGeometry(pedW, 0.36, pedD), pedMat);
      pedestal.position.set(0, -0.25, 0);
      pedestal.receiveShadow = true;
      group.add(pedestal);
    }

    // Front direction arrow strip on pedestal so kids always know which side is "正面 (Front)"!
    const frontMarkerMat = new THREE.MeshStandardMaterial({
      color: 0xffbe2e,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const frontMarker = new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.8, s.width * 0.45), 0.08, 0.16), frontMarkerMat);
    frontMarker.position.set(0, -0.05, pedD / 2 - 0.14);
    group.add(frontMarker);

    // Grid tiles
    const tileLightMat = new THREE.MeshStandardMaterial({
      color: isSandbox ? 0xa7f3d0 : 0x93c5fd,
      roughness: 0.6,
    });
    const tileDarkMat = new THREE.MeshStandardMaterial({
      color: isSandbox ? 0x86efac : 0x60a5fa,
      roughness: 0.6,
    });

    // Shared ghost target materials for block-fit cavity visualization
    const ghostFillMat = ghostTarget
      ? new THREE.MeshStandardMaterial({
          color: 0xffe066,
          emissive: 0xffb300,
          emissiveIntensity: 0.55,
          transparent: true,
          opacity: 0.24,
          roughness: 0.2,
          depthWrite: false,
        })
      : null;
    const ghostEdgeMat = ghostTarget
      ? new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.92 })
      : null;

    // Layer-coded subtle tint palette when no per-cube color override is set
    const baseCol = new THREE.Color(defaultColor);

    for (let y = 0; y < s.depth; y++) {
      for (let x = 0; x < s.width; x++) {
        const wx = x - halfW;
        const wz = y - halfD;

        const tile = new THREE.Mesh(this.tileGeo, (x + y) % 2 === 0 ? tileLightMat : tileDarkMat);
        tile.position.set(wx, -0.04, wz);
        tile.receiveShadow = true;
        tile.userData = { cellX: x, cellY: y, structureIndex };
        group.add(tile);
        if (interactive) {
          this.interactiveTiles.push(tile);
        }

        const h = s.heights[y][x];
        for (let z = 0; z < h; z++) {
          const customHex = s.colors?.[`${x},${y},${z}`];
          const col = customHex ? new THREE.Color(customHex) : baseCol.clone().offsetHSL(0, 0, (z - 1) * 0.055);
          const special = isSandbox && customHex ? getSpecialBlockByHex(customHex) : undefined;
          const mat = new THREE.MeshStandardMaterial({
            color: col,
            map: this.cubeTexture,
            roughness: special ? special.roughness : 0.38,
            metalness: special ? special.metalness : 0.04,
            emissive: new THREE.Color(special?.emissiveHex ?? 0x000000),
            emissiveIntensity: special?.emissiveIntensity ?? 0,
          });
          const mesh = new THREE.Mesh(this.cubeGeo, mat);
          const basePos = new THREE.Vector3(wx, z + 0.5, wz);
          mesh.position.copy(basePos);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData = { cellX: x, cellY: y, cellZ: z, structureIndex };

          const edges = new THREE.LineSegments(this.cubeEdgeGeo, this.edgeMat);
          mesh.add(edges);

          group.add(mesh);
          this.studioCubes.push({ mesh, basePos, x, y, z, structureIndex });
          if (interactive) {
            this.interactiveTiles.push(mesh);
          }
        }

        // Translucent glowing ghost target slots for block-fit mission
        if (ghostTarget && ghostFillMat && ghostEdgeMat) {
          const targetH = ghostTarget.heights[y]?.[x] ?? 0;
          for (let z = h; z < targetH; z++) {
            const ghost = new THREE.Mesh(this.cubeGeo, ghostFillMat);
            ghost.position.set(wx, z + 0.5, wz);
            ghost.userData = { cellX: x, cellY: y, cellZ: z, structureIndex };
            const gEdges = new THREE.LineSegments(this.cubeEdgeGeo, ghostEdgeMat);
            ghost.add(gEdges);
            group.add(ghost);
            if (interactive) {
              this.interactiveTiles.push(ghost);
            }
          }
        }

        // Found difference golden ring highlight
        if (foundDiffs.some((d) => d.x === x && d.y === y)) {
          const ringMat = new THREE.MeshStandardMaterial({
            color: 0xffe066,
            emissive: 0xffbe2e,
            emissiveIntensity: 0.85,
            roughness: 0.3,
          });
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.07, 10, 24), ringMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.set(wx, Math.max(0.12, h + 0.14), wz);
          group.add(ring);
          this.diffRings.push(ring);
        }
      }
    }
  }

  setExplodeView(exploded: boolean): void {
    this.explodeTarget = exploded ? 1 : 0;
  }

  private getParticleMat(hex: number): THREE.MeshBasicMaterial {
    let mat = this.particleMatCache.get(hex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: hex });
      this.particleMatCache.set(hex, mat);
    }
    return mat;
  }

  private clearParticles(): void {
    for (const p of this.celebrationParticles) {
      this.particlesGroup.remove(p.mesh);
    }
    this.celebrationParticles = [];
    this.scheduledUpgradeEffects = [];
    for (const r of this.pulseRings) {
      r.active = false;
      r.mesh.visible = false;
      r.mat.opacity = 0;
      r.riseSpeed = 0;
    }
    this.upgradeBeam.active = false;
    this.upgradeBeam.islandId = null;
    this.upgradeBeam.outerMesh.visible = false;
    this.upgradeBeam.innerMesh.visible = false;
    this.upgradeBeam.outerMat.uniforms.uOpacity.value = 0;
    this.upgradeBeam.innerMat.uniforms.uOpacity.value = 0;
  }

  private spawnPulseRing(
    center: THREE.Vector3,
    colorHex: number,
    startRadius: number,
    endRadius: number,
    duration = 0.85,
    riseSpeed = 0,
  ): void {
    const slot = this.pulseRings.find((r) => !r.active) ?? this.pulseRings[0];
    slot.active = true;
    slot.life = duration;
    slot.maxLife = duration;
    slot.startRadius = startRadius;
    slot.endRadius = endRadius;
    slot.riseSpeed = riseSpeed;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.94;
    slot.mesh.position.copy(center);
    slot.mesh.scale.setScalar(startRadius);
    slot.mesh.visible = true;
  }

  private activateUpgradeBeam(
    islandId: IslandId,
    pos: THREE.Vector3,
    accentHex: number,
    isGrand: boolean,
  ): void {
    const b = this.upgradeBeam;
    b.active = true;
    b.islandId = islandId;
    b.maxLife = isGrand ? 3.4 : 2.5;
    b.life = b.maxLife;
    b.baseHeight = isGrand ? 7.4 : 5.8;
    b.baseRadius = isGrand ? 2.1 : 1.75;

    b.outerMat.uniforms.uColorA.value.setHex(0xffe066);
    b.outerMat.uniforms.uColorB.value.setHex(accentHex);
    b.outerMat.uniforms.uOpacity.value = 0.0;
    b.innerMat.uniforms.uColorA.value.setHex(0xfffbeb);
    b.innerMat.uniforms.uColorB.value.setHex(0xffe066);
    b.innerMat.uniforms.uOpacity.value = 0.0;

    b.outerMesh.position.set(pos.x, pos.y - 0.1, pos.z);
    b.innerMesh.position.set(pos.x, pos.y - 0.1, pos.z);
    b.outerMesh.scale.set(b.baseRadius, b.baseHeight, b.baseRadius);
    b.innerMesh.scale.set(b.baseRadius * 0.52, b.baseHeight * 1.15, b.baseRadius * 0.52);
    b.outerMesh.visible = true;
    b.innerMesh.visible = true;
  }

  private spawnBurstAt(
    center: THREE.Vector3,
    opts: {
      starCount: number;
      confettiCount: number;
      riseCount?: number;
      spread: number;
      speedY: number;
      accentHex?: number;
    },
  ): void {
    const palette = opts.accentHex ? [...CELEBRATION_PALETTE, opts.accentHex, opts.accentHex] : CELEBRATION_PALETTE;

    // 1. Glowing 3D voxel stars bursting outward
    for (let i = 0; i < opts.starCount; i++) {
      const hex = palette[i % palette.length];
      const mesh = new THREE.Mesh(i % 3 === 0 ? this.sparkCubeGeo : this.sparkStarGeo, this.getParticleMat(hex));
      const ang = (i / Math.max(1, opts.starCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const spd = (1.6 + Math.random() * 2.8) * (opts.spread * 0.55);
      mesh.position.set(
        center.x + (Math.random() - 0.5) * opts.spread * 0.8,
        center.y + 0.3 + Math.random() * 0.9,
        center.z + (Math.random() - 0.5) * opts.spread * 0.8,
      );
      const maxLife = 1.15 + Math.random() * 0.65;
      const baseScale = 0.8 + Math.random() * 0.65;
      mesh.scale.setScalar(baseScale);
      this.particlesGroup.add(mesh);
      this.celebrationParticles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, opts.speedY * (0.75 + Math.random() * 0.6), Math.sin(ang) * spd),
        rotVel: new THREE.Vector3(3 + Math.random() * 5, 4 + Math.random() * 5, 2 + Math.random() * 4),
        life: maxLife,
        maxLife,
        baseScale,
        kind: 'star',
        phase: Math.random() * Math.PI * 2,
      });
    }

    // 2. Colorful fluttering voxel confetti chips
    for (let i = 0; i < opts.confettiCount; i++) {
      const hex = palette[(i + 2) % palette.length];
      const mesh = new THREE.Mesh(this.confettiGeo, this.getParticleMat(hex));
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.2 + Math.random() * 2.4) * (opts.spread * 0.55);
      mesh.position.set(
        center.x + (Math.random() - 0.5) * opts.spread,
        center.y + 0.6 + Math.random() * 1.1,
        center.z + (Math.random() - 0.5) * opts.spread,
      );
      const maxLife = 1.45 + Math.random() * 0.75;
      const baseScale = 0.85 + Math.random() * 0.55;
      mesh.scale.setScalar(baseScale);
      this.particlesGroup.add(mesh);
      this.celebrationParticles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, opts.speedY * (0.6 + Math.random() * 0.55), Math.sin(ang) * spd),
        rotVel: new THREE.Vector3(5 + Math.random() * 6, 4 + Math.random() * 6, 5 + Math.random() * 6),
        life: maxLife,
        maxLife,
        baseScale,
        kind: 'confetti',
        phase: Math.random() * Math.PI * 2,
      });
    }

    // 3. Swirling rising voxel sparkles
    const riseCount = opts.riseCount ?? 0;
    for (let i = 0; i < riseCount; i++) {
      const hex = i % 3 === 0 ? 0xfffbeb : i % 3 === 1 ? 0xffe066 : (opts.accentHex ?? 0xffe066);
      const mesh = new THREE.Mesh(i % 2 === 0 ? this.sparkStarGeo : this.sparkCubeGeo, this.getParticleMat(hex));
      const ang = (i / Math.max(1, riseCount)) * Math.PI * 2;
      const radius = 0.45 + Math.random() * opts.spread * 0.65;
      mesh.position.set(center.x + Math.cos(ang) * radius, center.y + Math.random() * 0.5, center.z + Math.sin(ang) * radius);
      const maxLife = 1.35 + Math.random() * 0.75;
      const baseScale = 0.7 + Math.random() * 0.6;
      mesh.scale.setScalar(baseScale);
      this.particlesGroup.add(mesh);
      this.celebrationParticles.push({
        mesh,
        vel: new THREE.Vector3(0, 1.75 + Math.random() * 1.45, 0),
        rotVel: new THREE.Vector3(2.5, 4.5, 2.0),
        life: maxLife,
        maxLife,
        baseScale,
        kind: 'rise',
        phase: Math.random() * Math.PI * 2,
        swirlCenter: center.clone(),
        swirlRadius: radius,
        swirlAngle: ang,
      });
    }
  }

  triggerCelebrateGlow(accentColor?: string): void {
    this.celebrateTimer = 2.4;
    const accentHex = accentColor ? new THREE.Color(accentColor).getHex() : 0xffe066;

    // Rich 3D voxel stars, colorful confetti, and golden pulse ring around the puzzle
    const puzzleCenter = new THREE.Vector3(0, 0.55, 0);
    this.spawnBurstAt(puzzleCenter, {
      starCount: 20,
      confettiCount: 28,
      riseCount: 10,
      spread: 2.2,
      speedY: 4.4,
      accentHex,
    });
    this.spawnPulseRing(new THREE.Vector3(0, 0.08, 0), 0xffe066, 0.5, 3.6, 0.9, 0.45);
    this.spawnPulseRing(new THREE.Vector3(0, 0.25, 0), accentHex, 0.35, 2.8, 0.75, 0.6);

    // Extra joyful sparkle burst right around the cheering studio Navian!
    if (this.activeStudioNavian && this.studioNavianGroup.visible) {
      const navPos = new THREE.Vector3();
      this.activeStudioNavian.root.getWorldPosition(navPos);
      navPos.y += 0.45;
      this.spawnBurstAt(navPos, {
        starCount: 10,
        confettiCount: 8,
        riseCount: 6,
        spread: 1.1,
        speedY: 3.4,
        accentHex,
      });
      this.spawnPulseRing(new THREE.Vector3(navPos.x, navPos.y - 0.35, navPos.z), 0xffe066, 0.25, 1.65, 0.75, 0.3);
    }
  }

  /**
   * Triggers a sparkling 3D restoration celebration on a world-map island.
   * When crossing a monument upgrade threshold (0% -> 25% -> 50% -> 75% -> 100%),
   * launches a dazzling light pillar, multi-beat ascending golden & attribute rings,
   * radiant whole-monument flash + elastic pop-bounce, and abundant star sparkles!
   */
  triggerIslandRestorationCelebration(islandId: IslandId, prevPct: number, newPct: number): void {
    const iv = this.islands.find((item) => item.id === islandId);
    if (!iv) return;

    const isl = ISLANDS.find((item) => item.id === islandId)!;
    const accentHex = new THREE.Color(isl.accentColor).getHex();

    const upgradedStage = detectMonumentUpgrade(prevPct, newPct);
    const isUpgrade = upgradedStage !== null;
    const highlightTier = upgradedStage ?? 0;
    const isGrand = upgradedStage === 100;
    const dur = isGrand ? 4.6 : isUpgrade ? 3.8 : 2.8;

    iv.celebrateTimer = dur;
    iv.restoreGlowTimer = dur;
    iv.restoreTotalDur = dur;
    iv.restoreHighlightTier = highlightTier;
    iv.restoreIsUpgrade = isUpgrade;
    iv.restoreSparkAccum = 0;

    // Update matrices so world positions are exact even on the first frame back on world map
    iv.root.updateMatrixWorld(true);
    const landmarkPos = new THREE.Vector3();
    iv.landmarkGroup.getWorldPosition(landmarkPos);

    if (isUpgrade) {
      // 1. Radiant ascending light pillar centered on the upgraded monument
      this.activateUpgradeBeam(islandId, landmarkPos, accentHex, isGrand);

      // 2. Immediate grand golden & attribute-colored sparkle burst + ascending rings
      this.spawnBurstAt(landmarkPos, {
        starCount: isGrand ? 38 : 26,
        confettiCount: isGrand ? 32 : 20,
        riseCount: isGrand ? 26 : 18,
        spread: isGrand ? 2.6 : 2.25,
        speedY: isGrand ? 5.8 : 4.8,
        accentHex,
      });
      this.spawnPulseRing(
        new THREE.Vector3(landmarkPos.x, landmarkPos.y + 0.15, landmarkPos.z),
        0xffe066,
        0.55,
        isGrand ? 4.6 : 4.0,
        1.15,
        2.3,
      );
      this.spawnPulseRing(
        new THREE.Vector3(landmarkPos.x, landmarkPos.y + 0.55, landmarkPos.z),
        accentHex,
        0.4,
        isGrand ? 3.8 : 3.3,
        1.0,
        2.8,
      );

      // 3. Staggered ascending rings & summit star bursts for dramatic evolution pacing
      this.scheduledUpgradeEffects.push(
        {
          delay: 0.28,
          islandId,
          yOffset: 0.45,
          ringColor: 0xfffbeb,
          ringStart: 0.45,
          ringEnd: 3.6,
          ringRise: 3.2,
          accentHex,
          burstStars: 12,
          burstRise: 10,
          burstSpread: 1.85,
        },
        {
          delay: 0.6,
          islandId,
          yOffset: 1.65,
          ringColor: accentHex,
          ringStart: 0.5,
          ringEnd: 4.1,
          ringRise: 2.5,
          accentHex,
          burstStars: isGrand ? 20 : 14,
          burstRise: 10,
          burstSpread: 2.1,
        },
      );
      if (upgradedStage >= 75) {
        this.scheduledUpgradeEffects.push({
          delay: 0.96,
          islandId,
          yOffset: isGrand ? 2.9 : 2.3,
          ringColor: 0xffe066,
          ringStart: 0.55,
          ringEnd: isGrand ? 4.8 : 4.0,
          ringRise: 2.0,
          accentHex,
          burstStars: isGrand ? 26 : 16,
          burstRise: isGrand ? 14 : 8,
          burstSpread: 2.4,
        });
      }
    } else {
      // Non-milestone progress: lighter cheerful sparkle burst
      this.spawnBurstAt(landmarkPos, {
        starCount: 16,
        confettiCount: 12,
        riseCount: 10,
        spread: 1.85,
        speedY: 3.9,
        accentHex,
      });
      this.spawnPulseRing(new THREE.Vector3(landmarkPos.x, landmarkPos.y + 0.2, landmarkPos.z), 0xffe066, 0.45, 3.2, 0.9, 1.1);
    }

    // Cheerful sparkle burst around the island's Navian!
    const navPos = new THREE.Vector3();
    iv.navian.root.getWorldPosition(navPos);
    navPos.y += 0.55;
    this.spawnBurstAt(navPos, {
      starCount: isUpgrade ? 12 : 8,
      confettiCount: isUpgrade ? 8 : 5,
      riseCount: isUpgrade ? 6 : 4,
      spread: 1.15,
      speedY: 3.6,
      accentHex,
    });

    // Gently angle the world camera toward the upgraded island while keeping panorama readable
    const focusLook = new THREE.Vector3(isl.worldPos[0] * 0.52, isl.worldPos[1] + 1.15, isl.worldPos[2] * 0.52);
    const focusPos = new THREE.Vector3(isl.worldPos[0] * 0.56, 12.5, isl.worldPos[2] * 0.44 + 19.5);
    this.lerpCameraTo(focusPos, focusLook);
  }

  applyViewPreset(preset: ViewPreset, isDual = false): void {
    const dist = isDual ? 11.8 : this.studioBaseDistance;
    const look = new THREE.Vector3(0.7, 0.9, 0);
    let pos = new THREE.Vector3(0.7 + dist * 0.68, dist * 0.64, dist * 0.72);

    switch (preset) {
      case 'top':
        pos = new THREE.Vector3(0.7, dist * 1.15, 0.01);
        break;
      case 'front':
        pos = new THREE.Vector3(0.7, 1.15, dist);
        break;
      case 'back':
        pos = new THREE.Vector3(0.7, 1.15, -dist);
        break;
      case 'right':
        pos = new THREE.Vector3(0.7 + dist, 1.15, 0);
        break;
      case 'left':
        pos = new THREE.Vector3(0.7 - dist, 1.15, 0);
        break;
      case 'reset':
        pos = new THREE.Vector3(0.7 + dist * 0.68, dist * 0.64, dist * 0.72);
        break;
    }
    this.lerpCameraTo(pos, look);
  }

  stepRotate(dAzimuthDeg: number, dPolarDeg: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta += THREE.MathUtils.degToRad(dAzimuthDeg);
    sph.phi = THREE.MathUtils.clamp(
      sph.phi + THREE.MathUtils.degToRad(dPolarDeg),
      0.06,
      Math.PI * 0.48,
    );
    const nextPos = new THREE.Vector3().setFromSpherical(sph).add(this.controls.target);
    this.lerpCameraTo(nextPos, this.controls.target.clone());
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(
      offset.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance,
    );
    offset.setLength(len);
    this.lerpCameraTo(this.controls.target.clone().add(offset), this.controls.target.clone());
  }

  /** Locks/unlocks free drag rotation (view preset buttons still work). */
  setRotateLocked(locked: boolean): void {
    this.controls.enableRotate = !locked;
  }

  isRotateLocked(): boolean {
    return !this.controls.enableRotate;
  }

  /** Returns normalized vector pointing from target toward camera */
  getCameraViewDirection(): THREE.Vector3 {
    return this.camera.position.clone().sub(this.controls.target).normalize();
  }

  private lerpCameraTo(pos: THREE.Vector3, look: THREE.Vector3): void {
    this.camTargetPos.copy(pos);
    this.camTargetLook.copy(look);
    this.camLerpActive = true;
  }

  private bindEvents(): void {
    this.controls.addEventListener('start', () => {
      this.camLerpActive = false;
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownPos.set(e.clientX, e.clientY);
      this.pointerDownTime = performance.now();
      const isTouch = e.pointerType === 'touch';
      this.controls.rotateSpeed = isTouch ? 0.78 : 0.85;
      this.controls.dampingFactor = isTouch ? 0.075 : 0.08;
      this.controls.zoomSpeed = isTouch ? 0.85 : 0.9;
    });

    this.canvas.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      const dt = performance.now() - this.pointerDownTime;
      const maxTapDist = e.pointerType === 'touch' ? 14 : 9;
      if (dist > maxTapDist || dt > 420) return; // Drag, not a tap

      const rect = this.canvas.getBoundingClientRect();
      this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.ndc, this.camera);

      if (this.mode === 'world') {
        const hits = this.raycaster.intersectObjects(this.islandHitMeshes, false);
        if (hits.length > 0) {
          const id = hits[0].object.userData.islandId as WorldIslandId | undefined;
          if (id) this.callbacks.onIslandClick?.(id);
        }
      } else {
        const hits = this.raycaster.intersectObjects(this.interactiveTiles, false);
        if (hits.length > 0) {
          const ud = hits[0].object.userData;
          if (typeof ud.cellX === 'number' && typeof ud.cellY === 'number') {
            this.callbacks.onCellTap?.(ud.cellX, ud.cellY, (ud.structureIndex ?? 0) as 0 | 1);
          }
        }
      }
    });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  update(dt: number): void {
    this.elapsed += dt;

    // Gentle cloud drift
    for (let i = 0; i < this.cloudsGroup.children.length; i++) {
      const c = this.cloudsGroup.children[i];
      c.position.x += Math.sin(this.elapsed * 0.15 + i) * dt * 0.18;
    }

    // World map floating islands bobbing + elemental effects + restoration glow + 3D Voxel Navian animations
    if (this.mode === 'world') {
      if (this.sandboxIsland) {
        const sb = this.sandboxIsland;
        sb.root.position.y = sb.baseY + Math.sin(this.elapsed * 1.3 + sb.phase) * 0.18;
        sb.root.rotation.y = Math.sin(this.elapsed * 0.32 + sb.phase) * 0.06;
        sb.updateEffect(dt, this.elapsed);
      }

      for (const iv of this.islands) {
        iv.root.position.y = iv.baseY + Math.sin(this.elapsed * 1.4 + iv.phase) * 0.22;
        iv.root.rotation.y = Math.sin(this.elapsed * 0.35 + iv.phase) * 0.08;
        iv.updateEffect(dt, this.elapsed);
        iv.updateMonument(this.elapsed);

        if (iv.celebrateTimer > 0) {
          iv.celebrateTimer = Math.max(0, iv.celebrateTimer - dt);
        }
        iv.navian.update(this.elapsed, iv.celebrateTimer > 0);

        if (iv.restoreGlowTimer > 0) {
          const prevTimer = iv.restoreGlowTimer;
          iv.restoreGlowTimer = Math.max(0, iv.restoreGlowTimer - dt);
          const totalDur = iv.restoreTotalDur;
          const elapsedSinceStart = totalDur - iv.restoreGlowTimer;
          const fadeOut = Math.min(1, iv.restoreGlowTimer / 0.85);
          const pulse = (0.55 + 0.45 * Math.sin(this.elapsed * 14)) * fadeOut;

          // Whole-monument elastic pop-bounce when upgrading to a new stage!
          if (iv.restoreIsUpgrade && iv.restoreGlowTimer > 0) {
            if (elapsedSinceStart < 0.85) {
              const p = elapsedSinceStart / 0.85;
              const damp = Math.pow(1 - p, 1.35);
              const wave = Math.sin(p * Math.PI * 3.0) * damp;
              const sxz = 1 + wave * 0.16;
              const sy = 1 + Math.sin(p * Math.PI * 2.5) * damp * 0.22;
              iv.landmarkGroup.scale.set(sxz, sy, sxz);
              iv.landmarkGroup.position.y = iv.landmarkBaseY + Math.max(0, Math.sin(p * Math.PI * 1.5)) * damp * 0.34;
            } else {
              iv.landmarkGroup.scale.set(1, 1, 1);
              iv.landmarkGroup.position.y = iv.landmarkBaseY;
            }
          }

          // Dazzling whole-monument white-gold flash on upgrade + sustained golden pulse on newly unlocked tier
          const flashWave = iv.restoreIsUpgrade && elapsedSinceStart < 0.6
            ? Math.sin((elapsedSinceStart / 0.6) * Math.PI)
            : 0;
          for (const entry of iv.landmarkMaterialEntries) {
            const isHighlighted = entry.tier >= iv.restoreHighlightTier;
            if (iv.restoreGlowTimer > 0) {
              if (flashWave > 0.02) {
                entry.mat.emissive.setHex(0xfff6b8);
                entry.mat.emissiveIntensity =
                  entry.baseEmissiveIntensity + flashWave * 1.65 + (isHighlighted ? pulse * 0.7 : 0);
              } else if (isHighlighted) {
                entry.mat.emissive.setHex(0xffe066);
                entry.mat.emissiveIntensity = entry.baseEmissiveIntensity + pulse * (iv.restoreIsUpgrade ? 1.15 : 0.9);
              } else {
                entry.mat.emissive.setHex(entry.baseEmissiveHex);
                entry.mat.emissiveIntensity = entry.baseEmissiveIntensity;
              }
            } else if (prevTimer > 0) {
              entry.mat.emissive.setHex(entry.baseEmissiveHex);
              entry.mat.emissiveIntensity = entry.baseEmissiveIntensity;
            }
          }

          // Elastic pop-in bounce on newly restored landmark blocks
          for (const blk of iv.landmarkBlocks) {
            const isHighlighted = blk.tier >= iv.restoreHighlightTier;
            if (isHighlighted && iv.restoreGlowTimer > 0 && elapsedSinceStart < 0.7) {
              const p = elapsedSinceStart / 0.7;
              const bounce = 1 + Math.sin(p * Math.PI * 2.5) * (1 - p) * (iv.restoreIsUpgrade ? 0.32 : 0.24);
              blk.mesh.scale.set(
                blk.baseScale.x * bounce,
                blk.baseScale.y * bounce,
                blk.baseScale.z * bounce,
              );
              blk.mesh.position.y = blk.baseY + Math.sin(p * Math.PI) * 0.2;
            } else {
              blk.mesh.scale.copy(blk.baseScale);
              blk.mesh.position.y = blk.baseY;
            }
          }

          // Emit continuous shimmering rising voxel sparkles around upgraded monument
          const sparkWindow = iv.restoreIsUpgrade ? (iv.restoreHighlightTier === 100 ? 3.0 : 2.3) : 1.5;
          if (elapsedSinceStart < sparkWindow && this.celebrationParticles.length < 200) {
            iv.restoreSparkAccum += dt;
            const interval = iv.restoreIsUpgrade ? 0.065 : 0.1;
            if (iv.restoreSparkAccum >= interval) {
              iv.restoreSparkAccum = 0;
              const lmPos = new THREE.Vector3();
              iv.landmarkGroup.getWorldPosition(lmPos);
              const isl = ISLANDS.find((item) => item.id === iv.id);
              const accentHex = isl ? new THREE.Color(isl.accentColor).getHex() : 0xffe066;
              this.spawnBurstAt(lmPos, {
                starCount: iv.restoreIsUpgrade ? 1 : 0,
                confettiCount: 0,
                riseCount: iv.restoreIsUpgrade ? 3 : 2,
                spread: iv.restoreIsUpgrade ? 1.65 : 1.25,
                speedY: iv.restoreIsUpgrade ? 2.8 : 2.2,
                accentHex,
              });
            }
          }

          // Cleanly restore default material & transforms when glow ends
          if (iv.restoreGlowTimer === 0) {
            iv.restoreIsUpgrade = false;
            iv.landmarkGroup.scale.set(1, 1, 1);
            iv.landmarkGroup.position.y = iv.landmarkBaseY;
            for (const entry of iv.landmarkMaterialEntries) {
              entry.mat.emissive.setHex(entry.baseEmissiveHex);
              entry.mat.emissiveIntensity = entry.baseEmissiveIntensity;
            }
            for (const blk of iv.landmarkBlocks) {
              blk.mesh.scale.copy(blk.baseScale);
              blk.mesh.position.y = blk.baseY;
            }
          }
        }
      }

      // Process staggered multi-beat upgrade rings & summit star bursts
      for (let i = this.scheduledUpgradeEffects.length - 1; i >= 0; i--) {
        const fx = this.scheduledUpgradeEffects[i];
        fx.delay -= dt;
        if (fx.delay <= 0) {
          this.scheduledUpgradeEffects.splice(i, 1);
          const iv = this.islands.find((item) => item.id === fx.islandId);
          if (iv) {
            const lmPos = new THREE.Vector3();
            iv.landmarkGroup.getWorldPosition(lmPos);
            lmPos.y += fx.yOffset;
            this.spawnPulseRing(lmPos, fx.ringColor, fx.ringStart, fx.ringEnd, 1.05, fx.ringRise);
            this.spawnBurstAt(lmPos, {
              starCount: fx.burstStars,
              confettiCount: 6,
              riseCount: fx.burstRise,
              spread: fx.burstSpread,
              speedY: 4.1,
              accentHex: fx.accentHex,
            });
          }
        }
      }

      // Update radiant ascending light pillar around upgraded monument
      if (this.upgradeBeam.active) {
        const b = this.upgradeBeam;
        b.life -= dt;
        if (b.life <= 0) {
          b.active = false;
          b.islandId = null;
          b.outerMesh.visible = false;
          b.innerMesh.visible = false;
          b.outerMat.uniforms.uOpacity.value = 0;
          b.innerMat.uniforms.uOpacity.value = 0;
        } else {
          const p = 1 - b.life / b.maxLife;
          const fadeIn = Math.min(1, p / 0.12);
          const fadeOut = Math.min(1, b.life / 0.9);
          const envelope = fadeIn * fadeOut;
          const iv = this.islands.find((item) => item.id === b.islandId);
          if (iv) {
            const lmPos = new THREE.Vector3();
            iv.landmarkGroup.getWorldPosition(lmPos);
            b.outerMesh.position.set(lmPos.x, lmPos.y - 0.15, lmPos.z);
            b.innerMesh.position.set(lmPos.x, lmPos.y - 0.15, lmPos.z);
          }
          const radiusGrow = 0.85 + Math.sin(p * Math.PI) * 0.35;
          const heightGrow = Math.min(1, p / 0.18) * (0.95 + p * 0.25);
          b.outerMesh.scale.set(b.baseRadius * radiusGrow, b.baseHeight * heightGrow, b.baseRadius * radiusGrow);
          b.innerMesh.scale.set(
            b.baseRadius * 0.48 * radiusGrow,
            b.baseHeight * 1.15 * heightGrow,
            b.baseRadius * 0.48 * radiusGrow,
          );
          b.outerMesh.rotation.y = this.elapsed * 1.15;
          b.innerMesh.rotation.y = -this.elapsed * 1.75;
          b.outerMat.uniforms.uTime.value = this.elapsed;
          b.innerMat.uniforms.uTime.value = this.elapsed * 1.4;
          b.outerMat.uniforms.uOpacity.value = envelope * 0.62;
          b.innerMat.uniforms.uOpacity.value = envelope * 0.82;
        }
      }
    }

    // Studio explode-view animation, guide Navian, & celebration glow
    if (this.mode === 'studio') {
      this.explodeFactor += (this.explodeTarget - this.explodeFactor) * Math.min(1, dt * 6.5);
      if (this.celebrateTimer > 0) this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
      const glowFade = Math.min(1, this.celebrateTimer / 0.6);
      const glowAmt = this.celebrateTimer > 0 ? (Math.sin(this.elapsed * 13) * 0.28 + 0.38) * glowFade : 0;

      if (this.activeStudioNavian) {
        this.activeStudioNavian.update(this.elapsed, this.celebrateTimer > 0);
      }

      for (const entry of this.studioCubes) {
        const spread = this.explodeFactor * 0.38;
        const lift = this.explodeFactor * entry.z * 0.65;
        entry.mesh.position.set(
          entry.basePos.x * (1 + spread),
          entry.basePos.y + lift,
          entry.basePos.z * (1 + spread),
        );
        const mat = entry.mesh.material as THREE.MeshStandardMaterial;
        if (glowAmt > 0) {
          mat.emissive.setHex(0xffc107);
          mat.emissiveIntensity = glowAmt;
        } else if (mat.emissiveIntensity > 0) {
          mat.emissiveIntensity = 0;
        }
      }

      for (const ring of this.diffRings) {
        ring.rotation.z = this.elapsed * 2.4;
      }
    }

    // Update celebration particles (stars, fluttering confetti, rising swirls) & clean up expired ones
    for (let i = this.celebrationParticles.length - 1; i >= 0; i--) {
      const p = this.celebrationParticles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particlesGroup.remove(p.mesh);
        this.celebrationParticles.splice(i, 1);
        continue;
      }

      const tNorm = 1 - p.life / p.maxLife;
      const fade = p.life < 0.35 ? p.life / 0.35 : 1;

      if (p.kind === 'confetti') {
        // Gentle gravity + air drag + side-to-side flutter
        p.vel.y -= 3.6 * dt;
        p.vel.x *= Math.max(0, 1 - 1.1 * dt);
        p.vel.z *= Math.max(0, 1 - 1.1 * dt);
        p.mesh.position.x += (p.vel.x + Math.sin(this.elapsed * 7 + p.phase) * 0.65) * dt;
        p.mesh.position.y += p.vel.y * dt;
        p.mesh.position.z += (p.vel.z + Math.cos(this.elapsed * 6 + p.phase) * 0.65) * dt;
        p.mesh.rotation.x += p.rotVel.x * dt;
        p.mesh.rotation.y += p.rotVel.y * dt;
        p.mesh.rotation.z += p.rotVel.z * dt;
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * fade));
      } else if (p.kind === 'rise' && p.swirlCenter && p.swirlRadius !== undefined && p.swirlAngle !== undefined) {
        // Shimmering upward spiral around restored landmark or Navian
        p.swirlAngle += dt * 2.6;
        const rad = p.swirlRadius * (1 + tNorm * 0.35);
        p.mesh.position.x = p.swirlCenter.x + Math.cos(p.swirlAngle) * rad;
        p.mesh.position.z = p.swirlCenter.z + Math.sin(p.swirlAngle) * rad;
        p.mesh.position.y += p.vel.y * dt;
        p.mesh.rotation.x += p.rotVel.x * dt;
        p.mesh.rotation.y += p.rotVel.y * dt;
        const twinkle = (0.72 + 0.38 * Math.sin(this.elapsed * 16 + p.phase)) * Math.sin(tNorm * Math.PI);
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * twinkle * 1.15));
      } else {
        // Glowing voxel star burst with twinkle
        p.vel.y -= 6.2 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += p.rotVel.x * dt;
        p.mesh.rotation.y += p.rotVel.y * dt;
        p.mesh.rotation.z += p.rotVel.z * dt;
        const twinkle = (0.78 + 0.32 * Math.sin(this.elapsed * 18 + p.phase)) * fade;
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * twinkle));
      }
    }

    // Update pooled expanding/ascending magic pulse rings
    for (const r of this.pulseRings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        r.mat.opacity = 0;
        continue;
      }
      const p = 1 - r.life / r.maxLife;
      const easeOut = 1 - Math.pow(1 - p, 2.4);
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startRadius, r.endRadius, easeOut));
      if (r.riseSpeed !== 0) {
        r.mesh.position.y += r.riseSpeed * dt;
      }
      r.mat.opacity = (1 - p) * 0.88;
    }

    // Smooth camera preset transition
    if (this.camLerpActive) {
      const alpha = Math.min(1, dt * 7.5);
      this.camera.position.lerp(this.camTargetPos, alpha);
      this.controls.target.lerp(this.camTargetLook, alpha);
      if (
        this.camera.position.distanceTo(this.camTargetPos) < 0.04 &&
        this.controls.target.distanceTo(this.camTargetLook) < 0.04
      ) {
        this.camera.position.copy(this.camTargetPos);
        this.controls.target.copy(this.camTargetLook);
        this.camLerpActive = false;
      }
    }

    this.controls.update();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
