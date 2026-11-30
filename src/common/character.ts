// Placeholder singing characters drawn on canvas (to be swapped for the official renders).
// Each is a soft blob in the character's colour with a small feature (ears / tuft / sprout).

export type Kind = 'Bob' | 'Tori' | 'KeKe' | 'Leon';

export interface CharacterPose {
  /** Centre x and ground y (bottom of the body). */
  x: number;
  ground: number;
  /** Base body width; height follows. */
  size: number;
  color: string;
  colorDark: string;
  kind: Kind;
  /** 0 closed … 1 wide open. */
  mouth: number;
  /** 1 = rest, >1 taller/thinner (higher note). */
  stretch: number;
  /** 0..1 eyelid closure. */
  blink: number;
  /** -1..1 where the eyes look sideways. */
  look?: number;
  /** 0..1 asleep (eyes shut, little z). */
  sleep?: number;
  /** 0..1 glow ring for the rich layer. */
  glow?: number;
}

function blobPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
  // superellipse-ish rounded body
  ctx.beginPath();
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const px = cx + Math.sign(c) * Math.abs(c) ** 0.8 * rx;
    const py = cy + Math.sign(s) * Math.abs(s) ** (s > 0 ? 0.7 : 0.9) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function drawCharacter(ctx: CanvasRenderingContext2D, p: CharacterPose) {
  const rx = (p.size / 2) / Math.sqrt(p.stretch);
  const ry = (p.size / 2) * 0.92 * p.stretch;
  const cx = p.x;
  const cy = p.ground - ry;
  const look = (p.look ?? 0) * rx * 0.08;
  const sleep = p.sleep ?? 0;

  ctx.save();

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.beginPath();
  ctx.ellipse(cx, p.ground + 2, rx * 0.9, rx * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  // glow
  if (p.glow && p.glow > 0.01) {
    const g = ctx.createRadialGradient(cx, cy, rx * 0.6, cx, cy, rx * 1.9);
    g.addColorStop(0, `rgba(255,240,170,${0.55 * p.glow})`);
    g.addColorStop(1, 'rgba(255,240,170,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rx * 1.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // features behind the head
  ctx.fillStyle = p.color;
  ctx.strokeStyle = p.colorDark;
  ctx.lineWidth = Math.max(2, p.size * 0.02);
  const top = cy - ry;
  if (p.kind === 'Tori') {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + side * rx * 0.32, top + ry * 0.12);
      ctx.rotate(side * 0.18);
      ctx.beginPath();
      ctx.ellipse(0, -ry * 0.38, rx * 0.16, ry * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (p.kind === 'Bob') {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + side * rx * 0.62, top + ry * 0.14, rx * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (p.kind === 'KeKe') {
    ctx.fillStyle = '#7a4a1e';
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.18, top + ry * 0.08);
    ctx.quadraticCurveTo(cx - rx * 0.05, top - ry * 0.32, cx + rx * 0.22, top - ry * 0.12);
    ctx.quadraticCurveTo(cx + rx * 0.1, top + ry * 0.02, cx + rx * 0.16, top + ry * 0.1);
    ctx.fill();
  } else if (p.kind === 'Leon') {
    ctx.strokeStyle = p.colorDark;
    ctx.lineWidth = Math.max(2, p.size * 0.035);
    ctx.beginPath();
    ctx.moveTo(cx, top + ry * 0.05);
    ctx.quadraticCurveTo(cx + rx * 0.05, top - ry * 0.2, cx + rx * 0.2, top - ry * 0.3);
    ctx.stroke();
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.ellipse(cx + rx * 0.26, top - ry * 0.32, rx * 0.14, rx * 0.08, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // arms
  ctx.fillStyle = p.color;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * rx * 0.98, cy + ry * 0.12, rx * 0.22, rx * 0.13, side * (0.3 + p.mouth * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }

  // body
  const body = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
  body.addColorStop(0, lighten(p.color, 0.18));
  body.addColorStop(1, p.color);
  ctx.fillStyle = body;
  blobPath(ctx, cx, cy, rx, ry);
  ctx.fill();

  // eyes
  const eyeY = cy - ry * 0.22;
  const eyeDX = rx * 0.34;
  const eyeR = rx * 0.2;
  const closed = Math.max(p.blink, sleep);
  for (const side of [-1, 1]) {
    const ex = cx + side * eyeDX;
    if (closed > 0.85) {
      ctx.strokeStyle = '#2a1d14';
      ctx.lineWidth = Math.max(2, eyeR * 0.22);
      ctx.beginPath();
      ctx.arc(ex, eyeY, eyeR * 0.6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, eyeR, eyeR * 1.1 * (1 - closed), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.kind === 'Bob' ? '#e8562a' : '#3a2518';
    ctx.beginPath();
    ctx.ellipse(ex + look, eyeY + eyeR * 0.1, eyeR * 0.55, eyeR * 0.62 * (1 - closed), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // mouth
  const mouthY = cy + ry * 0.2;
  const open = Math.max(0, Math.min(1, p.mouth));
  ctx.fillStyle = '#4a1f1a';
  ctx.beginPath();
  if (open < 0.05) {
    ctx.strokeStyle = '#4a1f1a';
    ctx.lineWidth = Math.max(2, rx * 0.05);
    ctx.arc(cx, mouthY - rx * 0.06, rx * 0.16, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
  } else {
    ctx.ellipse(cx, mouthY, rx * (0.14 + 0.06 * open), rx * (0.05 + 0.26 * open), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e46a6a';
    ctx.beginPath();
    ctx.ellipse(cx, mouthY + rx * (0.04 + 0.14 * open), rx * 0.1, rx * 0.05 * open + 1, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // sleepy z
  if (sleep > 0.5) {
    ctx.fillStyle = `rgba(60,60,80,${(sleep - 0.5) * 2 * 0.8})`;
    ctx.font = `bold ${Math.round(rx * 0.35)}px system-ui`;
    ctx.fillText('z', cx + rx * 0.8, top + ry * 0.1);
    ctx.font = `bold ${Math.round(rx * 0.25)}px system-ui`;
    ctx.fillText('z', cx + rx * 1.05, top - ry * 0.1);
  }

  ctx.restore();
}

function lighten(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.min(255, Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * amt));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
