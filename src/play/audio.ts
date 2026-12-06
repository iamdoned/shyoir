// Phone audio engine.
// Every loop of a group runs from the start at gain 0, so changing notes only moves gains
// (equal-power crossfade). All loops have the same length, so they stay in step.
//
// Files are fetched and decoded right away (no gesture needed): the main voice first (a tap can sing as
// soon as those are in), then the sideways layers in the background, joining the running loops in phase.
// A single tap later only has to unlock the AudioContext (iOS) and start the loops.
//
// Every phone also gets its own colour (Colour, random on every load): one of the two voice sets, a few
// cents off pitch and a slightly brighter or darker tone — a room of phones sounds like a crowd, while
// each phone on its own stays close to the recording. ?raw plays the recordings as they are (A/B check).
import type { VoicePlan } from '../shared/score.ts';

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
const REVERB_WET = 0.2;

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

/** This phone's voice colour. */
export interface Colour {
  /** Fixed detune, cents. */
  cents: number;
  vibratoHz: number;
  /** Extra vibrato on top of the recording's own, cents. */
  vibratoCents: number;
  /** High shelf (3 kHz) gain, dB: + brighter, − darker. */
  bright: number;
  /** Low shelf (250 Hz) gain, dB. */
  body: number;
  /** choir ↔ boys blend, 0..1 (see voicePlan). */
  mix: number;
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
/** Random per phone, new on every load. ?voice=choir|boys pins the set, ?plain turns the colour off. */
export function pickColour(): Colour {
  const params = new URLSearchParams(location.search);
  // the first version (extra vibrato, blended sets, strong EQ) sounded artificial — kept subtle now
  const c: Colour = {
    cents: Math.round(rand(-5, 5)),
    vibratoHz: 5,
    vibratoCents: 0, // the recordings already have their own vibrato; adding more sounded fake
    bright: +rand(-2, 2).toFixed(1),
    body: +rand(-1.5, 1.5).toFixed(1),
    mix: Math.random() < 0.5 ? 0 : 1, // one set per phone: two recordings on one note smear each other
  };
  if (params.has('plain')) Object.assign(c, { cents: 0, vibratoCents: 0, bright: 0, body: 0 });
  const v = params.get('voice');
  if (v === 'choir') c.mix = 0;
  if (v === 'boys') c.mix = 1;
  return c;
}
/** The blend part of this phone's colour. */
export const pickMix = () => pickColour().mix;

/**
 * The same files on a second CDN (jsDelivr serves the gh-pages branch of the public repo). Used only when
 * GitHub Pages refuses (429 when hundreds of phones arrive at once — phones behind one carrier NAT share an
 * address) or the request fails.
 */
const MIRROR = location.hostname.endsWith('github.io') ? 'https://cdn.jsdelivr.net/gh/iamdoned/shyoir@gh-pages/' : null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Fetch a file of the site, retrying with back-off (and the mirror, when there is one) before giving up. */
async function fetchWithRetry(rel: string): Promise<ArrayBuffer> {
  let last: unknown = null;
  for (let attempt = 0; attempt < 7; attempt++) {
    const base = MIRROR && attempt % 2 === 1 ? MIRROR : import.meta.env.BASE_URL;
    try {
      const res = await fetch(base + rel);
      if (res.ok) return await res.arrayBuffer();
      last = new Error(`${rel}: ${res.status}`);
    } catch (err) {
      last = err;
    }
    await sleep(Math.min(8000, 400 * 2 ** attempt) * (0.5 + Math.random()));
  }
  throw last;
}

/** Decoded files, shared by every engine on one context (the crowd page runs many engines on the same files). */
const decoded = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>();
function decodeFile(ctx: BaseAudioContext, path: string): Promise<AudioBuffer> {
  let m = decoded.get(ctx);
  if (!m) decoded.set(ctx, (m = new Map()));
  let p = m.get(path);
  if (!p) {
    p = fetchWithRetry(`audio/voice/${path}.wav`).then((buf) => ctx.decodeAudioData(buf));
    p.catch(() => m.delete(path)); // a failed fetch may be retried
    m.set(path, p);
  }
  return p;
}

/** One AudioContext (+ output chain) shared by every engine on the page. */
export class AudioHub {
  readonly ctx: AudioContext;
  /** Engines connect here: tone → headroom → dry + reverb → limiter → speaker. */
  readonly out: AudioNode;
  readonly colour = pickColour();
  private wet: GainNode;
  private bus: GainNode;
  private shelves: BiquadFilterNode[] = [];
  private engineList: ChoirEngine[] = [];
  private rawMode = false;
  private activity = new Map<object, number>();
  private meters: AnalyserNode[] = [];

