// WebGL2 "2.5D" renderer: flat character cutouts get inflated into soft toy-like shapes by a
// normal map baked from their silhouette, then lit, stretched and jiggled on a spotlit stage.
// Pixel mode renders the same scene into a small buffer and blows it up with a dithered palette.

import { prepareArt, type ArtDef, type PreparedArt } from './art.ts';

export interface CharDraw {
  /** Feet position, css px. */
  x: number;
  y: number;
  /** css px per original image px. */
  scale: number;
  stretch: number;
  sway: number;
  /** 0 = drawn face, >0 = singing mouth open amount. */
  open: number;
  blink: number;
  glow: number;
  /** Overall brightness (1 = in the spotlight). */
  lit: number;
}

export interface Spot {
  x: number;
  intensity: number;
  color: [number, number, number];
  /** Half width of the light pool on the floor, css px. */
  width: number;
  /** Shadow half width under the character, css px. */
  shadow: number;
}

export interface SceneDraw {
  chars: CharDraw[];
  spots: Spot[];
  /** Where the back wall meets the floor, css px. */
  horizon: number;
  /** Feet line (for floor pools / shadows), css px. */
  floorY: number;
  flash: number;
}

const QUAD_VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main(){ v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const BG_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec2 u_res;
uniform float u_time, u_horizon, u_floor, u_flash;
uniform vec4 u_spot[4];   // x, intensity, pool half width, shadow half width
uniform vec3 u_spotCol[4];
out vec4 o;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main(){
  vec2 p = vec2(v_uv.x, 1.0 - v_uv.y) * u_res;   // css px, y down
  float H = u_res.y;
  vec3 col;
  if (p.y < u_horizon) {
    float t = p.y / u_horizon;
    col = mix(vec3(0.05, 0.045, 0.12), vec3(0.16, 0.12, 0.28), t * t);
    // soft curtain folds
    col *= 0.92 + 0.08 * sin(p.x / H * 38.0 + sin(p.x / H * 7.0) * 2.0);
  } else {
    float t = (p.y - u_horizon) / (H - u_horizon);
    col = mix(vec3(0.13, 0.10, 0.22), vec3(0.04, 0.035, 0.08), t);
    float z = 1.0 / (t + 0.08);
    col *= 1.0 - 0.06 * smoothstep(0.9, 1.0, fract(z * 0.9)) * (1.0 - t);
    col += vec3(0.25, 0.2, 0.4) * pow(1.0 - t, 12.0) * 0.25; // rim where wall meets floor
  }

  for (int i = 0; i < 4; i++) {
    vec4 s = u_spot[i];
    vec3 sc = u_spotCol[i];
    float dx = p.x - s.x;
    // light cone from above
    float top = -0.2 * H;
    float k = clamp((p.y - top) / (u_floor - top), 0.0, 1.2);
    float hw = mix(0.02 * H, s.z, k);
    float cone = 1.0 - smoothstep(0.55, 1.0, abs(dx) / hw);
    float dust = 0.7 + 0.6 * noise(vec2(p.x / H * 14.0, p.y / H * 10.0 - u_time * 0.25));
    float coneMask = 1.0 - smoothstep(u_floor - 0.02 * H, u_floor + 0.06 * H, p.y);
    col += sc * cone * s.y * 0.13 * dust * coneMask * (0.4 + 0.6 * k);
    // pool of light on the floor
    vec2 q = vec2(dx / (s.z * 1.35), (p.y - u_floor) / (0.07 * H));
    col += sc * exp(-dot(q, q) * 1.6) * s.y * 0.5;
    // contact shadow
    vec2 sh = vec2(dx / max(s.w, 1.0), (p.y - u_floor) / (0.016 * H));
    col *= 1.0 - 0.55 * exp(-dot(sh, sh) * 1.4) * step(0.01, s.w);
  }

  float vig = length((v_uv - 0.5) * vec2(1.0, 1.2));
  col *= 1.0 - 0.45 * smoothstep(0.35, 0.9, vig);
  col += u_flash * 0.06;
  o = vec4(col, 1.0);
}`;

const CHAR_VS = `#version 300 es
in vec2 a_uv;
uniform vec2 u_res, u_sizeO, u_anchorO, u_pos;
uniform float u_heightO, u_scale, u_stretch, u_sway, u_mode;
out vec2 v_uv;
out float v_hf;
void main(){
  v_uv = a_uv;
  vec2 p = a_uv * u_sizeO - u_anchorO;
  p.y = -p.y;                                   // y up, feet at 0
  float hf = p.y / u_heightO;
  v_hf = hf;
  float s = u_stretch;
  float up = clamp(hf, 0.0, 1.0);
  p.y *= s;
  p.x *= mix(1.0, inversesqrt(s), up);         // keep the volume when stretching
  p.x += u_sway * up * up * u_heightO * 0.12;
  if (u_mode > 0.5 && u_mode < 1.5) p.y = -p.y * 0.8;   // floor reflection
  vec2 sp = u_pos + vec2(p.x, -p.y) * u_scale;
  gl_Position = vec4(sp.x / u_res.x * 2.0 - 1.0, 1.0 - sp.y / u_res.y * 2.0, 0.0, 1.0);
}`;

const CHAR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in float v_hf;
uniform sampler2D u_color, u_map;
uniform vec2 u_sizeO;
uniform vec4 u_eye0, u_eye1, u_mouth;
uniform vec3 u_skin, u_light;
uniform float u_open, u_blink, u_glow, u_lit, u_mode;
out vec4 o;

float ell(vec2 p, vec4 e){ vec2 d = (p - e.xy) / e.zw; return dot(d, d); }
float inside(float d){ float w = max(fwidth(d), 1e-4); return 1.0 - smoothstep(1.0 - w, 1.0 + w, d); }

vec3 eyelid(vec3 alb, vec2 px, vec4 e){
  if (u_blink < 0.02) return alb;
  vec4 ee = e + vec4(0.0, 0.0, 1.5, 1.5);
  float lidY = ee.y - ee.w + 2.0 * ee.w * u_blink;
  float inEye = inside(ell(px, ee));
  float w = max(fwidth(px.y), 1e-3);
  float lid = inEye * (1.0 - smoothstep(lidY - w, lidY + w, px.y));
  float edge = inEye * (1.0 - smoothstep(0.0, 2.0 * w + 1.2, abs(px.y - lidY))) * step(0.15, u_blink);
  alb = mix(alb, u_skin, lid);
  return mix(alb, u_skin * 0.45, edge * 0.8);
}

void main(){
  vec4 c = texture(u_color, v_uv);
  vec4 m = texture(u_map, v_uv);
  float aw = max(fwidth(c.a), 1e-3);
  float a = clamp((c.a - 0.5) / aw + 0.5, 0.0, 1.0);

  if (u_mode > 1.5) {                           // outer glow (additive)
    float g = m.a * (1.0 - a) * u_glow;
    o = vec4(u_light * g * 0.9, 0.0);
    return;
  }

  vec2 px = v_uv * u_sizeO;
  vec3 alb = c.rgb;

  // singing mouth: paint over the drawn one, then draw an open "ah"
  float show = smoothstep(0.03, 0.18, u_open);
  if (show > 0.0) {
    alb = mix(alb, u_skin, show * inside(ell(px, u_mouth + vec4(0.0, 0.0, 3.0, 3.0))));
    float rx = u_mouth.z * mix(0.5, 0.4, u_open);
    float ry = mix(1.5, u_mouth.z * 0.5, u_open);
    vec4 mo = vec4(u_mouth.x, u_mouth.y - u_mouth.w * 0.3 + ry * 0.5, rx, ry);
    float mIn = inside(ell(px, mo));
    float lip = inside(ell(px, mo + vec4(0.0, 0.0, 1.6, 1.6))) - mIn;
    float tongue = inside(ell(px, vec4(mo.x, mo.y + mo.w * 0.8, mo.z * 0.62, mo.w * 0.55)));
    vec3 inner = mix(vec3(0.27, 0.06, 0.1), vec3(0.86, 0.36, 0.38), tongue);
    alb = mix(alb, u_skin * 0.4, lip * show);
    alb = mix(alb, inner, mIn * show);
  }
  alb = eyelid(alb, px, u_eye0);
  alb = eyelid(alb, px, u_eye1);

  // inflate: normal from the baked puffiness map
  vec2 nxy = m.rg * 2.0 - 1.0;
  nxy.y = -nxy.y;
  vec3 n = vec3(nxy, sqrt(max(0.0, 1.0 - dot(nxy, nxy))));
  vec3 L = normalize(vec3(-0.35, 0.6, 0.72));
  float diff = max(dot(n, L), 0.0);
  float shade = 0.7 + 0.42 * diff;
  shade *= mix(0.8, 1.0, smoothstep(-0.05, 0.3, v_hf));       // darker toward the feet
  float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 40.0) * 0.32;
  float rim = pow(1.0 - n.z, 2.2) * 0.7 * smoothstep(0.1, 0.6, v_hf + 0.3);
  vec3 col = alb * shade * u_lit + vec3(spec) * u_lit + u_light * rim * (0.35 + 0.65 * u_lit);

  if (u_mode > 0.5) {                           // reflection
    float f = 0.2 * (1.0 - smoothstep(0.0, 0.5, v_hf));
    a *= f;
    col *= 0.75;
  }
  o = vec4(col * a, a);
}`;

const OUT_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texSize;
uniform float u_levels;
out vec4 o;
float bayer(vec2 p){
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0 - 0.5;
}
void main(){
  vec3 c = texture(u_tex, v_uv).rgb;
  vec2 cell = floor(v_uv * u_texSize);
  c = floor(c * u_levels + 0.5 + bayer(cell) * 0.45) / u_levels;
  o = vec4(c, 1.0);
}`;

interface Sprite {
  art: PreparedArt;
  color: WebGLTexture;
  map: WebGLTexture;
}

export class StageGL {
  readonly gl: WebGL2RenderingContext;
  private bg: Program;
  private ch: Program;
  private out: Program;
  private quad: WebGLVertexArrayObject;
  private grid: WebGLVertexArrayObject;
  private gridCount = 0;
  private sprites: Sprite[] = [];
  private w = 1;
  private h = 1;
  private fbo: { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number } | null = null;
  /** 0 = smooth; otherwise css px per art pixel. */
  pixel = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL2 not available');
    this.gl = gl;
    this.bg = new Program(gl, QUAD_VS, BG_FS);
    this.ch = new Program(gl, CHAR_VS, CHAR_FS);
    this.out = new Program(gl, QUAD_VS, OUT_FS);

    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    const qb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // subdivided quad so the stretch / sway bend smoothly
    const NX = 24, NY = 36;
    const verts: number[] = [];
    for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) verts.push(x / NX, y / NY);
    const idx: number[] = [];
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const i = y * (NX + 1) + x;
        idx.push(i, i + 1, i + NX + 1, i + 1, i + NX + 2, i + NX + 1);
      }
    }
    this.gridCount = idx.length;
    this.grid = gl.createVertexArray()!;
    gl.bindVertexArray(this.grid);
    const gb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  async load(defs: ArtDef[]): Promise<PreparedArt[]> {
    const arts = await Promise.all(defs.map(prepareArt));
    this.sprites = arts.map((art) => ({
      art,
      color: this.texture(art.color, art.texW, art.texH),
      map: this.texture(art.map, art.texW, art.texH),
    }));
    return arts;
  }

  private texture(data: Uint8Array, w: number, h: number): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  resize(cssW: number, cssH: number, dpr: number) {
    this.w = cssW;
    this.h = cssH;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
  }

  private target(): { w: number; h: number } {
    const gl = this.gl;
    if (!this.pixel) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { w: this.canvas.width, h: this.canvas.height };
    }
    const w = Math.max(1, Math.round(this.w / this.pixel));
    const h = Math.max(1, Math.round(this.h / this.pixel));
    if (!this.fbo || this.fbo.w !== w || this.fbo.h !== h) {
      if (this.fbo) {
        gl.deleteFramebuffer(this.fbo.fb);
        gl.deleteTexture(this.fbo.tex);
      }
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.fbo = { fb, tex, w, h };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo.fb);
    return { w, h };
  }

  render(time: number, scene: SceneDraw) {
    const gl = this.gl;
    const tgt = this.target();
    gl.viewport(0, 0, tgt.w, tgt.h);
    gl.disable(gl.BLEND);

    // stage
    const bg = this.bg.use();
    gl.uniform2f(bg.u('u_res'), this.w, this.h);
    gl.uniform1f(bg.u('u_time'), time);
    gl.uniform1f(bg.u('u_horizon'), scene.horizon);
    gl.uniform1f(bg.u('u_floor'), scene.floorY);
    gl.uniform1f(bg.u('u_flash'), scene.flash);
    const spots = new Float32Array(16);
    const cols = new Float32Array(12);
    scene.spots.slice(0, 4).forEach((s, i) => {
      spots.set([s.x, s.intensity, s.width, s.shadow], i * 4);
      cols.set(s.color, i * 3);
    });
    gl.uniform4fv(bg.u('u_spot'), spots);
    gl.uniform3fv(bg.u('u_spotCol'), cols);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // characters: reflections, glows, bodies
    const ch = this.ch.use();
    gl.uniform2f(ch.u('u_res'), this.w, this.h);
    gl.uniform1i(ch.u('u_color'), 0);
    gl.uniform1i(ch.u('u_map'), 1);
    gl.bindVertexArray(this.grid);
    gl.enable(gl.BLEND);
    for (const mode of [1, 2, 0]) {
      gl.blendFunc(gl.ONE, mode === 2 ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(ch.u('u_mode'), mode);
      scene.chars.forEach((c, i) => {
        const sp = this.sprites[i];
        if (!sp || (mode === 2 && c.glow < 0.01)) return;
        const a = sp.art;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, sp.color);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, sp.map);
        gl.uniform2f(ch.u('u_sizeO'), a.sizeO[0], a.sizeO[1]);
        gl.uniform2f(ch.u('u_anchorO'), a.anchorO[0], a.anchorO[1]);
        gl.uniform1f(ch.u('u_heightO'), a.heightO);
        gl.uniform2f(ch.u('u_pos'), c.x, c.y);
        gl.uniform1f(ch.u('u_scale'), c.scale);
        gl.uniform1f(ch.u('u_stretch'), c.stretch);
        gl.uniform1f(ch.u('u_sway'), c.sway);
        const e = a.def.eyes, mo = a.def.mouth, p = a.pad;
        gl.uniform4f(ch.u('u_eye0'), e[0].x + p, e[0].y + p, e[0].rx, e[0].ry);
        gl.uniform4f(ch.u('u_eye1'), e[1].x + p, e[1].y + p, e[1].rx, e[1].ry);
        gl.uniform4f(ch.u('u_mouth'), mo.x + p, mo.y + p, mo.rx, mo.ry);
        gl.uniform3f(ch.u('u_skin'), ...a.skin);
        gl.uniform3f(ch.u('u_light'), ...a.def.light);
        gl.uniform1f(ch.u('u_open'), c.open);
        gl.uniform1f(ch.u('u_blink'), c.blink);
        gl.uniform1f(ch.u('u_glow'), c.glow);
        gl.uniform1f(ch.u('u_lit'), c.lit);
        gl.drawElements(gl.TRIANGLES, this.gridCount, gl.UNSIGNED_SHORT, 0);
      });
    }
    gl.disable(gl.BLEND);

    if (this.pixel && this.fbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      const out = this.out.use();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.fbo.tex);
      gl.uniform1i(out.u('u_tex'), 0);
      gl.uniform2f(out.u('u_texSize'), this.fbo.w, this.fbo.h);
      gl.uniform1f(out.u('u_levels'), 9);
      gl.bindVertexArray(this.quad);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
}

class Program {
  readonly p: WebGLProgram;
  private locs = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: WebGL2RenderingContext, vs: string, fs: string) {
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.bindAttribLocation(p, 0, 'a_uv');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
    this.p = p;
  }
  use() {
    this.gl.useProgram(this.p);
    return this;
  }
  u(name: string) {
    if (!this.locs.has(name)) this.locs.set(name, this.gl.getUniformLocation(this.p, name));
    return this.locs.get(name)!;
  }
}
