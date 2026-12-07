// Main screen: KeKe · Tori · Bob · Leon side by side on a spotlit stage (Blob Opera–style).
// The characters are rendered in WebGL (src/common/gfx); text and numbers are drawn on a 2D overlay.
// ?demo        simulated crowd, no server (for previews / sharing)
// ?pixel       start in pixel-art mode (toggle with P)
// ?controls    show the helper controls on load (toggle with C)
import QRCode from 'qrcode';
import { connect } from '../common/net.ts';
import { mountControls } from '../common/controls.ts';
import { ART, type CharKey } from '../common/gfx/art.ts';
import { type CharDraw, type Spot } from '../common/gfx/stage-gl.ts';
import { createStage, type Stage } from '../common/gfx/stage-2d.ts';
import { EXTRA_CHARACTER, GROUPS, PRACTICE_ORDER, STAGE_COLUMN, STEPS, noteName } from '../shared/score.ts';
import type { GroupCrowd } from '../shared/protocol.ts';

// slot i = GROUPS[i] for i < 3, then Leon; STAGE_COLUMN says where each slot stands
const ORDER: CharKey[] = [...GROUPS.map((g) => g.character as CharKey), EXTRA_CHARACTER.character as CharKey];
const LEON = 3;

const glCanvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLCanvasElement;
const ctx = ui.getContext('2d')!;
const dock = document.getElementById('dock')!;
const join = document.getElementById('join')!;
const toggles = document.getElementById('toggles')!;

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo') || import.meta.env.MODE === 'demo';

let stepIndex = 0;
let stepChangedAt = -1e9;
let crowd: GroupCrowd[] = GROUPS.map(() => ({ members: 0, singing: 0, notes: {}, rich: 0 }));
let total = 0;
let active = GROUPS.map(() => true);
let activeChangedAt = -1e9;

// ---------- network / controls ----------
function onStep(i: number) {
  if (i !== stepIndex) {
    stepChangedAt = performance.now();
    anim.forEach((a, k) => k !== LEON && (a.vel += 1.6));
  }
  stepIndex = i;
  controls.setStep(i);
}
const net = DEMO
  ? null
  : connect('stage', (msg) => {
      if (msg.t === 'step') onStep(msg.index);
      if (msg.t === 'groups') onActive(msg.active);
      if (msg.t === 'crowd') {
        crowd = msg.groups;
        total = msg.total;
        controls.setCrowd(msg.groups, msg.total);
      }
    });
function onActive(a: boolean[]) {
  const next = GROUPS.map((_, i) => a[i] === true);
  if (next.some((on, i) => on && !active[i])) {
    activeChangedAt = performance.now();
    next.forEach((on, i) => on && !active[i] && (anim[i].vel += 2.2)); // newly on: hop
  }
  active = next;
  controls.setActive(active);
}
const controls = mountControls(
  dock,
  (i) => (net ? net.send({ t: 'step', index: i }) : onStep(i)),
  (a) => (net ? net.send({ t: 'groups', active: a }) : onActive(a)),
);
controls.setActive(active);

if (params.has('controls')) dock.classList.remove('hidden');
const gfx = createStage(glCanvas);
gfx.pixel = params.has('pixel') ? 5 : 0;
const toggleDock = () => dock.classList.toggle('hidden');
const toggleQR = () => join.classList.toggle('hidden');
const toggleFull = () =>
  document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.();
const togglePixel = () => {
  gfx.pixel = gfx.pixel ? 0 : 5;
  document.body.classList.toggle('pixel', !!gfx.pixel);
  resize();
};
document.body.classList.toggle('pixel', !!gfx.pixel);
document.getElementById('t-controls')!.onclick = toggleDock;
document.getElementById('t-qr')!.onclick = toggleQR;
document.getElementById('t-full')!.onclick = toggleFull;
document.getElementById('t-pixel')!.onclick = togglePixel;
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'c') toggleDock();
  if (k === 'q') toggleQR();
  if (k === 'f') toggleFull();
  if (k === 'p') togglePixel();
});
let hideTimer = 0;
window.addEventListener('pointermove', () => {
  toggles.classList.add('show');
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => toggles.classList.remove('show'), 2000);
});

