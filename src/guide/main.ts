// Phone guide prototype (시안): touch any character and it sings right away.
// Default: fixed tempo matched to the guitar loop (69 BPM, 8 bars = 27.826 s); "처음부터" restarts the
// song clock — press it on the loop's first downbeat.
// ?live: follow the helper's "next" presses through the server instead (elastic tempo), like the show.
// ?g=1..3 first focused character, ?pass=N start on pass N, ?wet=0..1 reverb send.
import { GROUPS, voicePlan } from '../shared/score.ts';
import { AudioHub, ChoirEngine, pickVoice } from '../play/audio.ts';
import { connect } from '../common/net.ts';
import { ElasticClock, FixedClock } from './clock.ts';
import { mountGuide } from './view.ts';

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

const pass = Math.max(0, (Number(params.get('pass')) || 1) - 1);
const elastic = LIVE ? new ElasticClock(performance.now()) : null;
const clock = elastic ?? new FixedClock(performance.now(), pass);
if (elastic) {
  elastic.setPass(pass);
  connect('admin', (msg) => {
    if (msg.t === 'step') elastic.onStep(msg.index, performance.now(), msg.pass);
  });
}

const view = mountGuide(document.getElementById('scene') as HTMLCanvasElement, document.getElementById('ui') as HTMLCanvasElement, {
  clock,
  engines,
  mine: null,
  initialFocus: (Number(params.get('g')) || 2) - 1,
  ignore: '#restart',
  onFirstTap: () => {
    tapped = true;
    void hub.unlock();
    void navigator.wakeLock?.request('screen').catch(() => {});
    if (audioLoaded) startAudio();
  },
  overlay: () => (tapped ? null : { title: '', sub: '🔊 무음 모드를 끄고 소리를 키워 주세요' }),
});

const restart = document.getElementById('restart')!;
if (LIVE) restart.hidden = true;
restart.onclick = () => {
  clock.restart(performance.now());
  view.clearEffects();
};
