// Realtime hub: assigns groups, relays the guide step, aggregates what the crowd is singing.
// Dev: runs on SERVER_PORT, Vite proxies /ws and /api to it.
// Production (NODE_ENV=production or --prod): also serves the built files from dist/ on PORT.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { GROUPS, STEPS } from '../src/shared/score.ts';
import type { ClientMsg, GroupCrowd, PlayerInput, Role, ServerMsg } from '../src/shared/protocol.ts';

const PROD = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
// In dev, Vite owns PORT-ish env vars; the hub only listens on SERVER_PORT.
const PORT = Number((PROD ? process.env.PORT : undefined) ?? process.env.SERVER_PORT ?? 8787);
const DIST = resolve(import.meta.dirname, '../dist');
const CROWD_HZ = 12;

interface Client {
  ws: WebSocket;
  role: Role | null;
  clientId: string;
  group: number | null;
  input: PlayerInput;
}

const clients = new Set<Client>();
/** Remembers each phone's group so a reconnect lands in the same group. */
const groupByClientId = new Map<string, number>();
let stepIndex = 0;
/** Groups the helper has switched on; phones in other groups stay silent. */
let active = GROUPS.map(() => true);

function send(c: Client, msg: ServerMsg) {
  if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(msg));
}
function broadcast(msg: ServerMsg, filter: (c: Client) => boolean = () => true) {
  const data = JSON.stringify(msg);
  for (const c of clients) if (filter(c) && c.ws.readyState === c.ws.OPEN) c.ws.send(data);
}

function pickGroup(requested: number | undefined, clientId: string): number {
  if (requested !== undefined && GROUPS.some((g) => g.id === requested)) return requested;
  const known = groupByClientId.get(clientId);
  if (known !== undefined) return known;
  const counts = GROUPS.map((g) => [...clients].filter((c) => c.role === 'play' && c.group === g.id).length);
  return GROUPS[counts.indexOf(Math.min(...counts))].id;
}

function crowd(): ServerMsg {
  const groups: GroupCrowd[] = GROUPS.map(() => ({ members: 0, singing: 0, notes: {}, rich: 0 }));
  let total = 0;
  for (const c of clients) {
    if (c.role !== 'play' || c.group === null) continue;
    const g = groups[c.group];
    g.members++;
    total++;
    if (c.input.note !== null) {
      g.singing++;
      g.notes[c.input.note] = (g.notes[c.input.note] ?? 0) + 1;
      g.rich += c.input.rich;
    }
  }
  for (const g of groups) if (g.singing) g.rich /= g.singing;
  return { t: 'crowd', groups, total };
}

function handle(c: Client, msg: ClientMsg) {
  switch (msg.t) {
    case 'hello': {
      c.role = msg.role;
      c.clientId = msg.clientId;
      if (msg.role === 'play') {
        c.group = pickGroup(msg.group, msg.clientId);
        groupByClientId.set(msg.clientId, c.group);
      }
      send(c, { t: 'welcome', group: c.group });
      send(c, { t: 'step', index: stepIndex });
      send(c, { t: 'groups', active });
      break;
    }
    case 'input': {
      if (c.role !== 'play') return;
      const rich = Number.isFinite(msg.rich) ? Math.max(0, Math.min(1, msg.rich)) : 0;
      c.input = { note: typeof msg.note === 'number' ? msg.note : null, rich, auto: !!msg.auto };
      break;
    }
    case 'step': {
      if (c.role !== 'admin' && c.role !== 'stage') return;
      const i = Math.round(msg.index);
      if (!Number.isInteger(i)) return;
      stepIndex = ((i % STEPS.length) + STEPS.length) % STEPS.length;
      broadcast({ t: 'step', index: stepIndex });
      break;
    }
    case 'groups': {
      if (c.role !== 'admin' && c.role !== 'stage') return;
      if (!Array.isArray(msg.active)) return;
      active = GROUPS.map((_, i) => msg.active[i] === true);
      broadcast({ t: 'groups', active });
      break;
    }
  }
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  let path = decodeURIComponent(url.pathname);
  if (path === '/') path = '/index.html';
  else if (path === '/stage') path = '/stage.html';
  else if (path === '/admin') path = '/admin.html';
  else if (path === '/test') path = '/test.html';
  const file = normalize(join(DIST, path));
  if (!file.startsWith(DIST)) return void res.writeHead(403).end();
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end('not found');
  }
}

const server = createServer((req, res) => {
  if (req.url?.startsWith('/api/info')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return void res.end(JSON.stringify({ lan: lanAddresses() }));
  }
  if (PROD) return void serveStatic(req, res);
  res.writeHead(404).end();
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const c: Client = { ws, role: null, clientId: '', group: null, input: { note: null, rich: 0, auto: false } };
  clients.add(c);
  ws.on('message', (data) => {
    try {
      handle(c, JSON.parse(String(data)) as ClientMsg);
    } catch {
      /* ignore malformed */
    }
  });
  ws.on('close', () => clients.delete(c));
});

setInterval(() => broadcast(crowd(), (c) => c.role === 'stage' || c.role === 'admin'), 1000 / CROWD_HZ);

server.listen(PORT, () => {
  console.log(`[server] listening on :${PORT}${PROD ? ' (serving dist/)' : ''}`);
  console.log(`[server] LAN: ${lanAddresses().join(', ')}`);
});
