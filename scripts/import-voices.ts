// Turns the recorded loops in voice/ into the files the phones play (public/audio/voice/<set>/<MIDI>.wav).
//
// Two voice sets (each phone blends them in its own ratio; pushing sideways adds the rest — see voicePlan()):
//   choir  <group>_<register>_<note>.wav, e.g. A_mid_D.wav, B_low_F#.wav
//            group     A = Bob (group 1), B = Tori (group 2), C = KeKe (group 3)
//            register  mid = the note itself (octave 3 in Logic, C3 = MIDI 60), low = one octave below
//   boys   boys_<register>_<note>.wav, e.g. boys_low_D.wav
//            register  low = octave 3 (C#3–B3, the notes themselves), high = one octave up
//   leon   leon_<A|D>_<NN>.wav — Leon's staccato one-shots (not loops): A = the usual tap (a few takes,
//            mixed at random), D = added when pushing sideways. → leon/<a|d><NN>.wav, onset at the start,
//            cut to 1 s with a soft tail.
//
// Each file is: mixed to mono, trimmed a little at both ends (in case of fades), looped with an
// equal-power crossfade so the seam can't click, resampled 48k → 24k, and normalised to the same
// loudness. Every output has the same length so a group's loops stay in step.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = resolve(import.meta.dirname, '../voice');
const OUT = resolve(import.meta.dirname, '../public/audio/voice');
const TRIM_S = 0.12;
const XFADE_S = 0.3;
const TARGET_RMS_DB = -16;
const PEAK_LIMIT = 0.89; // -1 dBFS

const PC: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

function readWav(path: string): { sr: number; x: Float32Array } {
  const b = readFileSync(path);
  let o = 12;
  let ch = 0, sr = 0, bits = 0;
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') {
      ch = b.readUInt16LE(o + 10);
      sr = b.readUInt32LE(o + 12);
      bits = b.readUInt16LE(o + 22);
    }
    if (id === 'data') {
      const bytes = bits / 8;
      const n = Math.floor(size / bytes / ch);
      const x = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let c = 0; c < ch; c++) {
          const p = o + 8 + (i * ch + c) * bytes;
          s += bits === 16 ? b.readInt16LE(p) / 32768 : bits === 24 ? b.readIntLE(p, 3) / 8388608 : b.readFloatLE(p);
        }
        x[i] = s / ch;
      }
      return { sr, x };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error(`no audio data in ${path}`);
}

function writeWav(path: string, x: Float32Array, sr: number) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + x.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  writeFileSync(path, b);
}

/** Loop of exactly `len` samples: drop the edges, then crossfade the tail into the head. */
function makeLoop(x: Float32Array, sr: number, len: number): Float32Array {
  const trim = Math.round(TRIM_S * sr);
  const xf = Math.round(XFADE_S * sr);
  const body = x.subarray(trim, trim + len + xf);
  const out = new Float32Array(len);
  // out starts at body[xf]; its last xf samples blend body's end into body's start
  for (let i = 0; i < len; i++) out[i] = body[i + xf];
  for (let i = 0; i < xf; i++) {
    const t = (i + 0.5) / xf;
    const fadeIn = Math.sin((t * Math.PI) / 2);
    const fadeOut = Math.cos((t * Math.PI) / 2);
    out[len - xf + i] = body[len + i] * fadeOut + body[i] * fadeIn;
  }
  return out;
}

/** 2:1 decimation with a windowed-sinc low-pass, wrapping around so the loop stays seamless. */
function halve(x: Float32Array): Float32Array {
  const TAPS = 63;
  const fc = 11000 / 48000;
  const h = new Float32Array(TAPS);
  let sum = 0;
  for (let j = 0; j < TAPS; j++) {
    const k = j - (TAPS - 1) / 2;
    const sinc = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * j) / (TAPS - 1)) + 0.08 * Math.cos((4 * Math.PI * j) / (TAPS - 1));
    h[j] = sinc * w;
    sum += h[j];
  }
  for (let j = 0; j < TAPS; j++) h[j] /= sum;
  const n = x.length;
  const out = new Float32Array(n / 2);
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = 0; j < TAPS; j++) s += h[j] * x[(((2 * i - j + (TAPS - 1) / 2) % n) + n) % n];
    out[i] = s;
  }
  return out;
}

function normalise(x: Float32Array) {
  let ss = 0, pk = 0;
  for (const v of x) {
    ss += v * v;
    pk = Math.max(pk, Math.abs(v));
  }
  const rms = Math.sqrt(ss / x.length);
  const g = Math.min(10 ** (TARGET_RMS_DB / 20) / rms, PEAK_LIMIT / pk);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return 20 * Math.log10(g);
}

