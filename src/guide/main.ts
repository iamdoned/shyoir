// Phone guide prototype (시안): the same spotlit stage as the main screen, four characters in a row.
// You hold your own character; its head follows your finger up and down (Blob Opera–style),
// and a long, slow "sound wave" ribbon flows in from the right showing where to go next.
// Sideways drag adds the rich (lower-octave) layer; the ribbon turns gold and widens where the song asks for it.
//
// Runs without a server at a fixed tempo, matched to the guitar loop (69 BPM, 8 bars). "처음부터" restarts
// the song clock — press it on the loop's first downbeat. No note names on screen: the line alone guides.
// The first passes are plain; from RICH_FROM on, the ribbon turns gold and asks for the sideways push.
// ?g=1..3 picks the group.
import { ART, type CharKey } from '../common/gfx/art.ts';
import { StageGL, type CharDraw, type Spot } from '../common/gfx/stage-gl.ts';
import { GROUPS, STEPS, type GroupDef } from '../shared/score.ts';
import { AudioHub, ChoirEngine } from '../play/audio.ts';

const ORDER: CharKey[] = ['Bob', 'Tori', 'KeKe', 'Leon'];
const LEON = 3;

// ---------- timeline (fixed tempo) ----------
const BPM = 69; // guitar loop: 8 bars = 27.826 s
const BEAT = 60 / BPM;
const BEATS = STEPS.map((s) => (s.bar.includes('½') || STEPS[STEPS.indexOf(s) + 1]?.bar.includes('½') ? 2 : 4));
const STARTS: number[] = [];
BEATS.reduce((acc, b, i) => ((STARTS[i] = acc), acc + b * BEAT), 0);
const TOTAL = BEATS.reduce((a, b) => a + b, 0) * BEAT;
/** Loop pass (0-based) from which the sideways / rich layer is asked for. */
const RICH_FROM = 2;
const mod = (a: number, n: number) => ((a % n) + n) % n;
function stepAt(tau: number): number {
  const m = mod(tau, TOTAL);
  let i = STARTS.length - 1;
  while (i > 0 && STARTS[i] > m) i--;
  return i;
}
/** Absolute time of the start of the step that contains tau, and of the next one. */
function bounds(tau: number): [number, number, number] {
  const i = stepAt(tau);
  const cycle = Math.floor(tau / TOTAL) * TOTAL;
  const start = cycle + STARTS[i];
  return [i, start, start + BEATS[i] * BEAT];
}
const LEAD = 0.12; // the line moves a little before the beat, so you arrive on time
const HALF = 0.55; // half width of a note change, seconds
const easeCos = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)));
/** Value of f(step) at time tau, smoothly blended across step changes. */
function blended(tau: number, f: (i: number) => number): number {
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

// ---------- state ----------
const params = new URLSearchParams(location.search);
let me = Math.min(GROUPS.length - 1, Math.max(0, (Number(params.get('g')) || 2) - 1));
let group: GroupDef = GROUPS[me];

const hub = new AudioHub();
hub.unlockOnAnyTap();
let engine: ChoirEngine | null = null;
let soundReady = false;
function setGroup(i: number) {
  me = i;
  group = GROUPS[i];
  engine?.stop();
  soundReady = false;
  const e = new ChoirEngine(hub, group.notes, group.rich);
  engine = e;
  e.load().then(
    () => {
      if (engine !== e) return;
      soundReady = true;
      if (tapped) e.begin();
    },
    (err) => console.warn('audio failed to load', err),
  );
  pick.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
  const url = new URL(location.href);
  url.searchParams.set('g', String(i + 1));
  history.replaceState(null, '', url);
}

const pick = document.getElementById('pick')!;
GROUPS.forEach((g, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = `${g.character} · ${g.part}`;
  b.onclick = () => setGroup(i);
  pick.append(b);
});

const glCanvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLCanvasElement;
const ctx = ui.getContext('2d')!;
const gfx = new StageGL(glCanvas);

let W = 1;
let H = 1;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  gfx.resize(W, H, dpr);
  ui.width = Math.round(W * dpr);
  ui.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function layout() {
  const slot = W / ORDER.length;
  const floorY = H * 0.82;
  const base = Math.min((slot * 0.92) / 205, (H * 0.15) / 236);
  return { slot, floorY, horizon: H * 0.68, base, x: (i: number) => slot * (i + 0.5) };
}

// ---------- touch ----------
let tapped = false;
let holding: { id: number; x0: number; x: number; y: number } | null = null;
let lastTouch = -1e9;
let userRich = 0;

window.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('#pick, #restart')) return;
  if (!tapped) {
    tapped = true;
    void hub.unlock();
    void navigator.wakeLock?.request('screen').catch(() => {});
    if (soundReady) engine?.begin();
  }
  holding = { id: e.pointerId, x0: e.clientX, x: e.clientX, y: e.clientY };
  lastTouch = performance.now();
});
window.addEventListener('pointermove', (e) => {
  if (!holding || e.pointerId !== holding.id) return;
  holding.x = e.clientX;
  holding.y = e.clientY;
  lastTouch = performance.now();
});
const release = (e: PointerEvent) => {
  if (holding && e.pointerId === holding.id) holding = null;
  lastTouch = performance.now();
};
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);