// ---------- join QR ----------
async function setupJoin() {
  if (DEMO) return join.classList.add('hidden');
  let origin = location.origin;
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    try {
      const { lan } = (await (await fetch('/api/info')).json()) as { lan: string[] };
      if (lan[0]) origin = `${location.protocol}//${lan[0]}${location.port ? `:${location.port}` : ''}`;
    } catch {
      /* keep localhost */
    }
  }
  const url = `${origin}/`;
  (document.getElementById('qr') as HTMLImageElement).src = await QRCode.toDataURL(url, { margin: 1, width: 240 });
  document.getElementById('join-url')!.textContent = url.replace(/^https?:\/\//, '');
}
void setupJoin();

// ---------- demo crowd ----------
if (DEMO) {
  const t0 = performance.now();
  setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    const step = STEPS[stepIndex];
    crowd = GROUPS.map((g, gi) => {
      const members = 28 + gi * 3;
      const singing = Math.round(members * (0.55 + 0.4 * Math.sin(t * 0.7 + gi * 1.7) ** 2));
      const guide = step.notes[g.id];
      const notes: Record<number, number> = {};
      g.notes.forEach((n) => (notes[n] = n === guide ? Math.round(singing * 0.8) : 0));
      const off = g.notes.find((n) => n !== guide);
      if (off !== undefined) notes[off] = singing - notes[guide];
      return { members, singing, notes, rich: step.richHint ? 0.4 + 0.4 * Math.sin(t + gi) ** 2 : 0.05 };
    });
    total = crowd.reduce((s, c) => s + c.members, 0);
    controls.setCrowd(crowd, total);
  }, 100);
  setInterval(() => onStep((stepIndex + 1) % STEPS.length), 3200);
}

