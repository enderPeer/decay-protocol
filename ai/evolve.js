#!/usr/bin/env node
// DECAY//PROTOCOL self-play evolution.
//
// A population of programs (decks) evolves by playing real games with the game's own engine.
// Fitness = score against the house bots plus a HALL OF FAME of earlier champions. A program
// only enters the hall of fame if it beats the current hall of fame, so the opponents keep
// getting stronger: every generation trains against the best so far.
//
// Usage:  node ai/evolve.js --run island-a [--threads 12] [--pop 96] [--games 8] [--minutes 30]
// Output: ai/runs/<run>/{state.json, hof.json, history.jsonl}. Re-running the same --run resumes.
// Champions from other islands can be dropped into ai/runs/<run>/imports.json (array of programs).
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../engine.js');

const MAXC = E.MAX_CARDS;

/* ================= genome helpers ================= */
const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const OP_WEIGHTS = [['OUT', 5], ['LOAD', 4], ['JIF', 4], ['SET', 3], ['ADD', 2], ['SUB', 1], ['SWAP', 1], ['JMP', 1], ['REP', 1]];
const OP_TOTAL = OP_WEIGHTS.reduce((s, [, w]) => s + w, 0);
function pickOp(){ let t = Math.random() * OP_TOTAL; for(const [o, w] of OP_WEIGHTS){ if((t -= w) < 0) return o; } return 'OUT'; }
const randVal = () => Math.random() < .3 ? pick(['A', 'B']) : ri(0, 12);
function randField(type, len){
  switch(type){
    case 'reg':  return pick(['A', 'B']);
    case 'num':  return ri(-2, 12);
    case 'var':  return pick(E.VARS);
    case 'val':  return randVal();
    case 'cond': return pick(E.CONDS);
    case 'line': return ri(1, Math.max(1, Math.min(MAXC, len + 1)));
    case 'move': return Math.random() < .02 ? 8 : ri(1, 7);
  }
}
const randomCard = len => { const op = pickOp(); return [op, ...E.OPS[op].fields.map(t => randField(t, len))]; };
function randomProgram(){
  const n = ri(1, 7), p = [];
  for(let i = 0; i < n; i++) p.push(randomCard(n));
  if(!p.some(c => c[0] === 'OUT')) p.push(['OUT', ri(1, 7), randVal()]);
  return p.slice(0, MAXC);
}
function mutate(prog){
  const p = prog.map(c => c.slice());
  const times = 1 + (Math.random() < .35) + (Math.random() < .1);
  for(let t = 0; t < times; t++){
    const r = Math.random(), n = p.length;
    if(r < .40){                       // change one value
      const i = ri(0, n - 1), spec = E.OPS[p[i][0]].fields;
      if(spec.length){ const f = ri(0, spec.length - 1); p[i][f + 1] = randField(spec[f], n); } else p[i] = randomCard(n);
    } else if(r < .55) p[ri(0, n - 1)] = randomCard(n);                       // replace a card
    else if(r < .70){ if(n < MAXC) p.splice(ri(0, n), 0, randomCard(n + 1)); } // insert
    else if(r < .82){ if(n > 1) p.splice(ri(0, n - 1), 1); }                   // delete
    else if(r < .92){ if(n > 1){ const i = ri(0, n - 1), j = ri(0, n - 1); [p[i], p[j]] = [p[j], p[i]]; } } // swap
    else if(n < MAXC){ p.splice(ri(0, n), 0, p[ri(0, n - 1)].slice()); }      // duplicate
  }
  return p;
}
function crossover(a, b){
  const c = a.slice(0, ri(0, a.length)).concat(b.slice(ri(0, b.length))).map(x => x.slice());
  return c.length ? c.slice(0, MAXC) : [a[0].slice()];
}
const keyOf = p => JSON.stringify(p);

