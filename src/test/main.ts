// Harmony test: one phone plays all three groups' guide notes, step by step, from the real loops.
// Steps sync with the server (this page acts like /admin), so the stage follows along.
import './style.css';
import { connect } from '../common/net.ts';
import { mountControls } from '../common/controls.ts';
import { AudioHub, ChoirEngine, pickVoice } from '../play/audio.ts';
import { GROUPS, STEPS, noteName, voicePlan } from '../shared/score.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type RichMode = 'score' | 'off' | 'on';
let step = 0;
let playing = false;
let richMode: RichMode = 'score';
const enabled = GROUPS.map(() => true);

const hub = new AudioHub();
const voice = pickVoice();
const engines = GROUPS.map((g) => new ChoirEngine(hub, g.notes, voicePlan(g, voice)));

// ---------- loading ----------
const total = engines.reduce((s, e) => s + e.mainFiles.length, 0);
let loaded = 0;
const playBtn = $<HTMLButtonElement>('play');
Promise.all(engines.map((e) => e.load(() => (playBtn.textContent = `소리 불러오는 중 ${++loaded}/${total}`)))).then(
  () => {
    playBtn.disabled = false;
    renderPlay();
  },
  (err) => {
    console.error(err);
    playBtn.textContent = '소리를 불러오지 못했어요. 새로고침 해주세요.';
  },
);

function renderPlay() {
  playBtn.textContent = playing ? '■ 멈춤' : '▶ 재생';
  playBtn.setAttribute('aria-pressed', String(playing));
}

playBtn.addEventListener('click', async () => {
  await hub.unlock();
  if (!engines[0].playing) {
    const at = hub.ctx.currentTime + 0.1; // one start time → all loops in step
    engines.forEach((e) => e.begin(at));
  }
  playing = !playing;
  renderPlay();
  apply();
});

// ---------- what each group sings ----------
function richAmount(): number {
  if (richMode === 'on') return 1;
  if (richMode === 'off') return 0;
  return STEPS[step].richHint ? 1 : 0;
}

function apply() {
  const s = STEPS[step];
  const rich = richAmount();
  engines.forEach((e, i) => e.set({ note: playing && enabled[i] ? s.notes[GROUPS[i].id] : null, rich }));
  $('chord').textContent = s.label;
  $('bar').textContent = `${s.bar}마디${s.richHint ? ' · ✦ 풍성' : ''}`;
  $('voices').innerHTML = GROUPS.map((g, i) => {
    const n = s.notes[g.id];
    const low = rich > 0 ? (g.rich[n] ?? []).map((m) => noteName(m)).join(' ') : '';
    return `<li class="${enabled[i] ? '' : 'off'}" style="--c:${g.color}">
      <div class="who">${g.character} · ${'ABC'[i]}</div>
      <div class="n">${noteName(n)}</div>
      <div class="low">${low ? `+ ${low}` : ''}</div></li>`;
  }).join('');
}

// ---------- controls ----------
function goTo(i: number) {
  setStep(i);
  net.send({ t: 'step', index: i });
}
function setStep(i: number) {
  step = i;
  controls.setStep(i);
  apply();
}
const controls = mountControls($('panel'), goTo);
const net = connect(
  'admin',
  (msg) => {
    if (msg.t === 'step') setStep(msg.index);
    if (msg.t === 'crowd') controls.setCrowd(msg.groups, msg.total);
  },
  (ok) => $('conn').classList.toggle('on', ok),
);

$('rich').querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
  b.addEventListener('click', () => {
    richMode = b.dataset.v as RichMode;
    $('rich').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    apply();
  }),
);

$('groups').innerHTML = GROUPS.map(
  (g, i) => `<button type="button" data-i="${i}" aria-pressed="true">${g.character} (${'ABC'[i]})</button>`,
).join('');
$('groups').querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
  b.addEventListener('click', () => {
    const i = Number(b.dataset.i);
    enabled[i] = !enabled[i];
    b.setAttribute('aria-pressed', String(enabled[i]));
    apply();
  }),
);

setStep(0);

// dev-only handle for poking at the audio from the console
if (import.meta.env.DEV) Object.assign(window, { __shyoir: { hub, engines } });
