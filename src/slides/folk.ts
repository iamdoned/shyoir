// Song 1 (산만한시선 「노래가 되면 예쁠거야」) has its own look: no stage, no characters, no phones.
// A folk duo's song about poverty and hurt turning into something pretty, so: warm paper in late
// afternoon light, hand-drawn wildflowers growing in the corners, petals drifting down, the words in
// a soft serif appearing like ink. The stage (and the QR intermission) fades in after it.
import type { Line } from './deck.ts';

export const SERIF = `'Gowun Batang', 'AppleMyungjo', 'Batang', serif`;
export const PEN = `'Nanum Pen Script', 'Gowun Batang', 'AppleMyungjo', cursive`;

const INK = [74, 58, 46];
const ink = (a: number) => `rgba(${INK[0]},${INK[1]},${INK[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const PETAL = ['#eaa9a6', '#f2c3b5', '#f4d8a8', '#d9b8d6', '#f0b8a0'];
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
const easeInOut = (x: number) => {
  const v = clamp01(x);
  return v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2;
};

/** Ask the browser for the web fonts (only the glyphs we draw), so canvas text switches to them. */
export function loadFolkFonts(sample: string) {
  if (!document.fonts) return;
  for (const f of [`400 40px 'Gowun Batang'`, `700 40px 'Gowun Batang'`, `400 40px 'Nanum Pen Script'`]) {
    document.fonts.load(f, sample).catch(() => {});
  }
}

interface Stem {
  side: -1 | 1;
  x: number; // 0..1 from the corner
  h: number; // fraction of H
  bend: number;
  lean: number;
  flower: 'daisy' | 'bud' | 'bell';
  petals: number;
  colour: string;
  size: number;
  leaves: number[];
  phase: number;
  delay: number;
}

interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  flip: number;
  vf: number;
  size: number;
  colour: string;
  age: number;
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export class Folk {
  private stems: Stem[] = [];
  private petals: Petal[] = [];
  private grain: CanvasPattern | null = null;
  /** when the folk look appeared (the flowers grow in once), wall-clock seconds */
  private since: number | null = null;
  private shown = 0;

  constructor(private ctx: CanvasRenderingContext2D) {
    const r = rng(7);
    for (const side of [-1, 1] as const) {
      const n = side < 0 ? 6 : 5;
      for (let k = 0; k < n; k++) {
        const kind = r();
        this.stems.push({
          side,
          x: 0.02 + (k / n) * 0.15 + r() * 0.02,
          h: 0.14 + r() * 0.22 + (k % 2 ? 0 : 0.06),
          bend: (r() - 0.5) * 0.08,
          lean: (r() - 0.3) * 0.05 * -side,
          flower: kind < 0.5 ? 'daisy' : kind < 0.8 ? 'bud' : 'bell',
          petals: 6 + Math.floor(r() * 3),
          colour: PETAL[Math.floor(r() * PETAL.length)],
          size: 0.7 + r() * 0.6,
          leaves: [0.25 + r() * 0.2, 0.5 + r() * 0.2].slice(0, 1 + Math.floor(r() * 2)),
          phase: r() * 6.28,
          delay: r() * 0.9,
        });
      }
    }
    // paper grain
    const g = document.createElement('canvas');
    g.width = g.height = 160;
    const gc = g.getContext('2d')!;
    const img = gc.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 90 + Math.random() * 120;
      img.data[i] = v;
      img.data[i + 1] = v * 0.92;
      img.data[i + 2] = v * 0.82;
      img.data[i + 3] = Math.random() < 0.5 ? 26 : 0;
    }
    gc.putImageData(img, 0, 0);
    this.grain = gc.createPattern(g, 'repeat');
  }

  /** The whole folk world, painted over the stage with opacity `mix`. `bloom` (0..1) = more petals,
   *  warmer light (the last line). */
  background(W: number, H: number, t: number, dt: number, u: number, mix: number, bloom: number) {
    const ctx = this.ctx;
    if (mix < 0.002) {
      this.since = null;
      this.petals.length = 0;
      return;
    }
    this.since ??= t;
    this.shown = t - this.since;
    ctx.save();
    ctx.globalAlpha = mix;
    // paper, warm toward the bottom
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#f7f0e6');
    bg.addColorStop(1, '#efe0cc');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // late-afternoon light from the upper left, slowly breathing
    const lx = W * (0.18 + 0.02 * Math.sin(t * 0.13));
    const light = ctx.createRadialGradient(lx, -H * 0.1, 0, lx, -H * 0.1, Math.max(W, H) * (0.95 + 0.25 * bloom));
    light.addColorStop(0, `rgba(255,205,160,${0.55 + 0.25 * bloom})`);
    light.addColorStop(0.45, `rgba(255,190,170,${0.16 + 0.14 * bloom})`);
    light.addColorStop(1, 'rgba(255,190,170,0)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, W, H);
    // soft vignette
    const vg = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.45, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(120,80,50,0)');
    vg.addColorStop(1, 'rgba(120,80,50,0.16)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    if (this.grain) {
      ctx.globalAlpha = mix * 0.5;
      ctx.fillStyle = this.grain;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = mix;
    }
    // light dust in the beam
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 26; k++) {
      const px = (Math.sin(k * 12.9898) * 43758.5453) % 1;
      const py = (Math.sin(k * 78.233) * 12345.678) % 1;
      const x = (Math.abs(px) * W * 0.7 + t * (4 + (k % 5)) * u) % (W * 0.7);
      const y = Math.abs(py) * H * 0.7 + Math.sin(t * 0.4 + k) * 10 * u;
      const a = 0.25 + 0.25 * Math.sin(t * 0.9 + k * 1.7);
      ctx.fillStyle = `rgba(255,225,190,${(a * mix).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, (1 + (k % 3)) * u, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    this.flowers(W, H, t, u);
    this.drift(W, H, t, dt, u, bloom);
    ctx.restore();
  }

  private flowers(W: number, H: number, t: number, u: number) {
    const ctx = this.ctx;
    for (const s of this.stems) {
      const g = easeOut((this.shown - 0.3 - s.delay) / 2.2);
      if (g <= 0) continue;
      const bx = s.side < 0 ? W * s.x : W * (1 - s.x);
      const by = H + 4 * u;
      const h = H * s.h;
      const sway = Math.sin(t * 0.7 + s.phase) * 7 * u * s.h * 3;
      const tipX = bx + W * s.lean + sway;
      const tipY = by - h;
      const cx = bx + W * s.bend;
      const cy = by - h * 0.55;
      const at = (p: number): [number, number] => {
        const q = 1 - p;
        return [q * q * bx + 2 * q * p * cx + p * p * tipX, q * q * by + 2 * q * p * cy + p * p * tipY];
      };
      ctx.strokeStyle = ink(0.55);
      ctx.lineWidth = 1.7 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const N = 30;
      for (let i = 0; i <= N * g; i++) {
        const [x, y] = at(i / N);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
      // leaves
      for (const lp of s.leaves) {
        const lg = easeOut((g - lp) / 0.25);
        if (lg <= 0) continue;
        const [x, y] = at(lp);
        const [x2, y2] = at(lp + 0.02);
        const dir = Math.atan2(y2 - y, x2 - x);
        const side = (lp * 10) % 2 > 1 ? 1 : -1;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(dir + side * 0.9);
        ctx.fillStyle = 'rgba(150,165,120,0.75)';
        ctx.strokeStyle = ink(0.45);
        ctx.lineWidth = 1.1 * u;
        ctx.beginPath();
        ctx.ellipse(11 * u * lg, 0, 12 * u * lg, 4.5 * u * lg, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // the flower
      const fg = easeOut((g - 0.75) / 0.25);
      if (fg <= 0) continue;
      const r = 13 * u * s.size * fg;
      ctx.save();
      ctx.translate(tipX, tipY);
      ctx.rotate(Math.sin(t * 0.7 + s.phase) * 0.12);
      ctx.strokeStyle = ink(0.5);
      ctx.lineWidth = 1.1 * u;
      if (s.flower === 'daisy') {
        for (let k = 0; k < s.petals; k++) {
          ctx.save();
          ctx.rotate((k / s.petals) * Math.PI * 2 + s.phase);
          ctx.fillStyle = s.colour;
          ctx.beginPath();
          ctx.ellipse(0, -r * 0.62, r * 0.3, r * 0.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = '#d9a441';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (s.flower === 'bud') {
        ctx.fillStyle = s.colour;
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.35, r * 0.38, r * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(150,165,120,0.85)';
        ctx.beginPath();
        ctx.moveTo(-r * 0.4, -r * 0.05);
        ctx.quadraticCurveTo(0, r * 0.35, r * 0.4, -r * 0.05);
        ctx.quadraticCurveTo(0, -r * 0.15, -r * 0.4, -r * 0.05);
        ctx.fill();
        ctx.stroke();
      } else {
        // a little bell hanging off the tip
        for (const [dx, dy] of [[-0.5, 0.2], [0.45, 0.45], [0, -0.3]]) {
          ctx.fillStyle = s.colour;
          ctx.beginPath();
          ctx.arc(dx * r, dy * r, r * 0.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drift(W: number, H: number, t: number, dt: number, u: number, bloom: number) {
    const ctx = this.ctx;
    const want = 16 + 26 * bloom;
    if (this.petals.length < want && Math.random() < dt * (1.6 + 4 * bloom)) {
      this.petals.push({
        x: Math.random() * W * 1.1 - W * 0.05,
        y: -20 * u,
        vx: (8 + Math.random() * 16) * u,
        vy: (18 + Math.random() * 22) * u,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 1.6,
        flip: Math.random() * 6.28,
        vf: 1.2 + Math.random() * 1.8,
        size: (7 + Math.random() * 8) * u,
        colour: PETAL[Math.floor(Math.random() * PETAL.length)],
        age: 0,
      });
    }
    for (let k = this.petals.length - 1; k >= 0; k--) {
      const p = this.petals[k];
      p.age += dt;
      p.x += (p.vx + Math.sin(t * 0.8 + k) * 14 * u) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += p.vf * dt;
      if (p.y > H + 30 * u) {
        this.petals.splice(k, 1);
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(Math.cos(p.flip), 1);
      ctx.globalAlpha *= 0.8 * clamp01(p.age / 0.8);
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.6, p.size * 0.6, p.size * 0.7, 0, p.size);
      ctx.bezierCurveTo(-p.size * 0.6, p.size * 0.7, -p.size * 0.9, -p.size * 0.6, 0, -p.size);
      ctx.fill();
      ctx.restore();
    }
  }

  /** A line of words that appears like ink flowing left to right. */
  private inkLine(s: string, x: number, y: number, px: number, p: number, font: string, colour: number[], maxW: number) {
    const ctx = this.ctx;
    ctx.font = `${font.replace('PX', String(Math.round(px)))}`;
    let w = ctx.measureText(s).width;
    if (w > maxW) {
      ctx.font = font.replace('PX', String(Math.round((px * maxW) / w)));
      w = maxW;
    }
    if (p <= 0) return;
    const left = x - w / 2;
    const feather = Math.max(40, w * 0.25);
    const edge = left - feather + (w + feather * 2) * p;
    const c = `rgba(${colour[0]},${colour[1]},${colour[2]},`;
    if (p >= 1) ctx.fillStyle = `${c}1)`;
    else {
      // opaque up to (edge - feather), clear from edge on
      const grad = ctx.createLinearGradient(edge - feather, 0, edge, 0);
      grad.addColorStop(0, `${c}1)`);
      grad.addColorStop(1, `${c}0)`);
      ctx.fillStyle = grad;
    }
    ctx.textAlign = 'center';
    ctx.fillText(s, x, y);
  }

  title(W: number, H: number, title: string, artist: string, age: number, u: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    const y = H * 0.42;
    this.inkLine(title, W / 2, y, 78 * u, easeOut((age - 0.1) / 0.8), `700 PXpx ${SERIF}`, INK, W * 0.8);
    // a hand-drawn underline
    const p = easeInOut((age - 0.6) / 0.8);
    if (p > 0) {
      ctx.strokeStyle = 'rgba(214,140,130,0.75)';
      ctx.lineWidth = 2.4 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const x0 = W / 2 - 230 * u;
      const x1 = W / 2 + 230 * u;
      for (let i = 0; i <= 60 * p; i++) {
        const f = i / 60;
        const x = x0 + (x1 - x0) * f;
        const yy = y + 30 * u + Math.sin(f * Math.PI * 3.2) * 3.5 * u + f * 4 * u;
        if (i) ctx.lineTo(x, yy);
        else ctx.moveTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha *= easeOut((age - 0.9) / 0.7);
    ctx.font = `400 ${Math.round(54 * u)}px ${PEN}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(176,96,88,0.95)';
    ctx.fillText(artist, W / 2, y + 92 * u);
    ctx.restore();
  }

  /** One stanza. `finale` = the last line of the song, held: bigger, slower, warmer. */
  lyric(W: number, H: number, lines: Line[], age: number, u: number, finale: boolean) {
    const ctx = this.ctx;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    const maxPx = (finale ? 96 : 60) * u;
    const gap = 1.62;
    const px = Math.min(maxPx, (H * 0.6) / (lines.length * gap));
    const y0 = H * 0.44 - ((lines.length - 1) * px * gap) / 2 + px * 0.35;
    // about as quick as the stage lyrics: each line inks in within half a second
    const per = finale ? 0.9 : 0.45;
    lines.forEach((l, k) => {
      const p = easeOut((age - 0.05 - k * 0.12) / per);
      this.inkLine(l.text, W / 2, y0 + k * px * gap, px, p, `700 PXpx ${SERIF}`, INK, W * 0.74);
    });
    if (finale) {
      const p = easeOut((age - 0.9) / 1.2);
      if (p > 0) {
        ctx.globalAlpha *= p * 0.8;
        ctx.font = `400 ${Math.round(34 * u)}px ${PEN}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(176,96,88,0.9)';
        ctx.fillText('♡', W / 2, y0 + px * 1.25);
      }
    }
    ctx.restore();
  }
}