  constructor() {
    // iOS 16.4+: play even when the ring/silent switch is on.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    // only a limiter on the peaks (no compression on the body of the sound), so it never clips the speaker
    const glue = this.ctx.createGain();
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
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
    // this phone's tone
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 250;
    low.gain.value = this.colour.body;
    const high = this.ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 3000;
    high.gain.value = this.colour.bright;
    low.connect(high).connect(bus);
    this.shelves = [low, high];
    this.out = low;
    if (new URLSearchParams(location.search).has('raw')) this.raw = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.unlock();
      else this.keeper?.pause(); // don't hold the phone's audio while the page is in the background
    });
  }

  /**
   * Engines report how loud they are (0..1); the bus makes room when several sing at once
   * (three fingers / three groups → about -7.6 dB), and stays at full level for one.
   */
  /** How hard the bus makes room for several engines (sum of levels ^ -headroom). */
  headroom = 0.8;
  report(engine: object, level: number) {
    this.activity.set(engine, level);
    let sum = 0;
    for (const v of this.activity.values()) sum += v;
    this.bus.gain.setTargetAtTime(Math.max(1, sum) ** -this.headroom, this.ctx.currentTime, 0.05);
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

  /** Recordings as they are (no colour, no reverb), switchable live for an A/B check. */
  get raw() {
    return this.rawMode;
  }
  set raw(on: boolean) {
    this.rawMode = on;
    const t = this.ctx.currentTime;
    this.shelves[0].gain.setTargetAtTime(on ? 0 : this.colour.body, t, 0.05);
    this.shelves[1].gain.setTargetAtTime(on ? 0 : this.colour.bright, t, 0.05);
    this.wet.gain.setTargetAtTime(on ? 0 : REVERB_WET, t, 0.05);
    this.engineList.forEach((e) => e.setDetune(on ? 0 : this.colour.cents));
  }
  /** Engines register so raw mode can reach their pitch. */
  addEngine(e: ChoirEngine) {
    this.engineList.push(e);
  }

  /** Reverb send level (0 = dry). */
  get reverb() {
    return this.wet.gain.value;
  }
  set reverb(v: number) {
    this.wet.gain.setTargetAtTime(Math.max(0, v), this.ctx.currentTime, 0.05);
  }

  /** Call from a user gesture. Safe to call repeatedly. */
  /**
   * A silent looping <audio> element, started from a tap. iOS treats a page that plays a media element as
   * media playback: it takes the audio over from another app (YouTube, Music) instead of being mixed under
   * or muted by it, and ignores the ring/silent switch. Web Audio alone can stay silent while another app
   * holds the audio (seen on iPhone 16). Same trick as the unmute-ios-audio libraries.
   */
  private keeper: HTMLAudioElement | null = null;
  private keepAlive() {
    if (!this.keeper) {
      // same sample rate as the context: a media element at another rate makes iOS switch the hardware rate,
      // and the Web Audio side then gets resampled (crackle, lag) or goes silent
      const sr = this.ctx.sampleRate;
      const n = Math.round(sr / 2); // 0.5 s of silence, 16-bit mono WAV
      const b = new DataView(new ArrayBuffer(44 + n * 2));
      const str = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
      str(0, 'RIFF');
      b.setUint32(4, 36 + n * 2, true);
      str(8, 'WAVEfmt ');
      b.setUint32(16, 16, true);
      b.setUint16(20, 1, true);
      b.setUint16(22, 1, true);
      b.setUint32(24, sr, true);
      b.setUint32(28, sr * 2, true);
      b.setUint16(32, 2, true);
      b.setUint16(34, 16, true);
      str(36, 'data');
      b.setUint32(40, n * 2, true);
      const el = document.createElement('audio');
      el.src = URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }));
      el.loop = true;
      el.setAttribute('playsinline', '');
      el.setAttribute('x-webkit-airplay', 'deny');
      el.preload = 'auto';
      this.keeper = el;
    }
    if (this.keeper.paused) void this.keeper.play().catch(() => {});
  }

  /** For ?debug: what the audio side looks like right now. */
  describe(): string {
    const nav = navigator as Navigator & { audioSession?: { type: string; state?: string } };
    const keeper = !this.keeper ? '없음' : this.keeper.paused ? '멈춤' : '재생';
    return `ctx ${this.ctx.state} · ${this.ctx.sampleRate}Hz · session ${nav.audioSession?.type ?? '-'}/${nav.audioSession?.state ?? '-'} · keeper ${keeper}`;
  }

  /** Why there is no sound, if there isn't (for the phone's on-screen hint and ?debug). */
  get state(): string {
    return this.ctx.state;
  }

  async unlock() {
    if (!new URLSearchParams(location.search).has('nokeeper')) this.keepAlive();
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

  /**
   * Unlock on every kind of tap, for as long as the page is open: iOS is picky about which events count,
   * and the context can be suspended or "interrupted" again later (a call, another app starting to play,
   * the screen locking), after which the next tap must bring it back.
   */
  unlockOnAnyTap() {
    const events = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
    const handler = () => {
      if (this.ctx.state !== 'running' || this.keeper?.paused) void this.unlock();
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
  private voices = new Map<string, Voice>();
  private buffers = new Map<string, AudioBuffer>();
  private state: VoiceState = { note: null, rich: 0 };
  private touching = false;
  private env = 0;
  private lastTick = 0;
  private timer = 0;
  private started = false;
  private t0 = 0; // context time the loops started
  private rate: number; // playback rate for this phone's detune
  private lfo: GainNode; // vibrato, feeds every loop's playbackRate
  /** Overall level of this engine (e.g. muting a group in the test page). */
  level = 0.9;

  constructor(
    private readonly hub: AudioHub,
    private readonly baseNotes: number[],
    private readonly plan: VoicePlan,
    /** Crowd simulation: this voice's own detune and place left/right (default: the phone's colour, centre). */
    own: { cents?: number; pan?: number } = {},
  ) {
    this.master = hub.ctx.createGain();
    this.master.gain.value = 0;
    if (own.pan !== undefined) {
      const p = hub.ctx.createStereoPanner();
      p.pan.value = own.pan;
      this.master.connect(p).connect(hub.out);
    } else this.master.connect(hub.out);
    const c = hub.colour;
    this.rate = 2 ** ((hub.raw ? 0 : (own.cents ?? c.cents)) / 1200);
    hub.addEngine(this);
    const osc = hub.ctx.createOscillator();
    osc.frequency.value = c.vibratoHz;
    this.lfo = hub.ctx.createGain();
    this.lfo.gain.value = this.rate * (2 ** (c.vibratoCents / 1200) - 1);
    osc.connect(this.lfo);
    osc.start();
  }

  /** Files needed to sing at all. */
  get mainFiles(): string[] {
    return [...new Set(this.baseNotes.flatMap((n) => this.plan.main[n].map((l) => l.file)))];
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
    this.buffers.set(f, await decodeFile(this.hub.ctx, f));
    if (this.started) this.attach(f);
  }

  /**
   * Fetch + decode this group's main voice (resolves when it can sing), then the sideways layers in the
   * background. Works before the context is unlocked.
   */
  async load(onProgress?: (loaded: number, total: number) => void, opts: { rich?: boolean } = {}) {
    const files = this.mainFiles;
    let n = 0;
    await Promise.all(files.map((f) => this.fetchFile(f).then(() => onProgress?.(++n, files.length))));
    if (opts.rich !== false) void this.loadRich();
  }

  /** The sideways layers, one file at a time (keeps the bandwidth for whoever still waits on a main voice). */
  async loadRich() {
    for (const f of this.richFiles) {
      try {
        await this.fetchFile(f);
      } catch (err) {
        console.warn('rich layer missing', f, err);
      }
    }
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
    src.playbackRate.value = this.rate;
    this.lfo.connect(src.playbackRate);
    this.sources.push(src);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(this.master);
    const when = Math.max(this.t0, ctx.currentTime + 0.05);
    src.start(when, ((when - this.t0) * this.rate) % buf.duration);
    this.voices.set(f, { gain, w: 0 });
  }

  get playing() {
    return this.started;
  }

  private sources: AudioBufferSourceNode[] = [];
  setDetune(cents: number) {
    this.rate = 2 ** (cents / 1200);
    for (const src of this.sources) src.playbackRate.setTargetAtTime(this.rate, this.hub.ctx.currentTime, 0.05);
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

    // target level per file: the main blend, raised by the sideways layers (rich × their level)
    const targets = new Map<string, number>();
    const { note, rich } = this.state;
    if (note !== null) {
      for (const l of [...(this.plan.main[note] ?? []), ...(this.plan.rich[note] ?? []).map((r) => ({ ...r, level: r.level * rich }))]) {
        targets.set(l.file, Math.max(targets.get(l.file) ?? 0, l.level));
      }
    }

    const step = dt / FADE_NOTE;
    const t = this.hub.ctx.currentTime;
    let power = 0;
    for (const [f, v] of this.voices) {
      const target = (Math.asin(Math.min(1, targets.get(f) ?? 0)) * 2) / Math.PI; // level → equal-power progress
      v.w += Math.sign(target - v.w) * Math.min(Math.abs(target - v.w), step);
      const g = Math.sin((v.w * Math.PI) / 2); // equal-power shape
      power += g * g;
      v.gain.gain.setTargetAtTime(g, t, 0.015);
    }
    // stacked layers are scaled back to one voice's loudness, then lifted by the sideways boost only
    const norm = 1 / Math.sqrt(Math.max(1, power));
    const boost = 1 + RICH_BOOST * (note !== null ? rich : 0);
    const env = Math.sin((this.env * Math.PI) / 2);
    this.master.gain.setTargetAtTime(env * this.level * boost * norm, t, 0.015);
    this.hub.report(this, env);
  }

  stop() {
    clearInterval(this.timer);
    this.master.disconnect();
  }
}

/**
 * Leon's part: short staccato one-shots, not loops, several takes stacked like a few people at once.
 * A tap plays 3–5 of the five A takes (4 most often, then 5, then 3 — about 4 on average), each with its
 * own hair of pitch and timing. When the D comes in (pushing sideways, or tapping while someone else
 * pushes sideways) everything plays: all A takes and all D takes.
 */
export class LeonVoice {
  static readonly FILES = { a: ['a01', 'a02', 'a03', 'a04', 'a05'], d: ['d01', 'd02', 'd03'] };
  /** How many A takes a plain tap stacks: 4 (50%), 5 (28%), 3 (22%) → 4.06 on average. */
  static readonly A_COUNT: [number, number][] = [
    [4, 0.5],
    [5, 0.28],
    [3, 0.22],
  ];
  private buffers = new Map<string, AudioBuffer>();
  private out: GainNode;
  /** The A takes the last tap played (a slide sideways then adds the rest + every D). */
  private lastTap: string[] = [];
  /** Overall level of Leon next to the singing loops. */
  level = 0.8;

  constructor(private readonly hub: AudioHub) {
    this.out = hub.ctx.createGain();
    this.out.connect(hub.out);
  }

  get loaded() {
    return LeonVoice.FILES.a.some((f) => this.buffers.has(f));
  }

  /** Fetch + decode every take (small: about 50 KB each). Works before the context is unlocked. */
  async load() {
    const all = [...LeonVoice.FILES.a, ...LeonVoice.FILES.d];
    await Promise.all(
      all.map(async (f) => {
        try {
          this.buffers.set(f, await decodeFile(this.hub.ctx, `leon/${f}`));
        } catch (err) {
          console.warn('leon take missing', f, err);
        }
      }),
    );
  }

  private have(list: string[]) {
    return list.filter((f) => this.buffers.has(f));
  }

  private countA() {
    let r = Math.random();
    for (const [n, p] of LeonVoice.A_COUNT) if ((r -= p) < 0) return n;
    return 4;
  }

  /** Several takes at once, each a little apart in pitch, time and level; scaled so the stack stays near
   *  one take's loudness plus a bit (takes add up roughly by power). */
  /** Level of one take in a stack of n: by power up to 5; the full stack (A + D, 8 takes) starts together
   *  and peaks hard, so it is pulled back more. */
  private each(n: number) {
    return (this.level * 1.35) / n ** (n > 5 ? 0.65 : 0.5);
  }
  /** The gains of the last tap's takes (a slide sideways turns them down to the full stack's level). */
  private lastGains: GainNode[] = [];

  private fire(files: string[], when = 0, each = this.each(files.length)) {
    if (!files.length) return;
    const ctx = this.hub.ctx;
    const t0 = Math.max(when, ctx.currentTime);
    this.lastGains = [];
    for (const f of files) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffers.get(f)!;
      const cents = (this.hub.raw ? 0 : this.hub.colour.cents) + (Math.random() * 2 - 1) * 6;
      src.playbackRate.value = 2 ** (cents / 1200);
      const g = ctx.createGain();
      g.gain.value = each * (0.85 + Math.random() * 0.15);
      src.connect(g).connect(this.out);
      src.start(t0 + Math.random() * 0.012);
      this.lastGains.push(g);
    }
  }

  /** `when`: context time (default now), for the crowd page's scheduled taps. */
  tap(withD: boolean, when = 0) {
    const a = this.have(LeonVoice.FILES.a);
    if (withD) {
      this.lastTap = a;
      this.fire([...a, ...this.have(LeonVoice.FILES.d)], when);
      return;
    }
    // a random 3–5 of the A takes
    const shuffled = a.map((f) => [Math.random(), f] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    this.lastTap = shuffled.slice(0, Math.min(a.length, this.countA()));
    this.fire(this.lastTap, when);
  }

  /** The finger was already down and now slides sideways: the rest of the A takes and every D join in. */
  addD() {
    const all = [...this.have(LeonVoice.FILES.a), ...this.have(LeonVoice.FILES.d)];
    const rest = all.filter((f) => !this.lastTap.includes(f));
    const each = this.each(all.length);
    // the takes already sounding step down to their share of the full stack
    const now = this.hub.ctx.currentTime;
    const before = this.lastGains;
    for (const g of before) g.gain.setTargetAtTime(each * (0.85 + Math.random() * 0.15), now, 0.004);
    this.lastTap = this.have(LeonVoice.FILES.a);
    this.fire(rest, 0, each);
    this.lastGains = [...before, ...this.lastGains];
  }
}
