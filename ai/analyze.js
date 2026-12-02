#!/usr/bin/env node
// Measures how deep the meta of one evolution run is, under that run's rules.
// Usage: node ai/analyze.js <run> [<run> ...]   -> prints one JSON line per run
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const E = require('../engine.js');

const THINK_OPS = new Set(['LOAD', 'JIF', 'JMP', 'SET', 'ADD', 'SUB', 'SWAP']);
// Plain "always do X" programs: a deep meta should beat all of them.
const PURE = [1, 2, 3, 4, 5, 6, 7].map(m => [['OUT', m, 5]]);

function analyze(run){
  const dir = path.join(__dirname, 'runs', run);
  const rules = JSON.parse(fs.readFileSync(path.join(dir, 'rules.json'), 'utf8'));
  const hof = JSON.parse(fs.readFileSync(path.join(dir, 'hof.json'), 'utf8'));
  E.setRules(rules);
  const champs = hof.slice(-8).map(h => h.cards);
  let rounds = 0, games = 0, steps = 0, thinkSteps = 0, turns = 0;
  const moves = new Array(9).fill(0);
  const toCards = p => p.map(a => E.mk(...a));
  // champions against each other, recorded
  for(let i = 0; i < champs.length; i++) for(let j = i + 1; j < champs.length; j++) for(let k = 0; k < 6; k++){
    const r = E.runMatch(toCards(champs[i]), toCards(champs[j]), {seed:`an|${i}|${j}|${k}`, record:true});
    games++; rounds += r.rounds;
    for(const rec of r.log) for(const s of [0, 1]){ turns++; steps += rec.steps[s]; moves[rec.out[s]]++; }
  }
  // which executed instructions are "thinking"? replay one champion's first lines statically
  for(const c of champs){
    const p = E.newPlayer('x', false, toCards(c));
    const res = E.exec(p, {MY_LIFE:60, FOE_LIFE:60, MY_FOCUS:0, FOE_FOCUS:0, ROUND:2, FOE_LAST:1, FOE_POW:5, MY_LAST:1, RAND:5});
    thinkSteps += res.trace.filter(i => THINK_OPS.has(p.cards[i].op)).length;
  }
  // champions against pure strategies
  let pureScore = 0, pureGames = 0;
  for(const c of champs) for(const pure of PURE) for(let k = 0; k < 8; k++){
    const swap = k & 1, r = E.runMatch(swap ? toCards(pure) : toCards(c), swap ? toCards(c) : toCards(pure), {seed:`pure|${k}`});
    pureGames++; if(r.winner < 0) pureScore += .5; else if((r.winner === 0) !== !!swap) pureScore += 1;
  }
  const total = moves.reduce((s, x) => s + x, 0) || 1;
  const entropy = -moves.reduce((s, x) => x ? s + (x / total) * Math.log2(x / total) : s, 0);
  return {run, rules, champions:hof.length, gens:hof.length ? hof[hof.length - 1].gen : 0,
    avgLen:+(champs.reduce((s, c) => s + c.length, 0) / champs.length).toFixed(2),
    stepsPerTurn:+(steps / turns).toFixed(2), thinkStepsPerChamp:+(thinkSteps / champs.length).toFixed(2),
    avgRounds:+(rounds / games).toFixed(1), moveEntropy:+entropy.toFixed(2),
    vsPure:+(pureScore / pureGames).toFixed(3),
    moveMix:Object.fromEntries(moves.map((x, m) => [E.MOVES[m].name, +(x / total).toFixed(2)]).filter(([, v]) => v > 0))};
}

for(const run of process.argv.slice(2)) console.log(JSON.stringify(analyze(run)));
