#!/usr/bin/env node
// Final tournament: hall-of-fame champions from every island play a big round robin
// (with the house bots). The best distinct programs become the game's evolved champions.
//
// node ai/tournament.js --runs island-a,island-b --rules '{"freeThoughts":4}' [--take 25] [--games 48]
//                       [--balance ai/balance.json] [--out champions.js]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const E = require('../engine.js');

const A = {runs:'island-a,island-b', rules:'{}', take:25, games:48, balance:'', out:path.join(__dirname, '..', 'champions.js')};
const v = process.argv.slice(2);
// run names stay text even when they look like numbers: --runs 007 reads runs/007, the folder ai/evolve.js --run 007 writes
for(let i = 0; i < v.length; i += 2){ const k = v[i].replace(/^--/, ''); A[k] = k === 'runs' || isNaN(+v[i + 1]) ? v[i + 1] : +v[i + 1]; }
const rules = JSON.parse(A.rules);
E.setRules(rules);

const runDir = run => path.join(__dirname, 'runs', run);
const keyOf = p => JSON.stringify(p);
const toCards = p => p.map(a => E.mk(...a));

/* ---------- entrants ---------- */
const entrants = [], seen = new Set();
for(const run of String(A.runs).split(',')){
  const hof = JSON.parse(fs.readFileSync(path.join(runDir(run), 'hof.json'), 'utf8'));
  for(const h of hof.slice(-A.take)){
    if(seen.has(keyOf(h.cards))) continue;
    seen.add(keyOf(h.cards));
    entrants.push({cards:h.cards, run, gen:h.gen, house:false});
  }
}
const house = Object.entries(E.PRESETS).map(([k, p]) => ({cards:p.make().map(c => [c.op, ...c.f]), name:p.name, key:k, house:true}));
const all = [...entrants, ...house];

/* ---------- round robin ---------- */
const n = all.length, S = Array.from({length:n}, () => new Array(n).fill(null));
const t0 = Date.now();
for(let i = 0; i < n; i++) for(let j = i + 1; j < n; j++){
  let s = 0;
  for(let k = 0; k < A.games; k++){
    const swap = k & 1;
    const r = E.runMatch(toCards(swap ? all[j].cards : all[i].cards), toCards(swap ? all[i].cards : all[j].cards), {seed:`final|${i}|${j}|${k}`});
    if(r.winner < 0) s += .5; else if((r.winner === 0) !== !!swap) s += 1;
  }
  S[i][j] = s / A.games; S[j][i] = 1 - S[i][j];
}
const score = i => S[i].reduce((sum, x) => sum + (x ?? 0), 0) / (n - 1);
console.error(`${n} programs, ${n * (n - 1) / 2 * A.games} games in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

/* ---------- pick 6 distinct champions ---------- */
const lines = p => new Set(p.map(c => JSON.stringify(c)));
const similar = (a, b) => { const x = lines(a), y = lines(b); let inter = 0; for(const l of x) if(y.has(l)) inter++; return inter / (x.size + y.size - inter); };
const ranked = all.map((e, i) => ({...e, i, score:score(i)})).sort((a, b) => b.score - a.score);
const picked = [];
for(const e of ranked){
  if(e.house || picked.length >= 6) continue;
  if(picked.some(p => similar(p.cards, e.cards) > .6)) continue;
  picked.push(e);
}

const NAMES = ['Halflife', 'Fallout', 'Isotope', 'Meltdown', 'Afterglow', 'Neutron'];
function describe(cards){
  const ops = cards.map(c => c[0]), outs = cards.filter(c => c[0] === 'OUT').map(c => E.MOVES[c[1]].name);
  const reads = [...new Set(cards.filter(c => c[0] === 'LOAD').map(c => c[2]))];
  // The lead is what round 1 really commits: the first OUT card in the listing often sits behind a branch.
  const lead = E.exec(E.newPlayer('x', false, toCards(cards)), {MY_LIFE:E.START_LIFE, FOE_LIFE:E.START_LIFE, MY_FOCUS:0, FOE_FOCUS:0, ROUND:1, FOE_LAST:0, FOE_POW:0, MY_LAST:0, RAND:0}).out;
  const parts = [`Leads with ${lead ? E.MOVES[lead.move].name : 'a Stall'}`];
  if(reads.length) parts.push(`reads ${reads.slice(0, 2).join(' and ')}`);
  if(ops.includes('JIF')) parts.push('branches on what it sees');
  if(ops.includes('REP')) parts.push('repairs its own code');
  if(outs.length > 1) parts.push(`keeps ${outs.length - 1} spare move card${outs.length > 2 ? 's' : ''} against decay`);
  return parts.join(', ') + '.';
}
picked.forEach((p, k) => { p.name = NAMES[k]; p.key = `champ${k + 1}`; });
const list = picked.map((p, k) => {
  const vsHouse = house.map(h => ({name:h.name, s:S[p.i][all.indexOf(h)]})).sort((a, b) => b.s - a.s);
  const vsOthers = picked.filter(q => q !== p).map(q => ({name:q.name, s:S[p.i][q.i]})).sort((a, b) => a.s - b.s);
  return {key:p.key, name:p.name, rank:k + 1, score:+p.score.toFixed(3), island:p.run, gen:p.gen, cards:p.cards,
          desc:describe(p.cards), beats:vsHouse.slice(0, 2).map(x => x.name).join(', '),
          weak:(vsOthers[0] && vsOthers[0].s < .5) ? vsOthers[0].name : 'none of the other champions',   // only the picked champions are compared
          vsHouse:+(vsHouse.reduce((s, x) => s + x.s, 0) / vsHouse.length).toFixed(3)};
});

/* ---------- training curves + balance study for the AI Lab ---------- */
const history = {};
let trainingGames = 0;
for(const run of String(A.runs).split(',')){
  const rows = fs.readFileSync(path.join(runDir(run), 'history.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  trainingGames += rows[rows.length - 1].games || 0;
  const step = Math.max(1, Math.ceil(rows.length / 120));
  history[run] = rows.filter((_, i) => i % step === 0 || i === rows.length - 1).map(r => [r.gen, r.best, r.hof]);
}
const balance = A.balance && fs.existsSync(A.balance) ? JSON.parse(fs.readFileSync(A.balance, 'utf8')) : null;
const totalGens = Object.values(history).reduce((s, h) => s + h[h.length - 1][0], 0);

const data = {rules, generated:new Date().toISOString(), entrants:entrants.length, finalGames:n * (n - 1) / 2 * A.games,
              generations:totalGens, trainingGames, list, history, balance,
              houseScores:house.map(h => ({name:h.name, score:+score(all.indexOf(h)).toFixed(3)}))};
fs.writeFileSync(A.out, `/* Generated by ai/tournament.js: champions that evolved through self-play on the GPU cluster.\n   Do not edit by hand; re-run the training and the tournament instead. */\n` +
  `const CHAMPIONS = ${JSON.stringify(data, null, 1)};\nif(typeof module !== 'undefined' && module.exports) module.exports = CHAMPIONS;\n`);
for(const c of list) console.log(`#${c.rank} ${c.name.padEnd(10)} score ${c.score}  vs house ${c.vsHouse}  ${c.island} gen ${c.gen}  ${c.cards.length} cards  — ${c.desc}`);
console.log('house bots:', data.houseScores.map(h => `${h.name} ${h.score}`).join(', '));
