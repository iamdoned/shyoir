// Phone audio engine.
// Every loop of the group starts at the same moment at gain 0 and keeps running, so they
// stay phase-aligned; changing notes only moves gains (equal-power crossfade).

export interface VoiceState {
  /** Base note to sing, or null for silence. */
  note: number | null;
  /** 0..1 amount of the rich (lower-octave) layer. */
  rich: number;
}

const FADE_NOTE = 0.28; // seconds for a full note crossfade
const ATTACK = 0.35; // seconds to fade in when the finger lands
const RELEASE = 0.9; // seconds to fade out when the finger lifts
const RICH_LEVEL = 0.75;

interface Voice {
  gain: GainNode;
  /** Linear 0..1 progress, shaped to equal-power when applied. */
  w: number;
}

export class ChoirEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private voices = new Map<number, Voice>();
  private buffers = new Map<number, AudioBuffer>();
  private state: VoiceState = { note: null, rich: 0 };
  private env = 0;
  private lastTick = 0;
  private raf = 0;

  constructor(
    private readonly baseNotes: number[],
    private readonly richMap: Record<number, number[]>,
  ) {}

  private get pitches(): number[] {
    return [...new Set([...this.baseNotes, ...Object.values(this.richMap).flat()])];
  }

  /** Must be called from a user gesture (iOS). */
  async start(onProgress?: (loaded: number, total: number) => void) {
    // iOS 16.4+: play even when the ring/silent switch is on.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';

    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    // Kick the context while still inside the gesture.
    const blip = this.ctx.createBufferSource();
    blip.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    blip.connect(this.ctx.destination);
    blip.start();
    await this.ctx.resume();

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(comp).connect(this.ctx.destination);

    const pitches = this.pitches;
    let loaded = 0;
    await Promise.all(
      pitches.map(async (m) => {
        const res = await fetch(`/audio/voice/${m}.wav`);
        const buf = await this.ctx!.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(m, buf);
        onProgress?.(++loaded, pitches.length);
      }),
    );

    const t0 = this.ctx.currentTime + 0.1;
    for (const m of pitches) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.get(m)!;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.master);
      src.start(t0);
      this.voices.set(m, { gain, w: 0 });
    }

    this.lastTick = performance.now();
    const loop = () => {
      this.tick();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.ctx?.resume();
    });
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  async resume() {
    await this.ctx?.resume();
  }

  set(state: VoiceState) {
    // Keep the last note while releasing so the tail fades on the same pitch.
    this.state = state.note === null ? { note: this.state.note, rich: state.rich } : state;
    this.touching = state.note !== null;
  }
  private touching = false;

  private tick() {
    if (!this.ctx) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    // touch envelope
    const envTarget = this.touching ? 1 : 0;
    const envRate = dt / (this.touching ? ATTACK : RELEASE);
    this.env += Math.sign(envTarget - this.env) * Math.min(Math.abs(envTarget - this.env), envRate);

    // target weight per pitch: base note at 1, its rich partners at `rich`
    const targets = new Map<number, number>();
    const { note, rich } = this.state;
    if (note !== null) {
      targets.set(note, 1);
      for (const r of this.richMap[note] ?? []) targets.set(r, Math.max(targets.get(r) ?? 0, rich * RICH_LEVEL));
    }

    const step = dt / FADE_NOTE;
    const t = this.ctx.currentTime;
    for (const [m, v] of this.voices) {
      const target = targets.get(m) ?? 0;
      v.w += Math.sign(target - v.w) * Math.min(Math.abs(target - v.w), step);
      const g = Math.sin((v.w * Math.PI) / 2); // equal-power shape
      v.gain.gain.setTargetAtTime(g, t, 0.015);
    }
    this.master.gain.setTargetAtTime(Math.sin((this.env * Math.PI) / 2) * 0.9, t, 0.015);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    void this.ctx?.close();
  }
}
