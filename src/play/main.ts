// Audience phone: the stage with four characters; this phone's character (assigned by the server) sings
// while a finger is down anywhere on the screen. The guide line follows the helper's "next" presses
// (ElasticClock), so it keeps up when the live guitar speeds up or slows down.
// The voice (choir / boys) is picked at random per phone; sideways mixes in the other one.
// ?g=1..3 forces a group (testing). ?voice=choir|boys forces a voice. ?wet=0..1 reverb send.
import './style.css';
import { connect } from '../common/net.ts';
import { GROUPS, voicePlan, type GroupDef } from '../shared/score.ts';
import { AudioHub, ChoirEngine, pickVoice } from './audio.ts';
import { ElasticClock } from '../guide/clock.ts';
import { mountGuide, type Overlay } from '../guide/view.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const forced = Number(params.get('g'));
const forcedGroup = forced >= 1 && forced <= GROUPS.length ? forced - 1 : undefined;

const hub = new AudioHub();
hub.unlockOnAnyTap();
if (params.has('wet')) hub.reverb = Number(params.get('wet'));
const clock = new ElasticClock(performance.now());

let group: GroupDef | null = null;
let engine: ChoirEngine | null = null;
let loadText = '소리 불러오는 중…';
let groupsActive: boolean[] | null = null;
let auto = false;
const myTurn = () => !group || !groupsActive || groupsActive[group.id] === true;

// ---------- network ----------
const net = connect(
  'play',
  (msg) => {
    if (msg.t === 'welcome' && msg.group !== null) setGroup(GROUPS[msg.group]);
    if (msg.t === 'step') clock.onStep(msg.index, performance.now(), msg.pass);
    if (msg.t === 'groups') {
      groupsActive = msg.active;
      flush(true);
    }
  },
  (ok) => $('conn').classList.toggle('on', ok),
  forcedGroup,
);

// What this phone is singing, sent sparingly: the stage only needs the gist, and 100+ phones share
// one small free server. Note changes go out within ~0.12 s, sideways changes ~0.3 s, plus a heartbeat.
const cur = { note: null as number | null, rich: 0 };
let sent = { note: null as number | null, rich: 0, auto: false, at: 0 };
function flush(force = false) {
  const now = performance.now();
  const gap = now - sent.at;
  const note = myTurn() ? cur.note : null;
  const changedNote = note !== sent.note || auto !== sent.auto;
  const changedRich = Math.abs(cur.rich - sent.rich) > 0.1;
  if (force || (changedNote && gap > 120) || (changedRich && gap > 300) || gap > 3000) {
    net.send({ t: 'input', note, rich: cur.rich, auto });
    sent = { note, rich: cur.rich, auto, at: now };
  }
}
setInterval(() => flush(), 250);

// ---------- group + audio (no start screen: sound loads right away, the first tap unlocks it) ----------
let view: ReturnType<typeof mountGuide> | null = null;
function setGroup(g: GroupDef) {
  if (group) {
    if (group.id !== g.id) location.reload(); // the server moved us (shouldn't happen): start clean
    return;
  }
  group = g;
  $('boot').hidden = true;
  const e = new ChoirEngine(hub, g.notes, voicePlan(g, pickVoice()));
  engine = e;
  e.load((n, total) => (loadText = `소리 불러오는 중 ${n}/${total}`)).then(
    () => {
      loadText = '';
      if (view?.tapped) start();
    },
    (err) => {
      console.error(err);
      loadText = '소리를 불러오지 못했어요. 새로고침 해주세요.';
    },
  );
  view = mountGuide($('scene') as HTMLCanvasElement, $('ui') as HTMLCanvasElement, {
    clock,
    engines: GROUPS.map((_, i) => (i === g.id ? e : null)),
    mine: g.id,
    ignore: '#auto',
    auto: () => auto,
    onFirstTap: start,
    onInput: (_gi, note, rich) => {
      cur.note = note;
      cur.rich = rich;
      flush(note === null);
    },
    overlay,
  });
}

function start() {
  void hub.unlock();
  if (engine?.loaded && !engine.playing) engine.begin();
  void keepAwake();
}

function overlay(): Overlay | null {
  if (!group) return null;
  if (!myTurn()) {
    return { title: '지금은 다른 팀 차례예요', sub: `곧 ${group.character}(${group.part}) 팀 차례! 화면을 보고 기다려 주세요`, block: true };
  }
  if (!engine?.loaded) return { title: loadText };
  if (!engine.playing || !hub.running) {
    if (view?.touching) return null;
    return { title: '탭해서 시작 🔊', sub: '🔔 무음 모드를 끄고, 소리를 키워주세요' };
  }
  return null;
}

// ---------- auto toggle ----------
$('auto').addEventListener('click', () => {
  auto = !auto;
  $('auto').setAttribute('aria-pressed', String(auto));
  flush(true);
});

// ---------- wake lock ----------
let wakeLock: { release(): Promise<void> } | null = null;
async function keepAwake() {
  try {
    if (!wakeLock && navigator.wakeLock) {
      const wl = await navigator.wakeLock.request('screen');
      wakeLock = wl;
      wl.addEventListener('release', () => (wakeLock = null));
    }
  } catch {
    /* not available on plain http; fine */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && engine?.playing) void keepAwake();
});