/** Source file name → voice set + MIDI pitch. */
function parse(f: string): { set: string; midi: number } | null {
  let m = /^[ABC]_(low|mid)_([A-G]#?)\.wav$/i.exec(f);
  if (m) return { set: 'choir', midi: (m[1].toLowerCase() === 'mid' ? 60 : 48) + PC[m[2].toUpperCase()] };
  m = /^boys_(low|high)_([A-G]#?)\.wav$/i.exec(f);
  if (m) return { set: 'boys', midi: (m[1].toLowerCase() === 'low' ? 60 : 72) + PC[m[2].toUpperCase()] };
  return null;
}
// ----- Leon: one-shots -----
const LEON_LEN_S = 1.0;
const LEON_TAIL_S = 0.3;
const LEON_PEAK = 0.7; // -3 dBFS: short and punchy next to the sustained loops
const leonOut = resolve(OUT, 'leon');
rmSync(leonOut, { recursive: true, force: true });
const leonFiles = readdirSync(SRC).filter((f) => /^leon_[AD]_\d+\.wav$/i.test(f)).sort();
if (leonFiles.length) mkdirSync(leonOut, { recursive: true });
for (const f of leonFiles) {
  const [, which, nn] = /^leon_([AD])_(\d+)\.wav$/i.exec(f)!;
  const { sr: fsr, x } = readWav(resolve(SRC, f));
  let pk = 0;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  // start just before the sound does
  let on = x.findIndex((v) => Math.abs(v) > pk * 0.08);
  on = Math.max(0, on - Math.round(0.012 * fsr));
  const len = 2 * Math.floor((LEON_LEN_S * fsr) / 2);
  let y: Float32Array = new Float32Array(len);
  y.set(x.subarray(on, on + len));
  const fadeIn = Math.round(0.003 * fsr);
  const tail = Math.round(LEON_TAIL_S * fsr);
  for (let i = 0; i < fadeIn; i++) y[i] *= i / fadeIn;
  for (let i = 0; i < tail; i++) y[len - tail + i] *= 0.5 + 0.5 * Math.cos((Math.PI * (i + 0.5)) / tail);
  let outSr = fsr;
  if (fsr >= 44100) {
    y = halve(y);
    outSr = fsr / 2;
  }
  let p2 = 0;
  for (const v of y) p2 = Math.max(p2, Math.abs(v));
  const g = LEON_PEAK / (p2 || 1);
  for (let i = 0; i < y.length; i++) y[i] *= g;
  const name = `${which.toLowerCase()}${nn}`;
  writeWav(resolve(leonOut, `${name}.wav`), y, outSr);
  console.log(`voices: ${f.padEnd(17)} → leon/${name}.wav  (${(y.length / outSr).toFixed(2)}s @ ${outSr}Hz, +${(20 * Math.log10(g)).toFixed(1)}dB)`);
}

const files = readdirSync(SRC)
  .map((f) => ({ f, p: parse(f) }))
  .filter((e) => e.p);
if (!files.length) {
  console.log('voices: no recordings in voice/, skipping');
  process.exit(0);
}

const sources = files.map(({ f, p }) => ({ f, ...p!, ...readWav(resolve(SRC, f)) }));
const sr = sources[0].sr;
if (sources.some((s) => s.sr !== sr)) throw new Error('all recordings must share one sample rate');
// one common loop length (even, so halving is exact)
const shortest = Math.min(...sources.map((s) => s.x.length));
const len = 2 * Math.floor((shortest - 2 * Math.round(TRIM_S * sr) - Math.round(XFADE_S * sr)) / 2);

mkdirSync(OUT, { recursive: true });
// older builds wrote <MIDI>.wav straight into OUT
for (const f of readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith('.wav'))) rmSync(resolve(OUT, f.name));
for (const s of sources) {
  mkdirSync(resolve(OUT, s.set), { recursive: true });
  let y = makeLoop(s.x, sr, len);
  let outSr = sr;
  if (sr >= 44100) {
    y = halve(y);
    outSr = sr / 2;
  }
  const gain = normalise(y);
  writeWav(resolve(OUT, s.set, `${s.midi}.wav`), y, outSr);
  console.log(`voices: ${s.f.padEnd(17)} → ${s.set}/${s.midi}.wav  (${(y.length / outSr).toFixed(2)}s @ ${outSr}Hz, ${gain >= 0 ? '+' : ''}${gain.toFixed(1)}dB)`);
}
