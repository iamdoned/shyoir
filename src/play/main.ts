import './style.css';
import { connect } from '../common/net.ts';
import { drawCharacter, type Kind } from '../common/character.ts';
import { GROUPS, STEPS, noteName, type GroupDef } from '../shared/score.ts';
import { AudioHub, ChoirEngine } from './audio.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pad = $<HTMLCanvasElement>('pad');
const ctx = pad.getContext('2d')!;

// ?g=1..3 forces a group (for testing); otherwise the server balances groups.
const forced = Number(new URLSearchParams(location.search).get('g'));
const forcedGroup = forced >= 1 && forced <= GROUPS.length ? forced - 1 : undefined;

let group: GroupDef | null = null;
let engine: ChoirEngine | null = null;
let stepIndex = 0;
let auto = false;
/** The helper can switch groups off (teaching one part at a time); then this phone stays silent. */
let myTurn = true;
let groupsActive: boolean[] | null = null;

// touch state
let pointerId: number | null = null;
let fingerX = 0;
let fingerY = 0;
let bandIndex = -1; // index into group.notes (0 = lowest)
let rich = 0;

const TOP = 64;
const BOTTOM = 96;
const HYSTERESIS = 0.15;

// ---------- network ----------
const net = connect(
  'play',
  (msg) => {
    if (msg.t === 'welcome' && msg.group !== null) setGroup(GROUPS[msg.group]);
    if (msg.t === 'step') stepIndex = msg.index;
    if (msg.t === 'groups') {
      groupsActive = msg.active;
      updateTurn();
    }
  },
  (ok) => $('conn').classList.toggle('on', ok),
  forcedGroup,
);

let lastSent = { note: null as number | null, rich: -1, auto: false, at: 0 };
function currentNote(): number | null {
  if (!group || pointerId === null || !myTurn) return null;
  if (auto) return guideNote();
  return bandIndex >= 0 ? group.notes[bandIndex] : null;
}
function guideNote(): number | null {
  return group ? (STEPS[stepIndex].notes[group.id] ?? null) : null;
}
function pushState(force = false) {
  const note = currentNote();
  engine?.set({ note, rich });
  const now = performance.now();
  const changed = note !== lastSent.note || auto !== lastSent.auto || Math.abs(rich - lastSent.rich) > 0.05;
  if (force || (changed && now - lastSent.at > 66) || (note !== lastSent.note)) {
    net.send({ t: 'input', note, rich, auto });
    lastSent = { note, rich, auto, at: now };
  }
}
// keep the server in sync even if a throttled update was dropped
setInterval(() => pushState(true), 1000);

function updateTurn() {
  myTurn = !group || !groupsActive || groupsActive[group.id] === true;
  pushState(true);
}

// ---------- group + audio (no start screen: sound loads right away, the first tap unlocks it) ----------
const hub = new AudioHub();
hub.unlockOnAnyTap();
let loadText = '서버 연결 중…';

function setGroup(g: GroupDef) {
  if (group?.id === g.id) return;
  group = g;
  document.documentElement.style.setProperty('--group', g.color);
  document.documentElement.style.setProperty('--group-dark', g.colorDark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', g.colorDark);
  $('who').textContent = `${g.character} · ${g.part}`;
  updateTurn();
  engine?.stop();
  const e = new ChoirEngine(hub, g.notes, g.rich);
  engine = e;
  loadText = '소리 불러오는 중…';
  e.load((n, total) => (loadText = `소리 불러오는 중 ${n}/${total}`)).then(
    () => (loadText = ''),
    (err) => {
      console.error(err);
      loadText = '소리를 불러오지 못했어요. 새로고침 해주세요.';
    },
  );
}

// ---------- auto toggle ----------
$('auto').addEventListener('click', () => {
  auto = !auto;
  $('auto').setAttribute('aria-pressed', String(auto));
  pushState(true);
});

// ---------- wake lock ----------
let wakeLock: { release(): Promise<void> } | null = null;
async function keepAwake() {
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (wl) wakeLock = await wl.request('screen');
  } catch {
    /* not available on plain http; fine */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && engine?.playing && !wakeLock) void keepAwake();
});

// ---------- touch ----------
function layout() {
  const w = pad.clientWidth;
  const h = pad.clientHeight;
  const n = group?.notes.length ?? 1;
  return { w, h, top: TOP, bandH: (h - TOP - BOTTOM) / n, n };
}
/** Band from top (highest note) → index into notes (0 = lowest). */
function bandAt(y: number): number {
  const { top, bandH, n } = layout();
  const fromTop = Math.max(0, Math.min(n - 1, Math.floor((y - top) / bandH)));
  return n - 1 - fromTop;
}
function updateFinger(x: number, y: number) {
  fingerX = x;
  fingerY = y;
  const { w, top, bandH, n } = layout();
  if (bandIndex < 0) bandIndex = bandAt(y);
  else {
    // only leave the current band once clearly past its edge
    const fromTop = n - 1 - bandIndex;
    const y0 = top + fromTop * bandH - bandH * HYSTERESIS;
    const y1 = top + (fromTop + 1) * bandH + bandH * HYSTERESIS;
    if (y < y0 || y > y1) bandIndex = bandAt(y);
  }
  rich = Math.max(0, Math.min(1, (x / w - 0.4) / 0.45));
  pushState();
}

