import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ISLANDS } from './data';
import { createVoxelNavian, type VoxelNavianHandle } from './navian-voxel';
import type { IslandId } from './types';

export interface PreviewMountOptions {
  interactive?: boolean;
  celebrating?: boolean;
  silhouette?: boolean;
  autoRotateSpeed?: number;
}

/**
 * Single reusable WebGLRenderer stage for 3D Voxel Navian previews
 * (Mission Clear celebration, Navian Dex 360° viewer, and 3D portrait snapshots).
 * Keeping a single shared preview context prevents exceeding browser WebGL context limits.
 */
export class NavianPreviewStage {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private canvas: HTMLCanvasElement;

  private navianCache = new Map<IslandId, VoxelNavianHandle>();
  private activeHandle: VoxelNavianHandle | null = null;
  private mountedContainer: HTMLElement | null = null;

  private elapsed = 0;
  private celebrating = false;
  private autoRotateSpeed = 0.85;
  private userDragging = false;
  private pedestal: THREE.Mesh;
  private sparkleGroup = new THREE.Group();
  private sparkleSeeds: Array<{
    mesh: THREE.Mesh;
    angle: number;
    radius: number;
    speed: number;
    phase: number;
    baseScale: number;
    isConfetti: boolean;
  }> = [];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'navian-3d-canvas';

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    this.camera.position.set(0.3, 1.25, 3.1);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.minPolarAngle = Math.PI * 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.target.set(0, 0.82, 0);
    this.controls.addEventListener('start', () => {
      this.userDragging = true;
    });
    this.controls.addEventListener('end', () => {
      this.userDragging = false;
    });

