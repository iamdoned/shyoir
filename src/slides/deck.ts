// The show as a list of slides. Lyrics come from lyrics.txt (pasted in by hand); the order of the
// evening is fixed here.
import lyricsText from './lyrics.txt?raw';

/** How many 8-bar passes the choir sings alone after verse 2, before the chorus comes back. */
export const CHOIR_ONLY_PASSES = 1;

export type Scene =
  | { kind: 'wait' }
  | { kind: 'howto' }
  | { kind: 'title'; title: string; artist: string; sub?: string }
  | { kind: 'lyric'; lines: string[] }
  | { kind: 'practice'; group: number; n: number }
  /** Two bars of the 8-bar choir part: part 0..3. */
  | { kind: 'choir'; part: number; lines: string[]; label: string; rich: boolean }
  | { kind: 'end' };

export interface Slide {
  scene: Scene;
  /** Cue for whoever presses "next" (shown with N). */
  cue: string;
}

/** [section] → slides → lines */
export function parseLyrics(text: string): Record<string, string[][]> {
  const out: Record<string, string[][]> = {};
  let sec = '';
  let cur: string[] = [];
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
    else cur.push(line);
  }
  flush();
  return out;
}

export function buildDeck(): Slide[] {
  const L = parseLyrics(lyricsText);
  const deck: Slide[] = [
    { scene: { kind: 'wait' }, cue: '입장 중 띄워 두기' },
    { scene: { kind: 'howto' }, cue: '사용법 안내 후 다음' },
    { scene: { kind: 'title', title: '노래가 되면 예쁠거야', artist: '산만한시선' }, cue: '첫 곡 시작 전' },
    ...(L.song1 ?? []).map((lines) => ({ scene: { kind: 'lyric' as const, lines }, cue: '이 가사를 다 부르면 다음' })),
    { scene: { kind: 'title', title: 'Fix You', artist: 'Coldplay', sub: '합창 연습 · 한 팀씩' }, cue: '기타 루프 틀기 전' },
    { scene: { kind: 'practice', group: 0, n: 1 }, cue: '근음 팀 연습이 끝나면 다음' },
    { scene: { kind: 'practice', group: 2, n: 2 }, cue: '5음 팀 연습이 끝나면 다음' },
    { scene: { kind: 'practice', group: 1, n: 3 }, cue: '3음 팀 연습이 끝나면 다음' },
    { scene: { kind: 'title', title: 'Fix You', artist: 'Coldplay' }, cue: '곡 시작 전' },
    ...(L.song2 ?? []).map((lines) => ({ scene: { kind: 'lyric' as const, lines }, cue: '이 가사를 다 부르면 다음' })),
  ];
  for (let p = 0; p < CHOIR_ONLY_PASSES; p++) {
    for (let k = 0; k < 4; k++) {
      deck.push({ scene: { kind: 'choir', part: k, lines: [], label: '합창', rich: false }, cue: '2마디마다 다음 (코드 2개)' });
    }
  }
  for (let rep = 0; rep < 2; rep++) {
    for (let k = 0; k < 4; k++) {
      deck.push({
        scene: { kind: 'choir', part: k, lines: (rep ? (L.chorus2 ?? L.chorus) : L.chorus)?.[k] ?? [], label: rep ? '후렴 · 다시 한 번' : '후렴', rich: rep === 1 },
        cue: '이 가사 줄이 끝나면 다음',
      });
    }
  }
  deck.push({ scene: { kind: 'end' }, cue: '마지막 화면' });
  return deck;
}
