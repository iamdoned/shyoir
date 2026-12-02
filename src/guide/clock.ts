// Song timeline for the guide line.
// Positions are "song seconds" on a nominal grid (BPM_NOMINAL); the line is drawn from them.
//
// FixedClock: plays at a fixed tempo (the looper case).
// ElasticClock: follows a person pressing "next" on each chord change (the live-guitar case).
//   It learns the tempo from the presses, lets the line flow at that pace, and when the next press
//   is late the line waits just before the turn; when it's early it catches up in a blink.
import { STEPS } from '../shared/score.ts';

export const BPM_NOMINAL = 69; // guitar loop: 8 bars = 27.826 s
export const BEAT = 60 / BPM_NOMINAL;
/** Beats per step (the ½ bars split a bar 2 + 2). */
export const BEATS = STEPS.map((s, i) => (s.bar.includes('½') || STEPS[i + 1]?.bar.includes('½') ? 2 : 4));
export const STARTS: number[] = [];
BEATS.reduce((acc, b, i) => ((STARTS[i] = acc), acc + b * BEAT), 0);
export const TOTAL = BEATS.reduce((a, b) => a + b, 0) * BEAT;
/** Loop pass (0-based) from which the sideways / rich layer is asked for. */
export const RICH_FROM = 2;

export const LEAD = 0.05; // the line turns a hair before the beat
export const HALF = 0.2; // half width of a note change, seconds: a short, smooth turn

export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const easeCos = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u, 0, 1));

export function stepAt(tau: number): number {
  const m = mod(tau, TOTAL);
  let i = STARTS.length - 1;
  while (i > 0 && STARTS[i] > m) i--;
  return i;
}
/** [step, its start, its end] in absolute song seconds. */
export function bounds(tau: number): [number, number, number] {
  const i = stepAt(tau);
  const start = Math.floor(tau / TOTAL) * TOTAL + STARTS[i];
  return [i, start, start + BEATS[i] * BEAT];
}
/** f(step) at time tau, smoothly blended across step changes. */
export function blended(tau: number, f: (i: number) => number): number {
  const tl = tau + LEAD;
  const [i, start, end] = bounds(tl);
  const cur = f(i);
  if (tl - start < HALF) {
    const prev = f(mod(i - 1, STEPS.length));
    return prev + (cur - prev) * easeCos((tl - start + HALF) / (2 * HALF));
  }
  if (end - tl < HALF) {
    const next = f((i + 1) % STEPS.length);
    return cur + (next - cur) * easeCos((tl - end + HALF) / (2 * HALF));
  }
  return cur;
}
export const richAt = (tau: number) => easeCos((tau + LEAD - RICH_FROM * TOTAL + HALF) / (2 * HALF));

export interface SongClock {
  /** Song position (seconds on the nominal grid) at performance.now() = now. */
  at(now: number): number;
  /** Real seconds per beat right now (for pulsing UI). */
  beatSeconds(): number;
  restart(now: number): void;
}

export class FixedClock implements SongClock {
  private t0: number;
  constructor(now: number, startPass = 0) {
    this.t0 = now - startPass * TOTAL * 1000;
  }
  at(now: number) {
    return (now - this.t0) / 1000;
  }
  beatSeconds() {
    return BEAT;
  }
  restart(now: number) {
    this.t0 = now;
  }
}

/** How close to the turn the line waits for a late press (song seconds before the step boundary). */
const WAIT_BEFORE = LEAD + HALF;

export class ElasticClock implements SongClock {
  private step = 0;
  private pass = 0;
  private startedAt: number;
  private beat = BEAT; // learned real seconds per beat
  private shown: number; // displayed song position (eases toward the target)
  private lastNow: number;
  /** Steps seen since the last restart (the first one has an unknown phase, so it isn't learned from). */
  private seen = 0;

  constructor(now: number) {
    this.startedAt = now;
    this.lastNow = now;
    this.shown = 0;
  }

  /** A step arrived (from the helper's press), at local time now. `pass` comes from the server when known. */
  onStep(index: number, now: number, pass?: number) {
    const n = STEPS.length;
    const forward = index === (this.step + 1) % n;
    if (index === this.step && this.seen > 0 && (pass === undefined || pass === this.pass)) return;
    if (forward && this.seen > 0) {
      // learn the tempo from how long the step really lasted
      const est = (now - this.startedAt) / 1000 / BEATS[this.step];
      const ratio = est / this.beat;
      if (ratio > 0.6 && ratio < 1.6) this.beat = this.beat * 0.55 + est * 0.45;
    }
    const before = this.target(now);
    if (pass !== undefined) this.pass = pass;
    else if (forward && index === 0) this.pass++;
    else if (!forward && index === 0) this.pass = 0;
    this.step = index;
    this.startedAt = now;
    this.seen++;
    // jumped somewhere else (prev button, reset): don't animate across the song
    if (!forward || Math.abs(this.target(now) - before) > TOTAL / 4) this.shown = this.target(now);
  }

  setPass(pass: number) {
    this.pass = pass;
    this.shown = this.target(performance.now());
  }

  private target(now: number) {
    const base = this.pass * TOTAL + STARTS[this.step];
    const beats = (now - this.startedAt) / 1000 / this.beat;
    const maxBeats = BEATS[this.step] - WAIT_BEFORE / BEAT;
    return base + clamp(beats, 0, maxBeats) * BEAT;
  }

  at(now: number) {
    const dt = Math.max(0, (now - this.lastNow) / 1000);
    this.lastNow = now;
    const goal = this.target(now);
    const diff = goal - this.shown;
    // follow closely; a late-press jump of a few tenths of a second is eaten in ~0.15 s
    this.shown = diff < 0 && diff > -0.05 ? this.shown : this.shown + diff * (1 - Math.exp(-dt * 18));
    if (diff < -0.05) this.shown = goal;
    return this.shown;
  }

  beatSeconds() {
    return this.beat;
  }

  restart(now: number) {
    this.pass = 0;
    this.step = 0;
    this.startedAt = now;
    this.seen = 1;
    this.shown = 0;
  }
}
