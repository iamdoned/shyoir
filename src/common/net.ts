import type { ClientMsg, Role, ServerMsg } from '../shared/protocol.ts';

function clientId(): string {
  const key = 'shyoir.clientId';
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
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
      setTimeout(open, retry);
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
