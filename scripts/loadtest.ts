// Load test: N simulated phones + a helper pressing "next" + a stage screen, against a running server.
//
//   npm run build && PORT=8790 npm start          (in one terminal: the production server)
//   npm run loadtest -- --url http://localhost:8790 --clients 200 --duration 60 --assets
//
// Phones behave like the real page: they join over a ramp (QR scanning), download their group's audio
// (--assets), then hold / release / slide and send input with the same throttling as src/play/main.ts.
// Reports: how many stayed connected, how fast every phone saw each "next" press, how fast the audio
// arrived, and how much CPU the server burned (from /api/stats) — compare that with a free instance.
import WebSocket from 'ws';
import { GROUPS, STEPS, VOICE_SETS, voicePlan } from '../src/shared/score.ts';
import type { ClientMsg, ServerMsg } from '../src/shared/protocol.ts';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const BASE = opt('url', 'http://localhost:8790').replace(/\/$/, '');
const N = Number(opt('clients', '200'));
const DURATION = Number(opt('duration', '60'));
const RAMP = Number(opt('ramp', '15'));
const STEP_MS = Number(opt('step', '2600'));
const ASSETS = args.includes('--assets');
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const fmt = (x: number) => (Number.isFinite(x) ? x.toFixed(0) : '–');

interface Stats { cpuMs: number; uptime: number; rssMB: number; clients: number; play: number; messages: number; sent: number; peak: number }
async function serverStats(): Promise<Stats | null> {
  try {
    return (await (await fetch(`${BASE}/api/stats`)).json()) as Stats;
  } catch {
    return null;
  }
}

// ---------- shared measurements ----------
const stepSentAt = new Map<number, number>(); // step index → when the helper sent it
const stepLatency: number[] = [];
const assetMs: number[] = [];
let assetBytes = 0;
let assetFail = 0;
let connected = 0;
let everConnected = 0;
let drops = 0;
let errors = 0;
let inputsSent = 0;
let crowdMsgs = 0;
let lastCrowdTotal = 0;
let running = true;
let step = 0;

async function fetchAll(urls: string[]) {
  const t0 = performance.now();
  try {
    for (const u of urls) {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`${res.status} ${u}`);
      assetBytes += (await res.arrayBuffer()).byteLength;
    }
    assetMs.push(performance.now() - t0);
  } catch {
    assetFail++;
  }
}
let pageAssets: string[] = [];
async function discoverPage() {
  const html = await (await fetch(`${BASE}/`)).text();
  pageAssets = [`${BASE}/`, ...[...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => `${BASE}/${m[1]}`)];
}

// ---------- one phone ----------
async function phone(id: number) {
  if (ASSETS) await fetchAll(pageAssets);
  const ws = new WebSocket(WS_URL);
  let group: number | null = null;
  let open = false;
  let seenStep = false;
  const state = { holding: false, note: null as number | null, rich: 0, auto: Math.random() < 0.15 };
  let sent = { note: null as number | null, rich: 0, auto: false, at: 0 };
  const send = (m: ClientMsg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m));
  ws.on('open', () => {
    open = true;
    connected++;
    everConnected++;
    send({ t: 'hello', role: 'play', clientId: `load-${id}-${Math.random().toString(36).slice(2)}` });
  });
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data)) as ServerMsg;
    if (msg.t === 'welcome' && msg.group !== null && group === null) {
      group = msg.group;
      if (ASSETS) {
        const p = voicePlan(GROUPS[group], VOICE_SETS[Math.floor(Math.random() * VOICE_SETS.length)]);
        const files = [...new Set([...Object.values(p.main), ...Object.values(p.rich).flat().map((l) => l.file)])];
        void fetchAll(files.map((f) => `${BASE}/audio/voice/${f}.wav`));
      }
    }
    if (msg.t === 'step') {
      // the first step comes with the welcome, not from a press
      if (!seenStep) return void (seenStep = true);
      const at = stepSentAt.get(msg.index);
      if (at !== undefined && performance.now() - at < 5000) stepLatency.push(performance.now() - at);
    }
  });
  ws.on('error', () => errors++);
  ws.on('close', () => {
    if (open) connected--;
    if (running) drops++;
  });

  // behaviour + the real page's throttling (src/play/main.ts flush)
  while (running) {
    await sleep(250);
    if (!open || group === null) continue;
    const g = GROUPS[group];
    if (Math.random() < (state.holding ? 0.04 : 0.12)) state.holding = !state.holding; // hold ~6 s, rest ~2 s
    const guide = STEPS[step].notes[group];
    state.note = state.holding ? (Math.random() < 0.85 ? guide : g.notes[Math.floor(Math.random() * g.notes.length)]) : null;
    if (state.holding && Math.random() < 0.3) state.rich = Math.max(0, Math.min(1, state.rich + (Math.random() - 0.4) * 0.4));
    const now = performance.now();
    const gap = now - sent.at;
    const changedNote = state.note !== sent.note || state.auto !== sent.auto;
    const changedRich = Math.abs(state.rich - sent.rich) > 0.1;
    if ((changedNote && gap > 120) || (changedRich && gap > 300) || gap > 3000) {
      send({ t: 'input', note: state.note, rich: state.rich, auto: state.auto });
      inputsSent++;
      sent = { note: state.note, rich: state.rich, auto: state.auto, at: now };
    }
  }
  ws.close();
}

