import type { ClientMsg, Role, ServerMsg } from '../shared/protocol.ts';

/** crypto.randomUUID only exists on https/localhost; phones on the LAN use plain http. */
function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function clientId(): string {
  const key = 'shyoir.clientId';
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = randomId();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return randomId();
  }
}

/** WebSocket that reconnects on its own and re-sends hello each time. */
export function connect(
  role: Role,
  onMessage: (msg: ServerMsg) => void,
  onStatus: (connected: boolean) => void = () => {},
  group?: number,
) {
  const id = clientId();
  let ws: WebSocket | null = null;
  let retry = 500;

  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => {
      retry = 500;
      onStatus(true);
      ws!.send(JSON.stringify({ t: 'hello', role, clientId: id, group } satisfies ClientMsg));
    };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data) as ServerMsg);
    ws.onclose = () => {
      onStatus(false);
      // jittered back-off, so 100+ phones don't all knock at the same instant after a server restart
      setTimeout(open, retry * (0.5 + Math.random()));
      retry = Math.min(retry * 2, 5000);
    };
  };
  open();

  return {
    send(msg: ClientMsg) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
  };
}