/* ================= evaluation (runs inside worker threads) ================= */
// Score of `prog` against weighted opponents: wins + half the draws, seats alternate.
function evaluate(prog, opponents, games, seedBase){
  const me = prog.map(a => E.mk(...a));
  let score = 0, total = 0;
  for(let o = 0; o < opponents.length; o++){
    const opp = opponents[o].cards, w = opponents[o].weight || 1;
    let s = 0;
    for(let k = 0; k < games; k++){
      const swap = k & 1;
      const r = E.runMatch(swap ? opp : me, swap ? me : opp, {seed:`${seedBase}|${o}|${k}`});
      if(r.winner < 0) s += .5; else if((r.winner === 0) !== !!swap) s += 1;
    }
    score += w * s / games; total += w;
  }
  return total ? score / total : 0;
}

if(!isMainThread){
  E.setRules(workerData && workerData.rules);
  parentPort.on('message', ({jobs, opponents, games, seedBase}) => {
    const opps = opponents.map(o => ({weight:o.weight, cards:o.cards.map(a => E.mk(...a))}));
    parentPort.postMessage(jobs.map(j => ({id:j.id, score:evaluate(j.prog, opps, games, seedBase)})));
  });
  return;
}

/* ================= main thread ================= */
function args(){
  const a = {run:'island', threads:Math.max(1, os.cpus().length - 1), pop:96, games:8, minutes:30, hofActive:16, threshold:.6};
  const v = process.argv.slice(2);
  // a run name stays text even when it looks like a number: --run 7 is the folder runs/7, --run 007 is runs/007
  for(let i = 0; i < v.length; i += 2){ const k = v[i].replace(/^--/, ''); a[k] = k === 'run' || isNaN(+v[i + 1]) ? v[i + 1] : +v[i + 1]; }
  return a;
}
const A = args();
const DIR = path.join(__dirname, 'runs', A.run);
fs.mkdirSync(DIR, {recursive:true});
// --rules '{"freeThoughts":2}' evolves under different game rules (for the balance study).
const RULESET = A.rules ? JSON.parse(A.rules) : {};
E.setRules(RULESET);
fs.writeFileSync(path.join(DIR, 'rules.json'), JSON.stringify(E.RULES));
const HOUSE = Object.entries(E.PRESETS).map(([k, p]) => ({name:p.name, cards:p.make().map(c => [c.op, ...c.f]), weight:1}));

// worker pool
const workers = Array.from({length:A.threads}, () => new Worker(__filename, {workerData:{rules:RULESET}}));
function evalAll(progs, opponents, games, seedBase){
  const chunks = workers.map(() => []);
  progs.forEach((prog, id) => chunks[id % workers.length].push({id, prog}));
  return Promise.all(workers.map((w, i) => chunks[i].length ? new Promise(res => { w.once('message', res); w.postMessage({jobs:chunks[i], opponents, games, seedBase}); }) : []))
    .then(parts => { const out = new Array(progs.length); for(const p of parts) for(const r of p) out[r.id] = r.score; return out; });
}
const load = (f, d) => { try{ return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); }catch(e){ return d; } };
const save = (f, d) => { const p = path.join(DIR, f); fs.writeFileSync(p + '.tmp', JSON.stringify(d)); fs.renameSync(p + '.tmp', p); };

