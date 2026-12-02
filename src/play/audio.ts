// Phone audio engine.
// Every loop of a group runs from the start at gain 0, so changing notes only moves gains
// (equal-power crossfade). All loops have the same length, so they stay in step.
//
// Files are fetched and decoded right away (no gesture needed): the main voice first (a tap can sing as
// soon as those are in), then the sideways layers in the background, joining the running loops in phase.
// A single tap later only has to unlock the AudioContext (iOS) and start the loops.
import { VOICE_SETS, type VoicePlan, type VoiceSet } from '../shared/score.ts';

export interface VoiceState {
  /** Base note to sing, or null for silence. */
  note: number | null;
  /** 0..1 amount of the sideways layers (other voice, octave below, octave above). */
  rich: number;
}

const FADE_NOTE = 0.28; // seconds for a full note crossfade
const ATTACK = 0.35; // seconds to fade in when the finger lands
const RELEASE = 0.9; // seconds to fade out when the finger lifts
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
  /** Engines connect here: headroom → dry + reverb → limiter → speaker. */
  readonly out: AudioNode;
  private wet: GainNode;
  private bus: GainNode;
  private engines = 0;
  private meters: AnalyserNode[] = [];

  constructor() {
    // iOS 16.4+: play even when the ring/silent switch is on.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    // a gentle glue compressor, then a hard limiter so several voices + reverb never clip the speaker
    const glue = this.ctx.createDynamicsCompressor();
    glue.threshold.value = -18;
    glue.knee.value = 12;
    glue.ratio.value = 3;
    glue.attack.value = 0.02;
    glue.release.value = 0.25;
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    const makeup = this.ctx.createGain();
    makeup.gain.value = 1;
    const master = this.ctx.createGain();
    // ?mute: everything runs but nothing comes out (automated tests)
    master.gain.value = new URLSearchParams(location.search).has('mute') ? 0 : 1;
    glue.connect(makeup).connect(limiter).connect(master).connect(this.ctx.destination);
    for (const node of [makeup, limiter]) {
      const a = this.ctx.createAnalyser();
      a.fftSize = 2048;
      node.connect(a);
      this.meters.push(a);
    }
    if (import.meta.env.DEV) (window as unknown as { __hub: AudioHub }).__hub = this;
    const bus = this.ctx.createGain();
    this.bus = bus;
    bus.connect(glue);
    const verb = this.ctx.createConvolver();
    verb.buffer = makeImpulse(this.ctx, REVERB_SECONDS);
    this.wet = this.ctx.createGain();
    this.wet.gain.value = REVERB_WET;
    bus.connect(verb).connect(this.wet).connect(glue);
    this.out = bus;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.unlock();
    });
  }

  /** Each engine on the page takes a share of the headroom (pages that sing three groups at once). */
  addEngine() {
    this.engines++;
    this.bus.gain.value = this.engines ** -0.8; // 3 groups at once → about -7.6 dB
  }

  /** Peak level right now in dBFS, going into and out of the limiter (tuning / tests). */
  peaks() {
    const buf = new Float32Array(2048);
    const [into, out] = this.meters.map((a) => {
      a.getFloatTimeDomainData(buf);
      let pk = 0;
      for (const v of buf) pk = Math.max(pk, Math.abs(v));
      return 20 * Math.log10(pk || 1e-9);
    });
    return { into, out };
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

/** This phone's voice set: random, kept for the session; ?voice=choir|boys forces one. */
export function pickVoice(): VoiceSet {
  const forced = new URLSearchParams(location.search).get('voice') as VoiceSet | null;
  if (forced && VOICE_SETS.includes(forced)) return forced;
  try {
    const kept = sessionStorage.getItem('shyoir-voice') as VoiceSet | null;
    if (kept && VOICE_SETS.includes(kept)) return kept;
  } catch {
    /* storage blocked */
  }
  const v = VOICE_SETS[Math.floor(Math.random() * VOICE_SETS.length)];
  try {
    sessionStorage.setItem('shyoir-voice', v);
  } catch {
    /* fine */
  }
  return v;
}

interface Voice {
  gain: GainNode;
  /** Linear 0..1 progress, shaped to equal-power when applied. */
  w: number;
}

export class ChoirEngine {
  private master: GainNode;
  private voices = new Map<string, Voice>();
  private buffers = new Map<string, AudioBuffer>();
  private state: VoiceState = { note: null, rich: 0 };
  private touching = false;
  private env = 0;
  private lastTick = 0;
  private timer = 0;
  private started = false;
  private t0 = 0; // context time the loops started
  /** Overall level of this engine (e.g. muting a group in the test page). */
  level = 0.9;

  constructor(
    private readonly hub: AudioHub,
    private readonly baseNotes: number[],
    private readonly plan: VoicePlan,
  ) {
    this.master = hub.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(hub.out);
    hub.addEngine();
  }

  /** Files needed to sing at all. */
  get mainFiles(): string[] {
    return [...new Set(this.baseNotes.map((n) => this.plan.main[n]))];
  }
  /** Files only the sideways layers use. */
  get richFiles(): string[] {
    const main = new Set(this.mainFiles);
    return [...new Set(Object.values(this.plan.rich).flat().map((l) => l.file))].filter((f) => !main.has(f));
  }

  get loaded() {
    return this.mainFiles.every((f) => this.buffers.has(f));
  }

  private async fetchFile(f: string) {
    const res = await fetch(`${import.meta.env.BASE_URL}audio/voice/${f}.wav`);
    if (!res.ok) throw new Error(`audio ${f}: ${res.status}`);
    this.buffers.set(f, await this.hub.ctx.decodeAudioData(await res.arrayBuffer()));
    if (this.started) this.attach(f);
  }

  /**
   * Fetch + decode this group's main voice (resolves when it can sing), then the sideways layers in the
   * background. Works before the context is unlocked.
   */
  async load(onProgress?: (loaded: number, total: number) => void) {
    const files = this.mainFiles;
    let n = 0;
    await Promise.all(files.map((f) => this.fetchFile(f).then(() => onProgress?.(++n, files.length))));
    // one at a time: keeps the first bytes for the main voice and spreads the load on the server
    void (async () => {
      for (const f of this.richFiles) {
        try {
          await this.fetchFile(f);
        } catch (err) {
          console.warn('rich layer missing', f, err);
        }
      }
    })();
  }

  /** Start every loaded loop silently at the same moment (`at` in context time lets several engines share one start). */
  begin(at = this.hub.ctx.currentTime + 0.1) {
    if (this.started || !this.loaded) return;
    this.started = true;
    this.t0 = at;
    for (const f of this.buffers.keys()) this.attach(f);
    this.lastTick = performance.now();
    // a timer instead of rAF so fades keep moving while the screen is busy or hidden
    this.timer = window.setInterval(() => this.tick(), 16);
  }

  /** Start one loop, in phase with the ones already running. */
  private attach(f: string) {
    if (this.voices.has(f)) return;
    const ctx = this.hub.ctx;
    const buf = this.buffers.get(f)!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(this.master);
    const when = Math.max(this.t0, ctx.currentTime + 0.05);
    src.start(when, (when - this.t0) % buf.duration);
    this.voices.set(f, { gain, w: 0 });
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

    // target weight per file: the main voice at 1, the sideways layers at rich × their level
    const targets = new Map<string, number>();
    const { note, rich } = this.state;
    if (note !== null) {
      for (const l of this.plan.rich[note] ?? []) targets.set(l.file, Math.max(targets.get(l.file) ?? 0, rich * l.level));
      targets.set(this.plan.main[note], 1);
    }

    const step = dt / FADE_NOTE;
    const t = this.hub.ctx.currentTime;
    let power = 0;
    for (const [f, v] of this.voices) {
      const target = targets.get(f) ?? 0;
      v.w += Math.sign(target - v.w) * Math.min(Math.abs(target - v.w), step);
      const g = Math.sin((v.w * Math.PI) / 2); // equal-power shape
      power += g * g;
      v.gain.gain.setTargetAtTime(g, t, 0.015);
    }
    // stacked layers are scaled back to one voice's loudness, then lifted by the sideways boost only
    const norm = 1 / Math.sqrt(Math.max(1, power));
    const boost = 1 + RICH_BOOST * (note !== null ? rich : 0);
    this.master.gain.setTargetAtTime(Math.sin((this.env * Math.PI) / 2) * this.level * boost * norm, t, 0.015);
  }

  stop() {
    clearInterval(this.timer);
    this.master.disconnect();
  }
}
