// Generates placeholder "ah" choir loops (one WAV per file in allFiles(), e.g. choir/62.wav) into public/audio/voice/.
// Real recordings (voice/, see import-voices.ts) take priority; this only fills gaps.
//
// Every component (pitch, detune, vibrato, shimmer) is a whole number of cycles over
// LOOP_SECONDS, so each file loops with no click and all files stay phase-aligned.

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { allFiles } from '../src/shared/score.ts';

const SR = 22050;
const LOOP_SECONDS = 4;
const N = SR * LOOP_SECONDS;
const OUT = resolve(import.meta.dirname, '../public/audio/voice');

const q = (hz: number) => Math.round(hz * LOOP_SECONDS) / LOOP_SECONDS; // snap to loop-periodic Hz
const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

// "ah" formants (Hz, bandwidth, gain)
const FORMANTS = [
  [750, 90, 1.0],
  [1150, 110, 0.55],
  [2800, 170, 0.22],
  [3500, 220, 0.12],
];
const formantGain = (f: number) =>
  0.12 + FORMANTS.reduce((s, [fc, bw, g]) => s + g / (1 + ((f - fc) / bw) ** 2), 0);

// A small ensemble: detune (cents), vibrato rate (Hz) & depth (cents), shimmer rate (Hz)
const SINGERS = [
  { cents: 0, vib: 5.0, depth: 18, shimmer: 0.5 },
  { cents: 7, vib: 5.5, depth: 22, shimmer: 0.75 },
  { cents: -8, vib: 4.75, depth: 20, shimmer: 0.25 },
  { cents: 4, vib: 5.25, depth: 16, shimmer: 1.0 },
];

function render(midi: number): Float32Array {
  const out = new Float32Array(N);
  const base = midiHz(midi);
  SINGERS.forEach((s, si) => {
    const f0 = q(base * 2 ** (s.cents / 1200));
    const d = (2 ** (s.depth / 1200) - 1); // relative FM depth
    const phi = si * 1.7;
    const maxH = Math.floor(5000 / f0);
    const amps = Array.from({ length: maxH }, (_, i) => {
      const h = i + 1;
      return formantGain(h * f0) / h ** 1.1;
    });
    for (let n = 0; n < N; n++) {
      const t = n / SR;
      // integrated phase of f0 * (1 + d * sin(2π vib t + phi))
      const ph = 2 * Math.PI * (f0 * t - (f0 * d * Math.cos(2 * Math.PI * s.vib * t + phi)) / (2 * Math.PI * s.vib));
      let v = 0;
      for (let i = 0; i < maxH; i++) v += amps[i] * Math.sin((i + 1) * ph);
      const shimmer = 1 + 0.08 * Math.sin(2 * Math.PI * s.shimmer * t + phi);
      out[n] += v * shimmer;
    }
  });
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let n = 0; n < N; n++) out[n] = (out[n] / peak) * 0.6;
  return out;
}

function wav(samples: Float32Array): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return buf;
}

// --if-missing: only fill pitches that have no file yet (real recordings from import-voices win)
const ifMissing = process.argv.includes('--if-missing');
const files = allFiles().filter((f) => !ifMissing || !existsSync(resolve(OUT, `${f}.wav`)));
if (!files.length) {
  console.log('voices: all present, skipping placeholders');
  process.exit(0);
}
for (const f of files) {
  mkdirSync(dirname(resolve(OUT, `${f}.wav`)), { recursive: true });
  writeFileSync(resolve(OUT, `${f}.wav`), wav(render(Number(f.split('/').pop()))));
  console.log(`voices: placeholder ${f}.wav`);
}
