// Many phones opening the audience page on GitHub Pages at the same moment (no server of ours involved):
// does the CDN answer every request (no 429 / 5xx), and how long does it take?
//   npx tsx scripts/pages-loadtest.ts --phones 500 --files 1
// Each virtual phone fetches the page, its scripts and pictures, then `--files` of its main voice files
// (9 = everything a real phone needs before its first sound, ~3.1 MB). This runs from ONE computer, so the
// time mostly measures this computer's line, not the hall's LTE; the point is that nothing fails.
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const BASE = arg('url', 'https://iamdoned.github.io/shyoir/');
const PHONES = Number(arg('phones', '500'));
const FILES = Number(arg('files', '1'));
const MAIN = [61, 62, 64, 66, 67, 69, 71];

const codes = new Map<string, number>();
const times: number[] = [];
let bytes = 0;
const count = (k: string) => codes.set(k, (codes.get(k) ?? 0) + 1);

async function get(url: string) {
  try {
    // like a phone: no cache-busting header, so the CDN edge can answer (with "no-cache" every request
    // goes to GitHub's origin, which answered 429 to ~half of 6000 requests from one address)
    const res = await fetch(url);
    if (!res.ok) count(`${res.status} ${new URL(url).pathname.split('/').slice(2, 4).join('/')}`);
    const buf = await res.arrayBuffer();
    bytes += buf.byteLength;
    count(String(res.status));
    return res.ok ? new TextDecoder().decode(buf.slice(0, 200_000)) : '';
  } catch (e) {
    const c = (e as Error & { cause?: { code?: string; message?: string } }).cause;
    count(`error ${c?.code ?? c?.message ?? (e as Error).message}`);
    return '';
  }
}

async function phone() {
  const t0 = performance.now();
  const html = await get(BASE);
  const assets = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => m[1]);
  // one request at a time per phone: a real phone talks HTTP/2 over ONE connection, so 500 phones are
  // ~500 connections, not one per file (firing every file at once from one computer only measures how
  // many TLS handshakes this machine can open)
  const set = Math.random() < 0.5 ? 'choir' : 'boys';
  const rest = [...assets, ...['keke', 'tori', 'bob', 'leon'].map((c) => `characters/${c}.png`), ...MAIN.slice(0, FILES).map((n) => `audio/voice/${set}/${n}.wav`)];
  for (const a of rest) await get(BASE + a);
  times.push(performance.now() - t0);
}

const t0 = performance.now();
await Promise.all(Array.from({ length: PHONES }, () => phone()));
const wall = (performance.now() - t0) / 1000;
times.sort((a, b) => a - b);
const q = (p: number) => (times[Math.min(times.length - 1, Math.floor(p * times.length))] / 1000).toFixed(1);
console.log(`${PHONES} phones at once, ${FILES} voice file(s) each → ${(bytes / 1e6).toFixed(0)} MB in ${wall.toFixed(1)} s (${((bytes * 8) / 1e6 / wall).toFixed(0)} Mbit/s here)`);
console.log(`per phone: p50 ${q(0.5)} s · p95 ${q(0.95)} s · max ${q(1)} s`);
console.log('responses:', Object.fromEntries(codes));

export {};
