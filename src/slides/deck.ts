// The show as a list of slides. Lyrics come from lyrics.txt (pasted in by hand); the order of the
// evening is fixed here.
import lyricsText from './lyrics.txt?raw';
import { GROUPS } from '../shared/score.ts';

/** The choir comes in after verse 2 one part at a time, one 8-bar pass per slide: silence, then root,
 *  + fifth, + third (group ids). The chorus follows. */
export const CHOIR_BUILD: number[][] = [[], [0], [0, 2], [0, 2, 1]];

export type Scene =
  | { kind: 'wait' }
  /** Musical-style intermission: closed curtain, nothing else (the singer talks). */
  | { kind: 'intermission' }
  | { kind: 'howto' }
  | { kind: 'title'; title: string; artist: string; sub?: string }
  | { kind: 'lyric'; lines: Line[] }
  /** group: 0..2 = a singing group, 3 = Leon (the tap part). */
  | { kind: 'practice'; group: number; n: number }
  /** One 8-bar pass of the choir part, with its words (none = choir only). `voices` = the groups singing
   *  while the choir builds up (with a light guide line each); left out = everyone, Leon too. */
  | { kind: 'choir'; lines: Line[]; label: string; rich: boolean; voices?: number[]; leon?: boolean }
  /** The cut after the last chorus: everyone freezes on the singer's fist, the light drops, silence. */
  | { kind: 'stop' }
  | { kind: 'end' };

/** A sung line and, optionally, its Korean meaning ("> " line under it in lyrics.txt). */
export interface Line {
  text: string;
  ko?: string;
  /** Character offsets in `text` where the choir's chord changes ("^" in lyrics.txt), in order. */
  marks?: number[];
}

/** "Tears stream ^down your face" → text without the carets + where they were. */
function parseMarks(raw: string): Line {
  const marks: number[] = [];
  let text = '';
  for (const ch of raw) {
    if (ch === '^') marks.push(text.length);
    else text += ch;
  }
  // a caret before a word marks that word, so step over the space it left behind
  const clean = text.replace(/\s+$/, '');
  return marks.length ? { text: clean, marks: marks.map((m) => Math.min(m, clean.length)) } : { text: clean };
}

export interface Slide {
  scene: Scene;
  /** Cue for whoever presses "next" (shown with N). */
  cue: string;
  /** 'folk' = song 1's own look (paper, flowers, no stage). */
  theme?: 'folk';
}

/** [section] → slides → lines */
export function parseLyrics(text: string): Record<string, Line[][]> {
  const out: Record<string, Line[][]> = {};
  let sec = '';
  let cur: Line[] = [];
  const flush = () => {
    if (sec && cur.length) (out[sec] ??= []).push(cur);
    cur = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('//')) continue;
    const head = /^\[(\w+)\]$/.exec(line);
    if (head) {
      flush();
      sec = head[1];
    } else if (!line) flush();
    else if (line.startsWith('>')) {
      const last = cur[cur.length - 1];
      if (last) last.ko = line.slice(1).trim();
    } else cur.push(parseMarks(line));
  }
  flush();
  return out;
}

export function buildDeck(): Slide[] {
  const L = parseLyrics(lyricsText);
  const deck: Slide[] = [
    { scene: { kind: 'title', title: '노래가 되면 예쁠거야', artist: '산만한시선' }, cue: '첫 곡 시작 전', theme: 'folk' },
    ...(L.song1 ?? []).map((lines) => ({ scene: { kind: 'lyric' as const, lines }, cue: '이 가사를 다 부르면 다음', theme: 'folk' as const })),
    // intermission: the curtain closes while the singer talks, opens on the QR, then how to play it
    { scene: { kind: 'intermission' }, cue: '인터미션 · 멘트 끝나면 다음 (커튼이 열리며 QR)' },
    { scene: { kind: 'wait' }, cue: '다들 QR 찍을 때까지 띄워 두기' },
    { scene: { kind: 'howto' }, cue: '사용법 안내 후 다음' },
    { scene: { kind: 'title', title: 'Fix You', artist: 'Coldplay', sub: '합창 연습 · 한 팀씩' }, cue: '기타 루프 틀기 전' },
    { scene: { kind: 'practice', group: 0, n: 1 }, cue: '근음 팀 연습이 끝나면 다음' },
    { scene: { kind: 'practice', group: 2, n: 2 }, cue: '5음 팀 연습이 끝나면 다음' },
    { scene: { kind: 'practice', group: 1, n: 3 }, cue: '3음 팀 연습이 끝나면 다음' },
    // group 3 = Leon (not a singing group): what he does — a staccato tap on 2 and 4, for those who want more
    { scene: { kind: 'practice', group: 3, n: 4 }, cue: 'Leon 소개(2·4박 톡) 후 다음' },
    { scene: { kind: 'title', title: 'Fix You', artist: 'Coldplay' }, cue: '곡 시작 전' },
    ...(L.song2 ?? []).map((lines) => ({ scene: { kind: 'lyric' as const, lines }, cue: '이 가사를 다 부르면 다음' })),
  ];
  CHOIR_BUILD.forEach((voices, k) => {
    const added = voices[voices.length - 1];
    deck.push({
      scene: { kind: 'choir', lines: [], label: voices.length ? `합창 쌓기 · + ${GROUPS[added].part}` : '합창 쌓기 · 조용히', rich: false, voices },
      cue: k === 0 ? '2절 끝, 조용한 무대 · 루프 1마디에 넘기면 근음부터' : `${GROUPS[added].part}이 들어옴 · 8마디 돌고 1마디에 다음`,
    });
  });
  for (let rep = 0; rep < 2; rep++) {
    const words = (rep ? (L.chorus2 ?? L.chorus) : L.chorus) ?? [];
    deck.push({
      // the second time round, Leon's tap on 2 and 4 is shown too (in its own row), for those who know it by now
      scene: { kind: 'choir', lines: words.flat(), label: rep ? '후렴 · 다시 한 번' : '후렴', rich: rep === 1, leon: rep === 1 },
      cue: '후렴 8마디가 끝나면 다음',
    });
  }
  deck.push({ scene: { kind: 'stop' }, cue: '주먹 신호에 맞춰 넘기기 (다 같이 멈춤) · 정적 뒤 다음' });
  // the last "Lights will guide you home" after the chorus
  for (const lines of L.outro ?? []) deck.push({ scene: { kind: 'lyric', lines }, cue: '이 가사를 다 부르면 다음' });
  deck.push({ scene: { kind: 'end' }, cue: '마지막 화면' });
  return deck;
}
