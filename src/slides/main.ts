// Stage slides (무대 슬라이드): run on the operator's laptop, mirrored to the monitor; someone from the
// event staff presses "next" (clicker / → / space). No server: the phones are free instruments and the
// room follows this screen.
// Same world as the phone: the spotlit stage with the four characters and the key-coloured melody lines,
// but built to be read from the back row.
//
// Keys: → Space PageDown Enter = next · ← PageUp = back · Home = first · F = fullscreen · B = black
// · N = cue for the operator. ?s=N opens slide N, ?qr=URL sets the QR target.
import QRCode from 'qrcode';
import { ART, type CharKey } from '../common/gfx/art.ts';
import { type CharDraw, type Spot } from '../common/gfx/stage-gl.ts';
import { createStage, type Stage } from '../common/gfx/stage-2d.ts';
import { EXTRA_CHARACTER, GROUPS, STAGE_COLUMN, STEPS } from '../shared/score.ts';
import { BEATS } from '../guide/clock.ts';
import { buildDeck, type Line, type Scene } from './deck.ts';
import { Folk, SERIF, loadFolkFonts } from './folk.ts';

const params = new URLSearchParams(location.search);
const QR_URL = params.get('qr') ?? 'https://iamdoned.github.io/shyoir/';
// slot i = GROUPS[i] for i < 3, then Leon; STAGE_COLUMN says where each slot stands
const ORDER: CharKey[] = [...GROUPS.map((g) => g.character as CharKey), EXTRA_CHARACTER.character as CharKey];
const SINGERS = GROUPS.length;
/** Slot of Leon (after the singing groups). */
const LEON = SINGERS;
const RANGE = 1.9;
// Pretendard first, so the Mac and a Windows PC draw the same letters (the one-file build carries it;
// the web page loads it from the CDN link in slides.html)
const FONT = `'Pretendard', -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif`;
if (document.fonts) for (const w of [700, 800, 900]) document.fonts.load(`${w} 40px Pretendard`, '가나다 Fix You 합창').catch(() => {});
const KEY = ORDER.map((k) => ART[k].light.map((c) => Math.round(40 + c * 215)));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeOut = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const rgba = (i: number, a: number, lift = 0) => {
  const [r, g, b] = KEY[i].map((c) => Math.round(c + (255 - c) * lift));
  return `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(3)})`;
};
const stretchFor = (gi: number, note: number) => {
  const g = GROUPS[gi];
  const k = Math.max(0, g.notes.indexOf(note));
  return g.notes.length > 1 ? 1 + (k / (g.notes.length - 1)) * RANGE : 1 + RANGE / 2;
};
/** 8 bars = 32 beats; the note a group sings at beat b. */
const STEP_START: number[] = [];
BEATS.reduce((acc, b, i) => ((STEP_START[i] = acc), acc + b), 0);
const TOTAL_BEATS = BEATS.reduce((a, b) => a + b, 0);
function stepAtBeat(b: number) {
  const m = ((b % TOTAL_BEATS) + TOTAL_BEATS) % TOTAL_BEATS;
  let i = STEP_START.length - 1;
  while (i > 0 && STEP_START[i] > m) i--;
  return i;
}
const noteAt = (gi: number, b: number) => STEPS[stepAtBeat(b)].notes[gi];

// ---------- deck + controls ----------
const deck = buildDeck();
const PRACTICE_N = deck.filter((sl) => sl.scene.kind === 'practice').length;
let index = clamp(Number(params.get('s')) || 0, 0, deck.length - 1);
let changedAt = performance.now();
let black = false;
let showCue = params.has('notes');
const CHOIR_BPM = 69;
let zoom = 1;
/** Time the characters live in (stands still on the stop slide). */
let charT = 0;
let lastBeat = -1;
const anim = ORDER.map((_, i) => ({ stretch: 1, vel: 0, open: 0, glow: 0, lean: 0, lit: 0.5, blinkAt: performance.now() + 1000 * i, phase: i * 1.7 }));

function go(i: number) {
  const next = clamp(i, 0, deck.length - 1);
  if (next === index) return;
  index = next;
  changedAt = performance.now();
  anim.forEach((a) => (a.vel += 1.6)); // everybody reacts to the change
}
window.addEventListener('keydown', (e) => {
  if (['ArrowRight', ' ', 'PageDown', 'Enter'].includes(e.key)) go(index + 1);
  else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) go(index - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(deck.length - 1);
  // letters by physical key (e.code), so they work with a Korean keyboard layout too
  else if (e.code === 'KeyB' || e.key === '.') black = !black;
  else if (e.code === 'KeyN') showCue = !showCue;
  // D: download the one-file offline version (only on the web; the file itself is already that)
  else if (e.code === 'KeyD' && location.protocol.startsWith('http')) {
    const a = document.createElement('a');
    a.href = 'shyoir-slides.html';
    a.download = 'shyoir-slides.html';
    a.click();
  } else if (e.code === 'KeyF') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
  else return;
  e.preventDefault();
});
window.addEventListener('pointerdown', (e) => {
  if (e.button === 2) go(index - 1);
  else go(index + (e.clientX < window.innerWidth * 0.15 ? -1 : 1));
});
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- canvases ----------
const glCanvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLCanvasElement;
const ctx = ui.getContext('2d')!;
const gfx = createStage(glCanvas);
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
let arts: Awaited<ReturnType<Stage['load']>> = [];
gfx.load(ORDER.map((k) => ART[k])).then((a) => (arts = a), (e) => console.error(e));

