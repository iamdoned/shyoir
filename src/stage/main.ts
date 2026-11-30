// Main screen: four characters that lead the crowd (Blob Opera–style), driven by the helper.
import QRCode from 'qrcode';
import { connect } from '../common/net.ts';
import { mountControls } from '../common/controls.ts';
import { drawCharacter, type Kind } from '../common/character.ts';
import { EXTRA_CHARACTER, GROUPS, STEPS, noteName } from '../shared/score.ts';
import type { GroupCrowd } from '../shared/protocol.ts';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const dock = document.getElementById('dock')!;
const join = document.getElementById('join')!;
const toggles = document.getElementById('toggles')!;

let stepIndex = 0;
let crowd: GroupCrowd[] = GROUPS.map(() => ({ members: 0, singing: 0, notes: {}, rich: 0 }));
let total = 0;

// ---------- controls ----------
const controls = mountControls(dock, (i) => net.send({ t: 'step', index: i }));
const net = connect('stage', (msg) => {
  if (msg.t === 'step') {
    stepIndex = msg.index;
    controls.setStep(msg.index);
    stepChangedAt = performance.now();
  }
  if (msg.t === 'crowd') {
    crowd = msg.groups;
    total = msg.total;
    controls.setCrowd(msg.groups, msg.total);
  }
});
let stepChangedAt = 0;

const params = new URLSearchParams(location.search);
if (params.has('controls')) dock.classList.remove('hidden');
const toggleDock = () => dock.classList.toggle('hidden');
const toggleQR = () => join.classList.toggle('hidden');
const toggleFull = () =>
  document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.();
document.getElementById('t-controls')!.onclick = toggleDock;
document.getElementById('t-qr')!.onclick = toggleQR;
document.getElementById('t-full')!.onclick = toggleFull;
window.addEventListener('keydown', (e) => {
  if (e.key === 'c' || e.key === 'C') toggleDock();
  if (e.key === 'q' || e.key === 'Q') toggleQR();
  if (e.key === 'f' || e.key === 'F') toggleFull();
});
let hideTimer = 0;
window.addEventListener('pointermove', () => {
  toggles.classList.add('show');
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => toggles.classList.remove('show'), 2000);
});

