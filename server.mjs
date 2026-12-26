// Локальний сервер гри без залежностей: роздає public/ і передає стан між двома телефонами.
//   npm start            → https://<адреса Mac у Wi-Fi>:8443  (самопідписаний сертифікат)
//   npm start -- --http  → http://localhost:8080              (для тунелю або роботи на самому Mac)
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), PUBLIC = path.join(ROOT, 'public');
const HTTP = process.argv.includes('--http');
const PORT = Number(process.env.PORT) || (HTTP ? 8080 : 8443);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.txt': 'text/plain', '.json': 'application/json' };

// ---- кімнати ----
const rooms = new Map();   // код → { v, players: Map(id → {state, seen}), waiters: Set }
const GONE = 9000, HOLD = 4000;
const view = (r, id) => JSON.stringify({ v: r.v, peers: [...r.players].filter(([k, p]) => k !== id && p.state).map(([k, p]) => ({ id: k, state: p.state })) });
function getRoom(code) {
  if (!/^[A-Z0-9]{6}$/.test(code ?? '')) return null;
  if (!rooms.has(code)) { if (rooms.size > 200) return null; rooms.set(code, { v: 0, players: new Map(), waiters: new Set() }); }
  return rooms.get(code);
}
function changed(r) { r.v++; for (const w of [...r.waiters]) w(); }
function touch(r, id) {
  if (!r.players.has(id)) { if (r.players.size > 8) return null; r.players.set(id, { state: null }); }
  const p = r.players.get(id);
  p.seen = Date.now();
  return p;
}
setInterval(() => {
  for (const [code, r] of rooms) {
    let gone = false;
    for (const [id, p] of r.players) if (Date.now() - p.seen > GONE) { r.players.delete(id); gone = true; }
    if (gone) changed(r);
    if (!r.players.size) rooms.delete(code);
  }
}, 2000).unref();

function api(req, res, url) {
  const json = (s, body) => { res.writeHead(s, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(body); };
  if (url.pathname === '/api/hello') return json(200, '{"game":"duel-run"}');
  if (url.pathname === '/api/wait') {
    const r = getRoom(url.searchParams.get('room')), id = String(url.searchParams.get('id')).slice(0, 20);
    if (!r || !touch(r, id)) return json(400, '{}');
    const v = Number(url.searchParams.get('v'));
    const done = () => { r.waiters.delete(done); clearTimeout(timer); json(200, view(r, id)); };
    const timer = setTimeout(done, r.v !== v ? 0 : HOLD);
    r.waiters.add(done);
    res.on('close', () => { r.waiters.delete(done); clearTimeout(timer); });
    return;
  }
  if (url.pathname === '/api/state' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 8192) req.destroy(); });
    req.on('end', () => {
      try {
        const m = JSON.parse(body), r = getRoom(m.room), id = String(m.id).slice(0, 20), p = r && touch(r, id);
        if (!p) return json(400, '{}');
        if (m.state) p.state = m.state; else r.players.delete(id);
        changed(r);
        json(200, '{}');
      } catch { json(400, '{}'); }
    });
    return;
  }
  json(404, '{}');
}

function handler(req, res) {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  if (url.pathname.startsWith('/api/')) return api(req, res, url);
  let file;
  try { file = path.join(PUBLIC, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)); } catch { file = ''; }
  if (!file.startsWith(PUBLIC + path.sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': statSync(file).size,
    'cache-control': file.includes('vendor') ? 'max-age=86400' : 'no-cache' });
  createReadStream(file).pipe(res);
}

const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);

/** Камера в Safari працює лише через HTTPS, тому робимо власний сертифікат на адресу Mac. */
function certificate() {
  const dir = path.join(ROOT, '.cert');
  mkdirSync(dir, { recursive: true });
  const tag = ips.join('_') || 'local', key = path.join(dir, `${tag}.key`), crt = path.join(dir, `${tag}.crt`);
  if (!existsSync(crt) || Date.now() - statSync(crt).mtimeMs > 300 * 864e5) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-keyout', key, '-out', crt, '-subj', '/CN=duel-run',
      '-addext', `subjectAltName=${['DNS:localhost', 'IP:127.0.0.1', ...ips.map((i) => `IP:${i}`)].join(',')}`], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(crt) };
}

const server = HTTP ? http.createServer(handler) : https.createServer(certificate(), handler);
server.listen(PORT, () => {
  const p = HTTP ? 'http' : 'https';
  console.log(`\n  Дуель рун запущено\n\n  На цьому комп'ютері:  ${p}://localhost:${PORT}`);
  if (!HTTP) for (const ip of ips) console.log(`  На телефонах (той самий Wi-Fi):  https://${ip}:${PORT}`);
  console.log('\n  Зупинити: Ctrl+C\n');
});
