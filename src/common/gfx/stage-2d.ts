// Plain Canvas 2D stand-in for StageGL, for devices where WebGL2 is missing or broken (old phones, a PC
// with GPU acceleration off). Same scene, simpler look: flat cutouts that still stretch, sway and dim,
// spotlights as soft gradients. The point is that the page keeps working (and the phone keeps singing).
// ?nogl forces it (testing).

import { prepareArt, type ArtDef, type PreparedArt } from './art.ts';
import { StageGL, type SceneDraw } from './stage-gl.ts';

/** What the pages use of a stage renderer. */
export interface Stage {
  pixel: number;
  load(defs: ArtDef[]): Promise<PreparedArt[]>;
  resize(cssW: number, cssH: number, dpr: number): void;
  render(time: number, scene: SceneDraw): void;
}

/** WebGL2 if it works, otherwise the 2D stand-in (on a fresh canvas if the old one got a GL context). */
export function createStage(canvas: HTMLCanvasElement): Stage {
  if (!new URLSearchParams(location.search).has('nogl')) {
    try {
      return new StageGL(canvas);
    } catch (err) {
      console.warn('WebGL2 stage failed, using 2D', err);
    }
  }
  let c = canvas;
  if (!c.getContext('2d')) {
    c = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(c);
  }
  return new Stage2D(c);
}

class Stage2D implements Stage {
  pixel = 0;
  private ctx: CanvasRenderingContext2D;
  private sprites: { art: PreparedArt; img: HTMLCanvasElement }[] = [];
  private w = 1;
  private h = 1;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  async load(defs: ArtDef[]): Promise<PreparedArt[]> {
    const arts = await Promise.all(defs.map(prepareArt));
    this.sprites = arts.map((art) => {
      const img = document.createElement('canvas');
      img.width = art.texW;
      img.height = art.texH;
      img.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(art.color), art.texW, art.texH), 0, 0);
      return { art, img };
    });
    return arts;
  }

  resize(cssW: number, cssH: number, dpr: number) {
    this.w = cssW;
    this.h = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
  }

  render(_time: number, scene: SceneDraw) {
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // back wall and floor
    const wall = ctx.createLinearGradient(0, 0, 0, scene.horizon);
    wall.addColorStop(0, '#0b0816');
    wall.addColorStop(1, '#1c1530');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    const floor = ctx.createLinearGradient(0, scene.horizon, 0, h);
    floor.addColorStop(0, '#2a2140');
    floor.addColorStop(1, '#0e0b18');
    ctx.fillStyle = floor;
    ctx.fillRect(0, scene.horizon, w, h - scene.horizon);
    // spotlights: a soft beam and a pool on the floor
    ctx.globalCompositeOperation = 'lighter';
    for (const s of scene.spots) {
      if (s.intensity < 0.01) continue;
      const [r, g, b] = s.color.map((v) => Math.round(Math.min(1, v) * 255));
      const a = Math.min(1, s.intensity) * 0.35;
      const beam = ctx.createLinearGradient(0, 0, 0, scene.floorY);
      beam.addColorStop(0, `rgba(${r},${g},${b},${a * 0.2})`);
      beam.addColorStop(1, `rgba(${r},${g},${b},${a * 0.6})`);
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(s.x - s.width * 0.25, 0);
      ctx.lineTo(s.x + s.width * 0.25, 0);
      ctx.lineTo(s.x + s.width, scene.floorY);
      ctx.lineTo(s.x - s.width, scene.floorY);
      ctx.fill();
      ctx.save();
      ctx.translate(s.x, scene.floorY);
      ctx.scale(1, 0.22);
      const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, s.width);
      pool.addColorStop(0, `rgba(${r},${g},${b},${a})`);
      pool.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = pool;
      ctx.fillRect(-s.width, -s.width, s.width * 2, s.width * 2);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    // characters
    scene.chars.forEach((c, i) => {
      const sp = this.sprites[i];
      if (!sp) return;
      const a = sp.art;
      const s = c.stretch;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      // sway as a lean from the feet, stretch tall and thin
      ctx.transform(1, 0, -c.sway * 0.12, 1, 0, 0);
      ctx.scale(1 / Math.sqrt(s), s);
      ctx.globalAlpha = Math.max(0.25, Math.min(1, 0.35 + 0.65 * c.lit));
      if (c.glow > 0.01) {
        ctx.shadowColor = `rgba(255,240,200,${Math.min(1, c.glow) * 0.8})`;
        ctx.shadowBlur = 24 * c.glow * c.scale * this.dpr;
      }
      ctx.drawImage(sp.img, -a.anchorO[0], -a.anchorO[1], a.sizeO[0], a.sizeO[1]);
      ctx.restore();
    });
  }
}
