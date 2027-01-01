import * as THREE from 'three';
import { CubeEngine } from './cube-engine';
import {
  GALLERY_COLORS,
  GALLERY_PRESET_NAMES,
  getIslandById,
  getNavianCheer,
  getRestorationMilestoneInfo,
  getRestorationStageText,
  getSandboxCubeCapacity,
  ISLANDS,
  isSpecialBlockUnlocked,
  LEVEL_INFO,
  MISSION_META,
  NAVIAN_REACTIONS,
  SANDBOX_COLORS,
  SANDBOX_ISLAND_META,
  SANDBOX_SPECIAL_BLOCKS,
} from './data';
import { generateQuestion } from './question-generator';
import { NavianPreviewStage } from './navian-preview';
import { NAVIAN_VOXEL_TRAITS } from './navian-voxel';
import { SoundManager } from './sound';
import {
  getStampById,
  STAMP_CATEGORY_LABELS,
  STAMP_MILESTONE_REWARDS,
  STAMPS,
  type StampCategory,
  type StampDef,
} from './stamps';
import { SaveManager } from './storage';
import type {
  GalleryCube,
  GalleryWork,
  GeneratedQuestion,
  IslandId,
  MissionType,
  SandboxIslandData,
  ScreenMode,
  ViewPreset,
  VoxelStructure,
  WorldIslandId,
} from './types';
import {
  cloneStructure,
  computeBackProjection,
  computeProjection,
  createEmptyStructure,
  getLayerCubeCount,
  getMaxHeight,
  getTotalCubes,
  gridsEqual,
  structuresEqual,
} from './voxel-math';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

class NavianCubeWorldApp {
  private engine: CubeEngine;
  private previewStage: NavianPreviewStage;
  private voxelPortraits: Record<IslandId, string>;
  private selectedDexId: IslandId = 'fire';
  private save = new SaveManager();
  private sound = new SoundManager();
  private timer = new THREE.Timer();
  private paused = false;

  private screen: ScreenMode = 'title';
  private activeIslandId: IslandId = 'fire';
  private activeMissionId: string | null = null;
  private activeMissionType: MissionType = 'count';
  private activeLevel = 1;
  private streak = 0;

  // Current mission state
  private question: GeneratedQuestion | null = null;
  private mistakesOnCurrent = 0;
  private playerBuild: VoxelStructure | null = null;
  private buildHistory: VoxelStructure[] = [];
  private buildEraseMode = false;
  private drawGridState: boolean[][] = [];
  private foundDiffs: Array<{ x: number; y: number }> = [];
  private selectedRotationCandidate = 0;
  private isExploded = false;
  private hintStage = 0;
  private viewLocked = false;
  /** True while free rotation is released only for review (wrong answer / late
      hint). Starting a retry re-locks the view. */
  private viewReviewUnlocked = false;
  private compareWorkIds: string[] = [];

  // Celebration & island restoration staging
  private pendingIslandCelebration: { islandId: IslandId; prevPct: number; newPct: number } | null = null;
  private clearModalTimeout: number | null = null;
  private cheerHideTimeout: number | null = null;
  private worldRestoreBannerTimeout: number | null = null;

  // Gallery state
  private gallerySize = 4;
  private galleryBuild: VoxelStructure = createEmptyStructure(4, 4, 4);
  private galleryHistory: VoxelStructure[] = [];
  private galleryColor = GALLERY_COLORS[0].hex;
  private galleryEraseMode = false;
  private editingWorkId: string | null = null;

  // Sandbox Island (まっさらな島) state
  private sandboxBuild: VoxelStructure = createEmptyStructure(
    SANDBOX_ISLAND_META.gridSize,
    SANDBOX_ISLAND_META.gridSize,
    SANDBOX_ISLAND_META.maxHeight,
  );
  private sandboxHistory: VoxelStructure[] = [];
  private sandboxColor = SANDBOX_COLORS[0].hex;
  private sandboxColorName = SANDBOX_COLORS[0].name;
  private sandboxEraseMode = false;
  private sandboxClearConfirm = false;
  private hasUnseenSandboxReward = false;

  // Stamp Book (スタンプてちょう) state
  private selectedStampCategory: 'all' | StampCategory = 'all';
  private selectedStampId: string | null = null;
  private stampToastTimeout: number | null = null;
  private unseenSnapshotOnOpen = new Set<string>();

  constructor() {
    const canvas = $<HTMLCanvasElement>('game-canvas');
    this.engine = new CubeEngine(canvas);
    this.previewStage = new NavianPreviewStage();
    this.voxelPortraits = this.previewStage.renderPortraits();
    this.applyTitleVoxelPortraits();

    this.engine.setCallbacks({
      onIslandClick: (id) => {
        if (this.screen === 'world') {
          this.sound.playSfx('tap');
          if (id === 'sandbox') {
            this.openSandboxScreen();
          } else {
            this.openIslandModal(id);
          }
        }
      },
      onCellTap: (x, y, structureIndex) => this.handleStudioCellTap(x, y, structureIndex),
    });

    this.bindUI();
    this.registerWindowHandle();
    window.addEventListener('resize', () => {
      this.engine.resize();
      this.previewStage.resizeToContainer();
    });
    document.addEventListener('visibilitychange', () => {
      this.paused = document.hidden;
    });
  }

  private applyTitleVoxelPortraits(): void {
    document.querySelectorAll<HTMLImageElement>('[data-navian-portrait]').forEach((img) => {
      const id = img.dataset.navianPortrait as IslandId | undefined;
      if (id && this.voxelPortraits[id]) {
        img.src = this.voxelPortraits[id];
      }
    });
  }

  async boot(): Promise<void> {
    await this.save.init();
    this.sound.bgmEnabled = this.save.data.settings.bgmEnabled;
    this.sound.sfxEnabled = this.save.data.settings.sfxEnabled;
    this.loadSandboxFromSave();
    this.refreshWorldRestorations();
    this.engine.updateSandboxWorldPreview(this.save.data.sandbox);
    this.renderWorldHud();
    this.renderGalleryControls();
    this.renderSandboxControls();
    this.populateLevelSelect();

    await Promise.all([
      this.engine.warmup(),
      this.previewStage.warmup(),
      this.sound.load(),
      document.fonts?.ready ?? Promise.resolve(),
    ]);

    const startBtn = $<HTMLButtonElement>('btn-start');
    startBtn.disabled = false;
    startBtn.dataset.gate = 'ready';
    startBtn.textContent = 'ぼうけんを はじめる！';

    this.loop(performance.now());
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    this.timer.update(now);
    if (this.paused) return;
    const dt = Math.min(this.timer.getDelta(), 0.05);
    this.engine.update(dt);
    this.engine.render();
    this.previewStage.update(dt);
    this.updateCompasses();
    this.syncGameHandleState();
  };