// ---------- layout ----------
let W = 1;
let H = 1;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  gfx.resize(W, H, dpr);
  // in pixel mode the text is drawn at a lower resolution too
  const uiScale = gfx.pixel ? 0.5 : dpr;
  ui.width = Math.round(W * uiScale);
  ui.height = Math.round(H * uiScale);
  ctx.setTransform(uiScale, 0, 0, uiScale, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function layout() {
  const slot = W / ORDER.length;
  const floorY = H * 0.72;
  const base = Math.min((H * 0.34) / 236, (slot * 0.72) / 205);
  return { slot, floorY, horizon: H * 0.6, base, x: (i: number) => slot * (STAGE_COLUMN[i] + 0.5) };
}

// ---------- animation ----------
interface Anim {
  stretch: number;
  vel: number;
  open: number;
  ratio: number;
  glow: number;
  blinkAt: number;
  phase: number;
}
const anim: Anim[] = ORDER.map((_, i) => ({
  stretch: 1, vel: 0, open: 0, ratio: 0, glow: 0, blinkAt: performance.now() + 800 + Math.random() * 3000, phase: i * 1.9,
}));

let arts: Awaited<ReturnType<Stage['load']>> = [];
gfx.load(ORDER.map((k) => ART[k])).then(
  (a) => (arts = a),
  (e) => console.error('character art failed to load', e),
);

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  const L = layout();
  const step = STEPS[stepIndex];
  const ease = (cur: number, target: number, speed: number) => cur + (target - cur) * Math.min(1, dt * speed);
  const flash = Math.max(0, 1 - (now - stepChangedAt) / 600);

  const chars: CharDraw[] = [];
  const spots: Spot[] = [];
  ORDER.forEach((key, i) => {
    const a = anim[i];
    const art = arts[i];
    const scale = L.base * ART[key].scale;
    let target = 1;
    let lit = 1;
    let intensity = 0.3;
    if (i === LEON) {
      // waiting for its part: asleep, eyes shut, breathing
      target = 1 + 0.025 * Math.sin(t * 1.3);
      a.open = 0;
      a.glow = ease(a.glow, 0, 3);
      lit = 0.55;
      intensity = 0.22;
    } else {
      const g = GROUPS[i];
      const c = crowd[i];
      const on = active[i];
      const guide = step.notes[g.id];
      const rel = g.notes.length > 1 ? Math.max(0, g.notes.indexOf(guide)) / (g.notes.length - 1) : 0.5;
      a.ratio = ease(a.ratio, c.members ? c.singing / c.members : 0, 4);
      target = 0.94 + 0.3 * rel + 0.05 * a.ratio + 0.012 * Math.sin(t * 2.1 + a.phase);
      const singing = c.members > 0 && on;
      const wantOpen = singing ? (0.3 + 0.7 * a.ratio) * (0.88 + 0.12 * Math.sin(t * 7 + a.phase)) : 0;
      a.open = ease(a.open, wantOpen, 8);
      a.glow = ease(a.glow, c.singing ? c.rich : 0, 3);
      intensity = on ? 0.55 + 0.45 * a.ratio + flash * 0.3 : 0.12;
      lit = on ? 1 : 0.45;
      if (!on) target = 0.97 + 0.012 * Math.sin(t * 1.2 + a.phase);
    }
    // springy stretch (overshoots a little on every chord change)
    a.vel += (target - a.stretch) * 140 * dt;
    a.vel *= Math.exp(-9 * dt);
    a.stretch += a.vel * dt;

    let blink = 0;
    {
      const since = now - a.blinkAt;
      if (since > 0) blink = Math.max(0, 1 - Math.abs(since - 70) / 70);
      if (since > 140) a.blinkAt = now + 2200 + Math.random() * 3800;
    }

    const x = L.x(i);
    const width = art ? art.widthO * scale : 120;
    chars.push({
      x, y: L.floorY, scale, stretch: a.stretch, sway: Math.sin(t * 1.1 + a.phase) * (0.3 + a.open * 0.5),
      open: a.open, blink, glow: a.glow, lit,
    });
    spots.push({
      x, intensity, color: ART[key].light, width: width * 0.62, shadow: (width * 0.45) / Math.sqrt(a.stretch),
    });
  });

  gfx.render(t, { chars, spots, horizon: L.horizon, floorY: L.floorY, flash });
  drawUI(now, L, step);
}

