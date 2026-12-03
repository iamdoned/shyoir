// Phone as an instrument (시안): no server, no song timeline. Touch any of the characters and it sings —
// that's your group. Up/down picks the note, sideways leans over and adds the rich layers. Every group's
// sound is fetched as soon as the page opens (nobody knows yet which character they'll pick).
// Three ways to show where the notes are (switch at the top): A ladder rungs, B halo rings, C your trail.
// The audience sees A (ladder + a faint trail); ?mock shows the A/B/C switch and the "원음 비교" button.
// ?v=ladder|halo|trace, ?voice=choir|boys, ?raw (recordings as they are: no colour, no reverb), ?wet=0..1, ?mute.
import { GROUPS, voicePlan } from '../shared/score.ts';
import { AudioHub, ChoirEngine } from '../play/audio.ts';
import { FixedClock } from '../guide/clock.ts';
import { mountGuide, type GuideOptions, type Marker } from '../guide/view.ts';

const params = new URLSearchParams(location.search);
const hub = new AudioHub();
hub.unlockOnAnyTap();
if (params.has('wet')) hub.reverb = Number(params.get('wet'));
const engines = GROUPS.map((g) => new ChoirEngine(hub, g.notes, voicePlan(g, hub.colour.mix)));

let loadText = '소리 불러오는 중…';
let loaded = false;
let tapped = false;
const total = engines.reduce((n, e) => n + e.mainFiles.length, 0);
let got = 0;
const start = () => {
  const at = hub.ctx.currentTime + 0.1;
  engines.forEach((e) => e.begin(at));
};
Promise.all(engines.map((e) => e.load(() => (loadText = `소리 불러오는 중 ${++got}/${total}`)))).then(
  () => {
    loaded = true;
    if (tapped) start();
  },
  (err) => {
    console.error(err);
    loadText = '소리를 불러오지 못했어요. 새로고침 해주세요.';
  },
);

let variant: Marker = (['ladder', 'halo', 'trace'] as const).find((v) => v === params.get('v')) ?? 'ladder';
const opts: GuideOptions = {
  clock: new FixedClock(performance.now()),
  engines,
  mine: null,
  marker: variant,
  ignore: '#variants, #raw',
  hint: '캐릭터를 꾹 누른 채 위아래로 · 옆으로 밀면 풍성하게',
  onFirstTap: () => {
    tapped = true;
    void hub.unlock();
    void navigator.wakeLock?.request('screen').catch(() => {});
    if (loaded) start();
  },
  overlay: () => {
    if (!loaded) return { title: loadText };
    if (!tapped) return { title: '', sub: '🔊 무음 모드를 끄고 소리를 키워 주세요' };
    return null;
  },
};
const view = mountGuide(document.getElementById('scene') as HTMLCanvasElement, document.getElementById('ui') as HTMLCanvasElement, opts);

if (params.has('mock')) for (const id of ['variants', 'raw']) document.getElementById(id)!.hidden = false;
const buttons = [...document.querySelectorAll<HTMLButtonElement>('#variants button')];
const show = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === variant)));
buttons.forEach((b) =>
  b.addEventListener('click', () => {
    variant = b.dataset.v as Marker;
    opts.marker = variant;
    view.clearEffects();
    show();
  }),
);
show();

// A/B: the recordings as they are (no colour, no reverb) vs. the processed sound — switches live
const raw = document.getElementById('raw')!;
const showRaw = () => {
  raw.setAttribute('aria-pressed', String(hub.raw));
  raw.textContent = hub.raw ? '원음 (효과 끔)' : '원음 비교';
};
raw.addEventListener('click', () => {
  hub.raw = !hub.raw;
  showRaw();
});
showRaw();
