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
import { StageGL, type CharDraw, type Spot } from '../common/gfx/stage-gl.ts';
import { GROUPS, STEPS } from '../shared/score.ts';
import { BEATS } from '../guide/clock.ts';
import { buildDeck, type Line, type Scene } from './deck.ts';
import { Folk, SERIF, loadFolkFonts } from './folk.ts';

const params = new URLSearchParams(location.search);
const QR_URL = params.get('qr') ?? 'https://iamdoned.github.io/shyoir/';
const ORDER: CharKey[] = ['Bob', 'Tori', 'KeKe', 'Leon'];
const SINGERS = GROUPS.length;
const RANGE = 1.9;
const FONT = `-apple-system, 'Apple SD Gothic Neo', 'Pretendard', system-ui, sans-serif`;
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
let index = clamp(Number(params.get('s')) || 0, 0, deck.length - 1);
let changedAt = performance.now();
let black = false;
let showCue = params.has('notes');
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
  else if (e.key === 'b' || e.key === 'B' || e.key === '.') black = !black;
  else if (e.key === 'n' || e.key === 'N') showCue = !showCue;
  else if (e.key === 'f' || e.key === 'F') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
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
let arts: Awaited<ReturnType<StageGL['load']>> = [];
gfx.load(ORDER.map((k) => ART[k])).then((a) => (arts = a), (e) => console.error(e));

let qr: HTMLImageElement | null = null;
QRCode.toDataURL(QR_URL, { margin: 1, width: 640, color: { dark: '#14102a', light: '#ffffff' } }).then((src) => {
  const img = new Image();
  img.onload = () => (qr = img);
  img.src = src;
});

