import { createAudio } from './audio-local';

export type SfxKey = 'tap' | 'place' | 'undo' | 'rotate' | 'correct' | 'hint' | 'restore';

// Warm major pentatonic scale (C5, D5, E5, G5, A5, C6) for satisfying ascending block stacking
const STACK_NOTES_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export class SoundManager {
  private audio = createAudio({
    bgmVolume: 0.28,
    sfxVolume: 0.72,
    muteStorageKey: 'navian_cube_world_mute',
    defaultSfxMinGapMs: 36,
  });
  private loaded = false;
  private unlocked = false;
  private noiseBuf: AudioBuffer | null = null;
  bgmEnabled = true;
  sfxEnabled = true;

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    await this.audio.load({
      bgm: 'assets/audio/bgm.mp3',
      tap: 'assets/audio/tap.wav',
      place: 'assets/audio/place.wav',
      undo: 'assets/audio/undo.wav',
      rotate: 'assets/audio/rotate.wav',
      correct: 'assets/audio/correct.wav',
      hint: 'assets/audio/hint.wav',
      restore: 'assets/audio/restore.wav',
    });
  }

  private ensureUnlocked(): void {
    if (!this.unlocked) {
      this.unlocked = true;
      this.audio.unlock();
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuf && this.noiseBuf.sampleRate === ctx.sampleRate) {
      return this.noiseBuf;
    }
    const len = Math.floor(ctx.sampleRate * 0.04);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    this.noiseBuf = buf;
    return buf;
  }

  unlockAndStartBgm(): void {
    this.ensureUnlocked();
    if (this.bgmEnabled && !this.audio.isMuted()) {
      this.audio.playBgm('bgm', { loop: true, volume: 0.28, fadeMs: 600 });
    }
  }

  playSfx(key: SfxKey, rate = 1.0): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();
    this.audio.playSfx(key, { rate, jitter: 0.03 });
  }

  /**
   * Tactile, warm woody-marimba block placement sound whose pitch ascends cleanly
   * with stackHeight (0 = ground, 1 = 2nd layer, 2 = 3rd layer, ...).
   */
  playBlockPlace(stackHeight = 0): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) {
      this.audio.playSfx('place', { rate: 0.94 + Math.min(5, stackHeight) * 0.09, jitter: 0.02 });
      return;
    }

    const now = ctx.currentTime;
    const idx = Math.max(0, Math.min(STACK_NOTES_HZ.length - 1, Math.floor(stackHeight)));
    const freq = STACK_NOTES_HZ[idx];

    // 1. Warm woody marimba body (triangle wave with quick pitch snap)
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(freq * 0.92, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(freq, now + 0.018);
    bodyOsc.frequency.exponentialRampToValueAtTime(freq * 0.98, now + 0.11);

    bodyGain.gain.setValueAtTime(0.001, now);
    bodyGain.gain.linearRampToValueAtTime(0.32, now + 0.006);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(dest);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.14);

    // 2. Crisp harmonic shimmer overtone (sine at 2x freq for bright toy-block sparkle)
    const harmOsc = ctx.createOscillator();
    const harmGain = ctx.createGain();
    harmOsc.type = 'sine';
    harmOsc.frequency.setValueAtTime(freq * 2, now);
    harmGain.gain.setValueAtTime(0.001, now);
    harmGain.gain.linearRampToValueAtTime(0.11, now + 0.005);
    harmGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    harmOsc.connect(harmGain);
    harmGain.connect(dest);
    harmOsc.start(now);
    harmOsc.stop(now + 0.085);

    // 3. Tactile wooden snap click (bandpass-filtered micro noise burst)
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = this.getNoiseBuffer(ctx);
    const clickFilter = ctx.createBiquadFilter();
    clickFilter.type = 'bandpass';
    clickFilter.frequency.setValueAtTime(1950 + idx * 240, now);
    clickFilter.Q.setValueAtTime(2.4, now);
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.24, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    clickSrc.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(dest);
    clickSrc.start(now);
    clickSrc.stop(now + 0.03);
  }

  /** Soft, warm downward wooden pop for erasing/undoing a block */
  playBlockUndo(): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) {
      this.audio.playSfx('undo');
      return;
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(235, now + 0.095);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Cute playful synthesized Navian cheer notes (upbeat melodic chirp-glides!) */
  private scheduleNavianCheer(ctx: AudioContext, dest: AudioNode, startTime: number, excited = false): void {
    // Two or three cute bouncy upward vocal-like chirps ("ピッ・ピッピー♪")
    const chirps: Array<{ dt: number; f0: number; f1: number; dur: number; amp: number }> = excited
      ? [
          { dt: 0.0, f0: 660, f1: 990, dur: 0.09, amp: 0.14 },
          { dt: 0.11, f0: 784, f1: 1175, dur: 0.1, amp: 0.15 },
          { dt: 0.23, f0: 880, f1: 1568, dur: 0.19, amp: 0.17 },
        ]
      : [
          { dt: 0.0, f0: 698, f1: 1046, dur: 0.09, amp: 0.13 },
          { dt: 0.11, f0: 880, f1: 1318, dur: 0.16, amp: 0.15 },
        ];

    for (const c of chirps) {
      const t = startTime + c.dt;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(c.f0, t);
      osc.frequency.exponentialRampToValueAtTime(c.f1, t + c.dur * 0.72);
      osc.frequency.exponentialRampToValueAtTime(c.f1 * 1.04, t + c.dur);

      // Gentle cute vibrato
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(24, t);
      lfoGain.gain.setValueAtTime(18, t);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      // Warm vocal-like formant peak
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(c.f1 * 1.35, t);
      filter.Q.setValueAtTime(1.6, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(c.amp, t + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, t + c.dur + 0.04);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);

      osc.start(t);
      lfo.start(t);
      osc.stop(t + c.dur + 0.05);
      lfo.stop(t + c.dur + 0.05);
    }
  }

  /** Warm, sparkling completion fanfare + playful Navian cheer layered with restore/correct SFX */
  playMissionComplete(restored: boolean, stars = 3): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();
    this.audio.playSfx(restored ? 'restore' : 'correct', { volume: 0.68 });

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) return;

    const now = ctx.currentTime;
    const isBig = restored || stars >= 3;
    const notes = isBig
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98] // C5-E5-G5-C6-E6-G6 bright sparkle fanfare
      : [523.25, 659.25, 783.99, 1046.5];                  // C5-E5-G5-C6 crisp clear chime

    notes.forEach((hz, i) => {
      const t = now + i * 0.062;
      // Warm marimba-bell body
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.38);

      // Shimmering high glockenspiel overtone
      const bell = ctx.createOscillator();
      const bellGain = ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(hz * 2, t);
      bellGain.gain.setValueAtTime(0.001, t);
      bellGain.gain.linearRampToValueAtTime(0.065, t + 0.008);
      bellGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      bell.connect(bellGain);
      bellGain.connect(dest);
      bell.start(t);
      bell.stop(t + 0.26);
    });

    // Cute celebratory Navian cheer right after the arpeggio peaks!
    this.scheduleNavianCheer(ctx, dest, now + 0.24, isBig);
  }

  /** Magical sparkling chime cascade + joyful Navian cheer when an island building restores */
  playIslandRestoreCheer(milestonePct: number | null = null): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();
    this.audio.playSfx('restore', { volume: 0.72, rate: milestonePct === 100 ? 1.08 : 1.0 });

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) return;

    const now = ctx.currentTime;
    const isGrand = milestonePct === 100;
    // Shimmering ascending pentatonic harp/chime sparkle cascade
    const harpNotes = isGrand
      ? [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 2093.0]
      : [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98];

    harpNotes.forEach((hz, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.44);
    });

    // Warm triumphant final chord swell
    const chordTime = now + harpNotes.length * 0.055;
    for (const hz of [523.25, 659.25, 783.99, 1046.5]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, chordTime);
      gain.gain.setValueAtTime(0.001, chordTime);
      gain.gain.linearRampToValueAtTime(0.09, chordTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, chordTime + 0.55);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(chordTime);
      osc.stop(chordTime + 0.58);
    }

    // Playful Navian cheer!
    this.scheduleNavianCheer(ctx, dest, now + 0.28, milestonePct !== null);
  }

  /**
   * Dedicated celebratory fanfare + sparkling celesta cascade + joyful Navian cheer
   * played whenever an island's central monument upgrades to a new stage (25%, 50%, 75%, 100%).
   */
  playMonumentUpgradeFanfare(stage: 25 | 50 | 75 | 100): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();

    const rateByStage: Record<25 | 50 | 75 | 100, number> = {
      25: 0.98,
      50: 1.02,
      75: 1.06,
      100: 1.12,
    };
    this.audio.playSfx('restore', { volume: 0.65, rate: rateByStage[stage] });

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) return;

    const now = ctx.currentTime;
    const isGrand = stage === 100;

    // 1. Magical ascending sparkle glissando (celesta shimmer as the light pillar ignites)
    const sparkleNotes = isGrand
      ? [783.99, 987.77, 1174.66, 1318.51, 1567.98, 1760.0, 2093.0, 2637.02]
      : [659.25, 783.99, 987.77, 1174.66, 1318.51, 1567.98];
    sparkleNotes.forEach((hz, i) => {
      const t = now + i * 0.036;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.085, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.3);
    });

    // 2. Heroic monument fanfare melody (layered warm brassy synth + bright bell doubling)
    const fanfareStart = now + 0.16;
    const melody: Array<{ dt: number; hz: number; dur: number; amp: number }> = isGrand
      ? [
          { dt: 0.0, hz: 392.0, dur: 0.13, amp: 0.14 },   // G4
          { dt: 0.11, hz: 523.25, dur: 0.13, amp: 0.15 }, // C5
          { dt: 0.22, hz: 659.25, dur: 0.13, amp: 0.16 }, // E5
          { dt: 0.33, hz: 783.99, dur: 0.2, amp: 0.18 },  // G5
          { dt: 0.51, hz: 880.0, dur: 0.13, amp: 0.16 },  // A5
          { dt: 0.62, hz: 987.77, dur: 0.13, amp: 0.17 }, // B5
          { dt: 0.74, hz: 1046.5, dur: 0.62, amp: 0.2 },  // C6!
        ]
      : stage === 75
        ? [
            { dt: 0.0, hz: 392.0, dur: 0.13, amp: 0.13 },   // G4
            { dt: 0.11, hz: 523.25, dur: 0.13, amp: 0.14 }, // C5
            { dt: 0.22, hz: 659.25, dur: 0.13, amp: 0.15 }, // E5
            { dt: 0.33, hz: 783.99, dur: 0.16, amp: 0.16 }, // G5
            { dt: 0.48, hz: 1046.5, dur: 0.52, amp: 0.18 }, // C6!
          ]
        : [
            { dt: 0.0, hz: 392.0, dur: 0.13, amp: 0.13 },   // G4
            { dt: 0.11, hz: 523.25, dur: 0.13, amp: 0.14 }, // C5
            { dt: 0.22, hz: 659.25, dur: 0.14, amp: 0.15 }, // E5
            { dt: 0.35, hz: 783.99, dur: 0.48, amp: 0.17 }, // G5!
          ];

    for (const note of melody) {
      const t = fanfareStart + note.dt;
      // Warm brassy horn voice (soft lowpass-filtered sawtooth)
      const horn = ctx.createOscillator();
      const hornFilter = ctx.createBiquadFilter();
      const hornGain = ctx.createGain();
      horn.type = 'sawtooth';
      horn.frequency.setValueAtTime(note.hz, t);
      hornFilter.type = 'lowpass';
      hornFilter.frequency.setValueAtTime(note.hz * 3.2, t);
      hornFilter.frequency.exponentialRampToValueAtTime(note.hz * 1.8, t + note.dur);

      hornGain.gain.setValueAtTime(0.001, t);
      hornGain.gain.linearRampToValueAtTime(note.amp * 0.55, t + 0.018);
      hornGain.gain.exponentialRampToValueAtTime(0.001, t + note.dur + 0.08);

      horn.connect(hornFilter);
      hornFilter.connect(hornGain);
      hornGain.connect(dest);
      horn.start(t);
      horn.stop(t + note.dur + 0.1);

      // Sparkling octave-up glockenspiel bell doubling
      const bell = ctx.createOscillator();
      const bellGain = ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(note.hz * 2, t);
      bellGain.gain.setValueAtTime(0.001, t);
      bellGain.gain.linearRampToValueAtTime(note.amp * 0.65, t + 0.008);
      bellGain.gain.exponentialRampToValueAtTime(0.001, t + note.dur + 0.14);

      bell.connect(bellGain);
      bellGain.connect(dest);
      bell.start(t);
      bell.stop(t + note.dur + 0.16);
    }

    // 3. Radiant triumph chord swell + sparkling starlight chimes at the peak
    const peakOffset = melody[melody.length - 1].dt;
    const chordTime = fanfareStart + peakOffset;
    const chordHz = isGrand
      ? [261.63, 392.0, 523.25, 659.25, 783.99, 1174.66] // Lush C major 9th
      : [261.63, 523.25, 659.25, 783.99, 1046.5];        // Bright C major triad + octave

    for (const hz of chordHz) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, chordTime);
      gain.gain.setValueAtTime(0.001, chordTime);
      gain.gain.linearRampToValueAtTime(isGrand ? 0.075 : 0.07, chordTime + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.001, chordTime + (isGrand ? 0.95 : 0.72));
      osc.connect(gain);
      gain.connect(dest);
      osc.start(chordTime);
      osc.stop(chordTime + (isGrand ? 1.0 : 0.76));
    }

    // High twinkling star-chime tail after the chord blooms
    const starTail = isGrand
      ? [1567.98, 2093.0, 2637.02, 3135.96, 2637.02, 3135.96]
      : [1318.51, 1567.98, 2093.0, 2637.02];
    starTail.forEach((hz, i) => {
      const t = chordTime + 0.08 + i * 0.068;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.36);
    });

    // 4. Joyful Navian cheer! (Two-part chorus on 100% completion!)
    this.scheduleNavianCheer(ctx, dest, chordTime + 0.14, true);
    if (isGrand) {
      this.scheduleNavianCheer(ctx, dest, chordTime + 0.56, true);
    }
  }

  /** Cute rubber-stamp "pon!" pop + sparkling chime + happy Navian chirp when earning a stamp */
  playStampGet(): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) {
      this.audio.playSfx('correct', { volume: 0.72, rate: 1.08 });
      return;
    }

    const now = ctx.currentTime;

    // 1. Tactile rubber-stamp "PON!" soft thump
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(220, now);
    popOsc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    popOsc.frequency.exponentialRampToValueAtTime(310, now + 0.11);
    popGain.gain.setValueAtTime(0.001, now);
    popGain.gain.linearRampToValueAtTime(0.32, now + 0.01);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    popOsc.connect(popGain);
    popGain.connect(dest);
    popOsc.start(now);
    popOsc.stop(now + 0.14);

    // 2. Cheerful sparkling stamp bell arpeggio (C6 - E6 - G6 - C7)
    const notes = [1046.5, 1318.51, 1567.98, 2093.0];
    notes.forEach((hz, i) => {
      const t = now + 0.06 + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.32);
    });

    // 3. Cute Navian chirp right after!
    this.scheduleNavianCheer(ctx, dest, now + 0.22, false);
  }

  /** Festive treasure-chime fanfare when claiming a Stamp Book milestone reward */
  playRewardClaim(): void {
    if (!this.sfxEnabled || this.audio.isMuted()) return;
    this.ensureUnlocked();
    this.audio.playSfx('restore', { volume: 0.65, rate: 1.08 });

    const ctx = this.audio.context;
    const dest = this.audio.sfxGain;
    if (!ctx || !dest) return;

    const now = ctx.currentTime;
    const melody = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    melody.forEach((hz, i) => {
      const t = now + i * 0.048;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.4);
    });

    this.scheduleNavianCheer(ctx, dest, now + 0.26, true);
  }

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    if (enabled && !this.audio.isMuted() && this.unlocked) {
      this.audio.playBgm('bgm', { loop: true, volume: 0.28, fadeMs: 350 });
    } else {
      this.audio.stopBgm();
    }
  }

  setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    if (!muted && this.bgmEnabled && this.unlocked) {
      this.audio.playBgm('bgm', { loop: true, volume: 0.28, fadeMs: 300 });
    }
    return muted;
  }

  isMuted(): boolean {
    return this.audio.isMuted();
  }

  dispose(): void {
    this.audio.dispose();
  }
}
