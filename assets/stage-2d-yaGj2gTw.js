var e=globalThis.__SHYOIR_ART__,t=t=>e?.[t]??`./characters/${t}.png`,n={Bob:{key:`Bob`,file:t(`bob`),anchorX:101,scale:1.05,eyes:[{x:77,y:80,rx:19,ry:28},{x:127,y:80,rx:19,ry:28}],mouth:{x:101,y:117,rx:47,ry:14},light:[.45,.85,.95]},Tori:{key:`Tori`,file:t(`tori`),anchorX:102,scale:1,eyes:[{x:77,y:150,rx:27,ry:26},{x:127,y:150,rx:27,ry:26}],mouth:{x:102,y:197,rx:20,ry:9},light:[.78,.6,1]},KeKe:{key:`KeKe`,file:t(`keke`),anchorX:92,scale:1,eyes:[{x:53,y:86,rx:21,ry:24},{x:99,y:86,rx:24,ry:26}],mouth:{x:76,y:123,rx:37,ry:11},light:[1,.85,.4]},Leon:{key:`Leon`,file:t(`leon`),anchorX:56,scale:1.3,eyes:[{x:33,y:63,rx:16,ry:19},{x:80,y:63,rx:16,ry:19}],mouth:{x:57,y:86,rx:37,ry:7},light:[.65,.95,.45]}},r=512;async function i(e){let t=new Image;t.src=e.file,await t.decode();let n=t.width,i=t.height,l=Math.round(Math.max(n,i)*.22),u=n+l*2,d=i+l*2,f=r/Math.max(u,d),p=Math.round(u*f),m=Math.round(d*f),h=document.createElement(`canvas`);h.width=p,h.height=m;let g=h.getContext(`2d`,{willReadFrequently:!0});g.imageSmoothingEnabled=!0,g.imageSmoothingQuality=`high`,g.drawImage(t,l*f,l*f,n*f,i*f);let _=new Uint8Array(g.getImageData(0,0,p,m).data.buffer),v=p*m,y=new Uint8Array(v),b=m,x=0,S=p,C=0;for(let e=0;e<v;e++)if(_[e*4+3]>=128){y[e]=1;let t=e%p,n=e/p|0;n<b&&(b=n),n>x&&(x=n),t<S&&(S=t),t>C&&(C=t)}let w=a(_,v);o(_,y,p,m);let T=s(y,p,m,!0),E=s(y,p,m,!1),D=Math.min(C-S,x-b)*.2,O=new Float32Array(v);for(let e=0;e<v;e++){let t=Math.min(1,T[e]/D);O[e]=y[e]?Math.sqrt(1-(1-t)*(1-t)):0}c(O,p,m,2);let k=Math.max(C-S,x-b)*.075,A=new Uint8Array(v*4);for(let e=0;e<m;e++)for(let t=0;t<p;t++){let n=e*p+t,r=(O[n+ +(t<p-1)]-O[n-+(t>0)])*.5,i=(O[n+(e<m-1?p:0)]-O[n-(e>0?p:0)])*.5,a=-r*D*.9,o=-i*D*.9,s=Math.hypot(a,o,1);a/=s,o/=s,A[n*4]=Math.round((a*.5+.5)*255),A[n*4+1]=Math.round((o*.5+.5)*255),A[n*4+2]=Math.round(O[n]*255),A[n*4+3]=y[n]?255:Math.round(Math.exp(-E[n]/k)*255)}return{def:e,color:_,map:A,texW:p,texH:m,sizeO:[u,d],pad:l,anchorO:[e.anchorX+l,x/f],heightO:(x-b)/f,widthO:(C-S)/f,skin:w}}function a(e,t){let n=new Map;for(let r=0;r<t;r++){if(e[r*4+3]<250)continue;let t=e[r*4]>>4<<8|e[r*4+1]>>4<<4|e[r*4+2]>>4;n.set(t,(n.get(t)??0)+1)}let r=0,i=-1;for(let[e,t]of n)t>i&&(r=e,i=t);let a=0,o=0,s=0,c=0;for(let n=0;n<t;n++)e[n*4+3]<250||(e[n*4]>>4<<8|e[n*4+1]>>4<<4|e[n*4+2]>>4)===r&&(a+=e[n*4],o+=e[n*4+1],s+=e[n*4+2],c++);return[a/c/255,o/c/255,s/c/255]}function o(e,t,n,r){let i=Uint8Array.from(t);for(let t=0;t<6;t++){let t=Uint8Array.from(i);for(let a=0;a<r;a++)for(let o=0;o<n;o++){let s=a*n+o;if(i[s])continue;let c=0,l=0,u=0,d=0;for(let t of[s-1,s+1,s-n,s+n])t<0||t>=n*r||!i[t]||(c+=e[t*4],l+=e[t*4+1],u+=e[t*4+2],d++);d&&(e[s*4]=c/d,e[s*4+1]=l/d,e[s*4+2]=u/d,t[s]=1)}i=t}}function s(e,t,n,r){let i=1e20,a=new Float64Array(t*n);for(let o=0;o<t*n;o++)a[o]=e[o]===1===r?i:0;let o=Math.max(t,n),s=new Float64Array(o),c=new Float64Array(o),l=new Float64Array(o+1),u=new Int32Array(o),d=(e,t,n)=>{for(let n=0;n<e;n++)s[n]=t(n);let r=0;u[0]=0,l[0]=-1e20,l[1]=i;for(let t=1;t<e;t++){let e=(s[t]+t*t-(s[u[r]]+u[r]*u[r]))/(2*t-2*u[r]);for(;e<=l[r];)r--,e=(s[t]+t*t-(s[u[r]]+u[r]*u[r]))/(2*t-2*u[r]);r++,u[r]=t,l[r]=e,l[r+1]=i}r=0;for(let t=0;t<e;t++){for(;l[r+1]<t;)r++;c[t]=(t-u[r])*(t-u[r])+s[u[r]]}for(let t=0;t<e;t++)n(t,c[t])};for(let e=0;e<t;e++)d(n,n=>a[n*t+e],(n,r)=>a[n*t+e]=r);for(let e=0;e<n;e++)d(t,n=>a[e*t+n],(n,r)=>a[e*t+n]=r);let f=new Float32Array(t*n);for(let e=0;e<t*n;e++)f[e]=Math.sqrt(a[e]);return f}function c(e,t,n,r){let i=new Float32Array(e.length),a=r*2+1;for(let o=0;o<n;o++)for(let n=0;n<t;n++){let s=0;for(let i=-r;i<=r;i++)s+=e[o*t+Math.min(t-1,Math.max(0,n+i))];i[o*t+n]=s/a}for(let o=0;o<n;o++)for(let s=0;s<t;s++){let c=0;for(let e=-r;e<=r;e++)c+=i[Math.min(n-1,Math.max(0,o+e))*t+s];e[o*t+s]=c/a}}var l=`#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main(){ v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`,u=`#version 300 es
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
}`,d=`#version 300 es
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
}`,f=`#version 300 es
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
}`,p=`#version 300 es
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
}`,m=class{canvas;gl;bg;ch;out;quad;grid;gridCount=0;sprites=[];w=1;h=1;fbo=null;pixel=0;constructor(e){this.canvas=e;let t=e.getContext(`webgl2`,{antialias:!0,alpha:!1,premultipliedAlpha:!0});if(!t)throw Error(`WebGL2 not available`);this.gl=t,this.bg=new h(t,l,u),this.ch=new h(t,d,f),this.out=new h(t,l,p),this.quad=t.createVertexArray(),t.bindVertexArray(this.quad);let n=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,n),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0);let r=[];for(let e=0;e<=36;e++)for(let t=0;t<=24;t++)r.push(t/24,e/36);let i=[];for(let e=0;e<36;e++)for(let t=0;t<24;t++){let n=e*25+t;i.push(n,n+1,n+24+1,n+1,n+24+2,n+24+1)}this.gridCount=i.length,this.grid=t.createVertexArray(),t.bindVertexArray(this.grid);let a=t.createBuffer();t.bindBuffer(t.ARRAY_BUFFER,a),t.bufferData(t.ARRAY_BUFFER,new Float32Array(r),t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0);let o=t.createBuffer();t.bindBuffer(t.ELEMENT_ARRAY_BUFFER,o),t.bufferData(t.ELEMENT_ARRAY_BUFFER,new Uint16Array(i),t.STATIC_DRAW),t.bindVertexArray(null)}async load(e){let t=await Promise.all(e.map(i));return this.sprites=t.map(e=>({art:e,color:this.texture(e.color,e.texW,e.texH),map:this.texture(e.map,e.texW,e.texH)})),t}texture(e,t,n){let r=this.gl,i=r.createTexture();return r.bindTexture(r.TEXTURE_2D,i),r.pixelStorei(r.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),r.pixelStorei(r.UNPACK_ALIGNMENT,1),r.texImage2D(r.TEXTURE_2D,0,r.RGBA8,t,n,0,r.RGBA,r.UNSIGNED_BYTE,e),r.generateMipmap(r.TEXTURE_2D),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MIN_FILTER,r.LINEAR_MIPMAP_LINEAR),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MAG_FILTER,r.LINEAR),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_S,r.CLAMP_TO_EDGE),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_T,r.CLAMP_TO_EDGE),i}resize(e,t,n){this.w=e,this.h=t,this.canvas.width=Math.round(e*n),this.canvas.height=Math.round(t*n)}target(){let e=this.gl;if(!this.pixel)return e.bindFramebuffer(e.FRAMEBUFFER,null),{w:this.canvas.width,h:this.canvas.height};let t=Math.max(1,Math.round(this.w/this.pixel)),n=Math.max(1,Math.round(this.h/this.pixel));if(!this.fbo||this.fbo.w!==t||this.fbo.h!==n){this.fbo&&(e.deleteFramebuffer(this.fbo.fb),e.deleteTexture(this.fbo.tex));let r=e.createTexture();e.bindTexture(e.TEXTURE_2D,r),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,t,n,0,e.RGBA,e.UNSIGNED_BYTE,null),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE);let i=e.createFramebuffer();e.bindFramebuffer(e.FRAMEBUFFER,i),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,r,0),this.fbo={fb:i,tex:r,w:t,h:n}}return e.bindFramebuffer(e.FRAMEBUFFER,this.fbo.fb),{w:t,h:n}}render(e,t){let n=this.gl,r=this.target();n.viewport(0,0,r.w,r.h),n.disable(n.BLEND);let i=this.bg.use();n.uniform2f(i.u(`u_res`),this.w,this.h),n.uniform1f(i.u(`u_time`),e),n.uniform1f(i.u(`u_horizon`),t.horizon),n.uniform1f(i.u(`u_floor`),t.floorY),n.uniform1f(i.u(`u_flash`),t.flash);let a=new Float32Array(16),o=new Float32Array(12);t.spots.slice(0,4).forEach((e,t)=>{a.set([e.x,e.intensity,e.width,e.shadow],t*4),o.set(e.color,t*3)}),n.uniform4fv(i.u(`u_spot`),a),n.uniform3fv(i.u(`u_spotCol`),o),n.bindVertexArray(this.quad),n.drawArrays(n.TRIANGLES,0,3);let s=this.ch.use();n.uniform2f(s.u(`u_res`),this.w,this.h),n.uniform1i(s.u(`u_color`),0),n.uniform1i(s.u(`u_map`),1),n.bindVertexArray(this.grid),n.enable(n.BLEND);for(let e of[1,2,0])n.blendFunc(n.ONE,e===2?n.ONE:n.ONE_MINUS_SRC_ALPHA),n.uniform1f(s.u(`u_mode`),e),t.chars.forEach((t,r)=>{let i=this.sprites[r];if(!i||e===2&&t.glow<.01)return;let a=i.art;n.activeTexture(n.TEXTURE0),n.bindTexture(n.TEXTURE_2D,i.color),n.activeTexture(n.TEXTURE1),n.bindTexture(n.TEXTURE_2D,i.map),n.uniform2f(s.u(`u_sizeO`),a.sizeO[0],a.sizeO[1]),n.uniform2f(s.u(`u_anchorO`),a.anchorO[0],a.anchorO[1]),n.uniform1f(s.u(`u_heightO`),a.heightO),n.uniform2f(s.u(`u_pos`),t.x,t.y),n.uniform1f(s.u(`u_scale`),t.scale),n.uniform1f(s.u(`u_stretch`),t.stretch),n.uniform1f(s.u(`u_sway`),t.sway);let o=a.def.eyes,c=a.def.mouth,l=a.pad;n.uniform4f(s.u(`u_eye0`),o[0].x+l,o[0].y+l,o[0].rx,o[0].ry),n.uniform4f(s.u(`u_eye1`),o[1].x+l,o[1].y+l,o[1].rx,o[1].ry),n.uniform4f(s.u(`u_mouth`),c.x+l,c.y+l,c.rx,c.ry),n.uniform3f(s.u(`u_skin`),...a.skin),n.uniform3f(s.u(`u_light`),...a.def.light),n.uniform1f(s.u(`u_open`),t.open),n.uniform1f(s.u(`u_blink`),t.blink),n.uniform1f(s.u(`u_glow`),t.glow),n.uniform1f(s.u(`u_lit`),t.lit),n.drawElements(n.TRIANGLES,this.gridCount,n.UNSIGNED_SHORT,0)});if(n.disable(n.BLEND),this.pixel&&this.fbo){n.bindFramebuffer(n.FRAMEBUFFER,null),n.viewport(0,0,this.canvas.width,this.canvas.height);let e=this.out.use();n.activeTexture(n.TEXTURE0),n.bindTexture(n.TEXTURE_2D,this.fbo.tex),n.uniform1i(e.u(`u_tex`),0),n.uniform2f(e.u(`u_texSize`),this.fbo.w,this.fbo.h),n.uniform1f(e.u(`u_levels`),9),n.bindVertexArray(this.quad),n.drawArrays(n.TRIANGLES,0,3)}}},h=class{gl;p;locs=new Map;constructor(e,t,n){this.gl=e;let r=e.createProgram();for(let[i,a]of[[e.VERTEX_SHADER,t],[e.FRAGMENT_SHADER,n]]){let t=e.createShader(i);if(e.shaderSource(t,a),e.compileShader(t),!e.getShaderParameter(t,e.COMPILE_STATUS))throw Error(e.getShaderInfoLog(t)??`shader error`);e.attachShader(r,t)}if(e.bindAttribLocation(r,0,`a_pos`),e.bindAttribLocation(r,0,`a_uv`),e.linkProgram(r),!e.getProgramParameter(r,e.LINK_STATUS))throw Error(e.getProgramInfoLog(r)??`link error`);this.p=r}use(){return this.gl.useProgram(this.p),this}u(e){return this.locs.has(e)||this.locs.set(e,this.gl.getUniformLocation(this.p,e)),this.locs.get(e)}};function g(e){if(!new URLSearchParams(location.search).has(`nogl`))try{return new m(e)}catch(e){console.warn(`WebGL2 stage failed, using 2D`,e)}let t=e;return t.getContext(`2d`)||(t=e.cloneNode(!1),e.replaceWith(t)),new _(t)}var _=class{canvas;pixel=0;ctx;sprites=[];w=1;h=1;dpr=1;constructor(e){this.canvas=e,this.ctx=e.getContext(`2d`)}async load(e){let t=await Promise.all(e.map(i));return this.sprites=t.map(e=>{let t=document.createElement(`canvas`);return t.width=e.texW,t.height=e.texH,t.getContext(`2d`).putImageData(new ImageData(new Uint8ClampedArray(e.color),e.texW,e.texH),0,0),{art:e,img:t}}),t}resize(e,t,n){this.w=e,this.h=t,this.dpr=n,this.canvas.width=Math.round(e*n),this.canvas.height=Math.round(t*n)}render(e,t){let{ctx:n,w:r,h:i}=this;n.setTransform(this.dpr,0,0,this.dpr,0,0);let a=n.createLinearGradient(0,0,0,t.horizon);a.addColorStop(0,`#0b0816`),a.addColorStop(1,`#1c1530`),n.fillStyle=a,n.fillRect(0,0,r,i);let o=n.createLinearGradient(0,t.horizon,0,i);o.addColorStop(0,`#2a2140`),o.addColorStop(1,`#0e0b18`),n.fillStyle=o,n.fillRect(0,t.horizon,r,i-t.horizon),n.globalCompositeOperation=`lighter`;for(let e of t.spots){if(e.intensity<.01)continue;let[r,i,a]=e.color.map(e=>Math.round(Math.min(1,e)*255)),o=Math.min(1,e.intensity)*.35,s=n.createLinearGradient(0,0,0,t.floorY);s.addColorStop(0,`rgba(${r},${i},${a},${o*.2})`),s.addColorStop(1,`rgba(${r},${i},${a},${o*.6})`),n.fillStyle=s,n.beginPath(),n.moveTo(e.x-e.width*.25,0),n.lineTo(e.x+e.width*.25,0),n.lineTo(e.x+e.width,t.floorY),n.lineTo(e.x-e.width,t.floorY),n.fill(),n.save(),n.translate(e.x,t.floorY),n.scale(1,.22);let c=n.createRadialGradient(0,0,0,0,0,e.width);c.addColorStop(0,`rgba(${r},${i},${a},${o})`),c.addColorStop(1,`rgba(${r},${i},${a},0)`),n.fillStyle=c,n.fillRect(-e.width,-e.width,e.width*2,e.width*2),n.restore()}n.globalCompositeOperation=`source-over`,t.chars.forEach((e,t)=>{let r=this.sprites[t];if(!r)return;let i=r.art,a=e.stretch;n.save(),n.translate(e.x,e.y),n.scale(e.scale,e.scale),n.transform(1,0,-e.sway*.12,1,0,0),n.scale(1/Math.sqrt(a),a),n.globalAlpha=Math.max(.25,Math.min(1,.35+.65*e.lit)),e.glow>.01&&(n.shadowColor=`rgba(255,240,200,${Math.min(1,e.glow)*.8})`,n.shadowBlur=24*e.glow*e.scale*this.dpr),n.drawImage(r.img,-i.anchorO[0],-i.anchorO[1],i.sizeO[0],i.sizeO[1]),n.restore()})}};export{n,g as t};