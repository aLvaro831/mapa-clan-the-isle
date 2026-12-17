// Clan map server: serves the page and keeps the shared markers.
// No dependencies. Config by environment variables:
//   MEMBER_KEY  password for members: see everything, share their own position (required)
//               (CLAN_KEY is accepted as an older name for it)
//   LEADER_KEY  password for leaders: also add/remove markers and permanent map points (required)
//   PORT        port to listen on (default 8080)
//   DATA_FILE   optional file to keep markers across restarts (e.g. /data/pins.json on a volume)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.PORT || 8080;
const MEMBER_KEY = process.env.MEMBER_KEY || process.env.CLAN_KEY || '';
const LEADER_KEY = process.env.LEADER_KEY || '';
const DATA_FILE = process.env.DATA_FILE || '';
const PUBLIC = path.join(__dirname, 'public');
// clan key locations: kept outside public/ so only people with a password get them
const SPOTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'spots.json'), 'utf8'));
const MAX_PINS = 500;
const KEEP_MS = 24 * 3600e3; // markers and positions older than a day are deleted (permanent points stay)

if (!MEMBER_KEY || !LEADER_KEY) { console.error('Set the MEMBER_KEY and LEADER_KEY environment variables.'); process.exit(1); }
if (MEMBER_KEY === LEADER_KEY) { console.error('MEMBER_KEY and LEADER_KEY must be different.'); process.exit(1); }

// ---- storage ----
let pins = {};
try { if (DATA_FILE) pins = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {}; } catch { pins = {}; }
let saveTimer = null;
function save() {
  if (!DATA_FILE || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    fs.mkdir(path.dirname(DATA_FILE), { recursive: true }, () =>
      fs.writeFile(DATA_FILE, JSON.stringify(pins), e => e && console.error('save failed', e.message)));
  }, 1000);
}
function prune() {
  const now = Date.now();
  for (const [id, p] of Object.entries(pins)) if (p.type !== 'spot' && now - p.t > KEEP_MS) delete pins[id];
}

// ---- live updates (Server-Sent Events) ----
const clients = new Set();
function list() { prune(); return Object.entries(pins).map(([id, p]) => ({ id, ...p })); }
function broadcast() {
  const msg = `data: ${JSON.stringify(list())}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000);

// ---- helpers ----
function same(given, key) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(key).digest();
  return crypto.timingSafeEqual(a, b);
}
// 'leader', 'member' or null
function roleOf(given) {
  if (same(given, LEADER_KEY)) return 'leader';
  if (same(given, MEMBER_KEY)) return 'member';
  return null;
}
const posId = who => 'pos-' + who.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const hits = new Map(); // simple rate limit per IP
function limited(ip) {
  const now = Date.now(), h = hits.get(ip) || { n: 0, t: now };
  if (now - h.t > 60000) { h.n = 0; h.t = now; }
  h.n++; hits.set(ip, h);
  return h.n > 120;
}
setInterval(() => hits.clear(), 10 * 60000);
function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((ok, fail) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 4096) { fail(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { fail(e); } });
  });
}
const num = (v, lo, hi) => { v = Math.round(+v); return Number.isFinite(v) && v >= lo && v <= hi ? v : null; };
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const TYPES = ['spot', 'enemigo', 'grow', 'agua', 'reunion', 'aviso'];
function clean(body) {
  const lat = num(body.lat, -2000, 2000), lon = num(body.lon, -2000, 2000);
  const who = str(body.who, 30);
  if (lat === null || lon === null || !who) return null;
  if (body.kind === 'pos') return { kind: 'pos', lat, lon, who, t: Date.now() };
  const type = TYPES.includes(body.type) ? body.type : 'aviso';
  const p = { kind: 'pin', lat, lon, who, type, note: str(body.note, type === 'spot' ? 40 : 80), t: Date.now() };
  if (type === 'spot') { if (!p.note) return null; p.desc = str(body.desc, 200); }
  return p;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, { error: 'not found' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'not found' });
    const ext = path.extname(file);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// ---- routes ----
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (url.pathname === '/healthz') return send(res, 200, { ok: true });
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
      return serveStatic(req, res, url.pathname);
    }
    if (limited(ip)) return send(res, 429, { error: 'Too many requests, wait a minute.' });

    if (url.pathname === '/api/stream' && req.method === 'GET') {
      if (!roleOf(url.searchParams.get('key'))) return send(res, 401, { error: 'Wrong clan password.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`data: ${JSON.stringify(list())}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    const role = roleOf(req.headers['x-clan-key']);
    if (!role) return send(res, 401, { error: 'Wrong clan password.' });
    if (url.pathname === '/api/check') return send(res, 200, { ok: true, role });
    if (url.pathname === '/api/spots' && req.method === 'GET') return send(res, 200, SPOTS);

    const m = url.pathname.match(/^\/api\/pins\/([A-Za-z0-9-]{1,40})$/);
    if (m && req.method === 'PUT') {
      const p = clean(await readBody(req));
      if (!p) return send(res, 400, { error: 'Bad marker.' });
      // members may only share their own position; markers and map points are for leaders
      if (p.kind === 'pos') { if (m[1] !== posId(p.who)) return send(res, 400, { error: 'Bad position id.' }); }
      else if (role !== 'leader') return send(res, 403, { error: 'Only leaders can add markers.' });
      if (!pins[m[1]] && Object.keys(pins).length >= MAX_PINS) return send(res, 409, { error: 'Too many markers, remove some.' });
      pins[m[1]] = p; save(); broadcast();
      return send(res, 200, { ok: true });
    }
    if (m && req.method === 'DELETE') {
      // leaders remove anything; members only their own position
      const who = str(decodeURIComponent(req.headers['x-clan-who'] || ''), 30);
      if (role !== 'leader' && !(who && m[1] === posId(who))) return send(res, 403, { error: 'Only leaders can remove this.' });
      delete pins[m[1]]; save(); broadcast();
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: 'Bad request.' });
  }
}).listen(PORT, () => console.log(`Clan map listening on :${PORT}`));