// ---------- join QR ----------
async function setupJoin() {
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

// ---------- scene ----------
interface Anim {
  stretch: number;
  mouth: number;
  glow: number;
  ratio: number;
  blinkAt: number;
}
const anim: Anim[] = [...GROUPS, EXTRA_CHARACTER].map(() => ({
  stretch: 1, mouth: 0.3, glow: 0, ratio: 0, blinkAt: performance.now() + Math.random() * 3000,
}));

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(t: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const step = STEPS[stepIndex];
  const ease = (cur: number, target: number, speed: number) => cur + (target - cur) * Math.min(1, dt * speed);

  // backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#fff7ec');
  bg.addColorStop(1, '#f6dcc0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const ground = h * 0.74;
  ctx.fillStyle = '#efcfae';
  ctx.beginPath();
  ctx.ellipse(w / 2, ground + h * 0.06, w * 0.62, h * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();

  // header: chord + progress
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#2b2118';
  const flash = Math.max(0, 1 - (t - stepChangedAt) / 500);
  ctx.font = `900 ${Math.round(h * 0.075 * (1 + flash * 0.12))}px -apple-system, system-ui`;
  ctx.fillText(step.label, w / 2, h * 0.11);
  ctx.font = `600 ${Math.round(h * 0.024)}px -apple-system, system-ui`;
  ctx.fillStyle = '#8a7560';
  ctx.fillText(`${step.bar}마디 · 지금 ${total}명 함께 노래 중`, w / 2, h * 0.155);
  const dots = STEPS.length;
  for (let i = 0; i < dots; i++) {
    ctx.beginPath();
    ctx.arc(w / 2 + (i - (dots - 1) / 2) * 22, h * 0.185, i === stepIndex ? 6 : 4, 0, Math.PI * 2);
    ctx.fillStyle = i === stepIndex ? '#ff8a3d' : '#dcc7b0';
    ctx.fill();
  }
  if (step.richHint) {
    ctx.font = `800 ${Math.round(h * 0.03)}px -apple-system, system-ui`;
    ctx.fillStyle = `rgba(208,138,0,${0.75 + 0.25 * Math.sin(t / 250)})`;
    ctx.fillText('✦ 손가락을 옆으로 밀면 더 풍성해져요 → ✦', w / 2, h * 0.235);
  }

  // characters
  const slots = GROUPS.length + 1;
  const size = Math.min(w / (slots + 0.8), h * 0.3);
  GROUPS.forEach((g, gi) => {
    const a = anim[gi];
    const c = crowd[gi] ?? { members: 0, singing: 0, notes: {}, rich: 0 };
    const guide = step.notes[g.id];
    const idx = Math.max(0, g.notes.indexOf(guide));
    const rel = g.notes.length > 1 ? idx / (g.notes.length - 1) : 0.5;
    a.stretch = ease(a.stretch, 0.92 + 0.26 * rel, 8);
    a.ratio = ease(a.ratio, c.members ? c.singing / c.members : 0, 4);
    a.mouth = ease(a.mouth, 0.3 + 0.6 * a.ratio + 0.08 * Math.sin(t / 160 + gi), 10);
    a.glow = ease(a.glow, c.singing ? c.rich : 0, 3);
    const blink = t > a.blinkAt ? 1 : 0;
    if (t > a.blinkAt + 130) a.blinkAt = t + 2500 + Math.random() * 3000;

    const x = (w / slots) * (gi + 0.5);
    const bounce = Math.sin(t / 300 + gi) * 3;
    drawCharacter(ctx, {
      x, ground: ground + bounce, size, color: g.color, colorDark: g.colorDark, kind: g.character as Kind,
      mouth: a.mouth, stretch: a.stretch, blink, glow: a.glow, look: Math.sin(t / 1800 + gi) * 0.6,
    });

    // note bubble
    const headY = ground - size * 0.92 * a.stretch - size * 0.32;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.roundRect(x - 44, headY - 54, 88, 48, 16);
    ctx.fill();
    ctx.fillStyle = g.colorDark;
    ctx.font = `900 30px -apple-system, system-ui`;
    ctx.textAlign = 'center';
    ctx.fillText(noteName(guide, false), x, headY - 19);

    // crowd chips under the name: how many are on each note (guide note highlighted)
    const chipW = size * 0.3;
    const chipH = size * 0.13;
    const chipsY = ground + size * 0.52;
    g.notes.forEach((n, ni) => {
      const cx = x + (ni - (g.notes.length - 1) / 2) * (chipW + 6);
      const isGuide = n === guide;
      ctx.fillStyle = isGuide ? g.color : 'rgba(80,60,40,0.1)';
      ctx.beginPath();
      ctx.roundRect(cx - chipW / 2, chipsY, chipW, chipH, chipH / 2);
      ctx.fill();
      ctx.fillStyle = isGuide ? '#fff' : '#8a7560';
      ctx.font = `700 ${Math.round(chipH * 0.55)}px -apple-system, system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText(`${noteName(n, false)} ${c.notes[n] ?? 0}`, cx, chipsY + chipH * 0.7);
    });

    // name + count
    ctx.textAlign = 'center';
    ctx.fillStyle = '#2b2118';
    ctx.font = `800 ${Math.round(size * 0.13)}px -apple-system, system-ui`;
    ctx.fillText(g.character, x, ground + size * 0.3);
    ctx.fillStyle = '#8a7560';
    ctx.font = `600 ${Math.round(size * 0.09)}px -apple-system, system-ui`;
    ctx.fillText(`${c.singing} / ${c.members}명`, x, ground + size * 0.43);
  });

  // fourth character: on stage, waiting for its part
  const lx = (w / slots) * (GROUPS.length + 0.5);
  drawCharacter(ctx, {
    x: lx, ground: ground + Math.sin(t / 900) * 2, size: size * 0.72, color: EXTRA_CHARACTER.color,
    colorDark: EXTRA_CHARACTER.colorDark, kind: EXTRA_CHARACTER.character as Kind,
    mouth: 0, stretch: 1 + Math.sin(t / 900) * 0.02, blink: 0, sleep: 1,
  });
  ctx.fillStyle = '#2b2118';
  ctx.font = `800 ${Math.round(size * 0.13)}px -apple-system, system-ui`;
  ctx.fillText(EXTRA_CHARACTER.character, lx, ground + size * 0.3);
  ctx.fillStyle = '#8a7560';
  ctx.font = `600 ${Math.round(size * 0.09)}px -apple-system, system-ui`;
  ctx.fillText('곧 등장!', lx, ground + size * 0.43);
}
requestAnimationFrame(frame);
