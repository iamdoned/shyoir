// Messages over the single WebSocket at /ws.

export type Role = 'play' | 'stage' | 'admin';

export interface PlayerInput {
  /** MIDI note being sung, or null when the finger is up. */
  note: number | null;
  /** 0 = plain, 1 = full rich layer. */
  rich: number;
  auto: boolean;
}

export interface GroupCrowd {
  members: number;
  singing: number;
  /** MIDI note → number of people on it. */
  notes: Record<number, number>;
  /** Average rich amount among people singing. */
  rich: number;
}

export type ClientMsg =
  | { t: 'hello'; role: Role; clientId: string; group?: number }
  | ({ t: 'input' } & PlayerInput)
  /** pass: sent by the leader page (it follows the song itself); otherwise the server counts. */
  | { t: 'step'; index: number; pass?: number }
  /** Which groups may sing (admin/stage only). */
  | { t: 'groups'; active: boolean[] };

export type ServerMsg =
  | { t: 'welcome'; group: number | null }
  /** pass = how many times the 8 bars have wrapped since the last reset (for "push sideways from pass N"). */
  | { t: 'step'; index: number; pass?: number }
  | { t: 'groups'; active: boolean[] }
  | { t: 'crowd'; groups: GroupCrowd[]; total: number };