let qr: HTMLImageElement | null = null;
QRCode.toDataURL(QR_URL, { margin: 1, width: 640, color: { dark: '#14102a', light: '#ffffff' } }).then((src) => {
  const img = new Image();
  img.onload = () => (qr = img);
  img.src = src;
});

// little character icons (for the chord-change marks and the lanes)
const icons = ORDER.map((k) => {
  const im = new Image();
  im.src = ART[k].file;
  return im;
});
/** Chord change number m (0 = into bar 2): which groups move, and which way (+1 up, -1 down). */
/** Chord change number m (0 = into bar 2): which groups move, which way (+1 up, -1 down), and where
 *  they land among their own notes (lvl of n: 0 = lowest). */
function changeAt(m: number): { g: number; dir: number; lvl: number; n: number }[] {
  const n = STEPS.length;
  const s = (m + 1) % n;
  const prev = STEPS[(s - 1 + n) % n].notes;
  const cur = STEPS[s].notes;
  return GROUPS.map((gd, g) => ({ g, dir: Math.sign((cur[g] ?? 0) - (prev[g] ?? 0)), lvl: gd.notes.indexOf(cur[g]), n: gd.notes.length })).filter((c) => c.dir !== 0);
}

// One type size per song: the biggest stanza decides, every slide of that song uses it.
const KO = 0.56;
const GAP = 0.45;
const MARK_ROW = 1.15;
const unitOf = (lines: Line[]) =>
  lines.reduce((h, l) => h + 1 + (l.ko ? KO * 1.35 : 0) + (l.marks ? MARK_ROW : 0), 0) + GAP * Math.max(0, lines.length - 1);
const LYRIC_BOX = [0.06, 0.7];
const CHORUS_BOX = [0.13, 0.68];
/** Largest size (px) at which every one of `texts` fits in maxW, drawn with font(weight, px). */
function fitPx(texts: string[], family: string, weight: number, maxW: number) {
  ctx.font = `${weight} 100px ${family}`;
  const widest = Math.max(1, ...texts.map((s) => ctx.measureText(s).width));
  return (100 * maxW) / widest;
}
/** Song 2: one size for every slide — tall enough for the biggest stanza AND narrow enough that the
 *  longest line fits without shrinking (otherwise short lines look bigger than long ones). */
let song2Memo = { key: '', px: 0 };
function song2Px(u: number) {
  const key = `${W}x${H}:${document.fonts?.status}`; // fonts arriving change the widths
  if (song2Memo.key === key) return song2Memo.px;
  const sung: string[] = [];
  const ko: string[] = [];
  for (const sl of deck) {
    if (sl.theme === 'folk' || (sl.scene.kind !== 'lyric' && sl.scene.kind !== 'choir')) continue;
    for (const l of sl.scene.lines) {
      sung.push(l.text);
      if (l.ko) ko.push(l.ko);
    }
  }
  let px = Math.min(66 * u, fitPx(sung, FONT, 800, W * 0.86), fitPx(ko, FONT, 700, W * 0.86) / KO);
  for (const sl of deck) {
    if (sl.theme === 'folk') continue;
    const sc = sl.scene;
    if (sc.kind === 'lyric') px = Math.min(px, ((LYRIC_BOX[1] - LYRIC_BOX[0]) * H) / unitOf(sc.lines));
    else if (sc.kind === 'choir' && sc.lines.length) px = Math.min(px, ((CHORUS_BOX[1] - CHORUS_BOX[0]) * H) / unitOf(sc.lines));
  }
  song2Memo = { key, px };
  return px;
}
/** Song 1: the same idea — its size may not go past what the longest line allows. */
let folkMemo = { key: '', px: 0 };
function folkCap() {
  const key = `${W}x${H}:${document.fonts?.status}`; // fonts arriving change the widths
  if (folkMemo.key !== key) {
    const lines = deck.flatMap((sl) => (sl.theme === 'folk' && sl.scene.kind === 'lyric' ? sl.scene.lines.map((l) => l.text) : []));
    folkMemo = { key, px: fitPx(lines, SERIF, 700, W * 0.74) };
  }
  return folkMemo.px;
}
const FOLK_LINES = Math.max(1, ...deck.map((sl) => (sl.theme === 'folk' && sl.scene.kind === 'lyric' ? sl.scene.lines.length : 1)));

// song 1's own look
const folk = new Folk(ctx);
let folkMix = deck[index].theme === 'folk' ? 1 : 0;
let emptyMix = deck[index].scene.kind === 'intermission' ? 1 : 0;
loadFolkFonts(deck.filter((s) => s.theme === 'folk').map((s) => JSON.stringify(s.scene)).join(''));

// rising motes for the calm scenes
const motes: { x: number; y: number; vy: number; r: number; gi: number; life: number; age: number }[] = [];