    // Clean 3-point studio lighting for crisp voxel readability
    const hemi = new THREE.HemisphereLight(0xf8fcff, 0x3b4d78, 1.6);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff8eb, 2.2);
    key.position.set(3.5, 5.5, 4.5);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.95);
    rim.position.set(-4.0, 3.0, -3.5);
    this.scene.add(rim);

    // Subtle floating glow pedestal disc under the Navian
    const pedGeo = new THREE.CylinderGeometry(0.82, 0.92, 0.12, 24);
    const pedMat = new THREE.MeshStandardMaterial({
      color: 0x263f6e,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.25,
      roughness: 0.45,
      metalness: 0.2,
    });
    this.pedestal = new THREE.Mesh(pedGeo, pedMat);
    this.pedestal.position.set(0, -0.07, 0);
    this.scene.add(this.pedestal);

    // Reusable celebratory 3D sparkling voxel stars & confetti around modal Navian
    const starGeo = new THREE.OctahedronGeometry(0.085, 0);
    const confettiGeo = new THREE.BoxGeometry(0.11, 0.024, 0.07);
    const palette = [0xffe066, 0xff6b8b, 0x38bdf8, 0x4ade80, 0xc084fc, 0xffffff];
    const mats = palette.map((hex) => new THREE.MeshBasicMaterial({ color: hex }));
    for (let i = 0; i < 16; i++) {
      const isConfetti = i % 2 === 1;
      const mesh = new THREE.Mesh(isConfetti ? confettiGeo : starGeo, mats[i % mats.length]);
      this.sparkleGroup.add(mesh);
      this.sparkleSeeds.push({
        mesh,
        angle: (i / 16) * Math.PI * 2,
        radius: 0.72 + (i % 4) * 0.14,
        speed: 0.9 + (i % 3) * 0.35,
        phase: i * 0.73,
        baseScale: 0.75 + (i % 3) * 0.24,
        isConfetti,
      });
    }
    this.sparkleGroup.visible = false;
    this.scene.add(this.sparkleGroup);

    // Pre-build all 6 3D Voxel Navian models once
    for (const isl of ISLANDS) {
      const handle = createVoxelNavian(isl.id, { scale: 1.0, castShadow: false });
      handle.root.visible = false;
      this.scene.add(handle.root);
      this.navianCache.set(isl.id, handle);
    }

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
  }

  async warmup(): Promise<void> {
    for (const h of this.navianCache.values()) h.root.visible = true;
    await this.renderer.compileAsync(this.scene, this.camera);
    for (const h of this.navianCache.values()) h.root.visible = false;
  }

  /**
   * Captures crisp transparent PNG portraits of all 6 3D Voxel Navians
   * from a flattering 3/4 angle so UI cards/chips match the 3D models 100%.
   */
  renderPortraits(): Record<IslandId, string> {
    const out = {} as Record<IslandId, string>;
    const size = 200;
    this.renderer.setSize(size, size, false);
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    this.pedestal.visible = false;

    for (const isl of ISLANDS) {
      for (const h of this.navianCache.values()) h.root.visible = false;
      const handle = this.navianCache.get(isl.id)!;
      handle.root.visible = true;
      handle.setSilhouette(false);
      handle.root.rotation.set(0, -0.22, 0);
      handle.update(0.3, false);

      this.camera.position.set(0.24, 1.02, 2.4);
      this.camera.lookAt(0, 0.78, 0);
      this.renderer.render(this.scene, this.camera);
      out[isl.id] = this.canvas.toDataURL('image/png');
    }

    this.pedestal.visible = true;
    for (const h of this.navianCache.values()) h.root.visible = false;
    return out;
  }

  /** Mounts the live animated 3D preview canvas inside a modal stage container */
  mountTo(container: HTMLElement, id: IslandId, opts: PreviewMountOptions = {}): void {
    this.mountedContainer = container;
    container.innerHTML = '';
    container.appendChild(this.canvas);

    for (const h of this.navianCache.values()) h.root.visible = false;
    const handle = this.navianCache.get(id)!;
    handle.root.visible = true;
    handle.root.rotation.set(0, 0, 0);
    handle.setSilhouette(Boolean(opts.silhouette));

    this.activeHandle = handle;
    this.celebrating = Boolean(opts.celebrating);
    this.sparkleGroup.visible = this.celebrating;
    this.autoRotateSpeed = opts.autoRotateSpeed ?? (opts.interactive ? 0.7 : 0.95);
    this.controls.enabled = Boolean(opts.interactive);
    this.pedestal.visible = true;

    // Reset camera to flattering front-3/4 angle
    this.camera.position.set(0.38, 1.18, 2.95);
    this.controls.target.set(0, 0.78, 0);
    this.controls.update();

    this.resizeToContainer();
    this.update(0.016);
  }

  resetCamera(): void {
    this.camera.position.set(0.38, 1.18, 2.95);
    this.controls.target.set(0, 0.78, 0);
    this.controls.update();
  }

  unmount(): void {
    this.mountedContainer = null;
    this.activeHandle = null;
    this.sparkleGroup.visible = false;
    if (this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
  }

  isMounted(): boolean {
    return this.mountedContainer !== null && this.activeHandle !== null;
  }

  resizeToContainer(): void {
    if (!this.mountedContainer) return;
    const rect = this.mountedContainer.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width || 180));
    const h = Math.max(120, Math.round(rect.height || 180));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  update(dt: number): void {
    if (!this.activeHandle || !this.mountedContainer) return;
    this.elapsed += dt;

    this.activeHandle.update(this.elapsed, this.celebrating);
    if (!this.userDragging) {
      this.activeHandle.root.rotation.y += dt * this.autoRotateSpeed;
    }

    if (this.celebrating && this.sparkleGroup.visible) {
      for (let i = 0; i < this.sparkleSeeds.length; i++) {
        const s = this.sparkleSeeds[i];
        const cycle = (this.elapsed * (0.48 + s.speed * 0.16) + s.phase * 0.25) % 1;
        const ang = s.angle + this.elapsed * s.speed * 1.15;
        const rad = s.radius * (0.85 + Math.sin(cycle * Math.PI) * 0.3);
        const y = 0.08 + cycle * 1.85;
        s.mesh.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
        s.mesh.rotation.set(this.elapsed * (s.isConfetti ? 5.2 : 3.2) + i, this.elapsed * 4.1, i);
        const twinkle = Math.sin(cycle * Math.PI) * (0.7 + 0.35 * Math.sin(this.elapsed * 11 + s.phase));
        s.mesh.scale.setScalar(Math.max(0.01, s.baseScale * twinkle));
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