async function main(){
  let state = load('state.json', null);
  if(!state){
    const seeds = HOUSE.flatMap(h => [h.cards, mutate(h.cards)]);
    state = {gen:0, pop:[...seeds, ...Array.from({length:A.pop - seeds.length}, randomProgram)].slice(0, A.pop)};
  }
  let hof = load('hof.json', []);
  let importsSeen = 0;
  const t0 = Date.now(), endAt = t0 + A.minutes * 60000;
  console.log(`[${A.run}] ${A.threads} threads, pop ${A.pop}, ${A.games} games/opponent, gen ${state.gen}, hall of fame ${hof.length}`);

  while(Date.now() < endAt){
    const gen = ++state.gen;
    const champs = hof.slice(-A.hofActive).map(h => ({cards:h.cards, weight:2}));
    const peers = Array.from({length:4}, () => ({cards:pick(state.pop), weight:.5}));
    const opponents = [...HOUSE, ...champs, ...peers];
    const scores = await evalAll(state.pop, opponents, A.games, `g${gen}`);
    state.games = (state.games || 0) + state.pop.length * opponents.length * A.games;
    const ranked = state.pop.map((p, i) => ({p, score:scores[i], fit:scores[i] - .003 * p.length})).sort((a, b) => b.fit - a.fit);
    const best = ranked[0];

    // Hall of fame challenge: the best must beat house + current hall of fame decisively.
    let entered = null;
    const joined = [];
    const candidates = [best.p];
    const imp = fs.existsSync(path.join(DIR, 'imports.json')) ? fs.statSync(path.join(DIR, 'imports.json')).mtimeMs : 0;
    if(imp > importsSeen){ importsSeen = imp; for(const p of load('imports.json', [])) candidates.push(p); }
    for(const cand of candidates){
      if(hof.some(h => keyOf(h.cards) === keyOf(cand))) continue;
      // Must beat the active champions on their own (house bots no longer pad the score),
      // and must not fall apart against the simple house bots.
      const active = hof.slice(-A.hofActive).map(h => ({cards:h.cards, weight:1}));
      const [vsHouse] = await evalAll([cand], HOUSE, 16, `hofh${gen}`);
      state.games += HOUSE.length * 16 + Math.min(hof.length, A.hofActive) * 32 + (hof.length ? 64 : 0);
      const vsHof = active.length ? (await evalAll([cand], active, 32, `hofc${gen}`))[0] : vsHouse;
      // …and must beat the newest champion head-to-head, so near-copies of it don't flood in.
      const vsNewest = active.length ? (await evalAll([cand], [active[active.length - 1]], 64, `hofn${gen}`))[0] : 1;
      const pass = active.length ? (vsHof >= A.threshold && vsNewest >= .55 && vsHouse >= .5) : vsHouse >= .7;
      if(pass){
        entered = {cards:cand, gen, run:A.run, vsHof:+vsHof.toFixed(4), vsHouse:+vsHouse.toFixed(4), size:cand.length, imported:cand !== best.p};
        hof.push(entered);
        joined.push(cand);   // imported champions also join the gene pool (state.pop is rebuilt below)
      }
    }

    // next generation: elites, crossover + mutation, a few random immigrants
    const elite = ranked.slice(0, 8).map(r => r.p);
    const tourney = () => { let b = null; for(let k = 0; k < 4; k++){ const c = ranked[ri(0, ranked.length - 1)]; if(!b || c.fit > b.fit) b = c; } return b.p; };
    const next = [...elite];
    for(const c of joined) if(!next.some(p => keyOf(p) === keyOf(c))) next.push(c);
    const seen = new Set(next.map(keyOf));
    while(next.length < A.pop - 4){
      let child = Math.random() < .3 ? crossover(tourney(), tourney()) : tourney();
      child = mutate(child);
      const k = keyOf(child);
      if(!seen.has(k)){ seen.add(k); next.push(child); }
    }
    while(next.length < A.pop) next.push(randomProgram());
    state.pop = next;

    const mean = scores.reduce((s, x) => s + x, 0) / scores.length;
    const line = {gen, t:Math.round((Date.now() - t0) / 1000), games:state.games, best:+best.score.toFixed(4), mean:+mean.toFixed(4), size:best.p.length,
                  hof:hof.length, entered:!!entered, unique:new Set(state.pop.map(keyOf)).size};
    fs.appendFileSync(path.join(DIR, 'history.jsonl'), JSON.stringify(line) + '\n');
    if(gen % 5 === 0 || entered) console.log(`[${A.run}] gen ${gen}  best ${line.best}  mean ${line.mean}  size ${line.size}  hall of fame ${hof.length}${entered ? `  + new champion (vs champions ${entered.vsHof}, vs house ${entered.vsHouse})` : ''}`);
    if(gen % 10 === 0 || entered){ save('state.json', state); save('hof.json', hof); }
  }
  save('state.json', state); save('hof.json', hof);
  console.log(`[${A.run}] done: gen ${state.gen}, hall of fame ${hof.length}`);
  for(const w of workers) w.terminate();
}
main().catch(e => { console.error(e); process.exit(1); });
