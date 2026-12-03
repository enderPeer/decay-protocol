// DECAY//PROTOCOL arena server. No dependencies: `node server/server.js`.
// Listens on 127.0.0.1 only; the Cloudflare tunnel is what makes it reachable online.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const arena = require('./arena.js');
const rooms = require('./rooms.js');
const pages = require('./pages.js');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.join(__dirname, '..');
const ID = '([A-Za-z0-9_]{1,40})';

// Only these files are ever served from disk.
const STATIC = {
  '/':                ['index.html', 'text/html; charset=utf-8'],
  '/index.html':      ['index.html', 'text/html; charset=utf-8'],
  '/styles.css':      ['styles.css', 'text/css; charset=utf-8'],
  '/story.css':       ['story.css', 'text/css; charset=utf-8'],
  '/story-data.js':   ['story-data.js', 'text/javascript; charset=utf-8'],
  '/story.js':        ['story.js', 'text/javascript; charset=utf-8'],
  '/art.js':          ['art.js', 'text/javascript; charset=utf-8'],
  '/engine.js':       ['engine.js', 'text/javascript; charset=utf-8'],
  '/ui.js':           ['ui.js', 'text/javascript; charset=utf-8'],
  '/creature.js':     ['creature.js', 'text/javascript; charset=utf-8'],
  '/arena-client.js': ['arena-client.js', 'text/javascript; charset=utf-8'],
  '/online-client.js':['online-client.js', 'text/javascript; charset=utf-8'],
  '/ai-lab.js':       ['ai-lab.js', 'text/javascript; charset=utf-8'],
  '/fx.js':           ['fx.js', 'text/javascript; charset=utf-8'],
  '/zone.css':        ['zone.css', 'text/css; charset=utf-8'],
  '/zone-math.js':    ['zone-math.js', 'text/javascript; charset=utf-8'],
  '/zone-gpu.js':     ['zone-gpu.js', 'text/javascript; charset=utf-8'],
  '/zone-world.js':   ['zone-world.js', 'text/javascript; charset=utf-8'],
  '/zone-body.js':    ['zone-body.js', 'text/javascript; charset=utf-8'],
  '/zone-combat.js':  ['zone-combat.js', 'text/javascript; charset=utf-8'],
  '/zone-sfx.js':     ['zone-sfx.js', 'text/javascript; charset=utf-8'],
  '/zone-hud.js':     ['zone-hud.js', 'text/javascript; charset=utf-8'],
  '/zone.js':         ['zone.js', 'text/javascript; charset=utf-8'],
  '/champions.js':    ['champions.js', 'text/javascript; charset=utf-8'],
  '/online.json':     ['online.json', 'application/json; charset=utf-8'],
};
// Shared with the workers.dev front door (see worker/). Only requests carrying it may tell us
// the visitor's real IP; everything else is rate-limited by the address Cloudflare reports.
const PROXY_SECRET = (() => { try{ return fs.readFileSync(path.join(__dirname, 'data', 'proxy-secret.txt'), 'utf8').trim(); }catch(e){ return ''; } })();
function clientIp(req){
  const viaProxy = PROXY_SECRET && req.headers['x-decay-proxy'] === PROXY_SECRET;
  return String((viaProxy && req.headers['x-decay-client-ip']) || req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?');
}
// An IPv6 visitor usually owns a whole /64 and can use any address in it, so limits count per /64.
const bucketOf = ip => {
  if(!ip.includes(':') || /^::ffff:/i.test(ip)) return ip;
  const [h, t = ''] = ip.split('::'), a = h ? h.split(':') : [], b = t ? t.split(':') : [];
  return [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 4).join(':') + '::/64';
};
// Everything, fonts included, comes from this server: visitors' browsers contact no one else.
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/* ---------- tiny in-memory rate limiter ---------- */
// Only requests let through are counted: counting refused ones too kept a network whose room pages
// poll a little faster than the budget refused for good, and let a flood grow the list without bound.
const hits = new Map();
function limited(key, max, windowMs){
  const t = Date.now(), list = (hits.get(key) || []).filter(x => t - x < windowMs);
  hits.set(key, list);
  if(list.length >= max) return true;
  list.push(t);
  return false;
}
setInterval(() => { const t = Date.now(); for(const [k, l] of hits) if(!l.some(x => t - x < 15 * 60000)) hits.delete(k); }, 60000).unref();

/* ---------- responses ---------- */
// The front door (worker/index.js) tells this server's errors from Cloudflare's by the
// Referrer-Policy header added here: send every error through send().
function send(res, status, type, body, extra = {}){
  res.writeHead(status, {'Content-Type':type, 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', ...extra});
  res.end(body);
}
const json = (res, status, obj) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(obj), {'Cache-Control':'no-store'});
const html = (res, status, body) => send(res, status, 'text/html; charset=utf-8', body, {'Content-Security-Policy':CSP, 'Cache-Control':'no-store'});
function sendStatic(res, [file, type], cache = 'no-cache'){
  fs.readFile(path.join(ROOT, file), (err, data) => {
    if(err) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    send(res, 200, type, data, {'Cache-Control':cache, ...(type.startsWith('text/html') ? {'Content-Security-Policy':CSP} : {})});
  });
}
/* Video and audio, with byte ranges: Safari will not play a video from a server that cannot send parts of it. */
function sendMedia(req, res, file, type){
  const full = path.join(ROOT, file);
  fs.stat(full, (err, st) => {
    if(err || !st.isFile()) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    const head = {'Content-Type':type, 'Accept-Ranges':'bytes', 'Cache-Control':'public, max-age=86400', 'X-Content-Type-Options':'nosniff'};
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    let start = 0, end = st.size - 1, status = 200;
    if(m && (m[1] || m[2])){
      start = m[1] ? +m[1] : Math.max(0, st.size - +m[2]);
      end = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
      if(start > end || start >= st.size){ res.writeHead(416, {'Content-Range':`bytes */${st.size}`}); return res.end(); }
      status = 206; head['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    }
    head['Content-Length'] = end - start + 1;
    res.writeHead(status, head);
    if(req.method === 'HEAD') return res.end();
    fs.createReadStream(full, {start, end}).on('error', () => res.destroy()).pipe(res);
  });
}
const MEDIA = {webm:'video/webm', mp4:'video/mp4', mp3:'audio/mpeg'};
function cors(res){
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Owner-Key, X-Player-Token');
  res.setHeader('Access-Control-Max-Age', '86400');
}
function readJson(req, limit){
  return new Promise((resolve, reject) => {
    if(!String(req.headers['content-type'] || '').includes('application/json')) return reject(new arena.ArenaError('Send JSON, please.', 415));
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      // Drain and drop the rest instead of destroying the socket, so the 413 answer still gets out.
      if(size > limit){ reject(new arena.ArenaError('That request is too large.', 413)); req.removeAllListeners('data'); req.resume(); }
      else chunks.push(c);
    });
    req.on('end', () => { try{ resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }catch(e){ reject(new arena.ArenaError('That is not valid JSON.')); } });
    req.on('error', reject);
  });
}

/* ---------- API ---------- */
async function api(req, res, p, ip){
  let m;
  if(p === '/api/health' && req.method === 'GET') return json(res, 200, arena.info());
  if(p === '/api/leaderboard' && req.method === 'GET') return json(res, 200, arena.standings());
  if(p === '/api/programs' && req.method === 'POST'){
    if(limited('submit:' + ip, 8, 10 * 60000)) return json(res, 429, {error:'You have uploaded a lot just now. Try again in a few minutes.'});
    const body = await readJson(req, 16 * 1024);
    const out = arena.addProgram(body);
    console.log(`${new Date().toISOString()} upload "${out.program.name}" by "${out.program.author}" -> rank ${out.standing.rank}/${out.total}`);
    return json(res, 201, out);
  }
  if((m = p.match(new RegExp(`^/api/programs/${ID}$`)))){
    if(req.method === 'GET'){ const d = arena.getProgram(m[1]); return d ? json(res, 200, d) : json(res, 404, {error:'Program not found.'}); }
    if(req.method === 'DELETE'){ arena.deleteProgram(m[1], req.headers['x-owner-key']); return json(res, 200, {ok:true}); }
  }
  if((m = p.match(new RegExp(`^/api/replay/${ID}/${ID}/(\\d{1,2})$`))) && req.method === 'GET') return json(res, 200, arena.replay(m[1], m[2], +m[3]));

  // Online 1v1 rooms
  if(p === '/api/rooms' && req.method === 'POST'){
    if(limited('room:' + ip, 20, 10 * 60000)) return json(res, 429, {error:'Too many rooms created from here. Try again in a few minutes.'});
    const body = Object(await readJson(req, 4096));
    return json(res, 201, rooms.create(body.name, ip));
  }
  if((m = p.match(/^\/api\/rooms\/([A-Za-z0-9]{5})(?:\/(join|program|next))?$/))){
    const code = m[1].toUpperCase(), action = m[2], token = String(req.headers['x-player-token'] || '');
    if(!action && req.method === 'GET') return json(res, 200, rooms.state(code, token));
    if(req.method === 'POST' && action === 'join'){ const body = Object(await readJson(req, 4096)); return json(res, 200, rooms.join(code, body.name)); }
    if(req.method === 'POST' && action === 'program'){ const body = Object(await readJson(req, 16 * 1024)); return json(res, 200, rooms.lockProgram(code, token, body.cards)); }
    if(req.method === 'POST' && action === 'next'){ const body = Object(await readJson(req, 1024)); return json(res, 200, rooms.nextMatch(code, token, body.match)); }
  }
  return json(res, 404, {error:'Unknown API route.'});
}

/* ---------- router ---------- */
const server = http.createServer(async (req, res) => {
  const ip = bucketOf(clientIp(req));
  let p = '/';
  try{
    p = new URL(req.url, 'http://local').pathname;
    if(p.startsWith('/api/')){
      cors(res);
      if(req.method === 'OPTIONS'){ res.writeHead(204); return res.end(); }
      if(limited('api:' + ip, 600, 60000)) return json(res, 429, {error:'Too many requests. Slow down a little.'});   // an open room page polls 40 times a minute; a classroom shares one IP
      return await api(req, res, p, ip);
    }
    if(req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain; charset=utf-8', 'Method not allowed');
    if(limited('page:' + ip, 240, 60000)) return send(res, 429, 'text/plain; charset=utf-8', 'Too many requests');
    if(STATIC[p]) return sendStatic(res, STATIC[p]);
    if(/^\/assets\/(portraits|moves|bg|creature)\/[a-z0-9-]+\.webp$/.test(p)) return sendStatic(res, [p.slice(1), 'image/webp'], 'public, max-age=86400');
    if(/^\/assets\/(bg\/[a-z0-9-]+\.(webm|mp4)|sfx\/[a-z0-9-]+\.mp3)$/.test(p)) return sendMedia(req, res, p.slice(1), MEDIA[p.split('.').pop()]);
    if(/^\/assets\/fonts\/[a-z0-9-]+\.woff2$/.test(p)) return sendStatic(res, [p.slice(1), 'font/woff2'], 'public, max-age=2592000');
    if(p === '/arena' || p === '/arena/') return html(res, 200, pages.leaderboard(arena.standings()));
    let m;
    if((m = p.match(new RegExp(`^/arena/p/${ID}$`)))){
      const d = arena.getProgram(m[1]);
      return d ? html(res, 200, pages.program(d)) : html(res, 404, pages.notFound('That program is not in the arena (any more).'));
    }
    if((m = p.match(new RegExp(`^/arena/replay/${ID}/${ID}/(\\d{1,2})$`)))) return html(res, 200, pages.replay(arena.replay(m[1], m[2], +m[3])));
    return html(res, 404, pages.notFound());
  }catch(e){
    const status = e instanceof arena.ArenaError ? e.status : 500;
    if(status === 500) console.error(e);
    const msg = status === 500 ? 'Something went wrong on the server.' : e.message;
    if(res.headersSent) return res.end();
    return p.startsWith('/api/') ? json(res, status, {error:msg}) : html(res, status, pages.notFound(msg));
  }
});

const loaded = arena.load();
server.listen(PORT, HOST, () => {
  console.log(`${new Date().toISOString()} DECAY//PROTOCOL arena on http://${HOST}:${PORT}  (${loaded.programs} programs, ${loaded.games} games)`);
});
for(const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
