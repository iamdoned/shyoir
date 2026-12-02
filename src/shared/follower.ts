// Score follower: one person sings the Tori part live (3음), and the whole song follows them.
//
// Why Tori: its note changes on almost every chord (F#→G→F#→E … E→F#), always to a neighbouring note,
// so each change tells us where we are. Bob and KeKe hardly move on their own (Bob only drops to C# on
// the half bars), so they can't lead — but they can follow:
//   • a Tori change to the note the score expects next → advance to that step (immediately)
//   • the half-bar steps (Bob C#, "4½" / "8½") have no Tori change, so they fire on a timer:
//     two beats after Tori landed on E, at the tempo learned from Tori's own changes
//   • anything unexpected (a wobble, a wrong note) is ignored, and right after an advance the follower
//     is deaf for ~1.5 beats so a finger shaking on the border can't skip a chord
// The first F# after a reset starts the song.
//
// Pure logic (no timers, no DOM): feed it notes with input(), call tick() often; both return the
// step changes to send. Used by the leader page; the server could run the same thing.
import { STEPS } from './score.ts';

export const LEAD_GROUP = 1; // Tori
const n = STEPS.length;
const BEATS = STEPS.map((s, i) => (s.bar.includes('½') || STEPS[i + 1]?.bar.includes('½') ? 2 : 4));
const note = (i: number) => STEPS[((i % n) + n) % n].notes[LEAD_GROUP];
/** Steps where Tori moves (the follower can hear them). */
const HEARD = STEPS.map((_, i) => note(i) !== note(i - 1));

export interface FollowStep {
  index: number;
  pass: number;
  /** What caused it: the leader's note, or the half-bar timer. */
  by: 'note' | 'timer' | 'start';
}

export interface FollowerOptions {
  /** Starting tempo, ms per beat (69 BPM). */
  beatMs?: number;
  /** A new note must hold this long before it counts. */
  settleMs?: number;
  /** Deaf time after an advance, in beats. */
  lockBeats?: number;
}

export class ScoreFollower {
  step = 0;
  pass = 0;
  started = false;
  beatMs: number;
  private settleMs: number;
  private lockBeats: number;
  private lastHeard = { step: 0, at: 0 }; // last advance caused by a note (tempo + lockout)
  private timerAt: number | null = null; // when the next half-bar step fires
  private cand: { note: number; since: number } | null = null;
  private lastNote: number | null = null;

  constructor(opts: FollowerOptions = {}) {
    this.beatMs = opts.beatMs ?? 60000 / 69;
    this.settleMs = opts.settleMs ?? 60;
    this.lockBeats = opts.lockBeats ?? 1.5;
  }

  reset() {
    this.step = 0;
    this.pass = 0;
    this.started = false;
    this.timerAt = null;
    this.cand = null;
    this.lastNote = null;
  }

  /** The leader's current note (null = finger up) at time now (ms). */
  input(midi: number | null, now: number): FollowStep[] {
    if (midi === null) {
      this.cand = null;
      return this.tick(now);
    }
    if (midi !== this.lastNote) {
      this.lastNote = midi;
      this.cand = { note: midi, since: now };
    }
    return this.tick(now);
  }

  tick(now: number): FollowStep[] {
    const out: FollowStep[] = [];
    if (this.timerAt !== null && now >= this.timerAt) {
      this.timerAt = null;
      out.push(this.go(this.step + 1, 'timer'));
    }
    const c = this.cand;
    if (c && now - c.since >= this.settleMs) {
      this.cand = null;
      if (!this.started) {
        if (c.note === note(0)) {
          this.started = true;
          this.step = 0;
          this.pass = 0;
          this.lastHeard = { step: 0, at: c.since };
          out.push({ index: 0, pass: 0, by: 'start' });
        }
      } else if (c.since - this.lastHeard.at >= this.lockBeats * this.beatMs) {
        // the next step(s) Tori can be heard on: the next one, or the one after a half-bar step
        for (let k = 1; k <= 2; k++) {
          const j = this.step + k;
          if (HEARD[j % n] && note(j) === c.note) {
            this.learn(j, c.since);
            this.timerAt = null;
            // a skipped half bar still has to show up, briefly, so the guide doesn't jump a chord
            if (k === 2) out.push(this.go(this.step + 1, 'timer'));
            out.push(this.go(j, 'note'));
            this.lastHeard = { step: this.step, at: c.since };
            if (!HEARD[(this.step + 1) % n]) this.timerAt = c.since + BEATS[this.step] * this.beatMs;
            break;
          }
          if (HEARD[j % n]) break; // only a silent (half-bar) step may be skipped over
        }
      }
    }
    return out;
  }

  private go(j: number, by: FollowStep['by']): FollowStep {
    if (j >= n) this.pass++;
    this.step = j % n;
    return { index: this.step, pass: this.pass, by };
  }

  /** Learn the tempo from the time between two heard changes. */
  private learn(to: number, at: number) {
    let beats = 0;
    for (let i = this.lastHeard.step; i < (to < this.lastHeard.step ? to + n : to); i++) beats += BEATS[i % n];
    if (!beats) return;
    const est = (at - this.lastHeard.at) / beats;
    const ratio = est / this.beatMs;
    if (ratio > 0.6 && ratio < 1.6) this.beatMs = this.beatMs * 0.5 + est * 0.5;
  }
}
