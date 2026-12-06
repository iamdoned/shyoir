// Slides as ONE html file that opens straight from disk (file://), no internet: for the venue, where
// there is no Wi-Fi. Everything is put inside the page — the script, the character pictures, and (when
// the @fontsource packages are installed) only the pieces of the song-1 fonts the lyrics use.
//   npm run build:slides-file  →  dist-slides/shyoir-slides.html
import { build } from 'vite';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const tmp = join(root, 'dist-slides', '.build');
const out = join(root, 'dist-slides', 'shyoir-slides.html');
rmSync(tmp, { recursive: true, force: true });

await build({
  root,
  configFile: false,
  mode: 'demo',
  base: './',
  logLevel: 'warn',
  build: {
    outDir: tmp,
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { input: join(root, 'slides.html'), output: { codeSplitting: false } },
  },
});

let html = readFileSync(join(tmp, 'slides.html'), 'utf8');
const assets = join(tmp, 'assets');
const js = readdirSync(assets).filter((f) => f.endsWith('.js'));
if (js.length !== 1) throw new Error(`expected one script, got ${js.join(', ')}`);
const code = readFileSync(join(assets, js[0]), 'utf8').replace(/<\/script/gi, '<\\/script');

// character pictures as data URLs
const art: Record<string, string> = {};
for (const name of ['keke', 'tori', 'bob', 'leon']) {
  const file = join(root, 'public', 'characters', `${name}.png`);
  if (!existsSync(file)) throw new Error(`missing ${file} (character pictures are copied in by hand)`);
  art[name] = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
}

// fonts: the Google Fonts link needs the internet, so drop it and put the font pieces in instead
html = html.replace(/<link[^>]*(fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net)[^>]*>\s*/g, '');
const used = new Set<number>();
for (const f of ['src/slides/lyrics.txt', 'src/slides/deck.ts', 'src/slides/main.ts', 'src/slides/folk.ts', 'src/shared/score.ts']) for (const ch of readFileSync(join(root, f), 'utf8')) used.add(ch.codePointAt(0)!);
const inRange = (range: string) =>
  range.split(',').some((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
    const lo = parseInt(a.replace(/\?/g, '0'), 16);
    const hi = b ? parseInt(b, 16) : parseInt(a.replace(/\?/g, 'f'), 16);
    for (const c of used) if (c >= lo && c <= hi) return true;
    return false;
  });
let fontCss = '';
let fontNote = '';
// [css file, weights to keep] — song 1's two fonts, and Pretendard for everything else, so a Windows
// PC shows the same letters as the Mac (it has no Apple SD Gothic Neo)
const fonts: [string, string[]][] = [
  ['@fontsource/gowun-batang/400.css', ['400']],
  ['@fontsource/gowun-batang/700.css', ['700']],
  ['@fontsource/nanum-pen-script/400.css', ['400']],
  ['pretendard/dist/web/static/pretendard-dynamic-subset.css', ['700', '800', '900']],
];
for (const [rel, weights] of fonts) {
  const file = join(root, 'node_modules', rel);
  if (!existsSync(file)) {
    fontNote += ` ${rel.split('/').slice(0, 2).join('/')}`;
    continue;
  }
  const css = readFileSync(file, 'utf8');
  for (const block of css.match(/@font-face\s*{[^}]*}/g) ?? []) {
    const weight = /font-weight:\s*(\d+)/.exec(block)?.[1];
    if (weight && !weights.includes(weight)) continue;
    const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1];
    if (range && !inRange(range)) continue;
    const woff2 = /url\(([^)]+\.woff2)\)/.exec(block)?.[1];
    if (!woff2) continue;
    const data = readFileSync(join(dirname(file), woff2)).toString('base64');
    fontCss += block.replace(/src:[^;]+;/, `src: url(data:font/woff2;base64,${data}) format('woff2');`) + '\n';
  }
}

const head = `<style>${fontCss}</style>\n<script>window.__SHYOIR_ART__ = ${JSON.stringify(art)};</script>\n`;
html = html.replace(/<script type="module"[^>]*src="[^"]*"><\/script>/, () => '');
html = html.replace('</head>', () => `${head}</head>`);
html = html.replace('</body>', () => `<script type="module">${code}</script>\n</body>`);
mkdirSync(join(root, 'dist-slides'), { recursive: true });
writeFileSync(out, html);
rmSync(tmp, { recursive: true, force: true });
console.log(`${out}  ${(html.length / 1024 / 1024).toFixed(1)} MB${fontNote ? `  (fonts not embedded:${fontNote} — npm ci)` : ''}`);
