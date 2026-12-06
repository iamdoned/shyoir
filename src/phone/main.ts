// Phone as an instrument: no server, no song timeline. Touch any of the characters and it sings —
// that's your group. Up/down picks the note, sideways leans over and adds the rich layers. Every group's
// sound is fetched as soon as the page opens (nobody knows yet which character they'll pick).
// Three ways to show where the notes are (switch at the top): A ladder rungs, B halo rings, C your trail.
// The audience sees A (ladder + a faint trail); ?mock shows the A/B/C switch and the "원음 비교" button.
// ?v=ladder|halo|trace, ?voice=choir|boys, ?raw (recordings as they are: no colour, no reverb), ?wet=0..1, ?mute.
import { GROUPS, voicePlan } from '../shared/score.ts';
import { AudioHub, ChoirEngine, LeonVoice } from '../play/audio.ts';
import { FixedClock } from '../guide/clock.ts';
import { mountGuide, type GuideOptions, type Marker } from '../guide/view.ts';

const params = new URLSearchParams(location.search);
const hub = new AudioHub();
hub.unlockOnAnyTap();
if (params.has('wet')) hub.reverb = Number(params.get('wet'));
const engines = GROUPS.map((g) => new ChoirEngine(hub, g.notes, voicePlan(g, hub.colour.mix)));
// Leon: staccato taps (A takes at random; + D sideways or while someone else pushes sideways)
const leon = new LeonVoice(hub);

let loadText = '소리 불러오는 중…';
let loaded = false;
let tapped = false;
const total = engines.reduce((n, e) => n + e.mainFiles.length, 0);
let got = 0;
const start = () => {
  const at = hub.ctx.currentTime + 0.1;
  engines.forEach((e) => e.begin(at));
};
// With ~100 phones on one LTE cell at once, bandwidth is the bottleneck: every phone first gets only what
// it needs to sing (each group's main voice, ~3 MB), then Leon (0.4 MB), then the sideways layers one file
// at a time (~9 MB, only needed later in the show).
Promise.all(engines.map((e) => e.load(() => (loadText = `소리 불러오는 중 ${++got}/${total}`), { rich: false }))).then(
  () => {
    loaded = true;
    if (tapped) start();
    void (async () => {
      // a random pause first, so a hall of phones that scanned together doesn't ask all at once
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 3000));
      await leon.load();
      for (const e of engines) await e.loadRich();
    })();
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
  leon,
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
    if (!tapped) return { title: '', sub: '🔊 소리를 키우고, 음악·영상은 멈춰 주세요' };
    // the context fell asleep again (another app took the audio, a call...): the next tap wakes it
    if (hub.state !== 'running') return { title: '', sub: '🔊 화면을 한 번 더 눌러 주세요' };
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

// ?debug: the audio state on screen (to find out why a phone stays silent)
if (params.has('debug')) {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:8px;bottom:8px;right:8px;color:#ffd36b;font:600 11px ui-monospace,monospace;pointer-events:none;white-space:pre-wrap';
  document.body.append(d);
  setInterval(() => (d.textContent = `${hub.describe()}\nleon ${leon.loaded ? 'ok' : '…'} · ${navigator.userAgent.replace(/^.*?\(/, '(').slice(0, 80)}`), 500);
}

