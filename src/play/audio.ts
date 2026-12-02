// Phone audio engine.
// Every loop of a group starts at the same moment at gain 0 and keeps running, so they
// stay phase-aligned; changing notes only moves gains (equal-power crossfade).
//
// Files are fetched and decoded right away (no gesture needed); a single tap later only
// has to unlock the AudioContext (iOS) and start the loops.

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
/** Pushing sideways also lifts the overall level a little (+30% ≈ +2.3 dB at full rich). */
const RICH_BOOST = 0.3;

const REVERB_SECONDS = 2.6;
const REVERB_WET = 0.35;

/** Synthetic hall: decaying stereo noise that darkens as it fades (no audio file needed). */
function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const pre = Math.round(sr * 0.02);
  const len = Math.round(sr * seconds);
  const ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / (len - pre);
      const x = (Math.random() * 2 - 1) * Math.exp(-6.9 * t); // -60 dB at the end
      lp += (0.85 - 0.7 * t) * (x - lp); // high end dies faster than the body
      d[i] = lp;
    }
  }
  return ir;
}

/** One AudioContext (+ output chain) shared by every engine on the page. */
export class AudioHub {
  readonly ctx: AudioContext;
  /** Engines connect here: dry + reverb → compressor → speaker. */
  readonly out: AudioNode;
  private wet: GainNode;

  constructor() {
    // iOS 16.4+: play even when the ring/silent switch is on.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    comp.connect(this.ctx.destination);
    const bus = this.ctx.createGain();
    bus.connect(comp);
    const verb = this.ctx.createConvolver();
    verb.buffer = makeImpulse(this.ctx, REVERB_SECONDS);
    this.wet = this.ctx.createGain();
    this.wet.gain.value = REVERB_WET;
    bus.connect(verb).connect(this.wet).connect(comp);
    this.out = bus;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.unlock();
    });
  }

  get running() {
    return this.ctx.state === 'running';
  }

  /** Reverb send level (0 = dry). */
  get reverb() {
    return this.wet.gain.value;
  }
  set reverb(v: number) {
    this.wet.gain.setTargetAtTime(Math.max(0, v), this.ctx.currentTime, 0.05);
  }

  /** Call from a user gesture. Safe to call repeatedly. */
  async unlock() {
    if (this.ctx.state === 'running') return;
    const blip = this.ctx.createBufferSource();
    blip.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    blip.connect(this.ctx.destination);
    blip.start();
    try {
      await this.ctx.resume();
    } catch {
      /* not a gesture iOS accepts; a later tap will retry */
    }
  }

  /** Keep trying to unlock on every kind of tap until it works (iOS is picky about which events count). */
  unlockOnAnyTap() {
    const events = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
    const handler = () => {
      void this.unlock().then(() => {
        if (this.running) events.forEach((e) => document.removeEventListener(e, handler, true));
      });
    };
    events.forEach((e) => document.addEventListener(e, handler, true));
  }
}

interface Voice {
  gain: GainNode;
  /** Linear 0..1 progress, shaped to equal-power when applied. */
  w: number;
}

export class ChoirEngine {
  private master: GainNode;
  private voices = new Map<number, Voice>();
  private buffers = new Map<number, AudioBuffer>();
  private state: VoiceState = { note: null, rich: 0 };
  private touching = false;
  private env = 0;
  private lastTick = 0;
  private timer = 0;
  private started = false;
  /** Overall level of this engine (e.g. muting a group in the test page). */
  level = 0.9;

  constructor(
    private readonly hub: AudioHub,
    private readonly baseNotes: number[],
    private readonly richMap: Record<number, number[]>,
  ) {
    this.master = hub.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(hub.out);
  }

  get pitches(): number[] {
    return [...new Set([...this.baseNotes, ...Object.values(this.richMap).flat()])];
  }

  get loaded() {
    return this.buffers.size === this.pitches.length;
  }

  /** Fetch + decode every loop of this group. Works before the context is unlocked. */
  async load(onProgress?: (loaded: number, total: number) => void) {
    const pitches = this.pitches;
    let n = 0;
    await Promise.all(
      pitches.map(async (m) => {
        const res = await fetch(`${import.meta.env.BASE_URL}audio/voice/${m}.wav`);
        if (!res.ok) throw new Error(`audio ${m}: ${res.status}`);
        this.buffers.set(m, await this.hub.ctx.decodeAudioData(await res.arrayBuffer()));
        onProgress?.(++n, pitches.length);
      }),
    );
  }

  /** Start every loop silently at the same moment (`at` in context time lets several engines share one start). */
  begin(at = this.hub.ctx.currentTime + 0.1) {
    if (this.started || !this.loaded) return;
    this.started = true;
    const ctx = this.hub.ctx;
    for (const m of this.pitches) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffers.get(m)!;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.master);
      src.start(at);
      this.voices.set(m, { gain, w: 0 });
    }
    this.lastTick = performance.now();
    // a timer instead of rAF so fades keep moving while the screen is busy or hidden
    this.timer = window.setInterval(() => this.tick(), 16);
  }

  get playing() {
    return this.started;
  }

  set(state: VoiceState) {
    // Keep the last note while releasing so the tail fades on the same pitch.
    this.state = state.note === null ? { note: this.state.note, rich: state.rich } : state;
    this.touching = state.note !== null;
  }

  private tick() {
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
    const t = this.hub.ctx.currentTime;
    for (const [m, v] of this.voices) {
      const target = targets.get(m) ?? 0;
      v.w += Math.sign(target - v.w) * Math.min(Math.abs(target - v.w), step);
      v.gain.gain.setTargetAtTime(Math.sin((v.w * Math.PI) / 2), t, 0.015); // equal-power shape
    }
    const boost = 1 + RICH_BOOST * (note !== null ? rich : 0);
    this.master.gain.setTargetAtTime(Math.sin((this.env * Math.PI) / 2) * this.level * boost, t, 0.015);
  }

  stop() {
    clearInterval(this.timer);
    this.master.disconnect();
  }
}
