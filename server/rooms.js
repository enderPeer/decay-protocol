// Online 1v1 rooms: two players on different devices each lock in a program.
// When both are in, the server decides the match once with a random seed and
// hands both programs + the seed to both browsers, which replay the identical battle.
// Rooms live in memory only and expire after two idle hours.
'use strict';
const crypto = require('node:crypto');
const E = require('../engine.js');
const { ArenaError, validateCards, toCards } = require('./arena.js');

// One network (IP) may hold only a share of the rooms, so a single client cannot fill them all.
// Kept at 10 rather than 2 or 3: a classroom or a mobile carrier puts many players behind one address.
const MAX_ROOMS = 300, MAX_PER_IP = 10, IDLE_MS = 2 * 60 * 60 * 1000;
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I mix-ups
const rooms = new Map();

const clean = (v, fallback) => String(v ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20) || fallback;
const newToken = () => crypto.randomBytes(16).toString('hex');
const newSeed = () => crypto.randomBytes(8).toString('hex');
function newCode(){
  let c;
  do { c = Array.from(crypto.randomBytes(5), b => ALPHA[b % ALPHA.length]).join(''); } while(rooms.has(c));
  return c;
}
function prune(){
  const t = Date.now();
  for(const [code, r] of rooms) if(t - r.touched > IDLE_MS) rooms.delete(code);
}
setInterval(prune, 10 * 60000).unref();

function get(code){
  const r = rooms.get(String(code || '').toUpperCase());
  if(!r) throw new ArenaError('No room with that code. It may have expired.', 404);
  return r;
}
function seatOf(r, token){
  const i = r.seats.findIndex(s => s && token && s.token === token);
  if(i < 0) throw new ArenaError('You are not a player in this room.', 403);
  r.touched = Date.now();          // only its players keep a room alive, not anyone who knows the code
  return i;
}
// What one player is allowed to see. The opponent's program stays hidden until both are locked in.
function view(r, seat){
  const both = !!(r.seats[0] && r.seats[0].cards && r.seats[1] && r.seats[1].cards);
  return {
    code:r.code, you:seat, match:r.match, draws:r.draws,
    phase: !r.seats[1] ? 'waiting' : both ? 'ready' : 'programming',
    players: r.seats.map(s => s ? {name:s.name, joined:true, locked:!!s.cards, wins:s.wins} : {name:'', joined:false, locked:false, wins:0}),
    history: r.history.slice(-12),
    battle: both ? {seed:r.seed, programs:[r.seats[0].cards, r.seats[1].cards]} : null,
  };
}

function create(name, ip){
  prune();
  if(rooms.size >= MAX_ROOMS) throw new ArenaError('Too many rooms are open right now. Please try again soon.', 503);
  if([...rooms.values()].filter(r => r.ip === ip).length >= MAX_PER_IP) throw new ArenaError('Too many rooms are open from your network. Use one of them, or try again later.', 429);
  const token = newToken();
  const r = {code:newCode(), ip, touched:Date.now(), match:1, seed:newSeed(), result:null, draws:0, history:[],
             seats:[{name:clean(name, 'Player 1'), token, cards:null, wins:0}, null]};
  rooms.set(r.code, r);
  return {token, room:view(r, 0)};
}
function join(code, name){
  const r = get(code);
  if(r.seats[1]) throw new ArenaError('That room already has two players.', 409);
  const token = newToken();
  r.seats[1] = {name:clean(name, 'Player 2'), token, cards:null, wins:0};
  r.touched = Date.now();
  return {token, room:view(r, 1)};
}
function state(code, token){
  const r = get(code);
  return view(r, seatOf(r, token));
}
function lockProgram(code, token, cards){
  const r = get(code), i = seatOf(r, token);
  if(r.result) throw new ArenaError('This match is already decided. Start the next one first.', 409);
  r.seats[i].cards = validateCards(cards);        // locking again before the opponent replaces it
  const [a, b] = r.seats;
  if(a && a.cards && b && b.cards){
    const res = E.runMatch(toCards(a.cards), toCards(b.cards), {seed:r.seed, names:[a.name, b.name]});
    r.result = res;
    if(res.winner < 0) r.draws++; else r.seats[res.winner].wins++;
    r.history.push({match:r.match, winner:res.winner, rounds:res.rounds, reason:res.reason, life:res.life});
    if(r.history.length > 12) r.history.shift();   // only the last 12 are shown; the wins and draws counters keep the totals
  }
  return view(r, i);
}
// Idempotent: only the first "next" for a finished match starts a new one.
function nextMatch(code, token, match){
  const r = get(code), i = seatOf(r, token);
  if(Number(match) === r.match && r.result){
    r.match++; r.seed = newSeed(); r.result = null;
    r.seats.forEach(s => { if(s) s.cards = null; });
  }
  return view(r, i);
}

module.exports = {create, join, state, lockProgram, nextMatch};