// ---------- helper + stage ----------
function helper() {
  const ws = new WebSocket(WS_URL);
  ws.on('open', async () => {
    ws.send(JSON.stringify({ t: 'hello', role: 'admin', clientId: 'load-admin' } satisfies ClientMsg));
    while (running) {
      await sleep(STEP_MS);
      step = (step + 1) % STEPS.length;
      stepSentAt.set(step, performance.now());
      ws.send(JSON.stringify({ t: 'step', index: step } satisfies ClientMsg));
    }
    ws.close();
  });
}
function stage() {
  const ws = new WebSocket(WS_URL);
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', role: 'stage', clientId: 'load-stage' } satisfies ClientMsg)));
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data)) as ServerMsg;
    if (msg.t === 'crowd') {
      crowdMsgs++;
      lastCrowdTotal = msg.total;
    }
  });
  return ws;
}

// ---------- run ----------
const before = await serverStats();
if (!before) {
  console.error(`No server at ${BASE} (GET /api/stats failed). Start one: npm run build && PORT=8790 npm start`);
  process.exit(1);
}
if (ASSETS) await discoverPage();
console.log(`→ ${N} phones over ${RAMP}s, ${DURATION}s total, "next" every ${STEP_MS}ms${ASSETS ? ', with audio downloads' : ''} → ${BASE}`);
const stageWs = stage();
helper();
const phones: Promise<void>[] = [];
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  phones.push(phone(i));
  await sleep((RAMP * 1000) / N);
}
const samples: { t: number; cpu: number; rss: number }[] = [];
let prev = await serverStats();
while ((performance.now() - t0) / 1000 < DURATION) {
  await sleep(5000);
  const s = await serverStats();
  if (s && prev) {
    const cpu = ((s.cpuMs - prev.cpuMs) / ((s.uptime - prev.uptime) * 1000)) * 100;
    samples.push({ t: (performance.now() - t0) / 1000, cpu, rss: s.rssMB });
    console.log(`  ${fmt((performance.now() - t0) / 1000)}s  phones ${connected}/${N}  server CPU ${cpu.toFixed(1)}% of a core  RSS ${s.rssMB}MB  stage sees ${lastCrowdTotal}`);
  }
  prev = s;
}
running = false;
await Promise.race([Promise.all(phones), sleep(3000)]);
stageWs.close();
const after = await serverStats();
const wall = after && before ? after.uptime - before.uptime : DURATION;
const cpuAll = after && before ? ((after.cpuMs - before.cpuMs) / (wall * 1000)) * 100 : NaN;
const steady = samples.filter((s) => s.t > RAMP + 5).map((s) => s.cpu);
const steadyCpu = steady.length ? steady.reduce((a, b) => a + b, 0) / steady.length : NaN;

console.log('\n=== result ===');
console.log(`phones connected: ${everConnected}/${N}, dropped while running: ${drops}, socket errors: ${errors}`);
console.log(`inputs sent: ${inputsSent} (${(inputsSent / DURATION / N).toFixed(2)}/s per phone, ${(inputsSent / DURATION).toFixed(0)}/s total)`);
console.log(`"next" reached phones: p50 ${fmt(pct(stepLatency, 0.5))}ms  p95 ${fmt(pct(stepLatency, 0.95))}ms  max ${fmt(pct(stepLatency, 1))}ms  (${stepLatency.length} deliveries)`);
console.log(`stage crowd updates: ${(crowdMsgs / DURATION).toFixed(1)}/s, last total ${lastCrowdTotal}`);
if (ASSETS) {
  console.log(`downloads: ${(assetBytes / 1e6).toFixed(0)}MB, per phone p50 ${fmt(pct(assetMs, 0.5))}ms  p95 ${fmt(pct(assetMs, 0.95))}ms  failed ${assetFail}`);
}
console.log(`server CPU: ${cpuAll.toFixed(1)}% of one core overall, ${steadyCpu.toFixed(1)}% after the ramp; peak RSS ${Math.max(...samples.map((s) => s.rss))}MB`);
console.log('(Render free ≈ 0.1 CPU = 10% of a core; keep the steady figure well under that.)');
process.exit(0);
