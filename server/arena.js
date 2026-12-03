// DECAY//PROTOCOL online arena: storage, validation and round-robin ranking.
// Every program plays every other program GAMES_PER_PAIR times with seeded randomness,
// so any game can be replayed exactly later without storing it.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const E = require('../engine.js');

const DATA_DIR = process.env.ARENA_DATA || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'arena.json');
const GAMES_PER_PAIR = 8;
const MAX_PROGRAMS = 200;
const MAX_PER_OWNER = 3;

class ArenaError extends Error {
  constructor(message, status = 400){ super(message); this.status = status; }
}

let db = {version:1, programs:[], results:{}, updated:null};

const pairKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
const newId = () => 'p' + crypto.randomBytes(5).toString('hex');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const byId = id => db.programs.find(p => p.id === id);
const toCards = arr => arr.map(a => E.mk(...a));
const avatarFor = p => p.avatar || (parseInt(sha(p.id).slice(0, 2), 16) % 2 ? 'p2' : 'p1');

/* ---------- input checks ---------- */
function cleanText(v, max){
  return String(v ?? '')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')   // control, zero-width, bidi and line-separator characters
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
function validateCards(raw){
  if(!Array.isArray(raw) || raw.length < 1 || raw.length > E.MAX_CARDS) throw new ArenaError(`A program needs 1 to ${E.MAX_CARDS} cards.`);
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  return raw.map((c, k) => {
    const where = `Line ${k + 1}`;
    if(!Array.isArray(c) || typeof c[0] !== 'string' || !Object.hasOwn(E.OPS, c[0])) throw new ArenaError(`${where}: unknown instruction.`);
    const op = c[0], spec = E.OPS[op].fields, f = c.slice(1);
    if(f.length !== spec.length) throw new ArenaError(`${where}: ${op} needs ${spec.length} value(s).`);
    spec.forEach((t, i) => {
      const v = f[i];
      const ok = t === 'reg'  ? (v === 'A' || v === 'B')
               : t === 'num'  ? int(v, -9, 20)
               : t === 'var'  ? E.VARS.includes(v)
               : t === 'val'  ? (v === 'A' || v === 'B' || int(v, 0, 12))
               : t === 'cond' ? E.CONDS.includes(v)
               : t === 'line' ? int(v, 1, E.MAX_CARDS)
               : t === 'move' ? int(v, 1, 8) : false;
      if(!ok) throw new ArenaError(`${where}: invalid value for ${op}.`);
    });
    return [op, ...f];
  });
}

/* ---------- matches ---------- */
// x.id < y.id always. Even games: x is player 0, odd games: y is player 0.
function seatFor(x, y, k){ return k % 2 ? [y, x] : [x, y]; }
function playPair(x, y){
  let wx = 0, wy = 0, d = 0;
  const cx = toCards(x.cards), cy = toCards(y.cards);
  for(let k = 0; k < GAMES_PER_PAIR; k++){
    const [p0, p1] = seatFor(x, y, k);
    const r = E.runMatch(p0 === x ? cx : cy, p1 === x ? cx : cy, {seed:`${x.id}|${y.id}|${k}`, names:[p0.name, p1.name]});
    if(r.winner < 0) d++;
    else if((r.winner === 0 ? p0 : p1) === x) wx++;
    else wy++;
  }
  return [wx, wy, d];
}
function runAgainstAll(p){
  for(const q of db.programs){
    if(q.id === p.id) continue;
    const [x, y] = p.id < q.id ? [p, q] : [q, p];
    db.results[pairKey(x.id, y.id)] = playPair(x, y);
  }
}
function replay(aId, bId, k){
  const a = byId(aId), b = byId(bId);
  if(!a || !b || a === b) throw new ArenaError('That match does not exist.', 404);
  const [x, y] = a.id < b.id ? [a, b] : [b, a];
  k = Math.max(0, Math.min(GAMES_PER_PAIR - 1, k | 0));
  const [p0, p1] = seatFor(x, y, k);
  const result = E.runMatch(toCards(p0.cards), toCards(p1.cards), {seed:`${x.id}|${y.id}|${k}`, names:[p0.name, p1.name], record:true});
  return {k, games:GAMES_PER_PAIR, ids:[x.id, y.id], players:[publicProgram(p0), publicProgram(p1)], result};
}

/* ---------- views ---------- */
function publicProgram(p, withCards = false){
  const o = {id:p.id, name:p.name, author:p.author, house:!!p.house, avatar:avatarFor(p), created:p.created, size:p.cards.length};
  if(withCards) o.cards = p.cards;
  return o;
}
function recordFor(id, otherId){
  const r = db.results[pairKey(id, otherId)];
  if(!r) return null;
  const [wx, wy, d] = r;
  return id < otherId ? {w:wx, l:wy, d} : {w:wy, l:wx, d};
}
function standings(){
  const rows = db.programs.map(p => {
    const s = {w:0, l:0, d:0};
    for(const q of db.programs){ if(q === p) continue; const r = recordFor(p.id, q.id); if(r){ s.w += r.w; s.l += r.l; s.d += r.d; } }
    const games = s.w + s.l + s.d;
    return {...publicProgram(p), ...s, games, score: games ? (s.w + s.d / 2) / games : 0};
  }).sort((a, b) => b.score - a.score || b.w - a.w || a.created.localeCompare(b.created));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return {updated:db.updated, gamesPerPair:GAMES_PER_PAIR, games:Object.keys(db.results).length * GAMES_PER_PAIR, rows};
}
function matchups(id){
  return db.programs.filter(q => q.id !== id).map(q => {
    const r = recordFor(id, q.id) || {w:0, l:0, d:0}, g = r.w + r.l + r.d;
    return {opponent:publicProgram(q), ...r, score: g ? (r.w + r.d / 2) / g : 0};
  }).sort((a, b) => b.score - a.score);
}
function getProgram(id){
  const p = byId(id);
  if(!p) return null;
  const row = standings().rows.find(r => r.id === id);
  return {program:publicProgram(p, true), standing:row, matchups:matchups(id)};
}
function info(){
  return {ok:true, name:'DECAY//PROTOCOL arena', programs:db.programs.length, games:Object.keys(db.results).length * GAMES_PER_PAIR,
          gamesPerPair:GAMES_PER_PAIR, maxPrograms:MAX_PROGRAMS, updated:db.updated};
}

/* ---------- changes ---------- */
function removeResults(id){
  for(const key of Object.keys(db.results)) if(key.split('|').includes(id)) delete db.results[key];
}
function addProgram(body){
  body = body && typeof body === 'object' ? body : {};
  const name = cleanText(body.name, 24);
  if(!name) throw new ArenaError('Give your program a name.');
  const author = cleanText(body.author, 24) || 'anonymous';
  const key = String(body.ownerKey || '');
  if(!/^[A-Za-z0-9-]{16,100}$/.test(key)) throw new ArenaError('Missing or invalid owner key.');
  const owner = sha(key);
  const cards = validateCards(body.cards);
  const old = db.programs.find(p => p.owner === owner && p.name.toLowerCase() === name.toLowerCase());
  if(old){
    db.programs = db.programs.filter(p => p !== old);
    removeResults(old.id);
  } else {
    if(db.programs.filter(p => p.owner === owner).length >= MAX_PER_OWNER)
      throw new ArenaError(`You already have ${MAX_PER_OWNER} programs in the arena. Upload under one of those names to replace it.`);
    // A full arena makes room by dropping its weakest player entry: nothing else ever frees a slot,
    // so refusing here would lock every new player out for good.
    if(db.programs.length >= MAX_PROGRAMS){
      const weakest = standings().rows.filter(r => !r.house).pop();
      if(!weakest) throw new ArenaError('The arena is full right now. Please try again later.', 503);
      db.programs = db.programs.filter(q => q.id !== weakest.id);
      removeResults(weakest.id);
      console.log(`${new Date().toISOString()} arena full: removed "${weakest.name}" by "${weakest.author}" (rank ${weakest.rank})`);
    }
  }
  const p = {id:newId(), name, author, owner, cards, avatar:null, house:false, created:new Date().toISOString()};
  runAgainstAll(p);
  db.programs.push(p);
  save();
  const all = getProgram(p.id);
  return {replaced:!!old, program:all.program, standing:all.standing, total:db.programs.length,
          best:all.matchups.slice(0, 3), worst:all.matchups.slice(-3).reverse()};
}
function deleteProgram(id, ownerKey){
  const p = byId(id);
  if(!p) throw new ArenaError('Program not found.', 404);
  if(p.house || !ownerKey || sha(ownerKey) !== p.owner) throw new ArenaError('Only the browser that uploaded a program can remove it.', 403);
  db.programs = db.programs.filter(q => q !== p);
  removeResults(id);
  save();
}

/* ---------- storage ---------- */
function save(){
  db.updated = new Date().toISOString();
  fs.mkdirSync(DATA_DIR, {recursive:true});
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db), {flush:true});   // on disk before the rename, so a power cut cannot leave an empty arena.json
  fs.renameSync(tmp, DB_FILE);
}
function seedHouse(){
  for(const [key, preset] of Object.entries(E.PRESETS)){
    const p = {id:'h' + key, name:preset.name, author:'House', owner:'house', avatar:key, house:true,
               cards:preset.make().map(c => [c.op, ...c.f]), created:new Date().toISOString()};
    runAgainstAll(p);
    db.programs.push(p);
  }
  save();
}
function load(){
  try{
    const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if(data && Array.isArray(data.programs) && data.results) db = data;
    else throw new Error('arena.json does not hold an arena');
  }catch(e){
    // Starting fresh saves over arena.json, so move an unreadable one aside first (it may hold
    // every player's program), and refuse to start if it cannot be moved.
    if(e.code !== 'ENOENT'){
      const kept = DB_FILE + '.broken-' + Date.now();
      try{ fs.renameSync(DB_FILE, kept); }catch(_){ throw e; }
      console.error('Could not read arena data (' + e.message + '); kept it as ' + kept + ', starting fresh.');
    }
  }
  if(!db.programs.length) seedHouse();
  // Results only mean something under the rules they were played with: replay everything after a rules change.
  const rulesKey = JSON.stringify(E.RULES);
  if(db.rulesKey !== rulesKey){
    const all = db.programs;
    db.programs = []; db.results = {};
    for(const p of all){ runAgainstAll(p); db.programs.push(p); }
    db.rulesKey = rulesKey;
    save();
    console.log(`Rules changed: replayed ${Object.keys(db.results).length} pairings under ${rulesKey}`);
  }
  syncHouse();
  syncChampions();
  return info();
}
// seedHouse only runs on an empty arena: a house bot whose program changed in engine.js is replaced and replayed here.
function syncHouse(){
  let changed = false;
  for(const [key, preset] of Object.entries(E.PRESETS)){
    const id = 'h' + key, have = byId(id), cards = preset.make().map(c => [c.op, ...c.f]);
    if(!have || (have.name === preset.name && JSON.stringify(have.cards) === JSON.stringify(cards))) continue;
    db.programs = db.programs.filter(p => p !== have); removeResults(id);
    const p = {...have, name:preset.name, cards, created:new Date().toISOString()};
    runAgainstAll(p); db.programs.push(p); changed = true;
  }
  if(changed) save();
}
// The self-play champions (champions.js) join the arena as house bots.
function syncChampions(){
  let C;
  try{ C = require('../champions.js'); }catch(e){ return; }
  let changed = false;
  for(const c of C.list || []){
    const id = 'h' + c.key, have = byId(id);
    if(have && have.name === c.name && JSON.stringify(have.cards) === JSON.stringify(c.cards)) continue;
    if(have){ db.programs = db.programs.filter(p => p !== have); removeResults(id); }
    const p = {id, name:c.name, author:'Evolved on the cluster', owner:'house', avatar:c.key, house:true,
               cards:validateCards(c.cards), created:new Date().toISOString()};
    runAgainstAll(p); db.programs.push(p); changed = true;
  }
  if(changed) save();
}

module.exports = {ArenaError, GAMES_PER_PAIR, load, info, standings, getProgram, addProgram, deleteProgram, replay, validateCards, toCards};
