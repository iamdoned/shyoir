// Song data: groups, the notes each group can sing, and the step-by-step guide.
// Pitches are MIDI numbers. Logic Pro labels MIDI 60 as "C3", so D3 in Logic = 62.

export interface GroupDef {
  id: number;
  name: string;
  character: string;
  color: string;
  colorDark: string;
  /** Role in the tonic chord, shown when teaching the crowd. */
  part: string;
  /** Notes this group can choose from, low → high. */
  notes: number[];
  /** Lower octave (choir set) mixed in under each note when the player drags sideways. */
  rich: Record<number, number[]>;
}

export interface Step {
  label: string;
  /** Where this step sits in the 8-bar phrase, for display. */
  bar: string;
  /** Guide note per group id (groups not listed are silent). */
  notes: Record<number, number>;
  /** From here on, nudge the audience to drag sideways for the rich layer. */
  richHint: boolean;
}

export const GROUPS: GroupDef[] = [
  {
    id: 0,
    name: '그룹 1',
    character: 'KeKe',
    color: '#f5c518',
    colorDark: '#8a6a00',
    part: '근음',
    notes: [61, 62], // C#3, D3
    rich: { 61: [49], 62: [50] }, // + octave below (voice/A_low_*)
  },
  {
    id: 1,
    name: '그룹 2',
    character: 'Bob',
    color: '#3d6b78',
    colorDark: '#1f3d46',
    part: '3음',
    notes: [64, 66, 67], // E3, F#3, G3
    rich: { 64: [52], 66: [54], 67: [55] }, // + octave below (voice/B_low_*)
  },
  {
    id: 2,
    name: '그룹 3',
    character: 'Tori',
    color: '#6b4f72',
    colorDark: '#3b2a40',
    part: '5음',
    notes: [69, 71], // A3, B3
    rich: { 69: [57], 71: [59] }, // + octave below (voice/C_low_*)
  },
];

/** Order to teach the crowd: root (KeKe) → fifth (Tori) → third (Bob). */
export const PRACTICE_ORDER = [0, 2, 1];

/** Where each stage slot stands, left to right: slots are groups 0..2 then Leon, and the stage reads
 *  root · fifth · third · Leon (KeKe · Tori · Bob · Leon), the order the crowd learns them. */
export const STAGE_COLUMN = [0, 2, 1, 3];

/** Fourth character: on stage only for now (staccato high A on 2 & 4 comes later). */
export const EXTRA_CHARACTER = { character: 'Leon', color: '#9ccc3c', colorDark: '#4f6e12' };

export const STEPS: Step[] = [
  { bar: '1', label: 'D', notes: { 0: 62, 1: 66, 2: 69 }, richHint: false },
  { bar: '2', label: 'Dsus4', notes: { 0: 62, 1: 67, 2: 69 }, richHint: false },
  { bar: '3', label: 'D', notes: { 0: 62, 1: 66, 2: 69 }, richHint: false },
  { bar: '4', label: 'Dsus2', notes: { 0: 62, 1: 64, 2: 69 }, richHint: false },
  { bar: '4½', label: 'A', notes: { 0: 61, 1: 64, 2: 69 }, richHint: false },
  { bar: '5', label: 'D', notes: { 0: 62, 1: 66, 2: 69 }, richHint: true },
  { bar: '6', label: 'G/D', notes: { 0: 62, 1: 67, 2: 71 }, richHint: true },
  { bar: '7', label: 'D', notes: { 0: 62, 1: 66, 2: 69 }, richHint: true },
  { bar: '8', label: 'Dsus2', notes: { 0: 62, 1: 64, 2: 69 }, richHint: true },
  { bar: '8½', label: 'A', notes: { 0: 61, 1: 64, 2: 69 }, richHint: true },
];

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Note name in Logic's convention (MIDI 60 = C3). */
export function noteName(midi: number, withOctave = true): string {
  const n = NAMES[midi % 12];
  return withOctave ? `${n}${Math.floor(midi / 12) - 2}` : n;
}

// ---------- voices ----------
// Two recorded sets (public/audio/voice/<set>/<MIDI>.wav, made by scripts/import-voices.ts).
// Each phone sings in one of them (mix 0 = choir, 1 = boys; in-between blends exist but two recordings
// on one note smear). Pushing sideways brings in the other set and adds the choir an octave below and
// the boys an octave up.
export type VoiceSet = 'choir' | 'boys';
export const VOICE_SETS: VoiceSet[] = ['choir', 'boys'];

export interface Layer {
  /** "<set>/<MIDI>" */
  file: string;
  /** Level at full sideways (1 = as loud as the main voice). */
  level: number;
}
export interface VoicePlan {
  /** What sounds while holding a note (levels at rest). */
  main: Record<number, Layer[]>;
  /** Added on top when pushed fully sideways (a file already in main rises to the larger level). */
  rich: Record<number, Layer[]>;
}

/** mix: 0 = all choir … 1 = all boys (equal-power blend). */
export function voicePlan(g: GroupDef, mix: number): VoicePlan {
  const a = Math.cos((mix * Math.PI) / 2);
  const b = Math.sin((mix * Math.PI) / 2);
  const main: VoicePlan['main'] = {};
  const rich: VoicePlan['rich'] = {};
  for (const n of g.notes) {
    main[n] = [
      { file: `choir/${n}`, level: a },
      { file: `boys/${n}`, level: b },
    ].filter((l) => l.level > 0.05);
    rich[n] = [
      { file: `choir/${n}`, level: 0.6 },
      { file: `boys/${n}`, level: 0.6 },
      ...(g.rich[n] ?? []).map((m) => ({ file: `choir/${m}`, level: 0.7 })),
      { file: `boys/${n + 12}`, level: 0.3 },
    ];
  }
  return { main, rich };
}

/** Every file a client might need to load. */
export function allFiles(): string[] {
  const s = new Set<string>();
  for (const g of GROUPS) {
    const p = voicePlan(g, 0.5);
    Object.values(p.main).flat().forEach((l) => s.add(l.file));
    Object.values(p.rich).flat().forEach((l) => s.add(l.file));
  }
  return [...s].sort();
}
