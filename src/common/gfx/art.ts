// Character art: the flat cutouts plus the bits the shader needs to make them feel 3D.
// Coordinates are in the original PNG's pixels (measured from public/characters/*.png).
// When the layered originals arrive, only this table (and the files) should need to change.

const BASE = import.meta.env.BASE_URL;
/** The one-file slides build (scripts/build-slides-file.ts) puts the pictures in the page as data URLs. */
const INLINE = (globalThis as { __SHYOIR_ART__?: Record<string, string> }).__SHYOIR_ART__;
const pic = (name: string) => INLINE?.[name] ?? `${BASE}characters/${name}.png`;

export type CharKey = 'Bob' | 'Tori' | 'KeKe' | 'Leon';

export interface Ellipse { x: number; y: number; rx: number; ry: number }

export interface ArtDef {
  key: CharKey;
  file: string;
  /** Feet anchor x (the body's middle, ignoring tails). */
  anchorX: number;
  eyes: [Ellipse, Ellipse];
  /** Where the mouth goes when singing; the drawn mouth under it gets painted over. */
  mouth: Ellipse;
  /** Size relative to the others (Leon is drawn small). */
  scale: number;
  /** Spotlight / rim tint. */
  light: [number, number, number];
}

export const ART: Record<CharKey, ArtDef> = {
  Bob: {
    key: 'Bob', file: pic('bob'), anchorX: 101, scale: 1.05,
    eyes: [{ x: 77, y: 80, rx: 19, ry: 28 }, { x: 127, y: 80, rx: 19, ry: 28 }],
    mouth: { x: 101, y: 117, rx: 47, ry: 14 },
    light: [0.45, 0.85, 0.95],
  },
  Tori: {
    key: 'Tori', file: pic('tori'), anchorX: 102, scale: 1,
    eyes: [{ x: 77, y: 150, rx: 27, ry: 26 }, { x: 127, y: 150, rx: 27, ry: 26 }],
    mouth: { x: 102, y: 197, rx: 20, ry: 9 },
    light: [0.78, 0.6, 1.0],
  },
  KeKe: {
    key: 'KeKe', file: pic('keke'), anchorX: 92, scale: 1,
    eyes: [{ x: 53, y: 86, rx: 21, ry: 24 }, { x: 99, y: 86, rx: 24, ry: 26 }],
    mouth: { x: 76, y: 123, rx: 37, ry: 11 },
    light: [1.0, 0.85, 0.4],
  },
  Leon: {
    key: 'Leon', file: pic('leon'), anchorX: 56, scale: 1.3,
    eyes: [{ x: 33, y: 63, rx: 16, ry: 19 }, { x: 80, y: 63, rx: 16, ry: 19 }],
    mouth: { x: 57, y: 86, rx: 37, ry: 7 },
    light: [0.65, 0.95, 0.45],
  },
};

/** Prepared textures + geometry, all in "orig px" of the padded image. */
export interface PreparedArt {
  def: ArtDef;
  /** Straight-alpha color, edges bled so filtering doesn't darken the outline. */
  color: Uint8Array;
  /** rg = normal xy, b = puffiness height, a = outer glow falloff. */
  map: Uint8Array;
  texW: number;
  texH: number;
  /** Padded image size in orig px. */
  sizeO: [number, number];
  pad: number;
  /** Feet anchor in padded orig px. */
  anchorO: [number, number];
  heightO: number;
  widthO: number;
  /** Average body color, used to paint over the drawn mouth / close the eyes. */
  skin: [number, number, number];
}

const TEX_MAX = 512;