pad.addEventListener('pointerdown', (e) => {
  if (pointerId !== null || !engine?.loaded) return;
  if (!engine.playing) {
    void hub.unlock();
    engine.begin();
    void keepAwake();
  }
  pointerId = e.pointerId;
  try {
    pad.setPointerCapture(e.pointerId);
  } catch {
    /* synthetic / already-released pointer */
  }
  bandIndex = -1;
  updateFinger(e.clientX, e.clientY);
});
pad.addEventListener('pointermove', (e) => {
  if (e.pointerId === pointerId) updateFinger(e.clientX, e.clientY);
});
const release = (e: PointerEvent) => {
  if (e.pointerId !== pointerId) return;
  pointerId = null;
  bandIndex = -1;
  pushState(true);
};
pad.addEventListener('pointerup', release);
pad.addEventListener('pointercancel', release);
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- render ----------
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  pad.width = Math.round(pad.clientWidth * dpr);
  pad.height = Math.round(pad.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function frame(t: number) {
  requestAnimationFrame(frame);
  const { w, h, top, bandH, n } = layout();
  ctx.clearRect(0, 0, w, h);
  if (!group) return;
  const step = STEPS[stepIndex];
  const guide = guideNote();
  const touching = pointerId !== null;
  const sung = currentNote();

  // background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, group.color);
  bg.addColorStop(1, group.colorDark);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // rich zone (right side)
  const rz = ctx.createLinearGradient(w * 0.4, 0, w, 0);
  const hintPulse = step.richHint ? 0.1 + 0.08 * Math.sin(t / 300) : 0.05;
  rz.addColorStop(0, 'rgba(255,255,255,0)');
  rz.addColorStop(1, `rgba(255,240,180,${hintPulse + 0.25 * rich * (touching ? 1 : 0)})`);
  ctx.fillStyle = rz;
  ctx.fillRect(0, top, w, h - top - BOTTOM);

  // bands
  for (let i = 0; i < n; i++) {
    const noteIdx = n - 1 - i;
    const note = group.notes[noteIdx];
    const y = top + i * bandH;
    const isGuide = note === guide;
    const isSung = touching && note === sung;

    if (isGuide) {
      ctx.fillStyle = `rgba(255,255,255,${0.16 + 0.06 * Math.sin(t / 250)})`;
      ctx.fillRect(0, y, w, bandH);
    }
    if (isSung) {
      ctx.strokeStyle = isGuide ? '#ffe066' : 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, y + 4, w - 8, bandH - 8);
    }
    if (i > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // note label
    ctx.fillStyle = `rgba(255,255,255,${isGuide ? 0.95 : 0.4})`;
    ctx.font = `800 ${Math.min(56, bandH * 0.42)}px system-ui`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText(noteName(note, false), w - 20, y + bandH / 2);

    // guide marker: the group's character sitting in the target band
    if (isGuide) {
      const size = Math.min(bandH * 0.62, 120);
      const bob = Math.sin(t / 220) * 3;
      drawCharacter(ctx, {
        x: 24 + size * 0.6, ground: y + bandH / 2 + size * 0.48 + bob, size,
        color: group.color, colorDark: group.colorDark, kind: group.character as Kind,
        mouth: 0.35 + 0.25 * Math.sin(t / 180), stretch: 1, blink: (t % 3200) < 120 ? 1 : 0,
      });
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.font = `700 ${Math.min(20, bandH * 0.16)}px system-ui`;
      ctx.fillText(isSung ? '좋아요! ✨' : '여기로!', 24 + size * 1.3, y + bandH / 2);
    }
  }

  // rich hint
  if (step.richHint) {
    const ax = w * 0.62 + ((t / 8) % 40);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.textAlign = 'center';
    ctx.font = '700 15px system-ui';
    ctx.fillText('옆으로 밀면 더 풍성하게  →', w * 0.66, top + 18);
    ctx.globalAlpha = 0.5;
    ctx.fillText('→', ax, top + 40);
    ctx.globalAlpha = 1;
  }

  // before the first tap: tell people to tap (and turn the sound up)
  if (!engine?.playing || !hub.running) {
    if (!touching) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      const ready = !!engine?.loaded;
      ctx.globalAlpha = ready ? 0.85 + 0.15 * Math.sin(t / 300) : 0.8;
      ctx.font = `800 ${Math.min(34, w * 0.08)}px system-ui`;
      ctx.fillText(ready ? '탭해서 시작 🔊' : loadText, w / 2, h * 0.46);
      ctx.globalAlpha = 0.8;
      ctx.font = `600 ${Math.min(16, w * 0.04)}px system-ui`;
      ctx.fillText('🔔 무음 모드를 끄고, 소리를 키워주세요', w / 2, h * 0.46 + 44);
      ctx.globalAlpha = 1;
    }
    if (!engine?.playing) return;
  }

  // switched off by the helper: wait for our turn
  if (!myTurn) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${Math.min(28, w * 0.07)}px system-ui`;
    ctx.fillText('지금은 다른 팀 차례예요', w / 2, h * 0.46);
    ctx.globalAlpha = 0.8;
    ctx.font = `600 ${Math.min(16, w * 0.042)}px system-ui`;
    ctx.fillText(`곧 ${group.character}(${group.part}) 팀 차례! 화면을 보고 기다려 주세요`, w / 2, h * 0.46 + 40);
    ctx.globalAlpha = 1;
    return;
  }

  // finger
  if (touching) {
    ctx.beginPath();
    ctx.arc(fingerX, fingerY, 40 + 14 * rich, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${0.18 + 0.15 * rich})`;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.stroke();
  } else if (engine) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.textAlign = 'center';
    ctx.font = '600 16px system-ui';
    ctx.fillText(auto ? '화면을 누르고 있으면 노래해요' : '화면을 누른 채로 위아래로 움직여보세요', w / 2, h - BOTTOM - 16);
  }
}
requestAnimationFrame(frame);
