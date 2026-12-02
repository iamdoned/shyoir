// Leader screen (도우미 화면): one helper sings the Tori part (3음) live, anywhere on the screen, and the
// rest of the song follows them — Bob and KeKe sing their own parts by themselves (Bob's half-bar drop to
// C# on a timer at the helper's tempo, see ScoreFollower) and lean sideways when the helper does.
// All three guide lines run in lanes at the top, so the screen can be mirrored to the stage monitor and
// every group reads its part off it.
//
// Alone (default): no server needed — try it on a phone.
// ?live: also drives the show — every step goes to the server (like the "next" button), so all the
//        audience phones' guide lines follow the helper.
// ?voice=choir|boys, ?wet=0..1 as on the other pages.
import { GROUPS, voicePlan } from '../shared/score.ts';
import { AudioHub, ChoirEngine, pickVoice } from '../play/audio.ts';
import { connect } from '../common/net.ts';
import { ElasticClock } from '../guide/clock.ts';
import { mountGuide } from '../guide/view.ts';
import { LEAD_GROUP, ScoreFollower, type FollowStep } from '../shared/follower.ts';

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
const LIVE = params.has('live');

const hub = new AudioHub();
hub.unlockOnAnyTap();
if (params.has('wet')) hub.reverb = Number(params.get('wet'));
const voice = pickVoice();
const engines = GROUPS.map((g) => new ChoirEngine(hub, g.notes, voicePlan(g, voice)));
let audioLoaded = false;
let tapped = false;
const startAudio = () => {
  const at = hub.ctx.currentTime + 0.1;
  engines.forEach((e) => e.begin(at));
};
Promise.all(engines.map((e) => e.load())).then(
  () => {
    audioLoaded = true;
    if (tapped) startAudio();
  },
  (err) => console.warn('audio failed to load', err),
);

const clock = new ElasticClock(performance.now());
const follower = new ScoreFollower();
const net = LIVE
  ? connect(
      'admin',
      () => {}, // this page keeps its own time; the server's echo of our steps isn't needed
      (ok) => $('conn').classList.toggle('on', ok),
    )
  : null;
$('conn').hidden = !LIVE;

function apply(steps: FollowStep[]) {
  const now = performance.now();
  for (const s of steps) {
    if (s.by === 'start') clock.restart(now);
    else clock.onStep(s.index, now, s.pass);
    net?.send({ t: 'step', index: s.index, pass: s.pass });
  }
  if (steps.length) status();
}
setInterval(() => apply(follower.tick(performance.now())), 20);

function status() {
  $('status').textContent = follower.started
    ? `♩ ${Math.round(60000 / follower.beatMs)} · ${follower.pass + 1}번째`
    : 'Tori를 링 높이에서 누르면 시작';
}
status();

const view = mountGuide($('scene') as HTMLCanvasElement, $('ui') as HTMLCanvasElement, {
  clock,
  engines,
  mine: LEAD_GROUP,
  follow: LEAD_GROUP,
  lanes: true,
  ignore: '#bar',
  hint: '화면을 꾹 누른 채 Tori 선을 따라가면 Bob·KeKe가 따라와요',
  onInput: (gi, note) => {
    if (gi === LEAD_GROUP) apply(follower.input(note, performance.now()));
  },
  onFirstTap: () => {
    tapped = true;
    void hub.unlock();
    void navigator.wakeLock?.request('screen').catch(() => {});
    if (audioLoaded) startAudio();
  },
  overlay: () => (tapped ? null : { title: '', sub: '🔊 무음 모드를 끄고 소리를 키워 주세요' }),
});

$('restart').onclick = () => {
  follower.reset();
  clock.restart(performance.now());
  view.clearEffects();
  net?.send({ t: 'step', index: 0, pass: 0 });
  status();
};