  private registerWindowHandle(): void {
    window.game = {
      state: {
        screen: 'title',
        subscreen: 'title',
        score: 0,
        lives: 3,
        player: { x: 0, y: 0, z: 0 },
        islandId: null,
        missionType: null,
        totalCleared: 0,
        restorationAvg: 0,
        sandboxCubeCount: 0,
        stampsEarned: 0,
        stampsTotal: STAMPS.length,
        stampsUnseen: 0,
      },
      sim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds * 60));
        for (let i = 0; i < steps; i++) {
          this.engine.update(1 / 60);
          this.previewStage.update(1 / 60);
        }
        this.syncGameHandleState();
      },
      pause: () => {
        this.paused = true;
      },
      resume: () => {
        this.paused = false;
      },
      openIsland: (id: WorldIslandId) => {
        if (id === 'sandbox') {
          this.closeAllModals();
          this.openSandboxScreen();
          return;
        }
        this.showScreen('world');
        this.openIslandModal(id);
      },
      startMission: (islandId: IslandId, missionType: MissionType, level = 1) => {
        this.closeAllModals();
        this.launchMission(islandId, null, missionType, level);
      },
      openGallery: () => {
        this.closeAllModals();
        this.openGalleryScreen();
      },
      openSandbox: () => {
        this.closeAllModals();
        this.openSandboxScreen();
      },
      openDex: (unlockAll = false) => {
        if (unlockAll) {
          for (const isl of ISLANDS) {
            const rec = this.save.data.navians[isl.id];
            rec.met = true;
            if (!rec.firstMetDate) rec.firstMetDate = '2026/12/31';
            if (rec.timesMet < 1) rec.timesMet = 1;
          }
        }
        this.showScreen('world');
        this.openDexModal();
      },
      openStamps: (unlockDemo = false) => {
        if (unlockDemo) {
          const demoIds = ['mission_1', 'mission_5', 'monument_25', 'monument_50', 'variety_3', 'sandbox_visit'];
          for (const id of demoIds) {
            if (!this.save.data.stamps.earned[id]) {
              this.save.data.stamps.earned[id] = { earnedAt: '2026/12/31' };
            }
          }
          if (!this.save.data.stamps.unseen.includes('monument_50')) {
            this.save.data.stamps.unseen.push('monument_50');
          }
        }
        this.showScreen('world');
        this.openStampBookModal();
      },
      previewStampToast: (stampId = 'mission_1') => {
        const st = getStampById(stampId) ?? STAMPS[0];
        this.showScreen('world');
        this.showStampToast([st]);
      },
      previewClear: (islandId: IslandId) => {
        this.activeIslandId = islandId;
        this.showScreen('play');
        const isl = getIslandById(islandId);
        this.engine.setStudioNavian(islandId, false);
        this.engine.triggerCelebrateGlow(isl.accentColor);
        const cheer = getNavianCheer(islandId, 3);
        this.showPlayNavianCheer(islandId, cheer);
        this.showClearModalForIsland(islandId, 3, true, 0, 25, false, cheer);
      },
      previewRestore: (islandId: IslandId, prevPct = 20, newPct = 60) => {
        const isl = getIslandById(islandId);
        const targetCleared = Math.round((newPct / 100) * isl.missions.length);
        isl.missions.forEach((m, idx) => {
          if (idx < targetCleared) this.save.data.clearedMissions[m.id] = 3;
          else delete this.save.data.clearedMissions[m.id];
        });
        this.pendingIslandCelebration = { islandId, prevPct, newPct };
        this.showScreen('world');
      },
    };
  }

  private syncGameHandleState(): void {
    if (!window.game) return;
    window.game.state.screen = this.screen === 'title' ? 'title' : 'playing';
    window.game.state.subscreen = this.screen;
    window.game.state.score = this.save.getTotalStars();
    window.game.state.islandId =
      this.screen === 'play' ? this.activeIslandId : this.screen === 'sandbox' ? 'sandbox' : null;
    window.game.state.missionType = this.screen === 'play' ? this.activeMissionType : null;
    window.game.state.totalCleared = this.save.getTotalClearedCount();
    window.game.state.restorationAvg = this.save.getOverallRestorationPct();
    window.game.state.sandboxCubeCount = this.save.getSandboxCubeCount();
    window.game.state.stampsEarned = this.save.getEarnedStampCount();
    window.game.state.stampsTotal = STAMPS.length;
    window.game.state.stampsUnseen = this.save.getStampBadgeCount();
  }

  private bindUI(): void {
    // Retry re-lock: while free rotation is released for review (after a
    // wrong answer or a late hint), the first tap on an answer-area control
    // only re-locks the view instead of answering/placing. The next tap
    // works normally under the lock.
    $('answer-area').addEventListener(
      'click',
      (ev) => {
        if (this.screen !== 'play' || !this.viewReviewUnlocked) return;
        const target = ev.target as HTMLElement;
        if (!target.closest('button')) return;
        ev.preventDefault();
        ev.stopPropagation();
        this.beginRetry();
      },
      true,
    );

    // Title start button
    $('btn-start').addEventListener('click', () => {
      this.sound.unlockAndStartBgm();
      this.sound.playSfx('restore');
      this.showScreen('world');
    });

    // World HUD buttons
    $('btn-open-stamps').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.openStampBookModal();
    });
    $('btn-open-dex').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.openDexModal();
    });
    $('stamp-toast').addEventListener('click', () => {
      this.hideStampToast();
      this.sound.playSfx('tap');
      if (this.screen !== 'title') {
        this.closeAllModals();
        this.openStampBookModal();
      }
    });
    $('btn-open-gallery').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.openGalleryScreen();
    });
    $('btn-open-record').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.openRecordModal();
    });
    $('btn-open-settings').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.openSettingsModal();
    });

    // Mute buttons across screens
    for (const id of ['btn-mute-world', 'btn-mute-play', 'btn-mute-gallery', 'btn-mute-sandbox']) {
      $(id).addEventListener('click', () => {
        this.sound.toggleMute();
        this.updateMuteIcons();
      });
    }

    // Close modals
    $('btn-close-island').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.closeModal('modal-island');
    });
    $('btn-dex-reset-cam').addEventListener('click', () => {
      this.sound.playSfx('rotate');
      this.previewStage.resetCamera();
    });
    document.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.playSfx('tap');
        const target = btn.dataset.close;
        if (target) this.closeModal(target);
      });
    });

    // Play screen buttons
    $('btn-play-back').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.showScreen('world');
    });

    $('btn-hint').addEventListener('click', () => {
      this.sound.playSfx('hint');
      if (this.question) this.showStagedHint();
    });

    $<HTMLSelectElement>('play-level-select').addEventListener('change', (e) => {
      const val = Number((e.target as HTMLSelectElement).value);
      if (Number.isFinite(val)) {
        this.sound.playSfx('tap');
        this.activeLevel = val;
        this.startNewQuestion();
      }
    });

    // View preset buttons (Play & Gallery)
    const bindViewBar = (barId: string) => {
      $(barId).querySelectorAll<HTMLButtonElement>('.btn-view').forEach((btn) => {
        btn.addEventListener('click', () => {
          const v = btn.dataset.view;
          if (!v) return;
          this.sound.playSfx('rotate');
          const isDual = this.screen === 'play' && this.isDualMission(this.activeMissionType);
          if (v === 'zoomIn') this.engine.zoomBy(0.84);
          else if (v === 'zoomOut') this.engine.zoomBy(1.2);
          else this.engine.applyViewPreset(v as ViewPreset, isDual);
        });
      });
    };
    bindViewBar('view-controls-bar');
    bindViewBar('gallery-view-bar');
    bindViewBar('sandbox-view-bar');

    // Clear modal actions
    $('btn-clear-explode').addEventListener('click', () => {
      this.sound.playSfx('rotate');
      this.closeModal('modal-clear');
      this.isExploded = true;
      this.engine.setExplodeView(true);
      this.showExplodeReviewPanel();
    });
    $('btn-clear-next').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.closeModal('modal-clear');
      this.startNewQuestion();
    });
    $('btn-clear-map').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.closeModal('modal-clear');
      this.showScreen('world');
    });

    // Gallery buttons
    $('btn-gallery-back').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.showScreen('world');
    });
    $('btn-gallery-size').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.gallerySize = this.gallerySize === 4 ? 5 : 4;
      $('btn-gallery-size').textContent = `サイズ: ${this.gallerySize}×${this.gallerySize}`;
      this.galleryBuild = createEmptyStructure(this.gallerySize, this.gallerySize, this.gallerySize);
      this.galleryHistory = [];
      this.editingWorkId = null;
      this.renderGallery3D(false);
    });
    $('btn-gal-place').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.galleryEraseMode = false;
      $('btn-gal-place').classList.add('active');
      $('btn-gal-erase').classList.remove('active');
    });
    $('btn-gal-erase').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.galleryEraseMode = true;
      $('btn-gal-erase').classList.add('active');
      $('btn-gal-place').classList.remove('active');
    });
    $('btn-gal-undo').addEventListener('click', () => {
      const prev = this.galleryHistory.pop();
      if (prev) {
        this.sound.playSfx('undo');
        this.galleryBuild = prev;
        this.renderGallery3D(true);
      }
    });
    $('btn-gal-clear').addEventListener('click', () => {
      this.sound.playSfx('undo');
      this.galleryHistory.push(cloneStructure(this.galleryBuild));
      this.galleryBuild = createEmptyStructure(this.gallerySize, this.gallerySize, this.gallerySize);
      this.renderGallery3D(true);
    });
    $('btn-gal-save').addEventListener('click', () => this.saveCurrentGalleryWork());

    // Sandbox Island (まっさらな島) buttons
    $('btn-sandbox-back').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.resetSandboxClearConfirm();
      this.showScreen('world');
    });
    $('btn-sb-place').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.resetSandboxClearConfirm();
      this.sandboxEraseMode = false;
      $('btn-sb-place').classList.add('active');
      $('btn-sb-erase').classList.remove('active');
    });
    $('btn-sb-erase').addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.resetSandboxClearConfirm();
      this.sandboxEraseMode = true;
      $('btn-sb-erase').classList.add('active');
      $('btn-sb-place').classList.remove('active');
    });
    $('btn-sb-undo').addEventListener('click', () => {
      this.resetSandboxClearConfirm();
      const prev = this.sandboxHistory.pop();
      if (prev) {
        this.sound.playBlockUndo();
        this.sandboxBuild = prev;
        this.persistSandboxAndRefresh(true);
      }
    });
    $('btn-sb-clear').addEventListener('click', () => {
      if (getTotalCubes(this.sandboxBuild) === 0) {
        this.sound.playSfx('hint');
        return;
      }
      const btn = $<HTMLButtonElement>('btn-sb-clear');
      if (!this.sandboxClearConfirm) {
        this.sound.playSfx('tap');
        this.sandboxClearConfirm = true;
        btn.textContent = 'ほんとうに けす？';
        btn.classList.add('confirm-danger');
        return;
      }
      this.resetSandboxClearConfirm();
      this.sound.playBlockUndo();
      this.sandboxHistory.push(cloneStructure(this.sandboxBuild));
      if (this.sandboxHistory.length > 40) this.sandboxHistory.shift();
      this.sandboxBuild = createEmptyStructure(
        SANDBOX_ISLAND_META.gridSize,
        SANDBOX_ISLAND_META.gridSize,
        SANDBOX_ISLAND_META.maxHeight,
      );
      this.persistSandboxAndRefresh(true);
    });

    // Settings toggles
    $('btn-toggle-bgm').addEventListener('click', () => {
      const next = !this.save.data.settings.bgmEnabled;
      this.save.data.settings.bgmEnabled = next;
      this.sound.setBgmEnabled(next);
      void this.save.persist();
      this.updateSettingsUI();
    });
    $('btn-toggle-sfx').addEventListener('click', () => {
      const next = !this.save.data.settings.sfxEnabled;
      this.save.data.settings.sfxEnabled = next;
      this.sound.setSfxEnabled(next);
      void this.save.persist();
      this.updateSettingsUI();
    });
    $('btn-reset-save').addEventListener('click', async () => {
      const btn = $<HTMLButtonElement>('btn-reset-save');
      if (btn.dataset.confirm !== '1') {
        btn.dataset.confirm = '1';
        btn.textContent = 'ほんとうに けす？';
        return;
      }
      btn.dataset.confirm = '';
      btn.textContent = 'データをけす';
      await this.save.resetAll();
      this.loadSandboxFromSave();
      this.refreshWorldRestorations();
      this.engine.updateSandboxWorldPreview(this.save.data.sandbox);
      this.renderWorldHud();
      this.renderSavedGalleryList();
      this.closeModal('modal-settings');
      this.sound.playSfx('undo');
    });
  }

  private showScreen(next: ScreenMode): void {
    this.screen = next;
    if (next !== 'play') this.setViewLock(false);
    if (this.clearModalTimeout !== null) {
      window.clearTimeout(this.clearModalTimeout);
      this.clearModalTimeout = null;
    }
    this.hidePlayNavianCheer();
    this.closeAllModals();
    for (const s of ['title', 'world', 'play', 'gallery', 'sandbox'] as ScreenMode[]) {
      $(`screen-${s}`).classList.toggle('active', s === next);
    }

    if (next === 'title' || next === 'world') {
      this.engine.setMode('world');
      this.refreshWorldRestorations();
      this.engine.updateSandboxWorldPreview(this.save.data.sandbox);
      this.renderWorldHud();

      if (next === 'world' && this.pendingIslandCelebration) {
        const cel = this.pendingIslandCelebration;
        this.pendingIslandCelebration = null;
        this.triggerWorldRestorationCelebration(cel.islandId, cel.prevPct, cel.newPct);
      } else {
        this.hideWorldRestoreBanner();
      }
    } else {
      this.hideWorldRestoreBanner();
      this.engine.setMode('studio');
    }
    this.updateMuteIcons();
    this.syncGameHandleState();
  }

  private openModal(id: string): void {
    $(id).classList.add('open');
    document.body.classList.add('modal-open');
  }

  private closeModal(id: string): void {
    $(id).classList.remove('open');
    if (id === 'modal-clear' || id === 'modal-dex') {
      this.previewStage.unmount();
    }
    if (id === 'modal-stamps') {
      this.renderWorldHud();
    }
    const anyOpen = ['modal-island', 'modal-clear', 'modal-stamps', 'modal-dex', 'modal-record', 'modal-settings'].some(
      (m) => $(m).classList.contains('open'),
    );
    document.body.classList.toggle('modal-open', anyOpen);
  }

  private closeAllModals(): void {
    for (const id of ['modal-island', 'modal-clear', 'modal-stamps', 'modal-dex', 'modal-record', 'modal-settings']) {
      $(id).classList.remove('open');
    }
    this.previewStage.unmount();
    document.body.classList.remove('modal-open');
  }

  private updateMuteIcons(): void {
    const icon = this.sound.isMuted() ? '🔇' : '🔊';
    for (const id of ['btn-mute-world', 'btn-mute-play', 'btn-mute-gallery', 'btn-mute-sandbox']) {
      $(id).textContent = icon;
    }
  }

  private refreshWorldRestorations(): void {
    const map = {} as Record<IslandId, number>;
    for (const isl of ISLANDS) {
      map[isl.id] = this.save.getIslandRestorationPct(isl.id);
    }
    this.engine.updateWorldRestorations(map);
  }

  private renderWorldHud(): void {
    $('world-stars').textContent = `★ ${this.save.getTotalStars()}`;
    $('world-progress').textContent = `復元 ${this.save.getOverallRestorationPct()}%`;

    const titlePill = $('world-title-pill');
    const activeTitle = this.save.data.stamps.activeTitle;
    if (activeTitle) {
      titlePill.textContent = `🎖️ ${activeTitle}`;
      titlePill.classList.remove('hidden');
    } else {
      titlePill.classList.add('hidden');
    }

    const stampBadge = $('stamp-new-badge');
    const badgeCount = this.save.getStampBadgeCount();
    if (badgeCount > 0) {
      stampBadge.textContent = badgeCount > 9 ? '9+' : String(badgeCount);
      stampBadge.classList.remove('hidden');
    } else {
      stampBadge.classList.add('hidden');
    }

    const bar = $('world-island-bar');
    bar.innerHTML = '';
    for (const isl of ISLANDS) {
      const pct = this.save.getIslandRestorationPct(isl.id);
      const chip = document.createElement('button');
      chip.className = 'island-chip';
      chip.innerHTML = `
        <img src="${this.voxelPortraits[isl.id]}" alt="${isl.name}" />
        <div class="island-chip-info">
          <div class="island-chip-name">${isl.name}</div>
          <div class="island-chip-bar"><div class="island-chip-fill" style="width:${pct}%;background:${isl.accentColor}"></div></div>
          <div class="island-chip-pct">${isl.attrLabel} ・ ${pct}%</div>
        </div>
      `;
      chip.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.openIslandModal(isl.id);
      });
      bar.appendChild(chip);
    }

    // 7th Island Chip: 「まっさらな島」 (Sandbox Island)
    const sbCount = this.save.getSandboxCubeCount();
    const sbCap = getSandboxCubeCapacity(
      this.save.getTotalClearedCount(),
      this.save.getFullIslandCount(),
      this.save.getBonusSandboxCap(),
    );
    const sbChip = document.createElement('button');
    sbChip.className = 'island-chip island-chip-sandbox';
    sbChip.id = 'btn-world-sandbox-chip';
    sbChip.innerHTML = `
      ${this.hasUnseenSandboxReward ? '<span class="island-new-badge">NEW!</span>' : ''}
      <div class="island-chip-sandbox-ico" aria-hidden="true">🏝️</div>
      <div class="island-chip-info">
        <div class="island-chip-name">${SANDBOX_ISLAND_META.name}</div>
        <div class="island-chip-bar"><div class="island-chip-fill" style="width:${Math.min(100, Math.round((sbCount / Math.max(1, sbCap)) * 100))}%;background:${SANDBOX_ISLAND_META.accentColor}"></div></div>
        <div class="island-chip-pct">${SANDBOX_ISLAND_META.attrLabel} ・ ${sbCount}/${sbCap}こ</div>
      </div>
    `;
    sbChip.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.openSandboxScreen();
    });
    bar.appendChild(sbChip);
  }

  private openIslandModal(id: IslandId): void {
    const isl = getIslandById(id);
    const pct = this.save.getIslandRestorationPct(id);

    $<HTMLImageElement>('island-modal-navian').src = this.voxelPortraits[id];
    $('island-modal-attr').textContent = `${isl.attrLabel} ・ ${isl.focusLabel}`;
    $('island-modal-name').textContent = isl.name;
    $('island-modal-desc').textContent = isl.description;
    $('island-modal-pct').textContent = `${pct}%`;
    $('island-modal-fill').style.width = `${pct}%`;
    $('island-modal-stage').textContent = `${isl.landmarkName}：${getRestorationStageText(pct)}`;

    const list = $('island-mission-list');
    list.innerHTML = '';
    for (const m of isl.missions) {
      const stars = this.save.data.clearedMissions[m.id] ?? 0;
      const btn = document.createElement('button');
      btn.className = `mission-item-btn${stars > 0 ? ' cleared' : ''}`;
      const starStr = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆';
      btn.innerHTML = `
        <div>
          <div class="mission-item-title">${m.title}</div>
          <div class="mission-item-sub">${m.subtitle}</div>
        </div>
        <div class="mission-item-stars">${starStr}</div>
      `;
      btn.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.closeModal('modal-island');
        this.launchMission(id, m.id, m.missionType, m.defaultLevel);
      });
      list.appendChild(btn);
    }

    this.openModal('modal-island');
  }

  private populateLevelSelect(): void {
    const sel = $<HTMLSelectElement>('play-level-select');
    sel.innerHTML = '';
    for (const info of LEVEL_INFO) {
      const opt = document.createElement('option');
      opt.value = String(info.level);
      opt.textContent = info.label;
      sel.appendChild(opt);
    }
  }

  private launchMission(
    islandId: IslandId,
    missionId: string | null,
    missionType: MissionType,
    level: number,
  ): void {
    this.activeIslandId = islandId;
    this.activeMissionId = missionId;
    this.activeMissionType = missionType;
    this.activeLevel = level;
    $<HTMLSelectElement>('play-level-select').value = String(level);

    const isl = getIslandById(islandId);
    const meta = MISSION_META[missionType];
    $('play-island-badge').textContent = isl.name;
    $('play-mission-title').textContent = meta.name;
    $('question-tag').textContent = `${meta.code} ・ ${meta.name}`;

    this.showScreen('play');
    this.startNewQuestion();
  }

  private isDualMission(m: MissionType): boolean {
    return m === 'build' || m === 'find-difference' || m === 'mirror-build' || m === 'rotation-match';
  }

  private startNewQuestion(): void {
    const isl = getIslandById(this.activeIslandId);
    if (this.clearModalTimeout !== null) {
      window.clearTimeout(this.clearModalTimeout);
      this.clearModalTimeout = null;
    }
    this.hidePlayNavianCheer();
    this.question = generateQuestion(this.activeMissionType, this.activeLevel);
    this.mistakesOnCurrent = 0;
    this.hintStage = 0;
    this.setViewLock(true);
    this.updateTutorialBanner();
    this.isExploded = false;
    this.buildEraseMode = false;
    this.foundDiffs = [];
    this.selectedRotationCandidate = 0;
    this.engine.setExplodeView(false);

    $('question-text').textContent = this.question.promptText;
    $('hint-banner').classList.add('hidden');
    $('play-streak').textContent = `★ ${this.save.getTotalStars()}`;

    const badge = $('play-floating-badge');
    badge.classList.add('hidden');
    const isDual = this.isDualMission(this.activeMissionType);
    this.engine.setStudioNavian(this.activeIslandId, isDual);

    if (this.activeMissionType === 'count') {
      this.engine.renderStudio({
        structureA: this.question.structure,
        interactiveIndex: 'none',
        accentColor: isl.accentColor,
      });
      this.renderCountAnswerArea();
    } else if (this.activeMissionType === 'top-view') {
      this.engine.renderStudio({
        structureA: this.question.structure,
        interactiveIndex: 'none',
        accentColor: isl.accentColor,
      });
      this.renderTopViewAnswerArea();
    } else if (this.activeMissionType === 'build') {
      const s = this.question.structure;
      this.playerBuild = createEmptyStructure(s.width, s.depth, s.maxHeight);
      this.buildHistory = [];
      badge.textContent = '左：おてほん ／ 右：タップして建築！';
      badge.classList.remove('hidden');
      this.engine.renderStudio({
        structureA: s,
        structureB: this.playerBuild,
        interactiveIndex: 1,
        accentColor: isl.accentColor,
      });
      this.renderBuildAnswerArea();
    } else if (this.activeMissionType === 'view-change') {
      this.engine.renderStudio({
        structureA: this.question.structure,
        interactiveIndex: 'none',
        accentColor: isl.accentColor,
      });
      this.renderViewChangeAnswerArea();
    } else if (this.activeMissionType === 'find-difference') {
      badge.textContent = 'ちがう場所を タップしよう！';
      badge.classList.remove('hidden');
      this.engine.renderStudio({
        structureA: this.question.structure,
        structureB: this.question.structureB,
        interactiveIndex: 'both',
        accentColor: isl.accentColor,
        foundDiffs: [],
      });
      this.renderFindDiffAnswerArea();
    } else if (this.activeMissionType === 'construction') {
      const gs = this.question.gridSize ?? 3;
      const maxH = this.question.structure.maxHeight;
      this.playerBuild = createEmptyStructure(gs, gs, maxH);
      this.buildHistory = [];
      badge.textContent = 'マスをタップして キューブを積もう！';
      badge.classList.remove('hidden');
      this.engine.renderStudio({
        structureA: this.playerBuild,
        interactiveIndex: 0,
        accentColor: isl.accentColor,
      });
      this.renderConstructionAnswerArea();
    } else if (this.activeMissionType === 'mirror-build') {
      const s = this.question.structure;
      this.playerBuild = createEmptyStructure(s.width, s.depth, s.maxHeight);
      this.buildHistory = [];
      badge.textContent = '左：おてほん ／ かがみ ／ 右：左右反対に建築！';
      badge.classList.remove('hidden');
      this.engine.renderStudio({
        structureA: s,
        structureB: this.playerBuild,
        interactiveIndex: 1,
        accentColor: isl.accentColor,
        showMirrorPlane: true,
      });
      this.renderMirrorBuildAnswerArea();
    } else if (this.activeMissionType === 'block-fit') {
      this.playerBuild = cloneStructure(this.question.structure);
      this.buildHistory = [];
      badge.textContent = '光るわくをタップして キューブをはめこもう！';
      badge.classList.remove('hidden');
      this.engine.renderStudio({
        structureA: this.playerBuild,
        interactiveIndex: 0,
        accentColor: isl.accentColor,
        ghostTarget: this.question.targetStructure,
      });
      this.renderBlockFitAnswerArea();
    } else if (this.activeMissionType === 'rotation-match') {
      const firstCand = this.question.candidateStructures?.[0];
      badge.textContent = '左：もとの立体 ／ 右：候補 A';
      badge.classList.remove('hidden');
      this.engine.renderStudio({
        structureA: this.question.structure,
        structureB: firstCand,
        interactiveIndex: 'none',
        accentColor: isl.accentColor,
      });
      this.renderRotationMatchAnswerArea();
    }
  }

  private showHint(text: string): void {
    const hb = $('hint-banner');
    hb.textContent = `💡 ${text}`;
    hb.classList.remove('hidden');
    if (this.viewReviewUnlocked) this.appendRetryButton(hb);
  }

  /** Button shown while rotation is released for review; pressing it starts
      the retry and re-locks the view (hint stage is kept). */
  private appendRetryButton(hb: HTMLElement): void {
    hb.querySelector('.btn-retry-lock')?.remove();
    const btn = document.createElement('button');
    btn.className = 'btn-retry-lock';
    btn.textContent = '🔒 もういちど かんがえる';
    btn.addEventListener('click', () => this.beginRetry());
    hb.appendChild(btn);
  }

  /** Starts a retry: re-lock free rotation (view buttons still work). */
  private beginRetry(): void {
    if (!this.viewReviewUnlocked) return;
    this.sound.playSfx('tap');
    this.setViewLock(true);
    $('hint-banner').querySelector('.btn-retry-lock')?.remove();
  }

  // ===== MISSION 01: キューブカウント =====
  private renderCountAnswerArea(): void {
    const q = this.question!;
    const area = $('answer-area');
    area.innerHTML = '';

    const grid = document.createElement('div');
    grid.className = 'num-choices';
    for (const num of q.numberChoices ?? []) {
      const btn = document.createElement('button');
      btn.className = 'btn-num';
      btn.textContent = `${num}こ`;
      btn.addEventListener('click', () => {
        if (num === q.correctNumber) {
          this.handleCorrectAnswer(true);
        } else {
          this.handleWrongAttempt(
            num < (q.correctNumber ?? 0)
              ? 'もうすこし多いみたい！かくれている下の段も数えてみよう！'
              : 'もうすこし少ないみたい！立体を回してじっくり数えてみよう！',
          );
        }
      });
      grid.appendChild(btn);
    }
    area.appendChild(grid);
  }

  private showExplodeReviewPanel(): void {
    const area = $('answer-area');
    area.innerHTML = '';
    const info = document.createElement('div');
    info.className = 'diff-status';
    info.textContent = `せいかいは「${this.question?.correctNumber}こ」！かくれていたキューブも見えるよ！`;

    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'btn-secondary btn-full';
    toggleBtn.textContent = '🧱 もとにもどす / ぶんかいする';
    toggleBtn.addEventListener('click', () => {
      this.sound.playSfx('rotate');
      this.isExploded = !this.isExploded;
      this.engine.setExplodeView(this.isExploded);
    });

    const nextBtn = document.createElement('button');
    nextBtn.className = 'btn-primary btn-full';
    nextBtn.textContent = 'つぎの もんだいへ →';
    nextBtn.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.startNewQuestion();
    });

    area.append(info, toggleBtn, nextBtn);
  }

  // ===== MISSION 02: トップビュー =====
  private buildMiniGridEl(grid: boolean[][]): HTMLElement {
    const el = document.createElement('div');
    el.className = 'mini-grid';
    el.style.gridTemplateColumns = `repeat(${grid[0].length}, 22px)`;
    for (const row of grid) {
      for (const cell of row) {
        const d = document.createElement('div');
        d.className = `mini-cell${cell ? ' filled' : ''}`;
        el.appendChild(d);
      }
    }
    return el;
  }

  private renderTopViewAnswerArea(): void {
    const q = this.question!;
    const area = $('answer-area');
    area.innerHTML = '';

    // Mode switch pill (Choice vs Draw)
    const modeRow = document.createElement('div');
    modeRow.className = 'build-tools-row';
    const btnSel = document.createElement('button');
    btnSel.className = `btn-tool${!q.drawMode ? ' active' : ''}`;
    btnSel.textContent = 'えらぶモード';
    const btnDraw = document.createElement('button');
    btnDraw.className = `btn-tool${q.drawMode ? ' active' : ''}`;
    btnDraw.textContent = 'じぶんで描く';
    btnSel.addEventListener('click', () => {
      this.sound.playSfx('tap');
      q.drawMode = false;
      this.renderTopViewAnswerArea();
    });
    btnDraw.addEventListener('click', () => {
      this.sound.playSfx('tap');
      q.drawMode = true;
      this.renderTopViewAnswerArea();
    });
    modeRow.append(btnSel, btnDraw);
    area.appendChild(modeRow);

    if (!q.drawMode) {
      const wrap = document.createElement('div');
      wrap.className = 'proj-choices-grid';
      const labels = ['A', 'B', 'C', 'D'];
      (q.gridChoices ?? []).forEach((g, idx) => {
        const btn = document.createElement('button');
        btn.className = 'proj-choice-btn';
        const lbl = document.createElement('span');
        lbl.textContent = labels[idx];
        lbl.style.fontWeight = '800';
        btn.append(lbl, this.buildMiniGridEl(g));
        btn.addEventListener('click', () => {
          if (gridsEqual(g, q.correctGrid!)) {
            this.handleCorrectAnswer(false);
          } else {
            this.handleWrongAttempt(q.hintText);
          }
        });
        wrap.appendChild(btn);
      });
      area.appendChild(wrap);
    } else {
      const rows = q.correctGrid!.length;
      const cols = q.correctGrid![0].length;
      this.drawGridState = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));

      const drawEl = document.createElement('div');
      drawEl.className = 'draw-grid';
      drawEl.style.gridTemplateColumns = `repeat(${cols}, 44px)`;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cellBtn = document.createElement('button');
          cellBtn.className = 'draw-cell';
          cellBtn.addEventListener('click', () => {
            this.sound.playSfx('place');
            this.drawGridState[r][c] = !this.drawGridState[r][c];
            cellBtn.classList.toggle('filled', this.drawGridState[r][c]);
          });
          drawEl.appendChild(cellBtn);
        }
      }

      const checkBtn = document.createElement('button');
      checkBtn.className = 'btn-primary btn-full';
      checkBtn.textContent = 'これで けってい！';
      checkBtn.addEventListener('click', () => {
        if (gridsEqual(this.drawGridState, q.correctGrid!)) {
          this.handleCorrectAnswer(false);
        } else {
          this.handleWrongAttempt('あと少し！下の視点ボタンで同じ方向から見て確かめよう！');
        }
      });

      area.append(drawEl, checkBtn);
    }
  }

  // ===== MISSION 03: ビルドチャレンジ =====
  private renderBuildAnswerArea(): void {
    const area = $('answer-area');
    area.innerHTML = '';

    const countInfo = document.createElement('div');
    countInfo.className = 'diff-status';
    countInfo.id = 'build-cube-counter';
    countInfo.textContent = `いま置いたキューブ：${getTotalCubes(this.playerBuild!)}こ`;

    const tools = document.createElement('div');
    tools.className = 'build-tools-row';

    const btnPlace = document.createElement('button');
    btnPlace.className = `btn-tool${!this.buildEraseMode ? ' active' : ''}`;
    btnPlace.textContent = '🧱 おく・つむ';
    btnPlace.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = false;
      this.renderBuildAnswerArea();
    });

    const btnErase = document.createElement('button');
    btnErase.className = `btn-tool${this.buildEraseMode ? ' active' : ''}`;
    btnErase.textContent = '🧹 1こ けす';
    btnErase.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = true;
      this.renderBuildAnswerArea();
    });

    const btnUndo = document.createElement('button');
    btnUndo.className = 'btn-tool';
    btnUndo.textContent = '↩ もどす';
    btnUndo.addEventListener('click', () => {
      const prev = this.buildHistory.pop();
      if (prev) {
        this.sound.playSfx('undo');
        this.playerBuild = prev;
        this.refreshBuildStudio();
      }
    });

    const btnClear = document.createElement('button');
    btnClear.className = 'btn-tool';
    btnClear.textContent = '🗑 ぜんぶけす';
    btnClear.addEventListener('click', () => {
      this.sound.playSfx('undo');
      this.buildHistory.push(cloneStructure(this.playerBuild!));
      const s = this.question!.structure;
      this.playerBuild = createEmptyStructure(s.width, s.depth, s.maxHeight);
      this.refreshBuildStudio();
    });

    tools.append(btnPlace, btnErase, btnUndo, btnClear);

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn-primary btn-full';
    checkBtn.textContent = '✨ かんせい！こたえあわせ';
    checkBtn.addEventListener('click', () => {
      if (structuresEqual(this.question!.structure, this.playerBuild!)) {
        this.handleCorrectAnswer(false);
      } else {
        const targetCount = getTotalCubes(this.question!.structure);
        const curCount = getTotalCubes(this.playerBuild!);
        if (curCount < targetCount) {
          this.handleWrongAttempt(`キューブが あと ${targetCount - curCount}こ たりないみたい！`);
        } else if (curCount > targetCount) {
          this.handleWrongAttempt(`キューブが ${curCount - targetCount}こ 多いみたい！横から高さをくらべてみよう！`);
        } else {
          this.handleWrongAttempt('数はぴったり！でも置く場所や高さが少しちがうみたい。上から見てみよう！');
        }
      }
    });

    area.append(countInfo, tools, checkBtn);
  }

  private refreshBuildStudio(): void {
    const isl = getIslandById(this.activeIslandId);
    if (this.activeMissionType === 'build') {
      this.engine.renderStudio({
        structureA: this.question!.structure,
        structureB: this.playerBuild!,
        interactiveIndex: 1,
        accentColor: isl.accentColor,
        keepCamera: true,
      });
      const el = document.getElementById('build-cube-counter');
      if (el) el.textContent = `いま置いたキューブ：${getTotalCubes(this.playerBuild!)}こ`;
    } else if (this.activeMissionType === 'mirror-build') {
      this.engine.renderStudio({
        structureA: this.question!.structure,
        structureB: this.playerBuild!,
        interactiveIndex: 1,
        accentColor: isl.accentColor,
        showMirrorPlane: true,
        keepCamera: true,
      });
      const el = document.getElementById('build-cube-counter');
      if (el) el.textContent = `いま置いたキューブ：${getTotalCubes(this.playerBuild!)}こ`;
    } else if (this.activeMissionType === 'block-fit') {
      this.engine.renderStudio({
        structureA: this.playerBuild!,
        interactiveIndex: 0,
        accentColor: isl.accentColor,
        ghostTarget: this.question!.targetStructure,
        keepCamera: true,
      });
      const placed = getTotalCubes(this.playerBuild!) - getTotalCubes(this.question!.structure);
      const needed = getTotalCubes(this.question!.targetStructure!) - getTotalCubes(this.question!.structure);
      const el = document.getElementById('build-cube-counter');
      if (el) el.textContent = `はめこんだキューブ：${placed} / ${needed}こ`;
    } else if (this.activeMissionType === 'construction') {
      this.engine.renderStudio({
        structureA: this.playerBuild!,
        interactiveIndex: 0,
        accentColor: isl.accentColor,
        keepCamera: true,
      });
      this.renderConstructionAnswerArea();
    }
  }

  // ===== MISSION 04: ビューチェンジ =====
  private renderViewChangeAnswerArea(): void {
    const q = this.question!;
    const area = $('answer-area');
    area.innerHTML = '';

    const box = document.createElement('div');
    box.style.display = 'flex';
    box.style.flexDirection = 'column';
    box.style.alignItems = 'center';
    box.style.gap = '6px';
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = 'この見え方を さがそう！';
    box.append(lbl, this.buildMiniGridEl(q.correctGrid!));

    // Directional rotate D-pad
    const dpad = document.createElement('div');
    dpad.className = 'view-dpad';
    const makeDirBtn = (txt: string, da: number, dp: number) => {
      const b = document.createElement('button');
      b.className = 'btn-tool';
      b.textContent = txt;
      b.addEventListener('click', () => {
        this.sound.playSfx('rotate');
        this.engine.stepRotate(da, dp);
      });
      return b;
    };
    const spacer = () => document.createElement('div');
    dpad.append(
      spacer(), makeDirBtn('↑', 0, -25), spacer(),
      makeDirBtn('←', -45, 0), makeDirBtn('⟲', 0, 0), makeDirBtn('→', 45, 0),
      spacer(), makeDirBtn('↓', 0, 25), spacer(),
    );
    (dpad.children[4] as HTMLButtonElement).onclick = () => {
      this.sound.playSfx('rotate');
      this.engine.applyViewPreset('reset', false);
    };

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn-primary btn-full';
    checkBtn.textContent = '👀 ここだ！（けってい）';
    checkBtn.addEventListener('click', () => this.checkViewChangeAnswer());

    area.append(box, dpad, checkBtn);
  }

  private checkViewChangeAnswer(): void {
    const q = this.question!;
    const dir = this.engine.getCameraViewDirection();

    // Determine closest cardinal viewpoint
    const candidates: Array<{ key: Exclude<ViewPreset, 'reset'>; vec: THREE.Vector3; grid: boolean[][] }> = [
      { key: 'top', vec: new THREE.Vector3(0, 1, 0), grid: computeProjection(q.structure, 'top') },
      { key: 'front', vec: new THREE.Vector3(0, 0, 1), grid: computeProjection(q.structure, 'front') },
      { key: 'back', vec: new THREE.Vector3(0, 0, -1), grid: computeBackProjection(q.structure) },
      { key: 'right', vec: new THREE.Vector3(1, 0, 0), grid: computeProjection(q.structure, 'right') },
      { key: 'left', vec: new THREE.Vector3(-1, 0, 0), grid: computeProjection(q.structure, 'left') },
    ];

    let best = candidates[0];
    let bestDot = -2;
    for (const c of candidates) {
      const d = dir.dot(c.vec);
      if (d > bestDot) {
        bestDot = d;
        best = c;
      }
    }

    // Must be reasonably aligned (within ~35 deg) AND its orthographic projection matches target
    if (bestDot > 0.8 && gridsEqual(best.grid, q.correctGrid!)) {
      this.handleCorrectAnswer(false);
    } else {
      this.handleWrongAttempt('まだ少し向きがちがうみたい！下の「上・正面・右・左・背面」ボタンも使ってみよう！');
    }
  }

  // ===== MISSION 05: キューブさがし =====
  private renderFindDiffAnswerArea(): void {
    const q = this.question!;
    const area = $('answer-area');
    area.innerHTML = '';

    const total = q.diffCells?.length ?? 1;
    const status = document.createElement('div');
    status.className = 'diff-status';
    status.textContent = `みつけた数：${this.foundDiffs.length} / ${total}`;

    const tip = document.createElement('div');
    tip.className = 'modal-sub';
    tip.style.textAlign = 'center';
    tip.textContent = '左か右の立体で、ちがうキューブ（またはマス）を直接タップしてね！';

    area.append(status, tip);
  }

  // ===== MISSION 06: 建築ミッション =====
  private renderConstructionAnswerArea(): void {
    const q = this.question!;
    const area = $('answer-area');
    area.innerHTML = '';

    const list = document.createElement('div');
    list.className = 'constraint-list';
    let allMet = true;
    for (const c of q.constraints ?? []) {
      const met = c.check(this.playerBuild!);
      if (!met) allMet = false;
      const item = document.createElement('div');
      item.className = `constraint-item${met ? ' met' : ''}`;
      item.textContent = `${met ? '✅' : '⬜'} ${c.label}`;
      list.appendChild(item);
    }

    const tools = document.createElement('div');
    tools.className = 'build-tools-row';

    const btnPlace = document.createElement('button');
    btnPlace.className = `btn-tool${!this.buildEraseMode ? ' active' : ''}`;
    btnPlace.textContent = '🧱 おく・つむ';
    btnPlace.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = false;
      this.renderConstructionAnswerArea();
    });

    const btnErase = document.createElement('button');
    btnErase.className = `btn-tool${this.buildEraseMode ? ' active' : ''}`;
    btnErase.textContent = '🧹 1こ けす';
    btnErase.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = true;
      this.renderConstructionAnswerArea();
    });

    const btnUndo = document.createElement('button');
    btnUndo.className = 'btn-tool';
    btnUndo.textContent = '↩ もどす';
    btnUndo.addEventListener('click', () => {
      const prev = this.buildHistory.pop();
      if (prev) {
        this.sound.playSfx('undo');
        this.playerBuild = prev;
        this.refreshBuildStudio();
      }
    });

    const btnClear = document.createElement('button');
    btnClear.className = 'btn-tool';
    btnClear.textContent = '🗑 ぜんぶけす';
    btnClear.addEventListener('click', () => {
      this.sound.playSfx('undo');
      this.buildHistory.push(cloneStructure(this.playerBuild!));
      const gs = this.question!.gridSize ?? 3;
      this.playerBuild = createEmptyStructure(gs, gs, this.question!.structure.maxHeight);
      this.refreshBuildStudio();
    });

    tools.append(btnPlace, btnErase, btnUndo, btnClear);

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn-primary btn-full';
    checkBtn.textContent = '✨ かんせい！チェックする';
    checkBtn.addEventListener('click', () => {
      if (allMet) {
        this.handleCorrectAnswer(false);
      } else {
        this.handleWrongAttempt('⬜ のじょうけんを もういちど確認してみよう！');
      }
    });

    area.append(list, tools, checkBtn);
  }

  // ===== MISSION 07: ミラービルド =====
  private renderMirrorBuildAnswerArea(): void {
    const area = $('answer-area');
    area.innerHTML = '';

    const countInfo = document.createElement('div');
    countInfo.className = 'diff-status';
    countInfo.id = 'build-cube-counter';
    countInfo.textContent = `いま置いたキューブ：${getTotalCubes(this.playerBuild!)}こ`;

    const tools = document.createElement('div');
    tools.className = 'build-tools-row';

    const btnPlace = document.createElement('button');
    btnPlace.className = `btn-tool${!this.buildEraseMode ? ' active' : ''}`;
    btnPlace.textContent = '🧱 おく・つむ';
    btnPlace.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = false;
      this.renderMirrorBuildAnswerArea();
    });

    const btnErase = document.createElement('button');
    btnErase.className = `btn-tool${this.buildEraseMode ? ' active' : ''}`;
    btnErase.textContent = '🧹 1こ けす';
    btnErase.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = true;
      this.renderMirrorBuildAnswerArea();
    });

    const btnUndo = document.createElement('button');
    btnUndo.className = 'btn-tool';
    btnUndo.textContent = '↩ もどす';
    btnUndo.addEventListener('click', () => {
      const prev = this.buildHistory.pop();
      if (prev) {
        this.sound.playBlockUndo();
        this.playerBuild = prev;
        this.refreshBuildStudio();
      }
    });

    const btnClear = document.createElement('button');
    btnClear.className = 'btn-tool';
    btnClear.textContent = '🗑 ぜんぶけす';
    btnClear.addEventListener('click', () => {
      this.sound.playBlockUndo();
      this.buildHistory.push(cloneStructure(this.playerBuild!));
      const s = this.question!.structure;
      this.playerBuild = createEmptyStructure(s.width, s.depth, s.maxHeight);
      this.refreshBuildStudio();
    });

    tools.append(btnPlace, btnErase, btnUndo, btnClear);

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn-primary btn-full';
    checkBtn.textContent = '🪞 かがみチェック！';
    checkBtn.addEventListener('click', () => {
      const target = this.question!.targetStructure!;
      if (structuresEqual(target, this.playerBuild!)) {
        this.handleCorrectAnswer(false);
      } else if (structuresEqual(this.question!.structure, this.playerBuild!)) {
        this.handleWrongAttempt('左右がそのままになってるよ！かがみにうつしたように左右反対に置いてみよう！');
      } else {
        const targetCount = getTotalCubes(target);
        const curCount = getTotalCubes(this.playerBuild!);
        if (curCount < targetCount) {
          this.handleWrongAttempt(`キューブが あと ${targetCount - curCount}こ たりないみたい！`);
        } else if (curCount > targetCount) {
          this.handleWrongAttempt(`キューブが ${curCount - targetCount}こ 多いみたい！まんなかの鏡からの距離をくらべよう！`);
        } else {
          this.handleWrongAttempt('数はぴったり！鏡に近い列どうし・遠い列どうしの高さを上から見くらべてみよう！');
        }
      }
    });

    area.append(countInfo, tools, checkBtn);
  }

  // ===== MISSION 08: パズルはめこみ =====
  private renderBlockFitAnswerArea(): void {
    const area = $('answer-area');
    area.innerHTML = '';

    const placed = getTotalCubes(this.playerBuild!) - getTotalCubes(this.question!.structure);
    const needed = getTotalCubes(this.question!.targetStructure!) - getTotalCubes(this.question!.structure);

    const countInfo = document.createElement('div');
    countInfo.className = 'diff-status';
    countInfo.id = 'build-cube-counter';
    countInfo.textContent = `はめこんだキューブ：${placed} / ${needed}こ`;

    const tools = document.createElement('div');
    tools.className = 'build-tools-row';

    const btnPlace = document.createElement('button');
    btnPlace.className = `btn-tool${!this.buildEraseMode ? ' active' : ''}`;
    btnPlace.textContent = '🧱 はめる';
    btnPlace.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = false;
      this.renderBlockFitAnswerArea();
    });

    const btnErase = document.createElement('button');
    btnErase.className = `btn-tool${this.buildEraseMode ? ' active' : ''}`;
    btnErase.textContent = '🧹 1こ けす';
    btnErase.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.buildEraseMode = true;
      this.renderBlockFitAnswerArea();
    });

    const btnUndo = document.createElement('button');
    btnUndo.className = 'btn-tool';
    btnUndo.textContent = '↩ もどす';
    btnUndo.addEventListener('click', () => {
      const prev = this.buildHistory.pop();
      if (prev) {
        this.sound.playBlockUndo();
        this.playerBuild = prev;
        this.refreshBuildStudio();
      }
    });

    const btnReset = document.createElement('button');
    btnReset.className = 'btn-tool';
    btnReset.textContent = '🔄 やりなおす';
    btnReset.addEventListener('click', () => {
      this.sound.playBlockUndo();
      this.buildHistory.push(cloneStructure(this.playerBuild!));
      this.playerBuild = cloneStructure(this.question!.structure);
      this.refreshBuildStudio();
    });

    tools.append(btnPlace, btnErase, btnUndo, btnReset);

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn-primary btn-full';
    checkBtn.textContent = '🧩 はめこみチェック！';
    checkBtn.addEventListener('click', () => {
      const target = this.question!.targetStructure!;
      if (structuresEqual(target, this.playerBuild!)) {
        this.handleCorrectAnswer(false);
      } else {
        const curTotal = getTotalCubes(this.playerBuild!);
        const targetTotal = getTotalCubes(target);
        if (curTotal < targetTotal) {
          this.handleWrongAttempt(`まだあいている場所があるよ！あと ${targetTotal - curTotal}こ はめこもう！`);
        } else if (curTotal > targetTotal) {
          this.handleWrongAttempt(`はみ出しているキューブがあるみたい！「1こ けす」で光るわくの中にそろえよう！`);
        } else {
          this.handleWrongAttempt('あと少し！立体を回して、光るわくからはみ出ている場所がないか確かめよう！');
        }
      }
    });

    area.append(countInfo, tools, checkBtn);
  }

  // ===== MISSION 09: 回転マッチ =====
  private renderRotationMatchAnswerArea(): void {
    const q = this.question!;
    const area = $('answer-area');
    area.innerHTML = '';

    const labels = ['A', 'B', 'C'];
    const row = document.createElement('div');
    row.className = 'build-tools-row';

    labels.forEach((lbl, idx) => {
      const btn = document.createElement('button');
      btn.className = `btn-tool${this.selectedRotationCandidate === idx ? ' active' : ''}`;
      btn.textContent = `候補 ${lbl}`;
      btn.addEventListener('click', () => {
        this.sound.playSfx('rotate');
        this.selectedRotationCandidate = idx;
        const isl = getIslandById(this.activeIslandId);
        $('play-floating-badge').textContent = `左：もとの立体 ／ 右：候補 ${lbl}`;
        this.engine.renderStudio({
          structureA: q.structure,
          structureB: q.candidateStructures?.[idx],
          interactiveIndex: 'none',
          accentColor: isl.accentColor,
          keepCamera: true,
        });
        this.renderRotationMatchAnswerArea();
      });
      row.appendChild(btn);
    });

    const tip = document.createElement('div');
    tip.className = 'modal-sub';
    tip.style.textAlign = 'center';
    tip.textContent = 'A・B・Cを切りかえて、左の立体をまわした同じ形をえらぼう！';

    const checkBtn = document.createElement('button');
    checkBtn.className = 'btn-primary btn-full';
    checkBtn.textContent = `✨ 候補 ${labels[this.selectedRotationCandidate]} にけってい！`;
    checkBtn.addEventListener('click', () => {
      if (this.selectedRotationCandidate === q.correctCandidateIndex) {
        this.handleCorrectAnswer(false);
      } else {
        this.handleWrongAttempt('ちがう形みたい！上から見たり、いちばん高い柱のまわりをくらべてみよう！');
      }
    });

    area.append(row, tip, checkBtn);
  }

  // ===== 3D CELL TAP HANDLER (Build, Mirror, Block-Fit, Construction, Find-Diff, Gallery, Sandbox) =====
  private handleStudioCellTap(x: number, y: number, structureIndex: 0 | 1): void {
    if (this.screen === 'sandbox') {
      this.resetSandboxClearConfirm();
      const cur = this.sandboxBuild.heights[y]?.[x];
      if (typeof cur !== 'number') return;

      if (this.sandboxEraseMode) {
        if (cur > 0) {
          this.sandboxHistory.push(cloneStructure(this.sandboxBuild));
          if (this.sandboxHistory.length > 40) this.sandboxHistory.shift();
          this.sandboxBuild.heights[y][x] = cur - 1;
          delete this.sandboxBuild.colors?.[`${x},${y},${cur - 1}`];
          this.sound.playBlockUndo();
          this.persistSandboxAndRefresh(true);
        }
      } else if (cur < this.sandboxBuild.maxHeight) {
        const currentTotal = getTotalCubes(this.sandboxBuild);
        const cap = getSandboxCubeCapacity(
          this.save.getTotalClearedCount(),
          this.save.getFullIslandCount(),
          this.save.getBonusSandboxCap(),
        );
        if (currentTotal >= cap) {
          this.sound.playSfx('hint');
          $('sandbox-tip-card').textContent =
            `📦 使える箱がいっぱい！（${currentTotal}/${cap}こ）ミッションをクリアすると箱が＋15こ増えるよ！`;
          return;
        }
        this.sandboxHistory.push(cloneStructure(this.sandboxBuild));
        if (this.sandboxHistory.length > 40) this.sandboxHistory.shift();
        this.sandboxBuild.heights[y][x] = cur + 1;
        if (!this.sandboxBuild.colors) this.sandboxBuild.colors = {};
        this.sandboxBuild.colors[`${x},${y},${cur}`] = this.sandboxColor;
        this.sound.playBlockPlace(cur);
        this.persistSandboxAndRefresh(true);
      }
      return;
    }

    if (this.screen === 'gallery') {
      this.galleryHistory.push(cloneStructure(this.galleryBuild));
      if (this.galleryHistory.length > 30) this.galleryHistory.shift();
      const cur = this.galleryBuild.heights[y][x];
      if (this.galleryEraseMode) {
        if (cur > 0) {
          this.galleryBuild.heights[y][x] = cur - 1;
          delete this.galleryBuild.colors?.[`${x},${y},${cur - 1}`];
          this.sound.playBlockUndo();
        }
      } else if (cur < this.galleryBuild.maxHeight) {
        this.galleryBuild.heights[y][x] = cur + 1;
        if (!this.galleryBuild.colors) this.galleryBuild.colors = {};
        this.galleryBuild.colors[`${x},${y},${cur}`] = this.galleryColor;
        this.sound.playBlockPlace(cur);
      }
      this.renderGallery3D(true);
      return;
    }

    if (this.screen !== 'play' || !this.question) return;

    // First placement/answer tap during review-unlock only re-locks.
    if (this.viewReviewUnlocked) {
      this.beginRetry();
      return;
    }

    if (this.activeMissionType === 'find-difference') {
      const isDiff = this.question.diffCells?.some((d) => d.x === x && d.y === y) ?? false;
      const alreadyFound = this.foundDiffs.some((d) => d.x === x && d.y === y);
      if (isDiff && !alreadyFound) {
        this.foundDiffs.push({ x, y });
        this.sound.playSfx('correct', 1.15);
        const isl = getIslandById(this.activeIslandId);
        this.engine.renderStudio({
          structureA: this.question.structure,
          structureB: this.question.structureB,
          interactiveIndex: 'both',
          accentColor: isl.accentColor,
          foundDiffs: this.foundDiffs,
          keepCamera: true,
        });
        this.renderFindDiffAnswerArea();
        if (this.foundDiffs.length >= (this.question.diffCells?.length ?? 1)) {
          this.handleCorrectAnswer(false);
        }
      } else if (!isDiff) {
        this.handleWrongAttempt('そこは左と右で同じみたい！ちがう高さや場所をさがしてみよう！');
      }
      return;
    }

    if (this.activeMissionType === 'block-fit' && structureIndex === 0) {
      if (!this.playerBuild) return;
      const baseH = this.question.structure.heights[y][x];
      const cur = this.playerBuild.heights[y][x];

      if (this.buildEraseMode) {
        if (cur > baseH) {
          this.buildHistory.push(cloneStructure(this.playerBuild));
          if (this.buildHistory.length > 30) this.buildHistory.shift();
          this.playerBuild.heights[y][x] = cur - 1;
          delete this.playerBuild.colors?.[`${x},${y},${cur - 1}`];
          this.sound.playBlockUndo();
          this.refreshBuildStudio();
        }
      } else if (cur < this.playerBuild.maxHeight) {
        this.buildHistory.push(cloneStructure(this.playerBuild));
        if (this.buildHistory.length > 30) this.buildHistory.shift();
        this.playerBuild.heights[y][x] = cur + 1;
        if (!this.playerBuild.colors) this.playerBuild.colors = {};
        this.playerBuild.colors[`${x},${y},${cur}`] = '#f59e0b';
        this.sound.playBlockPlace(cur);
        this.refreshBuildStudio();
      }
      return;
    }

    if (
      ((this.activeMissionType === 'build' || this.activeMissionType === 'mirror-build') && structureIndex === 1) ||
      (this.activeMissionType === 'construction' && structureIndex === 0)
    ) {
      if (!this.playerBuild) return;
      this.buildHistory.push(cloneStructure(this.playerBuild));
      if (this.buildHistory.length > 30) this.buildHistory.shift();

      const cur = this.playerBuild.heights[y][x];
      if (this.buildEraseMode) {
        if (cur > 0) {
          this.playerBuild.heights[y][x] = cur - 1;
          this.sound.playBlockUndo();
        }
      } else if (cur < this.playerBuild.maxHeight) {
        this.playerBuild.heights[y][x] = cur + 1;
        this.sound.playBlockPlace(cur);
      }
      this.refreshBuildStudio();
    }
  }

  private handleWrongAttempt(hint: string): void {
    this.setViewLock(false, true);
    this.mistakesOnCurrent += 1;
    this.save.recordMissionResult(this.activeIslandId, this.activeMissionId, this.activeMissionType, false);
    this.sound.playSfx('hint');
    const reflect = this.wrongReflectionText();
    this.showHint(reflect && !hint.includes(reflect) ? `${hint} ${reflect}` : hint);
  }

  /** Short question-style reflection matched to the kind of mistake. */
  private wrongReflectionText(): string {
    const q = this.question;
    if (!q) return '';
    switch (this.activeMissionType) {
      case 'count':
        if (q.countMode === 'hidden' || q.countMode === 'total' || q.countMode === 'visible')
          return '上から見たマスの数と、かくれた下の段は数えたかな？';
        if (q.countMode === 'maxHeight' || q.countMode === 'tallestCols' || q.countMode === 'heightCol')
          return '横から見て、高さを下から数えてみようか。';
        return '段ごとに分けて数えるとどうなるかな？';
      case 'top-view':
        return q.projectionDir === 'top'
          ? '真上から見ると、どのマスにキューブがあるかな？'
          : '横から見て、いちばん高い柱はどこかな？';
      case 'build':
      case 'mirror-build':
        return '上から見た形は、おてほんとそろってるかな？';
      case 'construction': {
        const unmet = (q.constraints ?? []).find((c) => this.playerBuild && !c.check(this.playerBuild));
        return unmet ? `「${unmet.label}」はどうなってるかな？` : '';
      }
      case 'block-fit':
        return '光るわくの中で、まだ空いている場所はどこかな？';
      case 'view-change':
        return '方位の表示を見て、いまどっちを向いてるか確かめようか。';
      case 'find-difference':
        return '同じ場所の高さを、左と右でくらべたかな？';
      case 'rotation-match':
        return 'いちばん高い柱のとなりは、どうなってるかな？';
      default:
        return '';
    }
  }

  /** View lock: while thinking, only view-preset buttons change the angle.
      After answering (or late hints), free drag rotation is released.
      reviewUnlock marks a release that ends when the retry starts. */
  private setViewLock(locked: boolean, reviewUnlock = false): void {
    this.viewLocked = locked;
    this.viewReviewUnlocked = !locked && reviewUnlock;
    this.engine.setRotateLocked(locked);
    const badge = document.getElementById('view-lock-badge');
    if (badge) {
      badge.textContent = locked
        ? '🔒 きまった向きから見てるよ'
        : '🔓 まわして たしかめよう！';
      badge.classList.toggle('unlocked', !locked);
    }
    document.querySelectorAll<HTMLElement>('#screen-play .compass').forEach((el) => {
      el.classList.toggle('locked', locked);
    });
  }

  private updateCompasses(): void {
    if (this.screen !== 'play' && this.screen !== 'gallery' && this.screen !== 'sandbox') return;
    const dir = this.engine.getCameraViewDirection();
    const azimuth = Math.atan2(dir.x, dir.z);
    let label = '正面';
    if (dir.y > 0.85) label = '真上';
    else {
      const deg = ((azimuth * 180) / Math.PI + 360) % 360;
      if (deg < 45 || deg >= 315) label = '正面';
      else if (deg < 135) label = '右';
      else if (deg < 225) label = '背面';
      else label = '左';
    }
    document.querySelectorAll<HTMLElement>('.compass').forEach((el) => {
      const arrow = el.querySelector<HTMLElement>('.compass-arrow');
      const lbl = el.querySelector<HTMLElement>('.compass-label');
      if (arrow) arrow.style.transform = `rotate(${-azimuth}rad)`;
      if (lbl && lbl.textContent !== label) lbl.textContent = label;
    });
  }

  private updateTutorialBanner(): void {
    const el = $('tutorial-banner');
    if (this.save.data.tutorialSeen) {
      el.classList.add('hidden');
      return;
    }
    const buildLike = ['build', 'mirror-build', 'block-fit', 'construction'].includes(this.activeMissionType);
    el.innerHTML = buildLike
      ? '👆 マスをタップでキューブをおくよ。向きは下のボタンで変えられるよ。<button class="btn-mini" id="btn-tutorial-ok">わかった！</button>'
      : '👆 向きは下のボタンで変えられるよ。「上・正面・右・左・背面」を試してみよう。<button class="btn-mini" id="btn-tutorial-ok">わかった！</button>';
    el.classList.remove('hidden');
    document.getElementById('btn-tutorial-ok')?.addEventListener('click', () => {
      this.sound.playSfx('tap');
      this.save.markTutorialSeen();
      el.classList.add('hidden');
    });
  }

  /** Staged hints: count -> base shape -> front shape -> full model info. */
  private showStagedHint(): void {
    const q = this.question!;
    const buildLike = ['build', 'mirror-build', 'block-fit', 'construction'].includes(this.activeMissionType);
    if (!buildLike) {
      this.showHint(q.hintText);
      return;
    }
    const target =
      this.activeMissionType === 'mirror-build' || this.activeMissionType === 'block-fit'
        ? q.targetStructure ?? q.structure
        : q.structure;
    this.hintStage = Math.min(4, this.hintStage + 1);
    if (this.hintStage >= 3) this.setViewLock(false, true);
    const hb = $('hint-banner');
    hb.classList.remove('hidden');
    const stage = this.hintStage;
    if (stage === 1) {
      hb.textContent = `💡 ヒント1/4：キューブは ぜんぶで ${getTotalCubes(target)}こ つかうよ。いま何こ置いたかな？`;
    } else if (stage === 2) {
      hb.innerHTML = `💡 ヒント2/4：土台（1だん目）は ${getLayerCubeCount(target, 1)}マス。上から見た形はこれだよ。`;
      hb.appendChild(this.buildMiniGridEl(computeProjection(target, 'top')));
    } else if (stage === 3) {
      hb.innerHTML = `💡 ヒント3/4：正面から見た形はこれだよ。いちばん高いところは ${getMaxHeight(target)}だん。まわして たしかめてもいいよ！`;
      hb.appendChild(this.buildMiniGridEl(computeProjection(target, 'front')));
    } else {
      hb.innerHTML = '💡 ヒント4/4：完成の形を、上・正面・右から見た図だよ。見くらべて仕上げよう！';
      const row = document.createElement('div');
      row.className = 'hint-views-row';
      for (const [lbl, dir] of [['上', 'top'], ['正面', 'front'], ['右', 'right']] as const) {
        const wrap = document.createElement('div');
        wrap.className = 'hint-view-cell';
        const cap = document.createElement('div');
        cap.textContent = lbl;
        wrap.append(cap, this.buildMiniGridEl(computeProjection(target, dir)));
        row.appendChild(wrap);
      }
      hb.appendChild(row);
    }
    if (this.viewReviewUnlocked) this.appendRetryButton(hb);
  }

  private skillIdForCurrentQuestion(): string {
    const q = this.question;
    if (this.activeMissionType === 'count') {
      if (q?.countMode === 'hidden') return 'hidden-count';
      if (q?.countMode === 'maxHeight' || q?.countMode === 'tallestCols' || q?.countMode === 'heightCol' || q?.countMode === 'atLeast2')
        return 'height';
      if (q?.countMode === 'layer' || q?.countMode === 'topLayer') return 'layer';
      return 'count-all';
    }
    return this.activeMissionType;
  }

  private showPlayNavianCheer(islandId: IslandId, cheerText: string): void {
    const box = $('play-navian-cheer');
    const avatar = $<HTMLImageElement>('play-navian-cheer-avatar');
    const textEl = $('play-navian-cheer-text');
    avatar.src = this.voxelPortraits[islandId];
    textEl.textContent = `✨ ${cheerText}`;
    box.classList.remove('hidden');
    // Restart pop-in animation cleanly
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';

    if (this.cheerHideTimeout !== null) {
      window.clearTimeout(this.cheerHideTimeout);
    }
    this.cheerHideTimeout = window.setTimeout(() => {
      this.hidePlayNavianCheer();
    }, 2400);
  }

  private hidePlayNavianCheer(): void {
    if (this.cheerHideTimeout !== null) {
      window.clearTimeout(this.cheerHideTimeout);
      this.cheerHideTimeout = null;
    }
    $('play-navian-cheer').classList.add('hidden');
  }

  private triggerWorldRestorationCelebration(islandId: IslandId, prevPct: number, newPct: number): void {
    const info = getRestorationMilestoneInfo(islandId, prevPct, newPct);
    const upgradedStage = info.milestone;
    this.engine.triggerIslandRestorationCelebration(islandId, prevPct, newPct);
    if (upgradedStage !== null) {
      this.sound.playMonumentUpgradeFanfare(upgradedStage);
    } else {
      this.sound.playIslandRestoreCheer(null);
    }

    const banner = $('world-restore-banner');
    $<HTMLImageElement>('world-restore-avatar').src = this.voxelPortraits[islandId];
    $('world-restore-headline').textContent = info.headline;
    $('world-restore-cheer').textContent = `「${info.cheer}」`;
    banner.classList.toggle('is-upgrade', upgradedStage !== null);
    banner.classList.toggle('is-grand', upgradedStage === 100);
    banner.classList.remove('hidden');
    banner.style.animation = 'none';
    void banner.offsetWidth;
    banner.style.animation = '';

    if (this.worldRestoreBannerTimeout !== null) {
      window.clearTimeout(this.worldRestoreBannerTimeout);
    }
    this.worldRestoreBannerTimeout = window.setTimeout(() => {
      this.hideWorldRestoreBanner();
    }, upgradedStage === 100 ? 4800 : upgradedStage !== null ? 4000 : 3400);
  }

  private hideWorldRestoreBanner(): void {
    if (this.worldRestoreBannerTimeout !== null) {
      window.clearTimeout(this.worldRestoreBannerTimeout);
      this.worldRestoreBannerTimeout = null;
    }
    const banner = $('world-restore-banner');
    banner.classList.add('hidden');
    banner.classList.remove('is-upgrade', 'is-grand');
  }

  private handleCorrectAnswer(allowExplode: boolean): void {
    this.setViewLock(false);
    const isl = getIslandById(this.activeIslandId);
    const stars = this.mistakesOnCurrent === 0 ? 3 : this.mistakesOnCurrent === 1 ? 2 : 1;

    // Snapshot sandbox unlock state before recording mission clear
    const prevCleared = this.save.getTotalClearedCount();
    const prevFullIslands = this.save.getFullIslandCount();
    const bonusCap = this.save.getBonusSandboxCap();
    const claimedRewards = this.save.data.stamps.claimedRewards;
    const prevCap = getSandboxCubeCapacity(prevCleared, prevFullIslands, bonusCap);
    const prevUnlockedIds = new Set(
      SANDBOX_SPECIAL_BLOCKS.filter((b) => isSpecialBlockUnlocked(b, prevCleared, prevFullIslands, claimedRewards)).map(
        (b) => b.id,
      ),
    );

    this.save.recordSkill(this.skillIdForCurrentQuestion());
    this.save.markTutorialSeen();
    $('tutorial-banner').classList.add('hidden');
    const { isNewNavian, prevPct, newPct } = this.save.recordMissionResult(
      this.activeIslandId,
      this.activeMissionId,
      this.activeMissionType,
      true,
      stars,
    );

    // Evaluate newly earned stamps!
    const newStamps = this.save.evaluateStamps(true);
    if (newStamps.length > 0) {
      this.showStampToast(newStamps, false);
    }

    // Check newly unlocked special blocks & extra box capacity for まっさらな島
    const newCleared = this.save.getTotalClearedCount();
    const newFullIslands = this.save.getFullIslandCount();
    const newCap = getSandboxCubeCapacity(newCleared, newFullIslands, bonusCap);
    const newlyUnlockedBlocks = SANDBOX_SPECIAL_BLOCKS.filter(
      (b) => !prevUnlockedIds.has(b.id) && isSpecialBlockUnlocked(b, newCleared, newFullIslands, claimedRewards),
    );
    const rewardParts: string[] = [];
    if (newlyUnlockedBlocks.length > 0) {
      const names = newlyUnlockedBlocks.map((b) => `${b.icon}${b.name}`).join('・');
      rewardParts.push(`✨ まっさらな島に新ブロック「${names}」解放！`);
    }
    if (newCap > prevCap) {
      rewardParts.push(`📦 使える箱が ＋${newCap - prevCap}こ増えたよ！（上限 ${newCap}こ）`);
    }
    const rewardText = rewardParts.join(' ／ ');
    if (rewardParts.length > 0) {
      this.hasUnseenSandboxReward = true;
    }

    this.streak += 1;
    this.refreshWorldRestorations();
    this.engine.triggerCelebrateGlow(isl.accentColor);
    this.sound.playMissionComplete(newPct > prevPct, stars);

    const cheerText = getNavianCheer(this.activeIslandId, stars);
    this.showPlayNavianCheer(this.activeIslandId, cheerText);

    if (newPct > prevPct) {
      const existing = this.pendingIslandCelebration;
      if (existing && existing.islandId === this.activeIslandId) {
        this.pendingIslandCelebration = { islandId: this.activeIslandId, prevPct: existing.prevPct, newPct };
      } else {
        this.pendingIslandCelebration = { islandId: this.activeIslandId, prevPct, newPct };
      }
    }

    if (allowExplode) {
      this.isExploded = true;
      this.engine.setExplodeView(true);
    }

    $('play-streak').textContent = `★ ${this.save.getTotalStars()}`;

    if (this.clearModalTimeout !== null) {
      window.clearTimeout(this.clearModalTimeout);
    }
    this.clearModalTimeout = window.setTimeout(() => {
      this.clearModalTimeout = null;
      if (this.screen === 'play') {
        this.showClearModalForIsland(
          this.activeIslandId,
          stars,
          isNewNavian,
          prevPct,
          newPct,
          allowExplode,
          cheerText,
          rewardText,
          newStamps,
        );
      }
    }, 820);
  }

  private showClearModalForIsland(
    islandId: IslandId,
    stars: number,
    isNewNavian: boolean,
    prevPct: number,
    newPct: number,
    allowExplode: boolean,
    cheerText?: string,
    rewardText?: string,
    earnedStamps: StampDef[] = [],
  ): void {
    const isl = getIslandById(islandId);
    const react = NAVIAN_REACTIONS[islandId];
    const cheer = cheerText ?? getNavianCheer(islandId, stars);

    $('clear-title').textContent = stars === 3 ? 'パーフェクト！大せいかい！' : 'せいかい！やったね！';
    $('clear-cheer-pill').textContent = `✨ ${cheer} ✨`;

    const starsEl = document.querySelector<HTMLElement>('.clear-stars')!;
    starsEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    starsEl.classList.remove('pop');
    void starsEl.offsetWidth;
    starsEl.classList.add('pop');

    $('clear-navian-name').textContent = `${isl.navianName}（${isl.name}）`;
    $('clear-speech').textContent = isNewNavian ? react.first : react.repeat;
    $('clear-new-badge').classList.toggle('hidden', !isNewNavian);

    const stampBadge = $('clear-stamp-badge');
    if (earnedStamps.length > 0) {
      const stampNames = earnedStamps.map((s) => `${s.icon}「${s.title}」`).join('・');
      stampBadge.textContent = `💮 スタンプゲット！ ${stampNames}`;
      stampBadge.classList.remove('hidden');
      this.sound.playStampGet();
    } else {
      stampBadge.classList.add('hidden');
    }

    const rewardBadge = $('clear-reward-badge');
    if (rewardText) {
      rewardBadge.textContent = rewardText;
      rewardBadge.classList.remove('hidden');
    } else {
      rewardBadge.classList.add('hidden');
    }

    const barWrap = $('clear-restore-bar-wrap');
    const barFill = $('clear-restore-fill');
    if (newPct > prevPct) {
      const info = getRestorationMilestoneInfo(islandId, prevPct, newPct);
      $('clear-restore-info').textContent =
        info.milestone !== null
          ? info.headline
          : `🏝️ ${isl.name}の復元率が ${prevPct}% → ${newPct}% にアップしたよ！`;
      barWrap.classList.remove('hidden');
      barFill.style.width = `${prevPct}%`;
      requestAnimationFrame(() => {
        barFill.style.width = `${newPct}%`;
      });
    } else {
      $('clear-restore-info').textContent = `🏝️ ${isl.name}の復元率：${newPct}%（${isl.landmarkName}）`;
      barWrap.classList.add('hidden');
    }

    $('btn-clear-explode').classList.toggle('hidden', !allowExplode);

    this.openModal('modal-clear');
    this.previewStage.mountTo($('clear-navian-stage'), islandId, {
      interactive: true,
      celebrating: true,
      silhouette: false,
      autoRotateSpeed: 1.05,
    });
  }

  // ===== STAMP BOOK (スタンプてちょう) =====
  private checkAndNotifyNewStamps(): StampDef[] {
    const newStamps = this.save.evaluateStamps(true);
    if (newStamps.length > 0) {
      this.showStampToast(newStamps, true);
      if (this.screen === 'world') {
        this.renderWorldHud();
      }
      this.syncGameHandleState();
    }
    return newStamps;
  }

  private showStampToast(stamps: StampDef[], playSound = true): void {
    if (stamps.length === 0) return;
    const first = stamps[0];
    if (playSound) {
      this.sound.playStampGet();
    }

    const toast = $('stamp-toast');
    const medallion = $('stamp-toast-medallion');
    medallion.style.borderColor = first.color;
    $<HTMLImageElement>('stamp-toast-avatar').src = this.voxelPortraits[first.navianId];
    $('stamp-toast-icon').textContent = first.icon;
    $('stamp-toast-kicker').textContent =
      stamps.length > 1 ? `💮 スタンプゲット！（＋ほか ${stamps.length - 1}こ）` : '💮 スタンプゲット！';
    $('stamp-toast-title').textContent = `「${first.title}」`;
    $('stamp-toast-cheer').textContent = `${first.cheer}（タップでひらく）`;

    toast.classList.remove('hidden');
    toast.style.animation = 'none';
    void toast.offsetWidth;
    toast.style.animation = '';

    if (this.stampToastTimeout !== null) {
      window.clearTimeout(this.stampToastTimeout);
    }
    this.stampToastTimeout = window.setTimeout(() => {
      this.hideStampToast();
    }, 4400);
  }

  private hideStampToast(): void {
    if (this.stampToastTimeout !== null) {
      window.clearTimeout(this.stampToastTimeout);
      this.stampToastTimeout = null;
    }
    $('stamp-toast').classList.add('hidden');
  }

  private openStampBookModal(): void {
    this.hideStampToast();
    this.save.evaluateStamps(true);
    this.unseenSnapshotOnOpen = new Set(this.save.data.stamps.unseen);
    this.save.markAllStampsSeen();
    this.selectedStampCategory = 'all';

    // Default-select the newest earned stamp if any, otherwise the first stamp
    const firstUnseen = Array.from(this.unseenSnapshotOnOpen)[0];
    const firstEarned = STAMPS.find((s) => Boolean(this.save.data.stamps.earned[s.id]))?.id;
    this.selectedStampId = firstUnseen ?? firstEarned ?? STAMPS[0].id;

    this.renderStampBook();
    this.openModal('modal-stamps');
    this.renderWorldHud();
    this.syncGameHandleState();
  }

  private renderStampBook(): void {
    const earnedCount = this.save.getEarnedStampCount();
    const total = STAMPS.length;
    const pct = Math.round((earnedCount / Math.max(1, total)) * 100);

    $('stamp-count-text').textContent = `${earnedCount} / ${total} こ`;
    $('stamp-progress-fill').style.width = `${pct}%`;

    const activeTitle = this.save.data.stamps.activeTitle || 'ぼうけんしゃ';
    $('stamp-active-title').textContent = `🎖️ ${activeTitle}`;

    this.renderStampRewardsRow(earnedCount);
    this.renderStampCategoryTabs();
    this.renderStampGrid();

    const selStamp = this.selectedStampId ? getStampById(this.selectedStampId) ?? null : null;
    this.showStampNavianNote(selStamp);
  }

  private renderStampRewardsRow(earnedCount: number): void {
    const row = $('stamp-rewards-row');
    row.innerHTML = '';
    const claimed = this.save.data.stamps.claimedRewards;
    const activeTitle = this.save.data.stamps.activeTitle;

    for (const rw of STAMP_MILESTONE_REWARDS) {
      const isClaimed = claimed.includes(rw.id);
      const isClaimable = !isClaimed && earnedCount >= rw.requiredStamps;
      const isEquipped = isClaimed && activeTitle === rw.titleBadge;

      const card = document.createElement('div');
      card.className = `stamp-reward-card${isClaimable ? ' claimable' : isClaimed ? ' claimed' : ''}${
        isEquipped ? ' equipped' : ''
      }`;
      card.innerHTML = `
        <div class="stamp-reward-req">💮 ${rw.requiredStamps}こ</div>
        <div class="stamp-reward-ico">${rw.icon}</div>
        <div class="stamp-reward-label">${rw.shortLabel}</div>
      `;

      const btn = document.createElement('button');
      btn.type = 'button';
      if (isClaimable) {
        btn.className = 'stamp-reward-btn claim';
        btn.textContent = '🎁 うけとる！';
        btn.addEventListener('click', () => {
          const got = this.save.claimStampReward(rw.id);
          if (!got) return;
          this.sound.playRewardClaim();
          if (got.unlockBlockId || got.bonusSandboxCap > 0) {
            this.hasUnseenSandboxReward = true;
          }
          this.renderStampBook();
          this.renderWorldHud();
          this.syncGameHandleState();
          this.showStampNavianNote(null, {
            navianId: 'light',
            title: `🎁 ごほうびゲット！「${got.titleBadge}」`,
            text: got.desc,
          });
        });
      } else if (isClaimed) {
        btn.className = 'stamp-reward-btn done';
        btn.textContent = isEquipped ? '⭐ しょうごう中' : '✅ うけとりずみ';
        btn.addEventListener('click', () => {
          this.sound.playSfx('tap');
          this.save.setActiveTitle(rw.titleBadge);
          this.renderStampBook();
          this.renderWorldHud();
          this.showStampNavianNote(null, {
            navianId: 'light',
            title: `🎖️ しょうごうを「${rw.titleBadge}」にチェンジ！`,
            text: rw.desc,
          });
        });
      } else {
        const remain = Math.max(1, rw.requiredStamps - earnedCount);
        btn.className = 'stamp-reward-btn locked';
        btn.textContent = `あと ${remain}こ`;
        btn.addEventListener('click', () => {
          this.sound.playSfx('hint');
          this.showStampNavianNote(null, {
            navianId: 'wind',
            title: `🎁 スタンプ ${rw.requiredStamps}こ ごほうび`,
            text: `${rw.desc}（あと ${remain}こ あつめよう！）`,
          });
        });
      }

      card.appendChild(btn);
      row.appendChild(card);
    }
  }

  private renderStampCategoryTabs(): void {
    const tabsEl = $('stamp-category-tabs');
    tabsEl.innerHTML = '';
    const categories: Array<'all' | StampCategory> = ['all', 'mission', 'monument', 'explore'];

    for (const cat of categories) {
      const list = cat === 'all' ? STAMPS : STAMPS.filter((s) => s.category === cat);
      const got = list.filter((s) => Boolean(this.save.data.stamps.earned[s.id])).length;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `stamp-tab-btn${this.selectedStampCategory === cat ? ' active' : ''}`;
      btn.textContent = `${STAMP_CATEGORY_LABELS[cat]} (${got}/${list.length})`;
      btn.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.selectedStampCategory = cat;
        this.renderStampCategoryTabs();
        this.renderStampGrid();
      });
      tabsEl.appendChild(btn);
    }
  }

  private renderStampGrid(): void {
    const grid = $('stamp-grid');
    grid.innerHTML = '';
    const ctx = this.save.getStampProgressContext();
    const list =
      this.selectedStampCategory === 'all'
        ? STAMPS
        : STAMPS.filter((s) => s.category === this.selectedStampCategory);

    for (const st of list) {
      const rec = this.save.data.stamps.earned[st.id];
      const earned = Boolean(rec);
      const isNew = this.unseenSnapshotOnOpen.has(st.id);
      const prog = st.getProgress(ctx);
      const statusText = earned
        ? `📅 ${rec.earnedAt} ゲット！`
        : st.id.startsWith('monument_') && st.id !== 'monument_100' && st.id !== 'monument_3_full' && st.id !== 'monument_all_full'
          ? `いま ${prog.current}% / ${prog.target}%`
          : `いま ${prog.current} / ${prog.target}`;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `stamp-card ${earned ? 'earned' : 'locked'}${this.selectedStampId === st.id ? ' selected' : ''}`;
      card.innerHTML = `
        ${isNew ? '<span class="stamp-new-ribbon">NEW!</span>' : ''}
        <div class="stamp-medallion" style="${earned ? `border-color:${st.color};background:radial-gradient(circle,${st.color}33,rgba(255,255,255,0.85))` : ''}">
          <img src="${this.voxelPortraits[st.navianId]}" alt="${st.title}" />
          <span class="stamp-medallion-ico">${st.icon}</span>
        </div>
        <div class="stamp-card-title">${st.title}</div>
        <div class="stamp-card-cond">${st.condition}</div>
        <div class="stamp-card-status">${statusText}</div>
      `;
      card.addEventListener('click', () => {
        if (earned) {
          this.sound.playStampGet();
        } else {
          this.sound.playSfx('tap');
        }
        this.selectedStampId = st.id;
        this.renderStampGrid();
        this.showStampNavianNote(st);
      });
      grid.appendChild(card);
    }
  }

  private showStampNavianNote(
    stamp: StampDef | null,
    customMessage?: { navianId: IslandId; title: string; text: string },
  ): void {
    const avatar = $<HTMLImageElement>('stamp-note-avatar');
    const titleEl = $('stamp-note-title');
    const textEl = $('stamp-note-text');

    if (customMessage) {
      avatar.src = this.voxelPortraits[customMessage.navianId];
      titleEl.textContent = customMessage.title;
      textEl.textContent = customMessage.text;
      return;
    }

    if (!stamp) {
      avatar.src = this.voxelPortraits.fire;
      titleEl.textContent = 'ナビアンからのメッセージ';
      textEl.textContent = 'スタンプをタップすると ナビアンがおいわいしてくれるよ！';
      return;
    }

    const isl = getIslandById(stamp.navianId);
    const rec = this.save.data.stamps.earned[stamp.id];
    avatar.src = this.voxelPortraits[stamp.navianId];
    if (rec) {
      titleEl.textContent = `${stamp.icon} ${stamp.title}（${isl.navianName} ・ ${rec.earnedAt}）`;
      textEl.textContent = `「${stamp.cheer}」`;
    } else {
      titleEl.textContent = `🔒 ${stamp.title}（${isl.navianName}）`;
      textEl.textContent = `じょうけん：${stamp.condition}！ クリアしたらスタンプをおしてあげるね！`;
    }
  }

  // ===== NAVIAN DEX & RECORD & SETTINGS =====
  private openDexModal(): void {
    const firstMet = ISLANDS.find((isl) => this.save.data.navians[isl.id].met);
    this.selectedDexId = firstMet ? firstMet.id : 'fire';
    this.renderDexGrid();
    this.openModal('modal-dex');
    this.selectDexNavian(this.selectedDexId);
  }

  private renderDexGrid(): void {
    const grid = $('dex-grid');
    grid.innerHTML = '';
    for (const isl of ISLANDS) {
      const rec = this.save.data.navians[isl.id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `dex-card ${rec.met ? 'met' : 'unmet'}${this.selectedDexId === isl.id ? ' selected' : ''}`;
      card.dataset.islandId = isl.id;
      card.innerHTML = `
        <img src="${this.voxelPortraits[isl.id]}" alt="${rec.met ? isl.navianName : '？？？'}" />
        <div class="dex-name">${rec.met ? isl.navianName : '？？？'}</div>
        <div class="dex-meta">
          ${isl.name}（${isl.attrLabel}）<br />
          ${rec.met ? `出会った回数：${rec.timesMet}回` : 'まだ出会っていないよ'}
        </div>
      `;
      card.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.selectDexNavian(isl.id);
      });
      grid.appendChild(card);
    }
  }

  private selectDexNavian(id: IslandId): void {
    this.selectedDexId = id;
    const isl = getIslandById(id);
    const rec = this.save.data.navians[id];
    const traits = NAVIAN_VOXEL_TRAITS[id];

    $('dex-grid').querySelectorAll<HTMLElement>('.dex-card').forEach((el) => {
      el.classList.toggle('selected', el.dataset.islandId === id);
    });

    $('dex-detail-island').textContent = `${isl.name} ・ ${isl.attrLabel}`;
    $('dex-detail-name').textContent = rec.met ? isl.navianName : '？？？';
    $('dex-detail-trait').textContent = rec.met ? `✨ ${traits.traitTitle}` : '🔒 まだ出会っていないナビアン';
    $('dex-detail-desc').textContent = rec.met
      ? traits.traitDesc
      : `${isl.name}のミッションをクリアすると、3Dボクセルのすがたが ひかりかがやくよ！`;
    $('dex-detail-stats').textContent = rec.met
      ? `出会った日：${rec.firstMetDate} ／ 出会った回数：${rec.timesMet}回`
      : 'シルエットをドラッグして かたちをのぞいてみよう！';

    this.previewStage.mountTo($('dex-preview-stage'), id, {
      interactive: true,
      celebrating: false,
      silhouette: !rec.met,
      autoRotateSpeed: 0.72,
    });
  }

  private openRecordModal(): void {
    const box = $('record-content');
    box.innerHTML = '';
    const summary = document.createElement('div');
    summary.className = 'record-row';
    summary.innerHTML = `<strong>ぜんたいの 復元率</strong><strong>${this.save.getOverallRestorationPct()}%（★ ${this.save.getTotalStars()}）</strong>`;
    box.appendChild(summary);

    const skillHead = document.createElement('div');
    skillHead.className = 'record-skill-head';
    skillHead.textContent = '🌱 できるようになったこと';
    box.appendChild(skillHead);
    const SKILLS: Array<[string, string]> = [
      ['count-all', 'キューブの数を正確に数えられた'],
      ['hidden-count', 'かくれたキューブを推理できた'],
      ['height', '高さ（だん数）を考えられた'],
      ['layer', '段ごとのキューブ数を数えられた'],
      ['top-view', '上・正面・横から見た形が分かった'],
      ['build', 'おてほんと同じ立体を組み立てられた'],
      ['view-change', '立体を回して同じ見え方を見つけられた'],
      ['find-difference', '2つの立体のちがいを見つけられた'],
      ['construction', '条件に合う立体を自分で建築できた'],
      ['mirror-build', 'かがみの反対側の形をつくれた'],
      ['block-fit', '空いた場所にぴったりはめこめた'],
      ['rotation-match', '回転させて同じ形を見つけられた'],
    ];
    for (const [id, label] of SKILLS) {
      const rec = this.save.data.skills[id];
      const row = document.createElement('div');
      row.className = `record-row record-skill${rec ? ' got' : ''}`;
      row.innerHTML = rec
        ? `<span>✅ ${label}</span><span>${rec.count}回（はじめて ${rec.firstAt}）</span>`
        : `<span>⬜ ${label}</span><span>まだ</span>`;
      box.appendChild(row);
    }
    const statHead = document.createElement('div');
    statHead.className = 'record-skill-head';
    statHead.textContent = '📊 ミッションごとの きろく';
    box.appendChild(statHead);

    for (const mType of Object.keys(MISSION_META) as MissionType[]) {
      const st = this.save.data.stats[mType];
      const rate = st.attempts > 0 ? Math.round((st.correct / st.attempts) * 100) : 0;
      const row = document.createElement('div');
      row.className = 'record-row';
      row.innerHTML = `
        <span>${MISSION_META[mType].name}</span>
        <span>せいかい ${st.correct} / ${st.attempts}回（${rate}%）</span>
      `;
      box.appendChild(row);
    }
    this.openModal('modal-record');
  }

  private openSettingsModal(): void {
    this.updateSettingsUI();
    const btn = $<HTMLButtonElement>('btn-reset-save');
    btn.dataset.confirm = '';
    btn.textContent = 'データをけす';
    this.openModal('modal-settings');
  }

  private updateSettingsUI(): void {
    const bgm = this.save.data.settings.bgmEnabled;
    const sfx = this.save.data.settings.sfxEnabled;
    $('btn-toggle-bgm').textContent = bgm ? 'ON' : 'OFF';
    $('btn-toggle-bgm').classList.toggle('active', bgm);
    $('btn-toggle-sfx').textContent = sfx ? 'ON' : 'OFF';
    $('btn-toggle-sfx').classList.toggle('active', sfx);
  }

  // ===== BUILDING GALLERY =====
  private renderGalleryControls(): void {
    const pal = $('gallery-colors');
    pal.innerHTML = '';
    GALLERY_COLORS.forEach((c, idx) => {
      const sw = document.createElement('button');
      sw.className = `color-swatch${idx === 0 ? ' active' : ''}`;
      sw.style.background = c.hex;
      sw.title = c.name;
      sw.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.galleryColor = c.hex;
        this.galleryEraseMode = false;
        $('btn-gal-place').classList.add('active');
        $('btn-gal-erase').classList.remove('active');
        pal.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('active'));
        sw.classList.add('active');
      });
      pal.appendChild(sw);
    });

    const presets = $('gallery-preset-names');
    presets.innerHTML = '';
    for (const name of GALLERY_PRESET_NAMES) {
      const chip = document.createElement('button');
      chip.className = 'preset-chip';
      chip.textContent = name;
      chip.addEventListener('click', () => {
        this.sound.playSfx('tap');
        $<HTMLInputElement>('gallery-name-input').value = name;
      });
      presets.appendChild(chip);
    }
  }

  private openGalleryScreen(): void {
    this.showScreen('gallery');
    this.engine.setStudioNavian(null);
    this.renderSavedGalleryList();
    this.renderGallery3D(false);
  }

  private renderGallery3D(keepCamera: boolean): void {
    this.engine.renderStudio({
      structureA: this.galleryBuild,
      interactiveIndex: 0,
      accentColor: this.galleryColor,
      keepCamera,
    });
    this.renderGalleryReflect();
  }

  private structureStatsText(cubes: number, maxH: number, footprint: number): string {
    return `キューブ ${cubes}こ ／ 高さ ${maxH}だん ／ 土台 ${footprint}マス`;
  }

  private workStats(w: GalleryWork): { cubes: number; maxH: number; footprint: number } {
    const cols = new Set<string>();
    let maxH = 0;
    for (const c of w.cubes) {
      cols.add(`${c.x},${c.y}`);
      maxH = Math.max(maxH, c.z + 1);
    }
    return { cubes: w.cubes.length, maxH, footprint: cols.size };
  }

  private renderGalleryReflect(): void {
    const el = document.getElementById('gallery-reflect');
    if (!el) return;
    const b = this.galleryBuild;
    const cubes = getTotalCubes(b);
    if (cubes === 0) {
      el.textContent = 'キューブをおくと、数・高さ・形がここに出るよ。';
      return;
    }
    el.innerHTML = '';
    const line = document.createElement('div');
    line.textContent = this.structureStatsText(cubes, getMaxHeight(b), getLayerCubeCount(b, 1));
    const cap = document.createElement('div');
    cap.className = 'reflect-cap';
    cap.textContent = '上から見た形：';
    el.append(line, cap, this.buildMiniGridEl(computeProjection(b, 'top')));
  }

  private renderGalleryCompare(): void {
    const el = document.getElementById('gallery-compare');
    if (!el) return;
    const works = this.compareWorkIds
      .map((id) => this.save.data.gallery.find((w) => w.id === id))
      .filter((w): w is GalleryWork => Boolean(w));
    if (works.length < 2) {
      el.classList.add('hidden');
      el.innerHTML = works.length === 1 ? `くらべる作品をもう1つ選んでね（いま：${works[0].name}）` : '';
      el.classList.toggle('hidden', works.length === 0);
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'reflect-cap';
    head.textContent = '⚖️ 作品くらべ';
    el.appendChild(head);
    for (const w of works) {
      const st = this.workStats(w);
      const row = document.createElement('div');
      row.textContent = `${w.favorite ? '⭐' : '🧱'} ${w.name}：${this.structureStatsText(st.cubes, st.maxH, st.footprint)}`;
      el.appendChild(row);
    }
    const [a, b] = works.map((w) => this.workStats(w));
    const diff = document.createElement('div');
    diff.className = 'reflect-cap';
    diff.textContent =
      a.cubes === b.cubes
        ? 'キューブの数は同じだね！高さや土台はどうかな？'
        : `キューブは「${a.cubes > b.cubes ? works[0].name : works[1].name}」が ${Math.abs(a.cubes - b.cubes)}こ多いよ。`;
    el.appendChild(diff);
  }

  private saveCurrentGalleryWork(): void {
    const input = $<HTMLInputElement>('gallery-name-input');
    const name = input.value.trim() || 'ぼくのキューブさくひん';
    const cubes: GalleryCube[] = [];
    for (let y = 0; y < this.galleryBuild.depth; y++) {
      for (let x = 0; x < this.galleryBuild.width; x++) {
        const h = this.galleryBuild.heights[y][x];
        for (let z = 0; z < h; z++) {
          cubes.push({
            x,
            y,
            z,
            color: this.galleryBuild.colors?.[`${x},${y},${z}`] ?? this.galleryColor,
          });
        }
      }
    }
    if (cubes.length === 0) {
      this.sound.playSfx('hint');
      return;
    }

    const prevWork = this.editingWorkId
      ? this.save.data.gallery.find((w) => w.id === this.editingWorkId)
      : undefined;
    const work: GalleryWork = {
      id: this.editingWorkId ?? `work_${Date.now()}`,
      name,
      gridSize: this.gallerySize,
      cubes,
      updatedAt: new Date().toLocaleDateString('ja-JP'),
      favorite: prevWork?.favorite ?? false,
    };
    this.editingWorkId = work.id;
    this.save.saveGalleryWork(work);
    this.engine.triggerCelebrateGlow();
    this.sound.playSfx('restore');
    this.renderSavedGalleryList();
    this.checkAndNotifyNewStamps();
  }

  private renderSavedGalleryList(): void {
    const list = $('gallery-saved-list');
    const works = this.save.data.gallery;
    $('gallery-count').textContent = String(works.length);
    list.innerHTML = '';

    if (works.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'modal-sub';
      empty.textContent = 'まだ作品がないよ！つくってほぞんしよう！';
      list.appendChild(empty);
      return;
    }

    const sorted = [...works].sort((a, b) => Number(b.favorite ?? false) - Number(a.favorite ?? false));
    for (const w of sorted) {
      const st = this.workStats(w);
      const row = document.createElement('div');
      row.className = 'saved-work-row';
      const info = document.createElement('div');
      info.className = 'saved-work-info';
      const nameEl = document.createElement('div');
      nameEl.textContent = `${w.favorite ? '⭐' : '🧱'} ${w.name}`;
      const statEl = document.createElement('div');
      statEl.className = 'saved-work-stat';
      statEl.textContent = this.structureStatsText(st.cubes, st.maxH, st.footprint);
      info.append(nameEl, statEl);
      const actions = document.createElement('div');
      actions.className = 'saved-work-actions';
      const favBtn = document.createElement('button');
      favBtn.className = `btn-mini fav${w.favorite ? ' active' : ''}`;
      favBtn.textContent = w.favorite ? '⭐' : '☆';
      favBtn.setAttribute('aria-label', 'おきにいり');
      favBtn.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.save.toggleGalleryFavorite(w.id);
        this.renderSavedGalleryList();
      });
      const cmpBtn = document.createElement('button');
      cmpBtn.className = `btn-mini cmp${this.compareWorkIds.includes(w.id) ? ' active' : ''}`;
      cmpBtn.textContent = 'くらべる';
      cmpBtn.addEventListener('click', () => {
        this.sound.playSfx('tap');
        if (this.compareWorkIds.includes(w.id)) {
          this.compareWorkIds = this.compareWorkIds.filter((id) => id !== w.id);
        } else {
          this.compareWorkIds = [...this.compareWorkIds.slice(-1), w.id];
        }
        this.renderSavedGalleryList();
      });
      const loadBtn = document.createElement('button');
      loadBtn.className = 'btn-mini load';
      loadBtn.textContent = 'ひらく・直す';
      loadBtn.addEventListener('click', () => {
        this.sound.playSfx('tap');
        this.loadGalleryWork(w);
      });
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-mini del';
      delBtn.textContent = 'けす';
      delBtn.addEventListener('click', () => {
        this.sound.playSfx('undo');
        this.compareWorkIds = this.compareWorkIds.filter((id) => id !== w.id);
        this.save.deleteGalleryWork(w.id);
        this.renderSavedGalleryList();
      });
      actions.append(favBtn, cmpBtn, loadBtn, delBtn);
      row.append(info, actions);
      list.appendChild(row);
    }
    this.renderGalleryCompare();
  }

  private loadGalleryWork(w: GalleryWork): void {
    this.gallerySize = w.gridSize;
    $('btn-gallery-size').textContent = `サイズ: ${this.gallerySize}×${this.gallerySize}`;
    this.galleryBuild = createEmptyStructure(w.gridSize, w.gridSize, w.gridSize);
    this.galleryBuild.colors = {};
    for (const c of w.cubes) {
      if (c.x < w.gridSize && c.y < w.gridSize && c.z < w.gridSize) {
        this.galleryBuild.heights[c.y][c.x] = Math.max(this.galleryBuild.heights[c.y][c.x], c.z + 1);
        this.galleryBuild.colors[`${c.x},${c.y},${c.z}`] = c.color;
      }
    }
    this.editingWorkId = w.id;
    $<HTMLInputElement>('gallery-name-input').value = w.name;
    this.galleryHistory = [];
    this.renderGallery3D(false);
  }

  // ===== SANDBOX ISLAND (まっさらな島) =====
  private loadSandboxFromSave(): void {
    const sb = this.save.data.sandbox;
    const gs = sb.gridSize || SANDBOX_ISLAND_META.gridSize;
    const mh = sb.maxHeight || SANDBOX_ISLAND_META.maxHeight;
    this.sandboxBuild = createEmptyStructure(gs, gs, mh);
    this.sandboxBuild.colors = {};
    for (const c of sb.cubes) {
      if (c.x >= 0 && c.x < gs && c.y >= 0 && c.y < gs && c.z >= 0 && c.z < mh) {
        this.sandboxBuild.heights[c.y][c.x] = Math.max(this.sandboxBuild.heights[c.y][c.x], c.z + 1);
        this.sandboxBuild.colors[`${c.x},${c.y},${c.z}`] = c.color;
      }
    }
    this.sandboxHistory = [];
  }

  private serializeSandboxBuild(): SandboxIslandData {
    const cubes: GalleryCube[] = [];
    for (let y = 0; y < this.sandboxBuild.depth; y++) {
      for (let x = 0; x < this.sandboxBuild.width; x++) {
        const h = this.sandboxBuild.heights[y][x];
        for (let z = 0; z < h; z++) {
          cubes.push({
            x,
            y,
            z,
            color: this.sandboxBuild.colors?.[`${x},${y},${z}`] ?? this.sandboxColor,
          });
        }
      }
    }
    return {
      gridSize: this.sandboxBuild.width,
      maxHeight: this.sandboxBuild.maxHeight,
      cubes,
    };
  }

  private renderSandboxControls(): void {
    const natureEl = $('sandbox-colors-nature');
    const buildEl = $('sandbox-colors-build');
    const specialEl = $('sandbox-colors-special');
    natureEl.innerHTML = '';
    buildEl.innerHTML = '';
    specialEl.innerHTML = '';

    const allSwatches: HTMLButtonElement[] = [];
    const totalCleared = this.save.getTotalClearedCount();
    const fullIslands = this.save.getFullIslandCount();

    const activateSwatch = (sw: HTMLButtonElement, hex: string, name: string) => {
      this.sound.playSfx('tap');
      this.resetSandboxClearConfirm();
      this.sandboxColor = hex;
      this.sandboxColorName = name;
      this.sandboxEraseMode = false;
      $('btn-sb-place').classList.add('active');
      $('btn-sb-erase').classList.remove('active');
      $('sandbox-active-color-name').textContent = this.sandboxColorName;
      for (const el of allSwatches) el.classList.remove('active');
      sw.classList.add('active');
    };

    SANDBOX_COLORS.forEach((c) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `color-swatch${this.sandboxColor.toLowerCase() === c.hex.toLowerCase() ? ' active' : ''}`;
      sw.style.background = c.hex;
      sw.title = c.name;
      sw.setAttribute('aria-label', c.name);
      sw.innerHTML = `<span class="swatch-label">${c.name}</span>`;
      sw.addEventListener('click', () => activateSwatch(sw, c.hex, c.name));
      allSwatches.push(sw);
      (c.group === 'nature' ? natureEl : buildEl).appendChild(sw);
    });

    let unlockedCount = 0;
    const claimedRewards = this.save.data.stamps.claimedRewards;
    for (const sb of SANDBOX_SPECIAL_BLOCKS) {
      const unlocked = isSpecialBlockUnlocked(sb, totalCleared, fullIslands, claimedRewards);
      if (unlocked) unlockedCount++;

      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `color-swatch${unlocked ? ' special-unlocked' : ' locked'}${
        unlocked && this.sandboxColor.toLowerCase() === sb.hex.toLowerCase() ? ' active' : ''
      }`;
      sw.style.background = sb.hex;
      sw.title = unlocked ? `${sb.icon} ${sb.name}` : `🔒 ${sb.unlockHint}`;
      sw.setAttribute('aria-label', unlocked ? sb.name : `${sb.name}（未解放）`);
      sw.innerHTML = `<span class="swatch-label">${unlocked ? `${sb.icon}${sb.name}` : `🔒${sb.name}`}</span>`;

      sw.addEventListener('click', () => {
        if (!unlocked) {
          this.sound.playSfx('hint');
          if (sb.unlockByStampRewardId) {
            $('sandbox-tip-card').textContent = `🔒 「${sb.icon}${sb.name}」は ${sb.unlockHint}されるよ！`;
          } else if (sb.unlockByFullIsland) {
            $('sandbox-tip-card').textContent = `🔒 「${sb.icon}${sb.name}」は ${sb.unlockHint}されるよ！`;
          } else {
            const remain = Math.max(1, sb.unlockClears - totalCleared);
            $('sandbox-tip-card').textContent = `🔒 ミッションを あと${remain}回クリアすると「${sb.icon}${sb.name}」が解放されるよ！`;
          }
          return;
        }
        activateSwatch(sw, sb.hex, `${sb.icon}${sb.name}`);
        $('sandbox-tip-card').textContent = `✨ とくべつブロック「${sb.icon}${sb.name}」をえらんだよ！キラキラ建築しよう！`;
      });

      allSwatches.push(sw);
      specialEl.appendChild(sw);
    }

    $('sandbox-special-count').textContent = `${unlockedCount} / ${SANDBOX_SPECIAL_BLOCKS.length}`;
    $('sandbox-active-color-name').textContent = this.sandboxColorName;
  }

  private resetSandboxClearConfirm(): void {
    if (!this.sandboxClearConfirm) return;
    this.sandboxClearConfirm = false;
    const btn = $<HTMLButtonElement>('btn-sb-clear');
    btn.textContent = '🗑 ぜんぶけす';
    btn.classList.remove('confirm-danger');
  }

  private updateSandboxHudCounts(): void {
    const total = getTotalCubes(this.sandboxBuild);
    const cap = getSandboxCubeCapacity(
      this.save.getTotalClearedCount(),
      this.save.getFullIslandCount(),
      this.save.getBonusSandboxCap(),
    );
    $('sandbox-cube-count').textContent = `🧱 ${total} / ${cap}こ`;
    $('sandbox-save-status').textContent = total > 0 ? '💾 ほぞんずみ' : '💾 じどうほぞん';
    const reflectEl = document.getElementById('sandbox-reflect');
    if (reflectEl) {
      reflectEl.textContent =
        total === 0
          ? 'キューブをおくと、数・高さ・土台の広さがここに出るよ。'
          : this.structureStatsText(total, getMaxHeight(this.sandboxBuild), getLayerCubeCount(this.sandboxBuild, 1));
    }
  }

  private persistSandboxAndRefresh(keepCamera: boolean): void {
    const data = this.serializeSandboxBuild();
    this.save.saveSandboxData(data);
    this.engine.updateSandboxWorldPreview(data);
    this.updateSandboxHudCounts();
    this.renderSandbox3D(keepCamera);
    this.checkAndNotifyNewStamps();
    this.syncGameHandleState();
  }

  private openSandboxScreen(): void {
    this.resetSandboxClearConfirm();
    this.hasUnseenSandboxReward = false;
    this.sandboxEraseMode = false;
    $('btn-sb-place').classList.add('active');
    $('btn-sb-erase').classList.remove('active');
    this.showScreen('sandbox');
    this.engine.setStudioNavian(null);
    this.renderSandboxControls();
    this.updateSandboxHudCounts();
    const nextLocked = SANDBOX_SPECIAL_BLOCKS.find(
      (b) =>
        !isSpecialBlockUnlocked(
          b,
          this.save.getTotalClearedCount(),
          this.save.getFullIslandCount(),
          this.save.data.stamps.claimedRewards,
        ),
    );
    $('sandbox-tip-card').textContent = nextLocked
      ? `🏝️ つぎの解放：${nextLocked.icon}${nextLocked.name}（${nextLocked.unlockHint}）`
      : '👑 すべての とくべつブロックを解放ずみ！じゆうに大作をつくろう！';
    this.renderSandbox3D(false);
  }

  private renderSandbox3D(keepCamera: boolean): void {
    this.engine.renderStudio({
      structureA: this.sandboxBuild,
      interactiveIndex: 0,
      accentColor: this.sandboxColor,
      islandTheme: 'sandbox',
      keepCamera,
    });
  }
}

const app = new NavianCubeWorldApp();
void app.boot();