// ---------- frame ----------
let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  const age = (now - changedAt) / 1000;
  const { scene, cue, theme } = deck[index];
  const u = Math.min(W / 1280, H / 720); // designed at 1280×720
  const slot = W / ORDER.length;
  const floorY = H * 0.88;
  // the choir-only slide brings the singers forward
  const alone = scene.kind === 'choir' && !scene.lines.length;
  const voices = scene.kind === 'choir' ? scene.voices : undefined;
  zoom += ((alone ? (voices ? 1.3 : 1.55) : 1) - zoom) * Math.min(1, dt * 3);
  const base = Math.min((slot * 0.55) / 205, (H * 0.13) / 236) * zoom;
  // on choir slides everyone sings the 8 bars round and round (the guitar loop's 69 BPM), from bar 1
  // when the slide appears; Leon hops on 2 and 4
  // the second chorus swells to a peak over its pass; the stop slide freezes everything where it was
  const climax = scene.kind === 'choir' && scene.rich ? 0.5 - 0.5 * Math.cos(Math.PI * clamp(age / 26, 0, 1)) : 0;
  const stopped = scene.kind === 'stop';
  if (!stopped) charT = t;
  const leonPractice = scene.kind === 'practice' && scene.group === LEON;
  const loopBeat = scene.kind === 'choir' || leonPractice ? (age * CHOIR_BPM) / 60 : -1;
  const beatIn = loopBeat - Math.floor(loopBeat);
  const accent = loopBeat >= 0 ? Math.exp(-beatIn * 5) : 0;
  const offbeat = loopBeat >= 0 && Math.floor(loopBeat) % 2 === 1;
  if (loopBeat >= 0 && !voices && Math.floor(loopBeat) !== lastBeat && offbeat) anim[3].vel += 2.4 * (1 + 0.6 * climax);
  lastBeat = loopBeat >= 0 ? Math.floor(loopBeat) : -1;
  const heightPx = (i: number) => (arts[i]?.heightO ?? 200) * base * ART[ORDER[i]].scale;

  // ----- what each character does on this slide -----
  ORDER.forEach((key, i) => {
    const a = anim[i];
    if (stopped) {
      // cut: mouths shut at once, bodies hold the pose they had, the light drops
      a.vel = 0;
      a.open += (0 - a.open) * Math.min(1, dt * 30);
      a.glow += (0 - a.glow) * Math.min(1, dt * 12);
      a.lit += (0.16 - a.lit) * Math.min(1, dt * 14);
      return;
    }
    let target = 1 + 0.015 * Math.sin(t * 1.6 + a.phase);
    let sing = false;
    let lean = 0;
    let lit = 0.5;
    if (i < SINGERS) {
      if (scene.kind === 'howto' && i === 1) {
        const n = GROUPS[1].notes;
        const k = Math.floor(t / 1.1) % 4;
        target = stretchFor(1, n[[0, 1, 2, 1][k]]);
        lean = Math.max(0, Math.sin(t * 0.5)) ** 2;
        sing = true;
        lit = 1;
      } else if (scene.kind === 'practice') {
        if (i === scene.group) {
          target = stretchFor(i, noteAt(i, 0));
          sing = true;
          lit = 1;
        } else lit = 0.25;
      } else if (scene.kind === 'choir' && voices && !voices.includes(i)) {
        lit = 0.3; // waiting for their turn while the choir builds up
      } else if (scene.kind === 'choir') {
        target = stretchFor(i, noteAt(i, (loopBeat % TOTAL_BEATS) + 0.01));
        sing = true;
        lit = 1;
        lean = scene.rich ? 0.45 + 0.4 * climax + 0.12 * Math.sin(t * 0.9 + i) : 0;
      } else if (scene.kind === 'title') {
        lit = 0.85;
      } else if (scene.kind === 'lyric') {
        lit = 0.32;
      } else if (scene.kind === 'end') {
        lit = 0.45;
      } else if (scene.kind === 'wait') {
        lit = 0.7;
      }
    } else if (scene.kind === 'choir' && voices) {
      lit = 0.3;
    } else if (scene.kind === 'choir' || leonPractice) {
      // Leon: a little hop and a "pa" on 2 and 4
      lit = 0.9;
      sing = offbeat && beatIn < 0.35;
    } else lit = scene.kind === 'wait' || scene.kind === 'title' ? 0.5 : 0.25;
    a.lit += (lit - a.lit) * Math.min(1, dt * 4);
    a.lean += (lean - a.lean) * Math.min(1, dt * 5);
    a.open += ((sing ? 0.52 + 0.25 * a.lean + 0.22 * accent + 0.12 * climax + 0.06 * Math.sin(t * 7 + a.phase) : 0) - a.open) * Math.min(1, dt * 10);
    a.glow += ((sing ? a.lean : 0) - a.glow) * Math.min(1, dt * 4);
    a.vel += (target - a.stretch) * 150 * dt;
    a.vel *= Math.exp(-9 * dt);
    a.stretch += a.vel * dt;
    void key;
  });
  const chars: CharDraw[] = [];
  const spots: Spot[] = [];
  ORDER.forEach((key, i) => {
    const a = anim[i];
    let blink = 0;
    if (scene.kind === 'end') blink = 0.85;
    else if (stopped) blink = 0;
    else {
      const since = now - a.blinkAt;
      if (since > 0) blink = Math.max(0, 1 - Math.abs(since - 70) / 70);
      if (since > 140) a.blinkAt = now + 2200 + Math.random() * 3800;
    }
    const scale = base * ART[key].scale;
    const x = slot * (STAGE_COLUMN[i] + 0.5) + a.lean * slot * 0.1;
    const width = arts[i] ? arts[i].widthO * scale : 100;
    chars.push({ x, y: floorY, scale, stretch: a.stretch, sway: a.lean * 2.4 + Math.sin(charT * 1.1 + a.phase) * 0.25, open: a.open, blink, glow: a.glow, lit: a.lit });
    spots.push({ x, intensity: a.lit * a.lit, color: ART[key].light, width: width * 0.62, shadow: (width * 0.45) / Math.sqrt(a.stretch) });
  });
  gfx.render(charT, { chars, spots, horizon: H * 0.72, floorY, flash: 0 });

  // ----- overlay -----
  ctx.clearRect(0, 0, W, H);
  folkMix += ((theme === 'folk' ? 1 : 0) - folkMix) * Math.min(1, dt * 2.2);
  const finale = theme === 'folk' && scene.kind === 'lyric' && deck[index + 1]?.theme !== 'folk';
  folk.background(W, H, t, dt, u, folkMix, finale ? easeOut(age / 3) : 0);
  emptyMix += ((scene.kind === 'intermission' ? 1 : 0) - emptyMix) * Math.min(1, dt * 1.4);
  emptyStage(emptyMix, t, dt, u);
  const fade = easeOut(age / 0.5);
  const rise = (1 - fade) * 18 * u;
  const reveal = easeOut(age / 0.9);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.textBaseline = 'alphabetic';
  const font = (w: number, px: number) => `${w} ${Math.round(px)}px ${FONT}`;
  const text = (s: string, x: number, y: number, px: number, color: string, weight = 800, align: CanvasTextAlign = 'center', maxW = W * 0.86) => {
    ctx.font = font(weight, px);
    const w = ctx.measureText(s).width;
    if (w > maxW) ctx.font = font(weight, (px * maxW) / w);
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(s, x, y + rise);
  };
  const glowText = (s: string, x: number, y: number, px: number, color: string, glow: string, weight = 800) => {
    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 24 * u;
    text(s, x, y, px, color, weight);
    ctx.restore();
  };

  /** Sung lines at size px (the song's size), Korean meaning under each, chord-change icons above the
   *  words that carry a "^" mark; the block is centred between top and bottom. */
  const words = (lines: Line[], top: number, bottom: number, px: number) => {
    let y = top + (bottom - top - unitOf(lines) * px) / 2;
    let markNo = 0;
    lines.forEach((l, k) => {
      const a = fade * easeOut((age - 0.12 * k) / 0.45);
      ctx.globalAlpha = a;
      if (l.marks) {
        // where each marked word starts on this centred line
        ctx.font = font(800, px);
        let w = ctx.measureText(l.text).width;
        let fpx = px;
        if (w > W * 0.86) {
          fpx = (px * W * 0.86) / w;
          ctx.font = font(800, fpx);
          w = W * 0.86;
        }
        const left = W / 2 - w / 2;
        const cy = y + MARK_ROW * px * 0.5 + rise;
        const size = px * 0.98;
        const step = size * 1.65;
        const items: { g: number; dir: number; lvl: number; n: number; x: number; no: number }[] = [];
        for (const m of l.marks) {
          const x = left + ctx.measureText(l.text.slice(0, m)).width + (m >= l.text.length ? fpx * 0.5 : fpx * 0.3);
          const moves = changeAt(markNo);
          moves.forEach((mv, j) => items.push({ ...mv, x: x + (j - (moves.length - 1) / 2) * step, no: markNo }));
          markNo++;
        }
        // keep neighbours from overlapping: push right, then pull the whole row back if it ran long
        for (let k = 1; k < items.length; k++) items[k].x = Math.max(items[k].x, items[k - 1].x + step);
        const over = items.length ? items[items.length - 1].x - (left + w + step * 0.5) : 0;
        if (over > 0) for (let k = items.length - 1; k >= 0; k--) items[k].x = Math.min(items[k].x - over * 0.5, k < items.length - 1 ? items[k + 1].x - step : Infinity);
        for (const it of items) {
          ctx.globalAlpha = a * easeOut((age - 0.25 - 0.05 * it.no) / 0.4);
          markIcon(it.g, it.dir, it.lvl, it.n, it.x, cy, size, t, u);
        }
        ctx.globalAlpha = a;
        y += MARK_ROW * px;
      }
      y += px * 0.86;
      glowText(l.text, W / 2, y, px, '#ffffff', 'rgba(170,150,255,0.45)', 800);
      y += px * 0.14;
      if (l.ko) {
        y += px * KO * 1.12;
        text(l.ko, W / 2, y, px * KO, 'rgba(236,228,255,0.85)', 700);
        y += px * KO * 0.23;
      }
      y += px * GAP;
    });
    ctx.globalAlpha = fade;
  };

  if (scene.kind === 'intermission') {
    // nothing: an empty stage while the singer talks
  } else if (theme === 'folk') {
    ctx.globalAlpha = fade;
    if (scene.kind === 'title') folk.title(W, H, scene.title, scene.artist, age, u);
    else if (scene.kind === 'lyric') folk.lyric(W, H, scene.lines, age, u, FOLK_LINES, folkCap());
  } else if (scene.kind === 'wait') {
    const size = Math.min(H * 0.5, W * 0.3);
    const qx = W * 0.3 - size / 2;
    const qy = H * 0.12;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(qx - 14 * u, qy - 14 * u + rise, size + 28 * u, size + 28 * u, 22 * u);
    ctx.fill();
    if (qr) ctx.drawImage(qr, qx, qy + rise, size, size);
    const tx = W * 0.56;
    text('다음 곡은 다 같이 불러요', tx, H * 0.27 - 62 * u, 22 * u, rgba(2, 1, 0.35), 800, 'left');
    text('폰으로 QR을 찍고', tx, H * 0.27, 46 * u, '#ffffff', 900, 'left');
    text('캐릭터를 눌러보세요', tx, H * 0.27 + 60 * u, 46 * u, '#ffffff', 900, 'left');
    text('소리는 각자 폰에서 나와요 · 무음 모드는 꺼 주세요 🔔', tx, H * 0.27 + 112 * u, 20 * u, 'rgba(255,255,255,0.75)', 700, 'left');
    text(QR_URL.replace(/^https?:\/\//, ''), tx, H * 0.27 + 150 * u, 18 * u, 'rgba(255,255,255,0.45)', 700, 'left');
    risingMotes(dt, u, 3);
  } else if (scene.kind === 'howto') {
    text('이렇게 해요', W / 2, H * 0.12, 26 * u, 'rgba(255,255,255,0.7)', 800);
    const cards: [string, string][] = [['꾹 누른 채 위아래로', '음 높이'], ['옆으로 밀면', '더 풍성하게'], ['여러 손가락', '여러 캐릭터']];
    cards.forEach(([a, b], k) => {
      const cx = W * (0.22 + 0.28 * k);
      const y = H * 0.27;
      ctx.globalAlpha = fade * easeOut((age - 0.15 * k) / 0.5);
      text(a, cx, y, 30 * u, '#ffffff', 900);
      text(b, cx, y + 44 * u, 26 * u, rgba(k === 0 ? 1 : k === 1 ? 2 : 0, 1, 0.3), 900);
    });
    ctx.globalAlpha = fade;
    // a ghost finger on the third's character
    const a = anim[1];
    const hx = slot * (STAGE_COLUMN[1] + 0.5) + a.lean * slot * 0.1;
    const hy = floorY - heightPx(1) * a.stretch;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hx + a.lean * 40 * u, hy + 34 * u, 24 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (scene.kind === 'title') {
    glowText(scene.title, W / 2, H * 0.36, 84 * u, '#ffffff', 'rgba(200,170,255,0.6)', 900);
    text(scene.artist, W / 2, H * 0.36 + 56 * u, 28 * u, 'rgba(255,255,255,0.7)', 700);
    if (scene.sub) text(scene.sub, W / 2, H * 0.36 + 110 * u, 26 * u, rgba(2, 1, 0.3), 800);
  } else if (scene.kind === 'lyric') {
    words(scene.lines, H * LYRIC_BOX[0], H * LYRIC_BOX[1], song2Px(u));
  } else if (scene.kind === 'practice' && scene.group === LEON) {
    // Leon isn't a singing group: he keeps the beat — a short tap on 2 and 4, for whoever wants more
    text(`연습 ${scene.n}/${PRACTICE_N}`, W * 0.08, H * 0.1, 22 * u, 'rgba(255,255,255,0.6)', 800, 'left');
    text('리듬 · Leon', W * 0.08, H * 0.1 + 52 * u, 50 * u, rgba(LEON, 1, 0.25), 900, 'left');
    text('노래 대신 2·4박에 Leon을 톡 · 익숙해진 분은 같이 해요', W * 0.08, H * 0.1 + 88 * u, 22 * u, 'rgba(255,255,255,0.75)', 700, 'left');
    ctx.save();
    ctx.globalAlpha = fade * reveal;
    leonRow(W * 0.53, H * 0.42, t, u, 2.4, true);
    ctx.restore();
    smallQr(u);
  } else if (scene.kind === 'practice') {
    const g = scene.group;
    text(`연습 ${scene.n}/${PRACTICE_N}`, W * 0.08, H * 0.1, 22 * u, 'rgba(255,255,255,0.6)', 800, 'left');
    text(`${GROUPS[g].part} · ${GROUPS[g].character} 팀`, W * 0.08, H * 0.1 + 52 * u, 50 * u, rgba(g, 1, 0.25), 900, 'left');
    text(`${GROUPS[g].character}${GROUPS[g].character === 'Bob' ? '을' : '를'} 누르고 따라 불러요`, W * 0.08, H * 0.1 + 88 * u, 22 * u, 'rgba(255,255,255,0.75)', 700, 'left');
    lanes([g], W * 0.14, W * 0.92, H * 0.3, H * 0.56, reveal, t, u);
    smallQr(u);
  } else if (scene.kind === 'choir') {
    if (scene.lines.length) {
      // the chorus: just the words, the chord changes marked by the characters that move
      text(scene.label, W / 2, H * 0.055, 20 * u, 'rgba(255,255,255,0.55)', 800);
      if (climax > 0) {
        // the peak: warm light pouring down from above and more motes rising as the pass goes on
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(W / 2, -H * 0.2, 0, W / 2, -H * 0.2, H * 1.25);
        g.addColorStop(0, `rgba(255,214,150,${0.2 * climax})`);
        g.addColorStop(0.55, `rgba(190,150,255,${0.08 * climax})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        risingMotes(dt, u, 1 + 9 * climax);
      }
      if (scene.rich) {
        ctx.globalAlpha = fade * (0.75 + 0.25 * Math.sin(t * 4));
        text(`옆으로 밀어서 더 풍성하게  ${'›'.repeat(1 + (Math.floor(t * 2.5) % 3))}`, W / 2, H * 0.105, 24 * u, rgba(2, 1, 0.35), 900);
        ctx.globalAlpha = fade;
      }
      words(scene.lines, H * CHORUS_BOX[0], H * CHORUS_BOX[1], song2Px(u));
      if (scene.leon) leonRow(slot * (STAGE_COLUMN[3] + 0.5), H * 0.72, t, u);
    } else {
      // choir alone: no words, just the characters; while it builds up, each part that has come in gets
      // a light guide line (high part on top), the newest drawn in (no moving playhead: it would never
      // match the live guitar)
      if (voices?.length) {
        const top = H * 0.08;
        const rowH = (H * 0.36 - top) / BUILD_ROWS.length;
        for (const gi of voices) {
          const row = BUILD_ROWS.indexOf(gi);
          const rv = gi === voices[voices.length - 1] ? reveal : 1;
          lanes([gi], W * 0.16, W * 0.9, top + row * rowH, top + (row + 1) * rowH, rv, t, u, { soft: true });
        }
      }
    }
  } else if (scene.kind === 'stop') {
    // the cut: a dark veil drops at once, the motes hang in the air
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(4,3,12,${0.55 * easeOut(age / 0.08)})`;
    ctx.fillRect(0, 0, W, H);
    risingMotes(0, u, 0);
  } else if (scene.kind === 'end') {
    glowText('함께 불러줘서 고마워요', W / 2, H * 0.38, 60 * u, '#ffffff', 'rgba(200,170,255,0.55)', 800);
    risingMotes(dt, u, 5);
  }
  ctx.restore();

  if (showCue) {
    const next = deck[index + 1];
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, H - 34 * u, W, 34 * u);
    ctx.font = font(700, 15 * u);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd36b';
    ctx.fillText(`${index + 1}/${deck.length}  ·  ${cue}${next ? `  →  다음: ${describe(next.scene)}` : ''}`, 14 * u, H - 12 * u);
  }
  if (black) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
  }
}

function describe(s: Scene): string {
  switch (s.kind) {
    case 'wait': return 'QR';
    case 'intermission': return '인터미션 (빈 무대)';
    case 'howto': return '사용법';
    case 'title': return `제목 ${s.title}`;
    case 'lyric': return `가사 "${s.lines[0]?.text ?? ''}"`;
    case 'practice': return `연습 ${s.group === LEON ? 'Leon' : GROUPS[s.group].character}`;
    case 'choir': return s.label;
    case 'stop': return '멈춤 (암전)';
    case 'end': return '마지막 화면';
  }
}

/** Leon's part in its own row, apart from the sung lines: two bars of four beats, a tap on 2 and 4.
 *  Not tied to the clock (the live guitar sets the time) — it only shows the pattern. */
function leonRow(cx: number, y: number, t: number, u0: number, scale = 1, labels = false) {
  const u = u0 * scale;
  const L = EXTRA_CHARACTER.color;
  const gap = 26 * u;
  const barGap = 18 * u;
  const width = gap * 7 + barGap;
  const iconSize = 40 * u;
  const x0 = cx - width / 2 + iconSize * 0.6;
  drawIcon(3, x0 - iconSize * 1.1, y + Math.sin(t * 2) * 1.2 * u, iconSize);
  ctx.save();
  for (let k = 0; k < 8; k++) {
    const x = x0 + k * gap + (k >= 4 ? barGap : 0);
    const tap = k % 2 === 1;
    ctx.beginPath();
    if (tap) {
      ctx.fillStyle = L;
      ctx.shadowColor = L;
      ctx.shadowBlur = 10 * u;
      ctx.arc(x, y, 7.5 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (labels) {
        ctx.font = `800 ${Math.round(9 * u)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('톡', x, y + 24 * u);
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.arc(x, y, 2.6 * u, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // a thin bar line between the two bars
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.5 * u;
  const bx = x0 + 3.5 * gap + barGap / 2;
  ctx.beginPath();
  ctx.moveTo(bx, y - 10 * u);
  ctx.lineTo(bx, y + 10 * u);
  ctx.stroke();
  ctx.restore();
}

/** A character drawn small (whole body, fitted to `size` tall), centred at x, y. */
function drawIcon(gi: number, x: number, y: number, size: number, rot = 0) {
  const im = icons[gi];
  if (!im.complete || !im.naturalWidth) return;
  const h = size;
  const w = (im.naturalWidth / im.naturalHeight) * h;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.drawImage(im, -w / 2, -h / 2, w, h);
  ctx.restore();
}

/** One chord-change mark above a word: the character whose note moves, and which way. */
function markIcon(gi: number, dir: number, lvl: number, n: number, x: number, y: number, size: number, t: number, u: number) {
  const bob = Math.sin(t * 2.2 + gi * 1.3) * 1.5 * u;
  const col = rgba(gi, 1, 0.35);
  const arrow = (ax: number, ay: number, s: number) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(ax, ay - dir * s * 0.6);
    ctx.lineTo(ax + s * 0.55, ay + dir * s * 0.35);
    ctx.lineTo(ax - s * 0.55, ay + dir * s * 0.35);
    ctx.closePath();
    ctx.fill();
  };
  // a soft glow in the character's colour so the darker ones still read on the dark stage
  const halo = ctx.createRadialGradient(x, y, 0, x, y, size * 0.75);
  halo.addColorStop(0, rgba(gi, 0.4, 0.2));
  halo.addColorStop(1, rgba(gi, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, size * 0.75, 0, Math.PI * 2);
  ctx.fill();
  /** Where the part sits now among its notes: a tiny column of dots, the current one lit. */
  const levels = (lx: number, ly: number) => {
    const gap = size * 0.27;
    for (let k = 0; k < n; k++) {
      const yy = ly + ((n - 1) / 2 - k) * gap;
      const on = k === lvl;
      ctx.fillStyle = on ? rgba(gi, 1, 0.45) : 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(lx, yy, (on ? 4.2 : 2.6) * u, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  // the character nods the way the note goes, leaving a little trail behind it; arrow and level beside
  const ix = x - size * 0.3;
  const lift = -dir * size * 0.12;
  for (let k = 1; k <= 3; k++) {
    ctx.fillStyle = rgba(gi, 0.5 - k * 0.13, 0.4);
    ctx.beginPath();
    ctx.arc(ix - size * 0.36 - k * size * 0.1, y + lift + dir * k * size * 0.11, size * (0.06 - k * 0.01), 0, Math.PI * 2);
    ctx.fill();
  }
  drawIcon(gi, ix, y + lift + bob, size, -dir * 0.2);
  arrow(x + size * 0.3, y + bob - dir * size * 0.08, size * 0.3);
  levels(x + size * 0.62, y + bob);
}

/**
 * The parts as soft ribbons: each group one lane (top first), its line in its key colour with a glow and
 * a faint fill under it, drawn in from the left. No grid, no numbers: only up and down.
 */
/** Guide rows while the choir builds up, top to bottom: fifth, third, root (high part on top). */
const BUILD_ROWS = [2, 1, 0];

/** `soft`: a lighter line (the choir build-up). */
function lanes(groups: number[], x0: number, x1: number, top: number, bottom: number, reveal: number, t: number, u: number, opts: { soft?: boolean } = {}) {
  const soft = !!opts.soft;
  const b0 = 0;
  const b1 = TOTAL_BEATS;
  const xOf = (b: number) => x0 + ((b - b0) / (b1 - b0)) * (x1 - x0);
  const laneH = (bottom - top) / groups.length;
  const one = groups.length === 1;
  ctx.save();
  groups.forEach((gi, row) => {
    const g = GROUPS[gi];
    const rowTop = top + laneH * row;
    const y = (note: number) => {
      const k = Math.max(0, g.notes.indexOf(note));
      const frac = g.notes.length > 1 ? k / (g.notes.length - 1) : 0.5;
      return rowTop + laneH * (0.72 - 0.44 * frac);
    };
    // the character at the start of its lane
    const iconSize = Math.min(laneH * (soft ? 0.58 : 0.62), (soft ? 46 : 64) * u);
    drawIcon(gi, x0 - iconSize * 0.95, rowTop + laneH * 0.5 + Math.sin(t * 2 + gi) * 1.5 * u, iconSize);
    // the line: long, soft turns
    const E = 0.45; // beats
    const pts: [number, number][] = [];
    const end = b0 + (b1 - b0) * reveal;
    for (let b = b0; b < Math.min(end, b1 - 0.01) + 1e-6; b += 0.05) {
      const here = noteAt(gi, b);
      const s = stepAtBeat(b);
      const startB = STEP_START[s];
      let yy = y(here);
      if (b - startB < E && startB > b0) {
        const prev = y(noteAt(gi, startB - 0.01));
        const p = (b - startB + E) / (2 * E);
        yy = prev + (yy - prev) * (0.5 - 0.5 * Math.cos(Math.PI * p));
      } else if (startB + BEATS[s] - b < E && startB + BEATS[s] < b1) {
        const nxt = y(noteAt(gi, startB + BEATS[s] + 0.01));
        const p = (b - (startB + BEATS[s]) + E) / (2 * E);
        yy = yy + (nxt - yy) * (0.5 - 0.5 * Math.cos(Math.PI * p));
      }
      pts.push([xOf(b), yy + Math.sin(b * 0.9 + t * 1.4) * 0.8 * u]);
    }
    if (pts.length < 2) return;
    const path = () => {
      ctx.beginPath();
      pts.forEach(([x, yy], k) => (k ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy)));
    };
    // faint fill under the line
    const fill = ctx.createLinearGradient(0, rowTop + laneH * 0.2, 0, rowTop + laneH * 0.95);
    fill.addColorStop(0, rgba(gi, soft ? 0.1 : one ? 0.26 : 0.2));
    fill.addColorStop(1, rgba(gi, 0));
    path();
    ctx.lineTo(pts[pts.length - 1][0], rowTop + laneH * 0.95);
    ctx.lineTo(pts[0][0], rowTop + laneH * 0.95);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    for (const [w, al, lift] of [[24, 0.07, 0], [11, 0.15, 0], [5.5, 0.95, 0.15], [1.8, 0.65, 0.8]] as const) {
      ctx.strokeStyle = rgba(gi, al, lift);
      ctx.lineWidth = w * u * (soft ? 0.6 : one ? 1.25 : 0.9);
      path();
      ctx.stroke();
    }
    // a glowing head where the line is being drawn
    if (reveal < 1) {
      const [hx, hy] = pts[pts.length - 1];
      ctx.fillStyle = rgba(gi, 0.9, 0.7);
      ctx.beginPath();
      ctx.arc(hx, hy, 6 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  });
  ctx.restore();
}

// rising dust in the empty-stage light
const dust: { x: number; y: number; vy: number; r: number; age: number; life: number }[] = [];

/** The intermission: the stage emptied (characters gone dark), one soft light on the floor. */
function emptyStage(mix: number, t: number, dt: number, u: number) {
  if (mix < 0.002) {
    dust.length = 0;
    return;
  }
  ctx.save();
  ctx.globalAlpha = mix;
  ctx.fillStyle = '#07060d';
  ctx.fillRect(0, 0, W, H);
  const breathe = 0.92 + 0.08 * Math.sin(t * 0.5);
  const fx = W / 2;
  const fy = H * 0.84;
  // the beam from above
  const beam = ctx.createLinearGradient(0, 0, 0, fy);
  beam.addColorStop(0, `rgba(255,236,210,${0.0})`);
  beam.addColorStop(1, `rgba(255,236,210,${0.07 * breathe})`);
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(fx - W * 0.03, 0);
  ctx.lineTo(fx + W * 0.03, 0);
  ctx.lineTo(fx + W * 0.17, fy);
  ctx.lineTo(fx - W * 0.17, fy);
  ctx.closePath();
  ctx.fill();
  // the pool of light on the floor
  ctx.save();
  ctx.translate(fx, fy);
  ctx.scale(1, 0.2);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.2);
  pool.addColorStop(0, `rgba(255,232,200,${0.32 * breathe})`);
  pool.addColorStop(0.6, `rgba(255,220,180,${0.1 * breathe})`);
  pool.addColorStop(1, 'rgba(255,220,180,0)');
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.arc(0, 0, W * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // dust drifting in the beam
  if (dust.length < 40 && Math.random() < dt * 8) {
    const yy = Math.random() * fy;
    const spread = W * (0.03 + 0.14 * (yy / fy));
    dust.push({ x: fx + (Math.random() * 2 - 1) * spread * 0.8, y: yy, vy: -(3 + Math.random() * 6) * u, r: (0.8 + Math.random() * 1.4) * u, age: 0, life: 4 + Math.random() * 4 });
  }
  ctx.globalCompositeOperation = 'lighter';
  for (let k = dust.length - 1; k >= 0; k--) {
    const d = dust[k];
    d.age += dt;
    if (d.age > d.life) {
      dust.splice(k, 1);
      continue;
    }
    d.y += d.vy * dt;
    d.x += Math.sin(d.age * 0.7 + k) * 4 * u * dt;
    ctx.fillStyle = `rgba(255,236,210,${(0.5 * Math.sin((Math.PI * d.age) / d.life) * mix).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function smallQr(u: number) {
  if (!qr) return;
  const s = 96 * u;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(W - s - 30 * u, 22 * u, s + 12 * u, s + 12 * u, 10 * u);
  ctx.fill();
  ctx.drawImage(qr, W - s - 24 * u, 28 * u, s, s);
}

function risingMotes(dt: number, u: number, rate: number) {
  if (Math.random() < dt * rate * 4) {
    motes.push({ x: Math.random() * W, y: H * (0.75 + Math.random() * 0.2), vy: -(12 + Math.random() * 22) * u, r: (1 + Math.random() * 2.2) * u, gi: Math.floor(Math.random() * 4), life: 5 + Math.random() * 5, age: 0 });
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let k = motes.length - 1; k >= 0; k--) {
    const m = motes[k];
    m.age += dt;
    if (m.age > m.life) {
      motes.splice(k, 1);
      continue;
    }
    m.y += m.vy * dt;
    m.x += Math.sin(m.age * 0.8 + k) * 6 * u * dt;
    ctx.fillStyle = rgba(m.gi, 0.7 * Math.sin((Math.PI * m.age) / m.life), 0.5);
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

requestAnimationFrame(frame);
