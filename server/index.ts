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
  /** Answered the last ping (phones that vanish on LTE never send a close). */
  alive: boolean;
}

const clients = new Set<Client>();
/** Remembers each phone's group so a reconnect lands in the same group. */
const groupByClientId = new Map<string, number>();
let stepIndex = 0;
/** How many times the 8 bars have wrapped since the last reset (phones push sideways from pass 2). */
let pass = 0;
/** Groups the helper has switched on; phones in other groups stay silent. */
let active = GROUPS.map(() => true);

const stats = { started: Date.now(), messages: 0, inputs: 0, sent: 0, connects: 0, peak: 0 };

function send(c: Client, msg: ServerMsg) {
  if (c.ws.readyState === c.ws.OPEN) {
    c.ws.send(JSON.stringify(msg));
    stats.sent++;
  }
}
function broadcast(msg: ServerMsg, filter: (c: Client) => boolean = () => true) {
  const data = JSON.stringify(msg);
  for (const c of clients) {
    if (filter(c) && c.ws.readyState === c.ws.OPEN) {
      c.ws.send(data);
      stats.sent++;
    }
  }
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
      send(c, { t: 'step', index: stepIndex, pass });
      send(c, { t: 'groups', active });
      break;
    }
    case 'input': {
      stats.inputs++;
      if (c.role !== 'play') return;
      const rich = Number.isFinite(msg.rich) ? Math.max(0, Math.min(1, msg.rich)) : 0;
      c.input = { note: typeof msg.note === 'number' ? msg.note : null, rich, auto: !!msg.auto };
      break;
    }
    case 'step': {
      if (c.role !== 'admin' && c.role !== 'stage') return;
      const i = Math.round(msg.index);
      if (!Number.isInteger(i)) return;
      const next = ((i % STEPS.length) + STEPS.length) % STEPS.length;
      if (typeof msg.pass === 'number' && Number.isInteger(msg.pass) && msg.pass >= 0) pass = msg.pass; // the leader page counts itself
      else if (next === 0 && stepIndex === STEPS.length - 1) pass++;
      else if (next === 0) pass = 0; // jumped back to the top: a fresh start
      stepIndex = next;
      broadcast({ t: 'step', index: stepIndex, pass });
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

/** dist/ is small (a few MB): keep files in memory so a crowd loading at once doesn't hit the disk each time. */
const fileCache = new Map<string, Buffer>();

async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  let path = decodeURIComponent(url.pathname);
  if (path === '/') path = '/index.html';
  else if (path === '/stage') path = '/stage.html';
  else if (path === '/admin') path = '/admin.html';
  else if (path === '/test') path = '/test.html';
  else if (path === '/guide') path = '/guide.html';
  else if (path === '/follow') path = '/follow.html';
  else if (path === '/phone') path = '/phone.html';
  const file = normalize(join(DIST, path));
  if (!file.startsWith(DIST)) return void res.writeHead(403).end();
  try {
    let body = fileCache.get(file);
    if (!body) {
      if (!(await stat(file)).isFile()) throw new Error();
      body = await readFile(file);
      fileCache.set(file, body);
    }
    // hashed bundles and audio never change during a show; pages are re-checked
    const cache = path.startsWith('/assets/') || path.startsWith('/audio/') || path.startsWith('/characters/')
      ? 'public, max-age=86400'
      : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}

const server = createServer((req, res) => {
  if (req.url?.startsWith('/api/stats')) {
    // for the load test and a quick look before the show
    const cpu = process.cpuUsage();
    const play = [...clients].filter((c) => c.role === 'play').length;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return void res.end(JSON.stringify({
      uptime: (Date.now() - stats.started) / 1000,
      cpuMs: (cpu.user + cpu.system) / 1000,
      rssMB: Math.round(process.memoryUsage().rss / 1e6),
      clients: clients.size, play, peak: stats.peak, connects: stats.connects,
      messages: stats.messages, inputs: stats.inputs, sent: stats.sent, step: stepIndex, pass,
    }));
  }
  if (req.url?.startsWith('/api/info')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return void res.end(JSON.stringify({ lan: lanAddresses() }));
  }
  if (PROD) return void serveStatic(req, res);
  res.writeHead(404).end();
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  const c: Client = { ws, role: null, clientId: '', group: null, input: { note: null, rich: 0, auto: false }, alive: true };
  clients.add(c);
  stats.connects++;
  stats.peak = Math.max(stats.peak, clients.size);
  ws.on('pong', () => (c.alive = true));
  ws.on('message', (data) => {
    stats.messages++;
    c.alive = true;
    try {
      handle(c, JSON.parse(String(data)) as ClientMsg);
    } catch {
      /* ignore malformed */
    }
  });
  ws.on('close', () => clients.delete(c));
});

setInterval(() => broadcast(crowd(), (c) => c.role === 'stage' || c.role === 'admin'), 1000 / CROWD_HZ);

// drop phones that went away without saying so, so the crowd counts stay honest
setInterval(() => {
  for (const c of clients) {
    if (!c.alive) {
      c.ws.terminate();
      clients.delete(c);
      continue;
    }
    c.alive = false;
    try {
      c.ws.ping();
    } catch {
      /* closing */
    }
  }
}, 20_000);

server.listen(PORT, () => {
  console.log(`[server] listening on :${PORT}${PROD ? ' (serving dist/)' : ''}`);
  console.log(`[server] LAN: ${lanAddresses().join(', ')}`);
});