// song 1's own look
const folk = new Folk(ctx);
let folkMix = deck[index].theme === 'folk' ? 1 : 0;
let curtainMix = deck[index].scene.kind === 'intermission' ? 1 : 0;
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
  const base = Math.min((slot * 0.55) / 205, (H * 0.13) / 236);
  const heightPx = (i: number) => (arts[i]?.heightO ?? 200) * base * ART[ORDER[i]].scale;

  // ----- what each character does on this slide -----
  ORDER.forEach((key, i) => {
    const a = anim[i];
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
      } else if (scene.kind === 'choir') {
        target = stretchFor(i, noteAt(i, 0.01));
        sing = true;
        lit = 1;
        lean = scene.rich ? 0.75 + 0.15 * Math.sin(t * 0.9 + i) : 0;
      } else if (scene.kind === 'title') {
        lit = 0.85;
      } else if (scene.kind === 'lyric') {
        lit = 0.32;
      } else if (scene.kind === 'end') {
        lit = 0.45;
      } else if (scene.kind === 'wait') {
        lit = 0.7;
      }
    } else lit = scene.kind === 'wait' || scene.kind === 'title' ? 0.5 : 0.25;
    a.lit += (lit - a.lit) * Math.min(1, dt * 4);
    a.lean += (lean - a.lean) * Math.min(1, dt * 5);
    a.open += ((sing ? 0.6 + 0.25 * a.lean + 0.08 * Math.sin(t * 7 + a.phase) : 0) - a.open) * Math.min(1, dt * 8);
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
    if (i === 3 || scene.kind === 'end') blink = i === 3 ? 1 : 0.85;
    else {
      const since = now - a.blinkAt;
      if (since > 0) blink = Math.max(0, 1 - Math.abs(since - 70) / 70);
      if (since > 140) a.blinkAt = now + 2200 + Math.random() * 3800;
    }
    const scale = base * ART[key].scale;
    const x = slot * (i + 0.5) + a.lean * slot * 0.1;
    const width = arts[i] ? arts[i].widthO * scale : 100;
    chars.push({ x, y: floorY, scale, stretch: a.stretch, sway: a.lean * 2.4 + Math.sin(t * 1.1 + a.phase) * 0.25, open: a.open, blink, glow: a.glow, lit: a.lit });
    spots.push({ x, intensity: a.lit * a.lit, color: ART[key].light, width: width * 0.62, shadow: (width * 0.45) / Math.sqrt(a.stretch) });
  });
  gfx.render(t, { chars, spots, horizon: H * 0.72, floorY, flash: 0 });

  // ----- overlay -----
  ctx.clearRect(0, 0, W, H);
  folkMix += ((theme === 'folk' ? 1 : 0) - folkMix) * Math.min(1, dt * 2.2);
  const finale = theme === 'folk' && scene.kind === 'lyric' && deck[index + 1]?.theme !== 'folk';
  folk.background(W, H, t, dt, u, folkMix, finale ? easeOut(age / 3) : 0);
  curtainMix += ((scene.kind === 'intermission' ? 1 : 0) - curtainMix) * Math.min(1, dt * 1.5);
  curtain(curtainMix, t, u);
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

  /** Sung lines (with their Korean meaning under each, smaller) fitted between top and bottom; returns
   *  the y where the block ends. */
  const words = (lines: Line[], top: number, bottom: number, maxPx: number) => {
    const KO = 0.56;
    const unit = lines.reduce((h, l) => h + 1 + (l.ko ? KO * 1.35 : 0), 0) + 0.45 * (lines.length - 1);
    const px = Math.min(maxPx, (bottom - top) / unit);
    let y = top + (bottom - top - unit * px) / 2;
    lines.forEach((l, k) => {
      ctx.globalAlpha = fade * easeOut((age - 0.12 * k) / 0.45);
      y += px * 0.86;
      glowText(l.text, W / 2, y, px, '#ffffff', 'rgba(170,150,255,0.45)', 800);
      y += px * 0.14;
      if (l.ko) {
        y += px * KO * 1.12;
        text(l.ko, W / 2, y, px * KO, 'rgba(236,228,255,0.85)', 700);
        y += px * KO * 0.23;
      }
      y += px * 0.45;
    });
    ctx.globalAlpha = fade;
  };

  if (scene.kind === 'intermission') {
    ctx.globalAlpha = fade * clamp((curtainMix - 0.7) / 0.3, 0, 1);
    ctx.font = `italic 400 ${Math.round(40 * u)}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(236,200,130,0.92)';
    ctx.letterSpacing = `${Math.round(8 * u)}px`;
    ctx.fillText('INTERMISSION', W / 2 + 4 * u, H * 0.47);
    ctx.letterSpacing = '0px';
    ctx.strokeStyle = 'rgba(236,200,130,0.5)';
    ctx.lineWidth = 1.2 * u;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + s * 200 * u, H * 0.47 - 13 * u);
      ctx.lineTo(W / 2 + s * 270 * u, H * 0.47 - 13 * u);
      ctx.stroke();
    }
  } else if (theme === 'folk') {
    ctx.globalAlpha = fade;
    if (scene.kind === 'title') folk.title(W, H, scene.title, scene.artist, age, u);
    else if (scene.kind === 'lyric') folk.lyric(W, H, scene.lines, age, u, finale);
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
    // a ghost finger on Tori
    const a = anim[1];
    const hx = slot * 1.5 + a.lean * slot * 0.1;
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
    words(scene.lines, H * 0.06, H * 0.7, 66 * u);
  } else if (scene.kind === 'practice') {
    const g = scene.group;
    text(`연습 ${scene.n}/3`, W * 0.08, H * 0.1, 22 * u, 'rgba(255,255,255,0.6)', 800, 'left');
    text(`${GROUPS[g].part} · ${GROUPS[g].character} 팀`, W * 0.08, H * 0.1 + 52 * u, 50 * u, rgba(g, 1, 0.25), 900, 'left');
    text(`${GROUPS[g].character}를 누르고 따라 불러요`, W * 0.08, H * 0.1 + 88 * u, 22 * u, 'rgba(255,255,255,0.75)', 700, 'left');
    melody([g], 0, TOTAL_BEATS, W * 0.08, W * 0.92, H * 0.3, H * 0.52, reveal, u, true);
    smallQr(u);
  } else if (scene.kind === 'choir') {
    text(scene.label, W / 2, H * 0.06, 20 * u, 'rgba(255,255,255,0.55)', 800);
    const sung = scene.lines.length > 0;
    if (sung) words(scene.lines, H * 0.085, H * 0.42, 48 * u);
    else glowText('아 —', W / 2, H * 0.17, 56 * u, 'rgba(255,255,255,0.9)', 'rgba(170,150,255,0.45)', 800);
    ctx.globalAlpha = fade;
    melody([2, 1, 0], 0, TOTAL_BEATS, W * 0.12, W * 0.94, H * (sung ? 0.52 : 0.25), H * (sung ? 0.66 : 0.58), reveal, u, false);
    if (scene.rich) {
      ctx.globalAlpha = fade * (0.75 + 0.25 * Math.sin(t * 4));
      text(`옆으로 밀어서 더 풍성하게  ${'›'.repeat(1 + (Math.floor(t * 2.5) % 3))}`, W / 2, H * 0.465, 24 * u, rgba(2, 1, 0.35), 900);
    }
  } else if (scene.kind === 'end') {
    glowText('함께 불러줘서 고마워요', W / 2, H * 0.38, 60 * u, '#ffffff', 'rgba(200,170,255,0.55)', 800);
    text('shyoir', W / 2, H * 0.38 + 54 * u, 22 * u, 'rgba(255,255,255,0.5)', 700);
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
    case 'intermission': return '인터미션 (커튼)';
    case 'howto': return '사용법';
    case 'title': return `제목 ${s.title}`;
    case 'lyric': return `가사 "${s.lines[0]?.text ?? ''}"`;
    case 'practice': return `연습 ${GROUPS[s.group].character}`;
    case 'choir': return s.label;
    case 'end': return '마지막 화면';
  }
}

/**
 * Melody lanes for some groups over a span of beats: each group a lane (in the order given, top first),
 * its line in its key colour drawn in from the left as the slide appears, beads where it turns,
 * beat numbers above. One group → one tall lane with bar numbers.
 */
function melody(groups: number[], b0: number, b1: number, x0: number, x1: number, top: number, bottom: number, reveal: number, u: number, bars: boolean) {
  const span = b1 - b0;
  const xOf = (b: number) => x0 + ((b - b0) / span) * (x1 - x0);
  const laneH = (bottom - top) / groups.length;
  ctx.save();
  // beat grid
  for (let b = b0; b <= b1; b++) {
    const x = xOf(b);
    const bar = (b - b0) % 4 === 0;
    ctx.strokeStyle = `rgba(255,255,255,${bar ? 0.18 : 0.06})`;
    ctx.lineWidth = bar ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, top - 6 * u);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    if (b < b1) {
      ctx.font = `700 ${Math.round((bars ? 15 : 17) * u)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      if (bars) {
        if ((b - b0) % 4 === 0) ctx.fillText(`${(b - b0) / 4 + 1}`, xOf(b + 2), bottom + 26 * u);
      } else if (span <= 8) ctx.fillText(`${((b - b0) % 4) + 1}`, xOf(b + 0.5), top - 12 * u);
      else if ((b - b0) % 4 === 0) ctx.fillText(`${(b - b0) / 4 + 1}`, xOf(b + 2), top - 12 * u);
    }
  }
  // half bars (Bob's drop) get a soft marker
  groups.forEach((gi, row) => {
    const g = GROUPS[gi];
    const y = (note: number) => {
      const k = Math.max(0, g.notes.indexOf(note));
      const frac = g.notes.length > 1 ? k / (g.notes.length - 1) : 0.5;
      return top + laneH * row + laneH * (0.78 - 0.56 * frac);
    };
    if (!bars) {
      ctx.fillStyle = rgba(gi, 0.07);
      ctx.beginPath();
      ctx.roundRect(x0 - 96 * u, top + laneH * row + 4 * u, x1 - x0 + 104 * u, laneH - 8 * u, 12 * u);
      ctx.fill();
      ctx.font = `900 ${Math.round(20 * u)}px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = rgba(gi, 1, 0.25);
      ctx.fillText(g.character, x0 - 84 * u, top + laneH * (row + 0.5) + 7 * u);
    }
    // the line, with a short eased turn at each change
    const E = 0.18; // beats
    const pts: [number, number][] = [];
    const end = b0 + span * reveal;
    for (let b = b0; b <= end + 1e-6; b += 0.04) {
      const here = noteAt(gi, b);
      const s = stepAtBeat(b);
      const startB = Math.floor(b / TOTAL_BEATS) * TOTAL_BEATS + STEP_START[s];
      let yy = y(here);
      if (b - startB < E && b - E >= b0) {
        const prev = y(noteAt(gi, startB - 0.01));
        const p = (b - startB + E) / (2 * E);
        yy = prev + (yy - prev) * (0.5 - 0.5 * Math.cos(Math.PI * p));
      } else if (startB + BEATS[s] - b < E && b + E <= b1) {
        const nxt = y(noteAt(gi, startB + BEATS[s] + 0.01));
        const p = (b - (startB + BEATS[s]) + E) / (2 * E);
        yy = yy + (nxt - yy) * (0.5 - 0.5 * Math.cos(Math.PI * p));
      }
      pts.push([xOf(b), yy]);
    }
    const path = () => {
      ctx.beginPath();
      pts.forEach(([x, yy], k) => (k ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy)));
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';
    for (const [w, al, lift] of [[22, 0.08, 0], [10, 0.16, 0], [5, 0.95, 0.15], [1.6, 0.6, 0.8]] as const) {
      ctx.strokeStyle = rgba(gi, al, lift);
      ctx.lineWidth = w * u * (bars ? 1.3 : 1);
      path();
      ctx.stroke();
    }
    // beads where the part turns
    for (let s = 0; s < STEPS.length; s++) {
      const b = STEP_START[s];
      if (b <= b0 || b >= b1 || b > end) continue;
      if (noteAt(gi, b + 0.01) === noteAt(gi, b - 0.01)) continue;
      ctx.fillStyle = rgba(gi, 1, 0.6);
      ctx.beginPath();
      ctx.arc(xOf(b + E), y(noteAt(gi, b + 0.01)), 5 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  });
  ctx.restore();
}

/** A closed theatre curtain; mix 0 = fully open (panels off to the sides), 1 = closed. */
function curtain(mix: number, t: number, u: number) {
  if (mix < 0.002) return;
  const m = mix < 0.5 ? 4 * mix ** 3 : 1 - (-2 * mix + 2) ** 3 / 2;
  const half = W / 2 + 12 * u;
  const off = (1 - m) * (half + 30 * u);
  ctx.save();
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -off : W / 2 - 12 * u + off;
    const g = ctx.createLinearGradient(x0, 0, x0 + half, 0);
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      // folds: bunched a little tighter toward the outer edge, a slow ripple over time
      const ph = (side < 0 ? 1 - f : f) ** 0.85 * Math.PI * 2 * 6.5 + Math.sin(t * 0.6 + f * 4) * 0.25;
      const shade = 0.5 + 0.5 * Math.cos(ph);
      const r = Math.round(46 + 112 * shade);
      const gg = Math.round(6 + 20 * shade);
      const b = Math.round(14 + 26 * shade);
      g.addColorStop(f, `rgb(${r},${gg},${b})`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, half, H);
  }
  // top and bottom fall into shadow; a warm spot in the middle
  const v = ctx.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(0,0,0,0.6)');
  v.addColorStop(0.3, 'rgba(0,0,0,0.05)');
  v.addColorStop(0.75, 'rgba(0,0,0,0.1)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = m;
  const spot = ctx.createRadialGradient(W / 2, H * 0.5, 0, W / 2, H * 0.5, W * 0.42);
  spot.addColorStop(0, 'rgba(255,200,140,0.28)');
  spot.addColorStop(1, 'rgba(255,200,140,0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  // valance with a gold trim
  const vh = H * 0.1;
  ctx.fillStyle = '#5a0c18';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, vh);
  const n = 9;
  for (let k = n; k > 0; k--) {
    const xa = (W * k) / n;
    const xb = (W * (k - 1)) / n;
    ctx.quadraticCurveTo((xa + xb) / 2, vh + 26 * u, xb, vh);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(214,170,90,0.85)';
  ctx.lineWidth = 3 * u;
  ctx.stroke();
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
