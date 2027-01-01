// ローカル音声再生（Web Audio）。外部サービスには接続しない。
interface AudioOptions {
  bgmVolume?: number;
  sfxVolume?: number;
  muteStorageKey?: string;
  defaultSfxMinGapMs?: number;
}

interface PlayOptions {
  loop?: boolean;
  volume?: number;
  fadeMs?: number;
  rate?: number;
  jitter?: number;
}

export interface LocalAudio {
  readonly context: AudioContext | null;
  readonly sfxGain: GainNode | null;
  load(files: Record<string, string>): Promise<void>;
  unlock(): void;
  playBgm(key: string, opts?: PlayOptions): void;
  stopBgm(): void;
  playSfx(key: string, opts?: PlayOptions): void;
  isMuted(): boolean;
  toggleMute(): boolean;
  dispose(): void;
}

export function createAudio(options: AudioOptions = {}): LocalAudio {
  const bgmVolume = options.bgmVolume ?? 0.5;
  const sfxVolume = options.sfxVolume ?? 0.8;
  const minGapMs = options.defaultSfxMinGapMs ?? 40;
  let muted = false;
  if (options.muteStorageKey) {
    try {
      muted = localStorage.getItem(options.muteStorageKey) === 'true';
    } catch {
      muted = false;
    }
  }

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let bgmGain: GainNode | null = null;
  let sfxGainNode: GainNode | null = null;
  const buffers = new Map<string, AudioBuffer>();
  const urls = new Map<string, string>();
  let bgmSource: AudioBufferSourceNode | null = null;
  let bgmKey = '';
  let lastSfxAt = 0;

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      masterGain = ctx.createGain();
      bgmGain = ctx.createGain();
      sfxGainNode = ctx.createGain();
      bgmGain.connect(masterGain);
      sfxGainNode.connect(masterGain);
      masterGain.connect(ctx.destination);
      syncGains();
      return ctx;
    } catch {
      return null;
    }
  }

  function syncGains(): void {
    if (!ctx || !masterGain || !bgmGain || !sfxGainNode) return;
    masterGain.gain.value = muted ? 0 : 1;
    bgmGain.gain.value = bgmVolume;
    sfxGainNode.gain.value = sfxVolume;
  }

  async function decode(key: string): Promise<AudioBuffer | null> {
    const cached = buffers.get(key);
    if (cached) return cached;
    const url = urls.get(key);
    const context = ensureContext();
    if (!url || !context) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const buf = await context.decodeAudioData(await res.arrayBuffer());
      buffers.set(key, buf);
      return buf;
    } catch {
      return null;
    }
  }

  return {
    get context() {
      return ensureContext();
    },
    get sfxGain() {
      ensureContext();
      return sfxGainNode;
    },
    async load(files: Record<string, string>): Promise<void> {
      for (const [k, v] of Object.entries(files)) urls.set(k, v);
      // 効果音は先に読み込み、BGMは再生時に読み込む
      await Promise.all(
        Object.keys(files)
          .filter((k) => k !== 'bgm')
          .map((k) => decode(k)),
      );
    },
    unlock(): void {
      const context = ensureContext();
      if (context && context.state === 'suspended') void context.resume();
    },
    playBgm(key: string, opts: PlayOptions = {}): void {
      if (bgmSource && bgmKey === key) return;
      const context = ensureContext();
      if (!context || !bgmGain) return;
      void decode(key).then((buf) => {
        if (!buf || !ctx || !bgmGain) return;
        this.stopBgm();
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = opts.loop ?? true;
        const g = ctx.createGain();
        const target = opts.volume ?? 1;
        const fade = (opts.fadeMs ?? 0) / 1000;
        g.gain.setValueAtTime(fade > 0 ? 0 : target, ctx.currentTime);
        if (fade > 0) g.gain.linearRampToValueAtTime(target, ctx.currentTime + fade);
        src.connect(g);
        g.connect(bgmGain);
        src.start();
        bgmSource = src;
        bgmKey = key;
      });
    },
    stopBgm(): void {
      if (bgmSource) {
        try {
          bgmSource.stop();
        } catch {
          // すでに停止している場合
        }
        bgmSource = null;
        bgmKey = '';
      }
    },
    playSfx(key: string, opts: PlayOptions = {}): void {
      const now = performance.now();
      if (now - lastSfxAt < minGapMs) return;
      lastSfxAt = now;
      const context = ensureContext();
      if (!context || !sfxGainNode) return;
      void decode(key).then((buf) => {
        if (!buf || !ctx || !sfxGainNode) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const jitter = opts.jitter ? (Math.random() * 2 - 1) * opts.jitter : 0;
        src.playbackRate.value = (opts.rate ?? 1) + jitter;
        const g = ctx.createGain();
        g.gain.value = opts.volume ?? 1;
        src.connect(g);
        g.connect(sfxGainNode);
        src.start();
      });
    },
    isMuted(): boolean {
      return muted;
    },
    toggleMute(): boolean {
      muted = !muted;
      if (options.muteStorageKey) {
        try {
          localStorage.setItem(options.muteStorageKey, String(muted));
        } catch {
          // 保存できない環境ではそのまま続行する
        }
      }
      syncGains();
      return muted;
    },
    dispose(): void {
      this.stopBgm();
      if (ctx) void ctx.close().catch(() => undefined);
      ctx = null;
    },
  };
}