export async function prepareArt(def: ArtDef): Promise<PreparedArt> {
  const img = new Image();
  img.src = def.file;
  await img.decode();
  const W = img.width;
  const H = img.height;
  const pad = Math.round(Math.max(W, H) * 0.22);
  const Wp = W + pad * 2;
  const Hp = H + pad * 2;
  const S = TEX_MAX / Math.max(Wp, Hp);
  const tw = Math.round(Wp * S);
  const th = Math.round(Hp * S);

  const cv = document.createElement('canvas');
  cv.width = tw;
  cv.height = th;
  const c2 = cv.getContext('2d', { willReadFrequently: true })!;
  c2.imageSmoothingEnabled = true;
  c2.imageSmoothingQuality = 'high';
  c2.drawImage(img, pad * S, pad * S, W * S, H * S);
  const color = new Uint8Array(c2.getImageData(0, 0, tw, th).data.buffer);

  const n = tw * th;
  const inside = new Uint8Array(n);
  let minY = th, maxY = 0, minX = tw, maxX = 0;
  for (let i = 0; i < n; i++) {
    if (color[i * 4 + 3] >= 128) {
      inside[i] = 1;
      const x = i % tw, y = (i / tw) | 0;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }

  const skin = dominantColor(color, n);
  bleedEdges(color, inside, tw, th);

  const dIn = edt(inside, tw, th, true);
  const dOut = edt(inside, tw, th, false);

  // puffy dome: rounds over R px from the outline, flat in the middle
  const R = Math.min(maxX - minX, maxY - minY) * 0.2;
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, dIn[i] / R);
    h[i] = inside[i] ? Math.sqrt(1 - (1 - t) * (1 - t)) : 0;
  }
  blur(h, tw, th, 2);

  const glowFall = Math.max(maxX - minX, maxY - minY) * 0.075;
  const map = new Uint8Array(n * 4);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const i = y * tw + x;
      const hx = (h[i + (x < tw - 1 ? 1 : 0)] - h[i - (x > 0 ? 1 : 0)]) * 0.5;
      const hy = (h[i + (y < th - 1 ? tw : 0)] - h[i - (y > 0 ? tw : 0)]) * 0.5;
      let nx = -hx * R * 0.9;
      let ny = -hy * R * 0.9;
      const len = Math.hypot(nx, ny, 1);
      nx /= len;
      ny /= len;
      map[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
      map[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      map[i * 4 + 2] = Math.round(h[i] * 255);
      map[i * 4 + 3] = inside[i] ? 255 : Math.round(Math.exp(-dOut[i] / glowFall) * 255);
    }
  }

  return {
    def, color, map, texW: tw, texH: th, sizeO: [Wp, Hp], pad,
    anchorO: [def.anchorX + pad, maxY / S],
    heightO: (maxY - minY) / S,
    widthO: (maxX - minX) / S,
    skin,
  };
}

function dominantColor(px: Uint8Array, n: number): [number, number, number] {
  const hist = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    if (px[i * 4 + 3] < 250) continue;
    const k = ((px[i * 4] >> 4) << 8) | ((px[i * 4 + 1] >> 4) << 4) | (px[i * 4 + 2] >> 4);
    hist.set(k, (hist.get(k) ?? 0) + 1);
  }
  let best = 0, bestN = -1;
  for (const [k, v] of hist) if (v > bestN) { best = k; bestN = v; }
  let r = 0, g = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) {
    if (px[i * 4 + 3] < 250) continue;
    const k = ((px[i * 4] >> 4) << 8) | ((px[i * 4 + 1] >> 4) << 4) | (px[i * 4 + 2] >> 4);
    if (k !== best) continue;
    r += px[i * 4]; g += px[i * 4 + 1]; b += px[i * 4 + 2]; c++;
  }
  return [r / c / 255, g / c / 255, b / c / 255];
}

/** Copy edge colors outward into transparent pixels so bilinear filtering keeps the outline clean. */
function bleedEdges(px: Uint8Array, inside: Uint8Array, w: number, h: number) {
  let filled = Uint8Array.from(inside);
  for (let pass = 0; pass < 6; pass++) {
    const next = Uint8Array.from(filled);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (filled[i]) continue;
        let r = 0, g = 0, b = 0, c = 0;
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          if (j < 0 || j >= w * h || !filled[j]) continue;
          r += px[j * 4]; g += px[j * 4 + 1]; b += px[j * 4 + 2]; c++;
        }
        if (!c) continue;
        px[i * 4] = r / c; px[i * 4 + 1] = g / c; px[i * 4 + 2] = b / c;
        next[i] = 1;
      }
    }
    filled = next;
  }
}

/** Exact Euclidean distance transform (Felzenszwalb). inside=true: distance from inside pixels to the outline. */
function edt(mask: Uint8Array, w: number, h: number, inside: boolean): Float32Array {
  const INF = 1e20;
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = (mask[i] === 1) === inside ? INF : 0;
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const pass = (len: number, get: (k: number) => number, set: (k: number, val: number) => void) => {
    for (let k = 0; k < len; k++) f[k] = get(k);
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
    for (let q = 0; q < len; q++) set(q, d[q]);
  };
  for (let x = 0; x < w; x++) pass(h, (k) => g[k * w + x], (k, val) => (g[k * w + x] = val));
  for (let y = 0; y < h; y++) pass(w, (k) => g[y * w + k], (k, val) => (g[y * w + k] = val));
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(g[i]);
  return out;
}

function blur(a: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(a.length);
  const win = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[y * w + Math.min(w - 1, Math.max(0, x + k))];
      tmp[y * w + x] = s / win;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      a[y * w + x] = s / win;
    }
  }
}