// ---------- characters ----------
interface Anim { stretch: number; vel: number; open: number; glow: number; blinkAt: number; phase: number }
const anim: Anim[] = ORDER.map((_, i) => ({
  stretch: 1, vel: 0, open: 0, glow: 0, blinkAt: performance.now() + 800 + Math.random() * 3000, phase: i * 1.9,
}));
let arts: Awaited<ReturnType<StageGL['load']>> = [];
gfx.load(ORDER.map((k) => ART[k])).then(
  (a) => (arts = a),
  (e) => console.error('character art failed to load', e),
);

const RANGE = 1.9; // stretch from the lowest to the highest note
function stretchFor(g: GroupDef, note: number) {
  const n = g.notes.length;
  const k = Math.max(0, g.notes.indexOf(note));
  return n > 1 ? 1 + (k / (n - 1)) * RANGE : 1 + RANGE / 2;
}
function heightPx(i: number, L: ReturnType<typeof layout>) {
  return (arts[i]?.heightO ?? 200) * L.base * ART[ORDER[i]].scale;
}

interface Spark { x: number; y: number; vx: number; vy: number; life: number }
const sparks: Spark[] = [];

// ?pass=3 starts on the 3rd pass (to check the sideways part without waiting)
let t0 = performance.now() - Math.max(0, (Number(params.get('pass')) || 1) - 1) * TOTAL * 1000;
document.getElementById('restart')!.onclick = () => {
  t0 = performance.now();
  sparks.length = 0;
};
let last = t0;
setGroup(me);

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  const T = (now - t0) / 1000; // song time
  const L = layout();
  const step = stepAt(T);
  const ease = (cur: number, target: number, speed: number) => cur + (target - cur) * Math.min(1, dt * speed);

  const myH = heightPx(me, L);
  const yFor = (s: number) => L.floorY - myH * s;
  const targetY = (tau: number) => yFor(blended(tau, (i) => stretchFor(group, STEPS[i].notes[group.id])));
  const richAt = (tau: number) => easeCos((tau + LEAD - RICH_FROM * TOTAL + HALF) / (2 * HALF));

  // who drives my character: the finger, or (when idle) a ghost hand showing how it works
  const ghost = !holding && now - lastTouch > 3500;
  let wantStretch = 1;
  let wantRich = 0;
  if (holding) {
    const y = Math.min(yFor(1) + 12, Math.max(yFor(1 + RANGE) - 30, holding.y));
    wantStretch = (L.floorY - y) / myH;
    wantRich = Math.min(1, Math.abs(holding.x - holding.x0) / (W * 0.22));
  } else if (ghost) {
    wantStretch = (L.floorY - targetY(T)) / myH;
    wantRich = richAt(T) * 0.85;
  }
  userRich = ease(userRich, wantRich, 6);

  // sound: nearest note to where the head is
  if (engine) {
    let note: number | null = null;
    if (holding) {
      let best = Infinity;
      for (const n of group.notes) {
        const d = Math.abs(stretchFor(group, n) - wantStretch);
        if (d < best) (best = d), (note = n);
      }
    }
    engine.set({ note, rich: userRich });
  }

  const chars: CharDraw[] = [];
  const spots: Spot[] = [];
  ORDER.forEach((key, i) => {
    const a = anim[i];
    const scale = L.base * ART[key].scale;
    let target = 1;
    let lit = 0.55;
    let intensity = 0.22;
    if (i === LEON) {
      target = 1 + 0.025 * Math.sin(t * 1.3);
      a.open = 0;
      lit = 0.4;
      intensity = 0.12;
    } else if (i === me) {
      const active = holding || ghost;
      target = active ? wantStretch : 1 + 0.015 * Math.sin(t * 2);
      a.open = ease(a.open, active ? 0.75 + 0.1 * Math.sin(t * 7) : 0, 10);
      a.glow = ease(a.glow, active ? userRich : 0, 5);
      lit = 1;
      intensity = active ? 1 : 0.7;
    } else {
      // the other teams, singing their own guide notes
      const g = GROUPS[i];
      target = stretchFor(g, STEPS[step].notes[g.id]) * 0.85 + 0.15 + 0.012 * Math.sin(t * 2.1 + a.phase);
      a.open = ease(a.open, 0.45 + 0.08 * Math.sin(t * 6 + a.phase), 6);
      a.glow = ease(a.glow, richAt(T) * 0.35, 3);
    }
    const stiff = i === me && holding ? 260 : 140;
    a.vel += (target - a.stretch) * stiff * dt;
    a.vel *= Math.exp(-(i === me && holding ? 16 : 9) * dt);
    a.stretch += a.vel * dt;

    let blink = 0;
    if (i === LEON) blink = 1;
    else {
      const since = now - a.blinkAt;
      if (since > 0) blink = Math.max(0, 1 - Math.abs(since - 70) / 70);
      if (since > 140) a.blinkAt = now + 2200 + Math.random() * 3800;
    }
    const x = L.x(i);
    const width = arts[i] ? arts[i].widthO * scale : 100;
    chars.push({ x, y: L.floorY, scale, stretch: a.stretch, sway: Math.sin(t * 1.1 + a.phase) * (0.3 + a.open * 0.4), open: a.open, blink, glow: a.glow, lit });
    spots.push({ x, intensity, color: ART[key].light, width: width * 0.62, shadow: (width * 0.45) / Math.sqrt(a.stretch) });
  });
  gfx.render(t, { chars, spots, horizon: L.horizon, floorY: L.floorY, flash: 0 });

  // ---------- overlay ----------
  ctx.clearRect(0, 0, W, H);
  const font = (w: number, px: number) => `${w} ${Math.round(px)}px -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`;
  const nowX = L.x(me);
  const headY = yFor(anim[me].stretch);
  const ringY = targetY(T);
  const u = W / 390; // design unit

  drawRibbon(T, t, nowX, targetY, richAt, u);

  // the ring at "now": where your head should be
  const active = holding || ghost;
  const match = active && Math.abs(headY - ringY) < 14 * u;
  const pulse = 1 + 0.08 * Math.sin(t * 2 * Math.PI * (BPM / 60));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const ringR = 15 * u * pulse;
  const glowG = ctx.createRadialGradient(nowX, ringY, 0, nowX, ringY, ringR * 3);
  glowG.addColorStop(0, match ? 'rgba(255,211,107,0.55)' : 'rgba(220,200,255,0.25)');
  glowG.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glowG;
  ctx.beginPath();
  ctx.arc(nowX, ringY, ringR * 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 2.5 * u;
  ctx.strokeStyle = match ? '#ffd36b' : 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(nowX, ringY, ringR, 0, Math.PI * 2);
  ctx.stroke();

  if (match && Math.random() < dt * 40) {
    sparks.push({ x: nowX + (Math.random() - 0.5) * 30 * u, y: ringY, vx: (Math.random() - 0.5) * 40, vy: -40 - Math.random() * 60, life: 1 });
  }
  for (let k = sparks.length - 1; k >= 0; k--) {
    const s = sparks[k];
    s.life -= dt * 1.4;
    if (s.life <= 0) {
      sparks.splice(k, 1);
      continue;
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    ctx.fillStyle = `rgba(255,225,150,${s.life})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 2.2 * u * s.life + 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // ghost finger
  if (ghost) {
    const fx = nowX + userRich * 34 * u;
    const fy = ringY + 4 * u;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.arc(fx, fy, 22 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // sideways nudge, shown a moment before the rich part starts
  const richSoon = Math.max(richAt(T), richAt(T + 1.2));
  if (active && richSoon > 0.5 && userRich < 0.6) {
    const a = Math.min(1, (richSoon - 0.5) * 2) * (1 - userRich / 0.6);
    const slide = ((t * 0.9) % 1) * 18 * u;
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffd36b';
    ctx.textAlign = 'left';
    ctx.font = font(900, 22 * u);
    ctx.fillText('›', nowX + 26 * u + slide, ringY + 8 * u);
    ctx.fillText('›', nowX + 38 * u + slide, ringY + 8 * u);
    ctx.font = font(800, 13 * u);
    ctx.fillText('옆으로 밀면 더 풍성하게', nowX + 24 * u, ringY + 34 * u);
    ctx.globalAlpha = 1;
  }

  // header
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.font = font(800, 15 * u);
  ctx.fillText(`${group.character} · ${group.part}`, 16 * u, Math.max(30 * u, 26));
  ctx.textAlign = 'center';
  // where we are in the 8-bar loop: one segment per chord (width = its beats), filling as it plays
  const loop = Math.floor(T / TOTAL);
  const richNow = loop >= RICH_FROM;
  const barW = Math.min(W * 0.66, 300 * u);
  const bx = (W - barW) / 2;
  const by = H * 0.1;
  const gap = 3 * u;
  const inLoop = mod(T, TOTAL);
  STEPS.forEach((_, i) => {
    const x = bx + (STARTS[i] / TOTAL) * barW;
    const w = (BEATS[i] * BEAT * barW) / TOTAL - gap;
    const fill = Math.min(1, Math.max(0, (inLoop - STARTS[i]) / (BEATS[i] * BEAT)));
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.roundRect(x, by, w, 6 * u, 3 * u);
    ctx.fill();
    if (fill > 0) {
      ctx.fillStyle = richNow ? '#ffd36b' : i === step ? '#fff' : 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.roundRect(x, by, Math.max(6 * u, w * fill), 6 * u, 3 * u);
      ctx.fill();
    }
  });
  // beat dots (fixed tempo)
  const [, start] = bounds(T);
  const beatsIn = BEATS[step];
  const beatNow = Math.floor((T - start) / BEAT);
  for (let b = 0; b < beatsIn; b++) {
    ctx.beginPath();
    ctx.arc(W / 2 + (b - (beatsIn - 1) / 2) * 16 * u, by + 24 * u, (b === beatNow ? 4.5 : 3) * u, 0, Math.PI * 2);
    ctx.fillStyle = b <= beatNow ? (richNow ? '#ffd36b' : '#fff') : 'rgba(255,255,255,0.25)';
    ctx.fill();
  }
  ctx.font = font(700, 13 * u);
  ctx.fillStyle = 'rgba(230,220,255,0.75)';
  ctx.fillText(`${loop + 1}번째 반복`, W / 2, by - 12 * u);
  // announce the sideways part during the last bars before it starts, and as it starts
  const toRich = RICH_FROM * TOTAL - T;
  if ((toRich > 0 && toRich < BEAT * 8) || (toRich <= 0 && toRich > -BEAT * 8)) {
    const blink = toRich > 0 ? 0.6 + 0.4 * Math.sin(t * 2 * Math.PI * (BPM / 60)) : 1;
    ctx.globalAlpha = blink;
    ctx.fillStyle = '#ffd36b';
    ctx.font = font(900, 19 * u);
    ctx.fillText(toRich > 0 ? '다음 반복부터 옆으로도 밀어봐요' : '이제 옆으로 밀어서 더 풍성하게!', W / 2, by + 62 * u);
    ctx.font = font(900, 22 * u);
    const sl = ((t * 0.9) % 1) * 16 * u;
    ctx.fillText('› › ›', W / 2 + sl - 8 * u, by + 90 * u);
    ctx.globalAlpha = 1;
  }

  // names
  ORDER.forEach((key, i) => {
    const x = L.x(i);
    const y = L.floorY + H * 0.06;
    ctx.font = font(800, Math.min(15 * u, L.slot * 0.16));
    ctx.fillStyle = i === me ? '#fff' : 'rgba(255,255,255,0.45)';
    ctx.fillText(key, x, y);
    if (i === me) {
      ctx.fillStyle = '#ffd36b';
      ctx.font = font(900, 12 * u);
      ctx.fillText('▲ 나', x, y + 18 * u);
    }
  });

  // first-time hint
  if (!holding) {
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = font(800, 16 * u);
    const hy = L.floorY + H * 0.06 + 46 * u;
    ctx.fillText(`내 캐릭터를 꾹 누른 채로 빛나는 선을 따라가요`, W / 2, Math.min(H - 34 * u, hy));
    if (!tapped) {
      ctx.fillStyle = 'rgba(255,214,110,0.85)';
      ctx.font = font(700, 13 * u);
      ctx.fillText('🔊 무음 모드를 끄고 소리를 키워 주세요', W / 2, Math.min(H - 12 * u, hy + 22 * u));
    }
  }
}

/** The guide: a bundle of long, slow sine strands braided around the melody line. */
function drawRibbon(
  T: number,
  t: number,
  nowX: number,
  targetY: (tau: number) => number,
  richAt: (tau: number) => number,
  u: number,
) {
  const pxPerSec = W * 0.17;
  const lambda = W * 0.55; // long wavelength → slow, graceful swells
  const x0 = nowX - W * 0.3;
  const x1 = W + 10;
  const STEP_PX = 3;
  const n = Math.ceil((x1 - x0) / STEP_PX) + 1;
  const xs = new Float32Array(n);
  const cs = new Float32Array(n);
  const rs = new Float32Array(n);
  const env = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const x = x0 + k * STEP_PX;
    const tau = T + (x - nowX) / pxPerSec;
    xs[k] = x;
    cs[k] = targetY(tau);
    rs[k] = richAt(tau);
    const d = (x - nowX) / W;
    // pinch into a point at "now", open up toward the future
    env[k] = d >= 0 ? 0.18 + 0.82 * easeCos(d / 0.22) : 0.18 + 0.4 * easeCos(-d / 0.3);
  }

  // colour + fade along x, as one gradient shared by every strand
  const tint = ART[ORDER[me]].light.map((c) => Math.round(150 + c * 105));
  const grad = ctx.createLinearGradient(x0, 0, x1, 0);
  for (let s = 0; s <= 12; s++) {
    const f = s / 12;
    const x = x0 + f * (x1 - x0);
    const k = Math.min(n - 1, Math.round((x - x0) / STEP_PX));
    const d = (x - nowX) / W;
    const alpha = d < 0 ? Math.max(0, 1 + d / 0.3) * 0.55 : Math.min(1, (1 - f) * 6);
    const r = rs[k];
    const col = [0, 1, 2].map((c) => Math.round(tint[c] + ([255, 211, 107][c] - tint[c]) * r));
    grad.addColorStop(f, `rgba(${col[0]},${col[1]},${col[2]},${alpha.toFixed(3)})`);
  }

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = grad;

  // soft glow along the melody line itself
  for (const [w, a] of [[22, 0.07], [10, 0.12], [3.5, 0.35]] as const) {
    ctx.globalAlpha = a;
    ctx.lineWidth = w * u;
    ctx.beginPath();
    for (let k = 0; k < n; k++) (k ? ctx.lineTo : ctx.moveTo).call(ctx, xs[k], cs[k]);
    ctx.stroke();
  }

  // braided strands
  const STRANDS = 6;
  for (let s = 0; s < STRANDS; s++) {
    const phase = s * 1.05;
    const ampS = 0.45 + 0.55 * (((s * 0.618) % 1) * 0.7 + 0.3);
    const drift = t * (s % 2 ? 0.55 : -0.4);
    ctx.globalAlpha = 0.55 + 0.35 * ((s * 0.37) % 1);
    ctx.lineWidth = (1.1 + 0.9 * ((s * 0.53) % 1)) * u;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const world = (T + (xs[k] - nowX) / pxPerSec) * pxPerSec;
      const amp = (12 + 20 * rs[k] + (xs[k] > nowX - 4 && xs[k] < nowX + W * 0.25 ? userRich * 8 : 0)) * u * env[k] * ampS;
      const y =
        cs[k] +
        amp * Math.sin((2 * Math.PI * world) / lambda + phase + drift) +
        amp * 0.28 * Math.sin((4 * Math.PI * world) / lambda + phase * 2.1 - drift * 0.7);
      (k ? ctx.lineTo : ctx.moveTo).call(ctx, xs[k], y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // beads + note names where the melody moves
  const first = Math.floor((T - 1) / TOTAL) * TOTAL;
  ctx.textAlign = 'center';
  for (let c = first; c < T + (x1 - nowX) / pxPerSec + TOTAL; c += TOTAL) {
    STEPS.forEach((st, i) => {
      const prev = STEPS[mod(i - 1, STEPS.length)].notes[group.id];
      const note = st.notes[group.id];
      if (note === prev) return;
      const tau = c + STARTS[i] + 0.25;
      const x = nowX + (tau - T) * pxPerSec;
      if (x < nowX + 8 || x > W - 6) return;
      const y = targetY(tau);
      const fade = Math.min(1, (W - x) / (W * 0.12)) * Math.min(1, (x - nowX) / (W * 0.08));
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x, y, 3.2 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
  }
}

requestAnimationFrame(frame);
