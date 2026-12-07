// The phone screen: the same spotlit stage as the main screen, four characters in a row, and a guide line.
// Up/down stretches a character to a note (Blob Opera–style); sideways leans it over and adds the rich
// (lower-octave) layer. The guide is one calm melody line in the character's key colour, flowing in from
// the right, with the odd particle or wisp drifting off it. No note names: the line alone shows where to go.
//
// Two ways to hold a character:
//   mine = null    → touch any character and it sings (prototype; several fingers → several characters)
//   mine = group   → this phone's character; a finger anywhere on the screen drives it (the show)
// follow = group   → that group leads; the others sing their guide notes by themselves while it holds,
//                    and lean sideways with it (the leader screen, mirrored to the stage monitor)
// lanes            → every group's guide line in its own lane at the top, on one time axis, so the whole
//                    room can read their part off one screen
import { ART, type CharKey } from '../common/gfx/art.ts';
import { type CharDraw, type Spot } from '../common/gfx/stage-gl.ts';
import { createStage, type Stage } from '../common/gfx/stage-2d.ts';
import { EXTRA_CHARACTER, GROUPS, STAGE_COLUMN, STEPS, type GroupDef } from '../shared/score.ts';
import type { ChoirEngine } from '../play/audio.ts';
import { BEATS, BEAT, HALF, RICH_FROM, STARTS, TOTAL, blended, bounds, clamp, easeCos, mod, richAt, stepAt, type SongClock } from './clock.ts';

// slot i = GROUPS[i] for i < 3, then Leon; STAGE_COLUMN says where each slot stands
const ORDER: CharKey[] = [...GROUPS.map((g) => g.character as CharKey), EXTRA_CHARACTER.character as CharKey];
const LEON = 3;
const SINGERS = GROUPS.length; // ORDER[i] is GROUPS[i] for i < SINGERS
const RANGE = 1.9; // stretch from the lowest to the highest note

export interface Overlay {
  title: string;
  sub?: string;
  /** Dim the stage (and keep fingers from singing). */
  block?: boolean;
}

export interface GuideOptions {
  clock: SongClock;
  /** Audio per group (null while not loaded / not this phone's). */
  engines: (ChoirEngine | null)[];
  mine: number | null;
  initialFocus?: number;
  /** Called every frame for each singing group (and once with note null when a finger lifts). */
  onInput?: (gi: number, note: number | null, rich: number) => void;
  /** First touch anywhere (unlock audio here). */
  onFirstTap?: () => void;
  /** Auto mode: the note follows the guide; the finger only holds and pushes sideways. */
  auto?: () => boolean;
  /** Message drawn over the stage (loading, tap to start, not your turn...). */
  overlay?: () => Overlay | null;
  /** Elements that keep their own taps (buttons). */
  ignore?: string;
  /** Leader group: every other group follows the guide by itself while the leader holds, and mirrors its lean. */
  follow?: number;
  /** All groups' guide lines in lanes at the top instead of one line into the focused character. */
  lanes?: boolean;
  /** Replaces the idle hint at the bottom. */
  hint?: string;
  /**
   * Free play (no song timeline on the phone): no guide line, no bar map — just markers for where each
   * character's notes are, in one of three styles (mockups): ladder ticks, halo rings, or a trail of what
   * you just sang.
   */
  marker?: Marker;
  /** Leon's taps (staccato one-shots). Without it, touching Leon only makes him hop. */
  leon?: { tap(withD: boolean): void; addD(): void };
}
export type Marker = 'ladder' | 'halo' | 'trace';

// ---------- colours: each character's key colour, brightened for a dark stage ----------
const KEY = ORDER.map((k) => ART[k].light.map((c) => Math.round(40 + c * 215)));
const rgba = (i: number, a: number, lift = 0) => {
  const [r, g, b] = KEY[i].map((c) => Math.round(c + (255 - c) * lift));
  return `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(3)})`;
};
function stretchFor(g: GroupDef, note: number) {
  const n = g.notes.length;
  const k = Math.max(0, g.notes.indexOf(note));
  return n > 1 ? 1 + (k / (n - 1)) * RANGE : 1 + RANGE / 2;
}

interface Hold { gi: number; x0: number; x: number; y: number; at: number }
interface Anim { stretch: number; vel: number; open: number; glow: number; rich: number; lean: number; blinkAt: number; phase: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number }
/** Motes ride the line in song time, so they flow along with it. */
interface Mote { tau: number; off: number; size: number; born: number; life: number }
/** A thin wisp that peels off the line for a moment. */
interface Wisp { tau: number; span: number; amp: number; phase: number; born: number; life: number }

