// Debug page: what the hall should sound like when hundreds of phones (default 500) follow the song well at 69 BPM.
// Each simulated person has their own voice set, a few cents of detune, a place left/right, a loop phase
// and a reaction lag (they follow the slide / the guitar a little late). Groups switch on and off, the
// sideways layer too, and some of the crowd taps Leon on 2 and 4. ?mute for silent tests.
import { EXTRA_CHARACTER, GROUPS, STEPS, voicePlan } from '../shared/score.ts';
import { AudioHub, ChoirEngine, LeonVoice } from '../play/audio.ts';
import { BEAT, TOTAL, stepAt } from '../guide/clock.ts';

const $ = (id: string) => document.getElementById(id)!;
const hub = new AudioHub();
// many uncorrelated voices add up by power (√N), so make room more gently than for one phone's 3 groups
hub.headroom = 0.5;
const leon = new LeonVoice(hub);
leon.level = 0.5;

interface Person { g: number; eng: ChoirEngine; lag: number; rich: number }
let people: Person[] = [];
let leonLags: number[] = [];
const on = GROUPS.map(() => true);
let leonOn = true;
let rich = false;
let playing = false;
let startAt = 0;
let lastBeat = -1;
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const MAX_VOICES = 40;

// ---- controls ----
const groupsRow = $('groups');
const buttons: HTMLButtonElement[] = [];
const toggles = [...GROUPS.map((g) => ({ name: g.character, part: g.part, color: g.color })), { name: EXTRA_CHARACTER.character, part: '2·4박 탭', color: EXTRA_CHARACTER.color }];
toggles.forEach((tg, i) => {
  const b = document.createElement('button');
  b.className = 'group';
  b.type = 'button';
  b.innerHTML = `${tg.name}<small>${tg.part}</small>`;
  const show = () => {
    const isOn = i < GROUPS.length ? on[i] : leonOn;
    b.setAttribute('aria-pressed', String(isOn));
    b.style.background = isOn ? tg.color : '';
    b.style.color = isOn ? (i === 0 ? '#2a2000' : '#fff') : '';
  };
  b.addEventListener('click', () => {
    if (i < GROUPS.length) on[i] = !on[i];
    else leonOn = !leonOn;
    show();
  });
  show();
  buttons.push(b);
  groupsRow.append(b);
});
const richBtn = $('rich');
richBtn.addEventListener('click', () => {
  rich = !rich;
  richBtn.setAttribute('aria-pressed', String(rich));
  richBtn.style.background = rich ? '#ffd36b' : '';
});

async function build() {
  people.forEach((p) => p.eng.stop());
  const total = Number(($('count') as HTMLSelectElement).value);
  const leonShare = Number(($('leonPct') as HTMLSelectElement).value);
  // a browser can't run hundreds of engines: at most MAX_VOICES per group, each standing in for several
  // people (beyond a few dozen, more people mostly means denser, not different)
  const perGroup = Math.min(MAX_VOICES, Math.round(total / GROUPS.length));
  people = [];
  for (const g of GROUPS) {
    for (let k = 0; k < perGroup; k++) {
      const mix = Math.random() < 0.5 ? 0 : 1;
      const eng = new ChoirEngine(hub, g.notes, voicePlan(g, mix), { cents: rand(-8, 8), pan: rand(-0.8, 0.8) });
      eng.level = rand(0.7, 1); // some phones are louder than others
      people.push({ g: g.id, eng, lag: rand(0.05, 0.3), rich: rand(0.55, 1) });
    }
  }
  // Leon taps are one-shots: cap them too (each tap already varies in take, pitch and level)
  leonLags = Array.from({ length: Math.max(1, Math.min(40, Math.round(total * leonShare))) }, () => rand(0, 0.12));
  $('pos').textContent = '소리 불러오는 중…';
  await Promise.all([...people.map((p) => p.eng.load()), leon.load()]);
  // every phone started its loops at its own moment
  const now = hub.ctx.currentTime;
  people.forEach((p) => p.eng.begin(now - rand(0, 10)));
}

$('go').addEventListener('click', async () => {
  const go = $('go');
  if (playing) {
    playing = false;
    people.forEach((p) => p.eng.set({ note: null, rich: 0 }));
    go.textContent = '▶ 시작';
    go.classList.remove('on');
    return;
  }
  await hub.unlock();
  go.textContent = '준비 중…';
  await build();
  startAt = hub.ctx.currentTime + 0.4;
  lastBeat = -1;
  playing = true;
  go.textContent = '■ 정지';
  go.classList.add('on');
});
for (const id of ['count', 'leonPct']) $(id).addEventListener('change', () => playing && $('go').click());

// ---- the crowd ----
setInterval(() => {
  if (!playing) return;
  const tau = hub.ctx.currentTime - startAt;
  for (const p of people) {
    const mine = tau - p.lag;
    const note = mine >= 0 && on[p.g] ? STEPS[stepAt(mine)].notes[p.g] : null;
    p.eng.set({ note, rich: rich ? p.rich : 0 });
  }
  // Leon on 2 and 4: schedule a little ahead on the audio clock
  const ahead = tau + 0.12;
  const beat = Math.floor(ahead / BEAT);
  if (beat !== lastBeat && ahead >= 0) {
    lastBeat = beat;
    if (leonOn && beat % 2 === 1) {
      const at = startAt + beat * BEAT;
      for (const lag of leonLags) leon.tap(rich && Math.random() < 0.5, at + lag + rand(0, 0.04));
    }
  }
  const s = STEPS[stepAt(Math.max(0, tau))];
  const pass = Math.floor(Math.max(0, tau) / TOTAL) + 1;
  $('pos').innerHTML = `${s.bar}마디 · ${s.label}<small>${pass}바퀴 · ♩=69</small>`;
}, 20);

// level meter (into the limiter)
setInterval(() => {
  const db = hub.peaks().into;
  ($('meter').firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(100, ((db + 48) / 48) * 100))}%`;
}, 100);