function drawUI(now: number, L: ReturnType<typeof layout>, step: (typeof STEPS)[number]) {
  ctx.clearRect(0, 0, W, H);
  const font = (weight: number, px: number) => `${weight} ${Math.round(px)}px -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`;
  const flash = Math.max(0, 1 - (now - stepChangedAt) / 500);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // header
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fff';
  ctx.font = font(900, H * 0.085 * (1 + flash * 0.1));
  ctx.fillText(step.label, W / 2, H * 0.115);
  ctx.shadowBlur = 0;
  ctx.font = font(600, Math.min(H * 0.024, W * 0.034));
  ctx.fillStyle = 'rgba(230,220,255,0.75)';
  ctx.fillText(`${step.bar}마디 · 지금 ${total}명 함께 노래 중`, W / 2, H * 0.16);
  for (let i = 0; i < STEPS.length; i++) {
    ctx.beginPath();
    ctx.arc(W / 2 + (i - (STEPS.length - 1) / 2) * 22, H * 0.19, i === stepIndex ? 6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = i === stepIndex ? '#ffd36b' : 'rgba(255,255,255,0.25)';
    ctx.fill();
  }
  // banner: who is singing right now (teaching), otherwise the rich-layer nudge
  const singers = PRACTICE_ORDER.filter((gi) => active[gi]).map((gi) => GROUPS[gi]);
  let banner = step.richHint ? '✦ 손가락을 옆으로 밀면 더 풍성해져요 → ✦' : '';
  if (!singers.length) banner = '잠깐 쉬어요 — 곧 시작해요';
  else if (singers.length < GROUPS.length)
    banner = `지금은 ${singers.map((g) => `${g.character}(${g.part})`).join(' · ')} 팀! 화면을 누르고 있어요`;
  if (banner) {
    const pop = Math.max(0, 1 - (now - activeChangedAt) / 700);
    ctx.font = font(800, Math.min(H * 0.028, W * 0.036) * (1 + pop * 0.25));
    ctx.fillStyle = `rgba(255,214,110,${0.75 + 0.25 * Math.sin(now / 250)})`;
    ctx.fillText(banner, W / 2, H * 0.235);
  }

  ORDER.forEach((key, i) => {
    const x = L.x(i);
    const art = arts[i];
    const scale = L.base * ART[key].scale;
    const headY = L.floorY - (art ? art.heightO : 200) * scale * anim[i].stretch;
    const nameY = L.floorY + H * 0.07;

    ctx.fillStyle = '#fff';
    ctx.font = font(800, Math.min(H * 0.032, L.slot * 0.16));
    ctx.fillText(key, x, nameY);

    if (i === LEON) {
      ctx.fillStyle = 'rgba(220,240,200,0.7)';
      ctx.font = font(600, Math.min(H * 0.022, L.slot * 0.12));
      ctx.fillText('곧 등장!', x, nameY + H * 0.035);
      const z = (now / 1400) % 1;
      ctx.fillStyle = `rgba(255,255,255,${0.6 * (1 - z)})`;
      ctx.font = font(800, H * (0.022 + 0.012 * z));
      ctx.fillText('Z', x + L.slot * 0.18 + z * 20, headY + H * 0.02 - z * 40);
      return;
    }

    const g = GROUPS[i];
    const c = crowd[i];
    const guide = step.notes[g.id];

    if (!active[i]) {
      ctx.fillStyle = 'rgba(230,220,255,0.55)';
      ctx.font = font(700, Math.min(H * 0.022, L.slot * 0.12));
      ctx.fillText(`${g.part} · 대기 중`, x, nameY + H * 0.035);
      return;
    }

    // note bubble over the head
    const bw = Math.min(H * 0.085, L.slot * 0.62);
    const bh = Math.min(H * 0.058, L.slot * 0.42);
    const by = headY - bh - H * 0.03;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.roundRect(x - bw / 2, by, bw, bh, bh / 2.6);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 8, by + bh - 1);
    ctx.lineTo(x + 8, by + bh - 1);
    ctx.lineTo(x, by + bh + 9);
    ctx.fill();
    ctx.fillStyle = g.colorDark;
    ctx.font = font(900, bh * 0.62);
    ctx.fillText(noteName(guide, false), x, by + bh * 0.72);

    ctx.fillStyle = 'rgba(230,220,255,0.7)';
    ctx.font = font(600, Math.min(H * 0.022, L.slot * 0.12));
    ctx.fillText(`${c.singing} / ${c.members}명`, x, nameY + H * 0.035);

    // how many are on each note (guide highlighted)
    const chipW = Math.min(L.slot * 0.26, H * 0.11);
    const chipH = Math.min(H * 0.04, L.slot * 0.2);
    const chipY = nameY + H * 0.055;
    g.notes.forEach((n, ni) => {
      const cx = x + (ni - (g.notes.length - 1) / 2) * (chipW + 6);
      const isGuide = n === guide;
      ctx.fillStyle = isGuide ? g.color : 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.roundRect(cx - chipW / 2, chipY, chipW, chipH, chipH / 2);
      ctx.fill();
      ctx.fillStyle = isGuide ? (g.character === 'KeKe' ? '#3a2a00' : '#fff') : 'rgba(230,220,255,0.6)';
      ctx.font = font(700, Math.min(chipH * 0.55, chipW * 0.26));
      ctx.fillText(`${noteName(n, false)} ${c.notes[n] ?? 0}`, cx, chipY + chipH * 0.7);
    });
  });
}

requestAnimationFrame(frame);