export function mountGuide(glCanvas: HTMLCanvasElement, ui: HTMLCanvasElement, opts: GuideOptions) {
  const ctx = ui.getContext('2d')!;
  const gfx = createStage(glCanvas);
  const { clock, engines, mine } = opts;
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
    const floorY = H * 0.8;
    // free play has no guide above the heads, so the characters get more of the screen
    const base = Math.min((slot * 0.92) / 205, (H * (opts.marker ? 0.19 : 0.15)) / 236);
    return { slot, floorY, horizon: H * 0.66, base, x: (i: number) => slot * (STAGE_COLUMN[i] + 0.5) };
  }

  // ----- effects -----
  const sparks: Spark[] = [];
  const motes: Mote[] = [];
  const wisps: Wisp[] = [];
  let nextWisp = 0;
  const clearEffects = () => {
    sparks.length = 0;
    motes.length = 0;
    wisps.length = 0;
  };

  // ----- touch -----
  const holds = new Map<number, Hold>();
  /** Fingers on Leon: where they landed, how far sideways, whether the D has been played. */
  const leonHolds = new Map<number, { x0: number; dx: number; d: boolean }>();
  /** 1 on a Leon tap, fading: his mouth and light flash with it. */
  let leonHit = 0;
  let focus = mine ?? clamp(opts.initialFocus ?? 1, 0, SINGERS - 1);
  let lastTouch = -1e9;
  let tapped = false;
  const wasSinging = GROUPS.map(() => false);

  window.addEventListener('pointerdown', (e) => {
    const target = e.target as Element | null;
    if (opts.ignore && target?.closest?.(opts.ignore)) return;
    if (!tapped) {
      tapped = true;
      opts.onFirstTap?.();
    }
    lastTouch = performance.now();
    let i = mine ?? STAGE_COLUMN.indexOf(clamp(Math.floor(e.clientX / layout().slot), 0, ORDER.length - 1));
    if (i === LEON) {
      // a tap: one staccato note now; with the D on top if someone else is pushing sideways right now
      const othersSide = GROUPS.some((_, gi) => holdOf(gi) !== null && anim[gi].rich > 0.3);
      opts.leon?.tap(othersSide);
      leonHolds.set(e.pointerId, { x0: e.clientX, dx: 0, d: othersSide });
      anim[LEON].vel += 2.5;
      leonHit = 1;
      return;
    }
    i = clamp(i, 0, SINGERS - 1);
    holds.set(e.pointerId, { gi: i, x0: e.clientX, x: e.clientX, y: e.clientY, at: lastTouch });
    if (i !== focus) {
      focus = i;
      clearEffects();
    }
  });
  window.addEventListener('pointermove', (e) => {
    const lh = leonHolds.get(e.pointerId);
    if (lh) {
      lh.dx = e.clientX - lh.x0;
      // sliding sideways on Leon adds the D (once per touch)
      if (!lh.d && Math.abs(lh.dx) > layout().slot * 0.25) {
        lh.d = true;
        opts.leon?.addD();
        leonHit = Math.max(leonHit, 0.8);
      }
      lastTouch = performance.now();
      return;
    }
    const h = holds.get(e.pointerId);
    if (!h) return;
    h.x = e.clientX;
    h.y = e.clientY;
    lastTouch = performance.now();
  });
  const release = (e: PointerEvent) => {
    holds.delete(e.pointerId);
    leonHolds.delete(e.pointerId);
    lastTouch = performance.now();
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  function holdOf(gi: number): Hold | null {
    let best: Hold | null = null;
    for (const h of holds.values()) if (h.gi === gi && (!best || h.at > best.at)) best = h;
    return best;
  }

  // ----- characters -----
  const anim: Anim[] = ORDER.map((_, i) => ({
    stretch: 1, vel: 0, open: 0, glow: 0, rich: 0, lean: 0, blinkAt: performance.now() + 800 + Math.random() * 3000, phase: i * 1.9,
  }));
  let arts: Awaited<ReturnType<Stage['load']>> = [];
  gfx.load(ORDER.map((k) => ART[k])).then(
    (a) => (arts = a),
    (e) => console.error('character art failed to load', e),
  );
  const heightPx = (i: number, L: ReturnType<typeof layout>) => (arts[i]?.heightO ?? 200) * L.base * ART[ORDER[i]].scale;

  let last = performance.now();
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    const T = clock.at(now); // song position
    const beatSec = clock.beatSeconds();
    const L = layout();
    const step = stepAt(T);
    const ease = (cur: number, target: number, speed: number) => cur + (target - cur) * Math.min(1, dt * speed);
    const yFor = (gi: number, s: number) => L.floorY - heightPx(gi, L) * s;
    const targetY = (gi: number, tau: number) => yFor(gi, blended(tau, (i) => stretchFor(GROUPS[gi], STEPS[i].notes[gi])));
    const overlay = opts.overlay?.() ?? null;
    const blocked = !!overlay?.block;
    const ghost = holds.size === 0 && now - lastTouch > 3500 && !blocked;
    const pull = L.slot * 0.9; // sideways distance for the full rich layer
    const auto = opts.auto?.() ?? false;
    const free = opts.marker !== undefined;
    const leadHold = opts.follow !== undefined && !blocked ? holdOf(opts.follow) : null;
    leonHit *= Math.exp(-dt * 7); // a staccato flash

    // ----- characters -----
    const singing: boolean[] = [];
    const chars: CharDraw[] = [];
    const spots: Spot[] = [];
    ORDER.forEach((key, i) => {
      const a = anim[i];
      const scale = L.base * ART[key].scale;
      let target = 1 + 0.015 * Math.sin(t * 1.6 + a.phase);
      let wantRich = 0;
      let wantLean = 0;
      let sing = false;
      let held = false;
      if (i !== LEON) {
        const g = GROUPS[i];
        const follower = opts.follow !== undefined && i !== opts.follow;
        const guided = auto || follower; // the note comes from the guide, the finger only holds and leans
        const h = blocked ? null : follower ? leadHold : holdOf(i);
        const hp = heightPx(i, L);
        if (h) {
          const y = clamp(h.y, yFor(i, 1 + RANGE) - 30, yFor(i, 1) + 12);
          target = guided ? (L.floorY - targetY(i, T)) / hp : (L.floorY - y) / hp;
          const dx = h.x - h.x0;
          wantRich = Math.min(1, Math.abs(dx) / pull);
          wantLean = clamp(dx / pull, -1, 1);
          sing = held = true;
        } else if (ghost && (i === focus || (opts.follow !== undefined && opts.lanes))) {
          if (free) {
            // idle demo: step up and down through the notes, lean over now and then
            const n = g.notes.length;
            const k = Math.floor(t / 1.2) % (2 * n - 2 || 1);
            target = stretchFor(g, g.notes[k < n ? k : 2 * n - 2 - k]);
            wantRich = Math.max(0, Math.sin(t * 0.45)) ** 2 * 0.8;
          } else {
            target = (L.floorY - targetY(i, T)) / hp;
            wantRich = richAt(T) * 0.85;
          }
          wantLean = wantRich * (0.8 + 0.2 * Math.sin(t * 0.8));
          sing = true;
        }
        a.rich = ease(a.rich, wantRich, 6);
        // sound only for real fingers: the guide note in auto mode, else the note nearest the head
        let note: number | null = null;
        if (h) {
          if (guided) note = STEPS[stepAt(T + 0.1)].notes[i];
          else {
            let best = Infinity;
            for (const n of g.notes) {
              const d = Math.abs(stretchFor(g, n) - target);
              if (d < best) (best = d), (note = n);
            }
          }
        }
        engines[i]?.set({ note, rich: a.rich });
        if (h || wasSinging[i]) opts.onInput?.(i, note, a.rich);
        wasSinging[i] = !!h;
      }
      if (i === LEON) {
        let dx = 0;
        for (const lh of leonHolds.values()) dx = lh.dx;
        wantLean = clamp(dx / pull, -1, 1);
        a.open = Math.max(a.open, leonHit * 0.75);
      }
      singing[i] = sing;
      a.lean = ease(a.lean, wantLean, 9);
      a.open = ease(a.open, sing ? 0.65 + 0.25 * a.rich + 0.08 * Math.sin(t * 7 + a.phase) : 0, 10);
      a.glow = ease(a.glow, sing ? a.rich : 0, 5);

      const stiff = held ? 260 : 140;
      a.vel += (target - a.stretch) * stiff * dt;
      a.vel *= Math.exp(-(held ? 16 : 9) * dt);
      a.stretch += a.vel * dt;

      let blink = 0;
      {
        const since = now - a.blinkAt;
        if (since > 0) blink = Math.max(0, 1 - Math.abs(since - 70) / 70);
        if (since > 140) a.blinkAt = now + 2200 + Math.random() * 3800;
      }
      // Blob Opera–style sideways: the body slides a little and the head leans further
      const x = L.x(i) + a.lean * L.slot * 0.14;
      const width = arts[i] ? arts[i].widthO * scale : 100;
      const dim = blocked ? 0.6 : 1;
      const lit = (i === LEON ? 0.45 + 0.55 * leonHit : sing ? 1 : i === focus ? 0.8 : 0.55) * dim;
      const intensity = (i === LEON ? 0.15 + 0.85 * leonHit : sing ? 1 : i === focus ? 0.5 : 0.2) * dim;
      chars.push({
        x, y: L.floorY, scale, stretch: a.stretch, sway: a.lean * 2.4 + Math.sin(t * 1.1 + a.phase) * 0.25,
        open: a.open, blink, glow: a.glow, lit,
      });
      spots.push({ x, intensity, color: ART[key].light, width: width * 0.62, shadow: (width * 0.45) / Math.sqrt(a.stretch) });
    });
    gfx.render(t, { chars, spots, horizon: L.horizon, floorY: L.floorY, flash: 0 });

    // ----- overlay -----
    ctx.clearRect(0, 0, W, H);
    const font = (w: number, px: number) => `${w} ${Math.round(px)}px -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`;
    const u = Math.min(W / 390, H / 640); // phone portrait ≈ 1; a landscape monitor doesn't blow the text up
    const f = focus;
    const lanes = !!opts.lanes;
    let lanesBottom = Infinity;
    for (let i = 0; i < SINGERS; i++) lanesBottom = Math.min(lanesBottom, yFor(i, 1 + RANGE) - 22 * u);
    const lanesTop = 48 * u;
    lanesBottom = Math.max(lanesTop + 100 * u, lanesBottom);
    const nowX = L.x(f);
    const ringY = targetY(f, T);
    const headY = yFor(f, anim[f].stretch);
    const pxPerSec = W * 0.17;
    const rNow = richAt(T);
    const pulseHz = 1 / beatSec;

    if (!blocked && free) drawMarkers(opts.marker!, singing, t, dt, u, L, ghost);
    if (!blocked && !free) {
      // spawn effects: a few motes always, more in the rich part; a wisp now and then
      const ahead = (W - nowX) / pxPerSec;
      let want = lanes ? 0 : dt * (6 + 22 * rNow + (singing[f] ? 6 : 0));
      while (want > 0) {
        if (want >= 1 || Math.random() < want) {
          motes.push({ tau: T + 0.1 + Math.random() * ahead, off: (Math.random() - 0.5) * (8 + 18 * rNow) * u, size: (0.7 + Math.random() * 1.6) * u, born: t, life: 1.2 + Math.random() * 1.4 });
        }
        want -= 1;
      }
      if (!lanes && t > nextWisp) {
        wisps.push({ tau: T + 0.2 + Math.random() * ahead * 0.7, span: (0.2 + Math.random() * 0.25) * (W / pxPerSec), amp: (7 + Math.random() * 9) * u * (1 + rNow * 0.6), phase: Math.random() * 6.28, born: t, life: 1.6 + Math.random() * 1.2 });
        nextWisp = t + (rNow > 0.5 ? 0.7 + Math.random() * 1.1 : 1.8 + Math.random() * 2.2);
      }
      if (lanes) drawLanes(T, singing, u, lanesTop, lanesBottom);
      else drawGuide(T, t, f, nowX, pxPerSec, (tau) => targetY(f, tau), u);

      // the ring at "now": where the head should be
      const active = singing[f];
      const match = active && Math.abs(headY - ringY) < 14 * u;
      const ringR = 14 * u * (1 + 0.08 * Math.sin(t * 2 * Math.PI * pulseHz));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(nowX, ringY, 0, nowX, ringY, ringR * 3);
      halo.addColorStop(0, rgba(f, match ? 0.6 : 0.25, match ? 0.3 : 0));
      halo.addColorStop(1, rgba(f, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(nowX, ringY, ringR * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = 2.5 * u;
      ctx.strokeStyle = match ? rgba(f, 1, 0.35) : 'rgba(255,255,255,0.8)';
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
        ctx.fillStyle = rgba(f, s.life, 0.5);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.2 * u * s.life + 0.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // ghost finger (idle demo)
      if (ghost) {
        const fx = nowX + anim[f].lean * 40 * u;
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.beginPath();
        ctx.arc(fx, ringY + 4 * u, 22 * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // sideways nudge beside the ring
      const richSoon = Math.max(rNow, richAt(T + 1.2));
      if (active && richSoon > 0.5 && anim[f].rich < 0.6) {
        const a = Math.min(1, (richSoon - 0.5) * 2) * (1 - anim[f].rich / 0.6);
        const slide = ((t * 0.9) % 1) * 18 * u;
        ctx.globalAlpha = a;
        ctx.fillStyle = rgba(f, 1, 0.2);
        ctx.textAlign = 'left';
        ctx.font = font(900, 22 * u);
        ctx.fillText('›', nowX + 26 * u + slide, ringY + 8 * u);
        ctx.fillText('›', nowX + 38 * u + slide, ringY + 8 * u);
        ctx.font = font(800, 13 * u);
        ctx.fillText('옆으로 밀면 더 풍성하게', Math.min(nowX + 24 * u, W - 160 * u), ringY + 34 * u);
        ctx.globalAlpha = 1;
      }
    }

    if (!free) {
      // ----- header -----
      ctx.textAlign = 'left';
      ctx.font = font(800, 15 * u);
      ctx.fillStyle = rgba(f, 1, 0.15);
      ctx.fillText(lanes ? '' : `${GROUPS[f].character} · ${GROUPS[f].part}`, 16 * u, Math.max(30 * u, 26));

      // the 8 bars as a little melody map of the focused character: each chord a dash at its height
      if (!lanes) {
        const g = GROUPS[f];
        const barW = Math.min(W * 0.58, 250 * u);
        const bx = W - 16 * u - barW;
        const by = 22 * u;
        const rise = 22 * u;
        const gap = 3 * u;
        const inLoop = mod(T, TOTAL);
        const segY = (i: number) => {
          const k = g.notes.indexOf(STEPS[i].notes[f]);
          return by + rise * (g.notes.length > 1 ? 1 - k / (g.notes.length - 1) : 0.5);
        };
        ctx.lineCap = 'round';
        STEPS.forEach((_, i) => {
          const x = bx + (STARTS[i] / TOTAL) * barW;
          const w = (BEATS[i] * BEAT * barW) / TOTAL - gap;
          const y = segY(i);
          const fill = clamp((inLoop - STARTS[i]) / (BEATS[i] * BEAT), 0, 1);
          const cur = i === step;
          if (i < STEPS.length - 1) {
            ctx.strokeStyle = rgba(f, 0.3);
            ctx.lineWidth = 1.2 * u;
            ctx.beginPath();
            ctx.moveTo(x + w, y);
            ctx.lineTo(x + w + gap, segY(i + 1));
            ctx.stroke();
          }
          ctx.lineWidth = (cur ? 6 : 4) * u;
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + w, y);
          ctx.stroke();
          if (fill > 0) {
            ctx.strokeStyle = rgba(f, cur ? 1 : 0.6, cur ? 0.25 : 0);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.max(1, w * fill), y);
            ctx.stroke();
          }
        });
      }
      // beat dots under the map (top right in lanes mode)
      const [, start] = bounds(T);
      const beatsIn = BEATS[step];
      const beatNow = Math.min(beatsIn - 1, Math.floor((T - start) / BEAT));
      const dotsY = lanes ? 24 * u : 22 * u + 22 * u + 20 * u;
      for (let b = 0; b < beatsIn; b++) {
        ctx.beginPath();
        ctx.arc(W - 16 * u - (beatsIn - 1 - b) * 13 * u - 3 * u, dotsY, (b === beatNow ? 4 : 2.6) * u, 0, Math.PI * 2);
        ctx.fillStyle = b <= beatNow ? rgba(f, 1, 0.3) : 'rgba(255,255,255,0.22)';
        ctx.fill();
      }

      // the sideways part: announced just before it starts and as it starts
      const toRich = RICH_FROM * TOTAL - T;
      if (!blocked && toRich < BEAT * 8 && toRich > -BEAT * 8) {
        ctx.textAlign = 'center';
        ctx.globalAlpha = toRich > 0 ? 0.6 + 0.4 * Math.sin(t * 2 * Math.PI * pulseHz) : 1;
        ctx.fillStyle = rgba(f, 1, 0.2);
        ctx.font = font(900, 19 * u);
        const ay = lanes ? lanesBottom + 26 * u : H * 0.2;
        ctx.fillText(toRich > 0 ? '곧 옆으로도 밀어봐요' : '이제 옆으로 밀어서 더 풍성하게!', W / 2, ay);
        ctx.font = font(900, 22 * u);
        ctx.fillText('› › ›', W / 2 + ((t * 0.9) % 1) * 16 * u - 8 * u, ay + 28 * u);
        ctx.globalAlpha = 1;
      }

    }
    // names (+ "나" under this phone's character)
    ctx.textAlign = 'center';
    ORDER.forEach((key, i) => {
      const y = L.floorY + H * 0.055;
      ctx.font = font(800, Math.min(15 * u, L.slot * 0.16));
      ctx.fillStyle = singing[i] ? rgba(i, 1, 0.2) : i === focus ? '#fff' : 'rgba(255,255,255,0.45)';
      ctx.fillText(key, L.x(i), y);
      if (i === mine) {
        ctx.font = font(900, 12 * u);
        ctx.fillStyle = rgba(i, 1, 0.2);
        ctx.fillText('▲ 나', L.x(i), y + 17 * u);
      }
    });

    // overlay message, else the hint
    if (overlay) {
      if (overlay.block) {
        ctx.fillStyle = 'rgba(8,6,20,0.45)';
        ctx.fillRect(0, 0, W, H);
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = font(900, 24 * u);
      ctx.fillText(overlay.title, W / 2, H * 0.4);
      if (overlay.sub) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.font = font(700, 14 * u);
        ctx.fillText(overlay.sub, W / 2, H * 0.4 + 30 * u);
      }
    } else if (holds.size === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = font(800, 15 * u);
      ctx.fillText(
        opts.hint ?? (mine === null ? '캐릭터를 꾹 누르고 빛나는 선을 따라가요' : '화면을 꾹 누른 채로 빛나는 선을 따라가요'),
        W / 2,
        Math.min(H - 14 * u, L.floorY + H * 0.055 + (mine !== null ? 44 : 30) * u),
      );
    }
  }

  /**
   * Every group's line in its own lane (high voices on top), all on one time axis with a shared "now",
   * so a chord change lines up across the lanes — the root's half-bar drop shows up between the third's turns.
   */
  function drawLanes(T: number, singing: boolean[], u: number, top: number, bottom: number) {
    const laneH = (bottom - top) / SINGERS;
    const nowX = Math.max(W * 0.16, 60 * u);
    const pxPerSec = W * 0.13;
    const x0 = nowX - W * 0.06;
    const x1 = W + 6;
    const tauAt = (x: number) => T + (x - nowX) / pxPerSec;
    const row = (gi: number) => SINGERS - 1 - gi; // fifth on top, root at the bottom
    const noteY = (gi: number, note: number) => {
      const g = GROUPS[gi];
      const k = Math.max(0, g.notes.indexOf(note));
      const frac = g.notes.length > 1 ? k / (g.notes.length - 1) : 0.5;
      return top + laneH * row(gi) + laneH * (0.76 - 0.52 * frac);
    };
    const lineY = (gi: number, tau: number) => blended(tau, (i) => noteY(gi, STEPS[i].notes[gi]));
    const fadeX = (x: number) => (x < nowX ? 0.35 * clamp((x - x0) / (nowX - x0), 0, 1) : clamp((x1 - x) / (W * 0.12), 0, 1));

    ctx.save();
    // lane backdrops + names
    for (let gi = 0; gi < SINGERS; gi++) {
      const y = top + laneH * row(gi);
      ctx.fillStyle = rgba(gi, singing[gi] ? 0.09 : 0.05);
      ctx.beginPath();
      ctx.roundRect(6 * u, y + 3 * u, W - 12 * u, laneH - 6 * u, 10 * u);
      ctx.fill();
      ctx.fillStyle = rgba(gi, singing[gi] ? 1 : 0.7, 0.2);
      ctx.font = `800 ${Math.round(11 * u)}px -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(GROUPS[gi].character, 12 * u, y + 16 * u);
    }
    // chord changes: faint ticks through every lane (the half bars a little shorter)
    const first = Math.floor(tauAt(x0) / TOTAL) * TOTAL;
    for (let c = first; c < tauAt(x1); c += TOTAL) {
      STEPS.forEach((st, i) => {
        const x = nowX + (c + STARTS[i] - T) * pxPerSec;
        if (x < x0 || x > x1) return;
        const half = st.bar.includes('½');
        ctx.strokeStyle = `rgba(255,255,255,${(0.1 * fadeX(x) + (x < nowX ? 0 : 0.04)).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, top + (half ? laneH * 0.35 : 4 * u));
        ctx.lineTo(x, bottom - 4 * u);
        ctx.stroke();
      });
    }
    // the now line
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5 * u;
    ctx.beginPath();
    ctx.moveTo(nowX, top);
    ctx.lineTo(nowX, bottom);
    ctx.stroke();

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const n = Math.ceil((x1 - x0) / 3) + 1;
    for (let gi = 0; gi < SINGERS; gi++) {
      const xs = new Float32Array(n);
      const ys = new Float32Array(n);
      let rMax = 0;
      for (let k = 0; k < n; k++) {
        xs[k] = x0 + k * 3;
        const tau = tauAt(xs[k]);
        rMax = Math.max(rMax, richAt(tau));
        ys[k] = lineY(gi, tau);
      }
      const on = singing[gi] ? 1 : 0.75;
      const grad = (alpha: number, lift: number) => {
        const gr = ctx.createLinearGradient(x0, 0, x1, 0);
        for (let q = 0; q <= 10; q++) gr.addColorStop(q / 10, rgba(gi, alpha * on * fadeX(x0 + (q / 10) * (x1 - x0)), lift));
        return gr;
      };
      const path = () => {
        ctx.beginPath();
        for (let k = 0; k < n; k++) (k ? ctx.lineTo : ctx.moveTo).call(ctx, xs[k], ys[k]);
      };
      const thick = 1 + 0.35 * rMax;
      ctx.strokeStyle = grad(0.12, 0);
      ctx.lineWidth = 11 * u * thick;
      path();
      ctx.stroke();
      ctx.strokeStyle = grad(0.95, 0.15);
      ctx.lineWidth = 3 * u * thick;
      path();
      ctx.stroke();
      ctx.strokeStyle = grad(0.45, 0.8);
      ctx.lineWidth = 1 * u;
      path();
      ctx.stroke();
      // beads where this part turns
      for (let c = first; c < tauAt(x1); c += TOTAL) {
        STEPS.forEach((st, i) => {
          if (st.notes[gi] === STEPS[mod(i - 1, STEPS.length)].notes[gi]) return;
          const tau = c + STARTS[i] + HALF;
          const x = nowX + (tau - T) * pxPerSec;
          if (x < nowX + 6 || x > x1) return;
          ctx.fillStyle = rgba(gi, 0.9 * fadeX(x), 0.6);
          ctx.beginPath();
          ctx.arc(x, lineY(gi, tau), 3.2 * u, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      // where this part is now
      const y = lineY(gi, T);
      ctx.fillStyle = rgba(gi, singing[gi] ? 0.95 : 0.4, 0.5);
      ctx.beginPath();
      ctx.arc(nowX, y, (singing[gi] ? 6 : 4.5) * u, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ----- free play markers (mockups A/B/C) -----
  const trails: { t: number; y: number; on: boolean }[][] = GROUPS.map(() => []);
  const glints: { gi: number; x: number; y: number; vx: number; vy: number; life: number }[] = [];

  function drawMarkers(kind: Marker, singing: boolean[], t: number, dt: number, u: number, L: ReturnType<typeof layout>, ghost: boolean) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let gi = 0; gi < SINGERS; gi++) {
      const g = GROUPS[gi];
      const a = anim[gi];
      const cx = L.x(gi) + a.lean * L.slot * 0.14;
      const hp = heightPx(gi, L);
      const headY = L.floorY - hp * a.stretch;
      let near = 0;
      let best = Infinity;
      g.notes.forEach((n, k) => {
        const d = Math.abs(stretchFor(g, n) - a.stretch);
        if (d < best) (best = d), (near = k);
      });
      const onNote = singing[gi] && best < 0.22;
      const base = singing[gi] ? 0.5 : gi === focus ? 0.28 : 0.16;
      const noteY = (n: number) => L.floorY - hp * stretchFor(g, n);

      if (kind !== 'halo') {
        // what you just sang, flowing off to the left (full in C, a soft echo in A)
        const life = kind === 'trace' ? 2.6 : 1.8;
        const strength = kind === 'trace' ? 1 : 0.45;
        const tr = trails[gi];
        const prev = tr[tr.length - 1];
        // eased, so the spring's wobble reads as a smooth melody line
        tr.push({ t, y: prev?.on ? prev.y + (headY - prev.y) * Math.min(1, dt * 9) : headY, on: singing[gi] });
        while (tr.length && t - tr[0].t > life) tr.shift();
        const speed = L.slot * 0.55;
        for (const [w, al, lift] of [[11, 0.1, 0], [3.2, 0.9, 0.15], [1.1, 0.5, 0.8]] as const) {
          ctx.lineWidth = w * u * (1 + 0.4 * a.rich) * (kind === 'trace' ? 1 : 0.8);
          for (let k = 1; k < tr.length; k++) {
            const p0 = tr[k - 1];
            const p1 = tr[k];
            if (!p0.on || !p1.on) continue;
            const age = (t - p1.t) / life;
            ctx.strokeStyle = rgba(gi, al * strength * (1 - age) ** 1.5, lift);
            ctx.beginPath();
            ctx.moveTo(cx - (t - p0.t) * speed, p0.y);
            ctx.lineTo(cx - (t - p1.t) * speed, p1.y);
            ctx.stroke();
          }
        }
      }
      if (kind === 'trace') {
        // where the notes are: small beads on the right of the character
        g.notes.forEach((n, k) => {
          const lit = singing[gi] && k === near ? (onNote ? 1 : 0.5) : 0;
          ctx.fillStyle = rgba(gi, base * 0.9 + lit * 0.5, 0.3 + lit * 0.4);
          ctx.beginPath();
          ctx.arc(cx + L.slot * 0.4, noteY(n), (2.2 + lit * 2) * u, 0, Math.PI * 2);
          ctx.fill();
        });
      } else {
        g.notes.forEach((n, k) => {
          const y = noteY(n);
          const lit = singing[gi] && k === near ? (onNote ? 1 : 0.55) : 0;
          const al = base + lit * 0.5;
          if (kind === 'ladder') {
            // short rungs on both sides of the head's path
            for (const side of [-1, 1]) {
              const x0 = cx + side * L.slot * 0.29;
              const x1 = cx + side * L.slot * (0.43 + 0.03 * lit);
              if (lit) {
                ctx.strokeStyle = rgba(gi, 0.18 * lit);
                ctx.lineWidth = 12 * u;
                ctx.beginPath();
                ctx.moveTo(x0, y);
                ctx.lineTo(x1, y);
                ctx.stroke();
              }
              ctx.strokeStyle = rgba(gi, al, 0.15 + lit * 0.5);
              ctx.lineWidth = (2.6 + lit * 2) * u;
              ctx.beginPath();
              ctx.moveTo(x0, y);
              ctx.lineTo(x1, y);
              ctx.stroke();
            }
          } else {
            // a ring of light around the character at each note height (back half fainter)
            const rx = L.slot * (0.34 + 0.03 * lit);
            const ry = rx * 0.2;
            if (lit) {
              ctx.strokeStyle = rgba(gi, 0.14 * lit);
              ctx.lineWidth = 10 * u;
              ctx.beginPath();
              ctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI);
              ctx.stroke();
            }
            ctx.lineWidth = (1.6 + lit * 1.8) * u;
            ctx.strokeStyle = rgba(gi, al * 0.35, 0.2);
            ctx.beginPath();
            ctx.ellipse(cx, y, rx, ry, 0, Math.PI, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = rgba(gi, al, 0.15 + lit * 0.5);
            ctx.beginPath();
            ctx.ellipse(cx, y, rx, ry, 0, 0, Math.PI);
            ctx.stroke();
          }
        });
      }
      // a few glints when the head sits right on a note
      if (onNote && Math.random() < dt * (10 + 20 * a.rich)) {
        glints.push({ gi, x: cx + (Math.random() - 0.5) * L.slot * 0.4, y: headY, vx: (Math.random() - 0.5) * 30, vy: -30 - Math.random() * 50, life: 1 });
      }
      // ghost finger on the idle demo
      if (ghost && gi === focus) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx + a.lean * 30 * u, headY + 30 * u, 22 * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.globalCompositeOperation = 'lighter';
      }
      // nudge sideways after holding still for a while
      const h = holdOf(gi);
      if (h && !ghost) {
        const held = (performance.now() - h.at) / 1000;
        const al = clamp((held - 2) / 0.6, 0, 1) * clamp(1 - a.rich / 0.2, 0, 1);
        if (al > 0) {
          ctx.globalAlpha = al;
          ctx.fillStyle = rgba(gi, 1, 0.3);
          ctx.textAlign = 'center';
          ctx.font = `900 ${Math.round(20 * u)}px -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`;
          ctx.fillText('› ›', cx + ((t * 0.9) % 1) * 14 * u, headY - 34 * u);
          ctx.font = `800 ${Math.round(12 * u)}px -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`;
          ctx.fillText('옆으로 밀면 풍성하게', clamp(cx, 70 * u, W - 70 * u), headY - 58 * u);
          ctx.globalAlpha = 1;
        }
      }
    }
    for (let k = glints.length - 1; k >= 0; k--) {
      const s = glints[k];
      s.life -= dt * 1.3;
      if (s.life <= 0) {
        glints.splice(k, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      ctx.fillStyle = rgba(s.gi, s.life, 0.5);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2 * u * s.life + 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** One calm melody line (barely breathing) plus the odd mote and wisp drifting off it. */
  function drawGuide(T: number, t: number, f: number, nowX: number, pxPerSec: number, lineY: (tau: number) => number, u: number) {
    const x0 = nowX - W * 0.3;
    const x1 = W + 10;
    const STEP_PX = 3;
    const n = Math.ceil((x1 - x0) / STEP_PX) + 1;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    let rMax = 0;
    for (let k = 0; k < n; k++) {
      const x = x0 + k * STEP_PX;
      const tau = T + (x - nowX) / pxPerSec;
      const r = richAt(tau);
      rMax = Math.max(rMax, r);
      const d = (x - nowX) / W;
      const env = d >= 0 ? 0.3 + 0.7 * easeCos(d / 0.2) : 0.3;
      xs[k] = x;
      ys[k] = lineY(tau) + (2 + 2.5 * r) * u * env * Math.sin((2 * Math.PI * tau * pxPerSec) / (W * 0.5) + t * 0.6);
    }
    const fadeX = (x: number) => {
      const d = (x - nowX) / W;
      return d < 0 ? clamp(1 + d / 0.3, 0, 1) * 0.5 : clamp((x1 - x) / (W * 0.15), 0, 1);
    };
    const grad = (alpha: number, lift: number) => {
      const gr = ctx.createLinearGradient(x0, 0, x1, 0);
      for (let s = 0; s <= 10; s++) gr.addColorStop(s / 10, rgba(f, alpha * fadeX(x0 + (s / 10) * (x1 - x0)), lift));
      return gr;
    };
    const path = () => {
      ctx.beginPath();
      for (let k = 0; k < n; k++) (k ? ctx.lineTo : ctx.moveTo).call(ctx, xs[k], ys[k]);
    };

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const thick = 1 + 0.35 * rMax;
    for (const [w, a] of [[20, 0.06], [9, 0.14]] as const) {
      ctx.strokeStyle = grad(a, 0);
      ctx.lineWidth = w * u * thick;
      path();
      ctx.stroke();
    }
    ctx.strokeStyle = grad(0.95, 0.15);
    ctx.lineWidth = 3 * u * thick;
    path();
    ctx.stroke();
    ctx.strokeStyle = grad(0.5, 0.8);
    ctx.lineWidth = 1.1 * u;
    path();
    ctx.stroke();

    for (let k = wisps.length - 1; k >= 0; k--) {
      const w = wisps[k];
      const age = (t - w.born) / w.life;
      if (age >= 1) {
        wisps.splice(k, 1);
        continue;
      }
      ctx.strokeStyle = rgba(f, 0.55 * Math.sin(Math.PI * age), 0.3);
      ctx.lineWidth = 1.2 * u;
      ctx.beginPath();
      let started = false;
      for (let s = 0; s <= 40; s++) {
        const p = s / 40;
        const tau = w.tau + p * w.span;
        const x = nowX + (tau - T) * pxPerSec;
        if (x < nowX + 6 || x > x1 || fadeX(x) <= 0.02) continue;
        const y = lineY(tau) + w.amp * Math.sin(Math.PI * p) * Math.sin(2 * Math.PI * p * 1.3 + w.phase + age * 2);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    for (let k = motes.length - 1; k >= 0; k--) {
      const m = motes[k];
      const age = (t - m.born) / m.life;
      const x = nowX + (m.tau - T) * pxPerSec;
      if (age >= 1 || x < nowX - W * 0.3) {
        motes.splice(k, 1);
        continue;
      }
      ctx.fillStyle = rgba(f, Math.sin(Math.PI * age) * fadeX(x), 0.4);
      ctx.beginPath();
      ctx.arc(x, lineY(m.tau) + m.off - age * 8 * u, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // a soft bead where the melody turns
    const first = Math.floor((T - 1) / TOTAL) * TOTAL;
    for (let c = first; c < T + (x1 - nowX) / pxPerSec + TOTAL; c += TOTAL) {
      STEPS.forEach((st, i) => {
        if (st.notes[f] === STEPS[mod(i - 1, STEPS.length)].notes[f]) return;
        const tau = c + STARTS[i] + HALF;
        const x = nowX + (tau - T) * pxPerSec;
        if (x < nowX + 8 || x > W - 6) return;
        ctx.fillStyle = rgba(f, 0.9 * fadeX(x) * clamp((x - nowX) / (W * 0.08), 0, 1), 0.6);
        ctx.beginPath();
        ctx.arc(x, lineY(tau), 3 * u, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  requestAnimationFrame(frame);
  return {
    clearEffects,
    get tapped() {
      return tapped;
    },
    get touching() {
      return holds.size > 0;
    },
  };
}
