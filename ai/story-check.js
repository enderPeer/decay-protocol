#!/usr/bin/env node
// Checks the story-mode campaign (story-data.js) against the real engine, cell by cell.
// 1. The data: ids, text fields, goals, annotated enemy programs, and that a cell's start,
//    solution and wrong programs only use what the story has unlocked by then.
// 2. Simulated fights, scored the way story.js scores them (shielded cells run without decay):
//    the solution must clear its cell in 95% of games (80% under decay), every listed wrong
//    program in at most 20%; the previous cell's solution and plain one-move programs are shown.
// Usage: node ai/story-check.js [games per program, default 300]   -> exits 1 on any failure
'use strict';
const E = require('../engine.js');
const {ICONS} = require('../art.js');
const {STORY} = require('../story-data.js');

const N = Math.max(10, +process.argv[2] || 300);
const SHIELD = {decayScale:0, focusEvap:0};
const GOAL_KINDS = new Set(['win', 'ko', 'rounds', 'life', 'cards', 'think', 'hurt', 'crumble']);
const FIELD_OK = {
  reg:v => v === 'A' || v === 'B', num:v => Number.isInteger(v) && v >= -9 && v <= 20, var:v => E.VARS.includes(v),
  val:v => v === 'A' || v === 'B' || (Number.isInteger(v) && v >= 0 && v <= 20), cond:v => E.CONDS.includes(v),
  line:v => Number.isInteger(v) && v >= 1 && v <= E.MAX_CARDS, move:v => Number.isInteger(v) && v >= 0 && v <= 8,
};
const problems = [];
const fail = (id, msg) => problems.push(`${id}: ${msg}`);
const pct = x => `${Math.round(x * 100)}%`.padStart(4);

/* ---------- 1. the data ---------- */
function cardErrors(cards){
  if(!Array.isArray(cards)) return ['not a list of cards'];
  if(cards.length > E.MAX_CARDS) return [`${cards.length} cards (max ${E.MAX_CARDS})`];
  return cards.flatMap((x, i) => {
    const op = Array.isArray(x) && E.OPS[x[0]];
    if(!op) return [`line ${i + 1}: unknown card ${JSON.stringify(x)}`];
    if(x.length !== op.fields.length + 1) return [`line ${i + 1}: ${x[0]} needs ${op.fields.length} fields`];
    return op.fields.flatMap((t, k) => FIELD_OK[t](x[k + 1]) ? [] : [`line ${i + 1}: bad ${t} ${JSON.stringify(x[k + 1])}`]);
  });
}
/* What a program may use by chapter k: the unlocks of chapters 0..k, as in story.js. */
function library(k){
  const L = {ops:new Set(), moves:new Set(), vars:new Set(), power:E.CAP};
  STORY.chapters.slice(0, k + 1).forEach(c => {
    const u = c.unlock || {};
    (u.ops || []).forEach(x => L.ops.add(x)); (u.moves || []).forEach(x => L.moves.add(x)); (u.vars || []).forEach(x => L.vars.add(x));
    if(u.power) L.power = Math.max(L.power, u.power);
  });
  L.regs = L.ops.has('SET') || L.ops.has('LOAD');
  return L;
}
function lockedUse(cards, L){
  const out = [];
  cards.forEach((x, i) => {
    const at = `line ${i + 1}`;
    if(!L.ops.has(x[0])) out.push(`${at}: ${x[0]} is not unlocked`);
    E.OPS[x[0]].fields.forEach((t, k) => {
      const v = x[k + 1];
      if(t === 'move' && !L.moves.has(v)) out.push(`${at}: move ${E.MOVES[v] ? E.MOVES[v].name : v} is not unlocked`);
      if(t === 'var' && !L.vars.has(v)) out.push(`${at}: sensor ${v} is not unlocked`);
      if(t === 'val' && (v === 'A' || v === 'B') && !L.regs) out.push(`${at}: registers are not unlocked`);
      if(t === 'val' && typeof v === 'number' && v > L.power) out.push(`${at}: power ${v} is above ${L.power}`);
    });
  });
  return out;
}
const ids = new Set(), acts = new Set((STORY.acts || []).map(a => a.id));
if(!STORY.mentor || !STORY.mentor.name) fail('campaign', 'no mentor');
STORY.chapters.forEach((c, k) => {
  const id = c.id || `#${k + 1}`, L = library(k), max = Math.min(E.MAX_CARDS, c.maxCards || E.MAX_CARDS);
  if(ids.has(id)) fail(id, 'duplicate id'); ids.add(id);
  for(const f of ['act', 'title', 'teaches', 'enemy', 'brief', 'lesson', 'watch', 'hints', 'goals', 'solution', 'debrief', 'unlock']) if(c[f] === undefined) fail(id, `missing ${f}`);
  if(!acts.has(c.act)) fail(id, `act ${c.act} is not in STORY.acts`);
  if(c.teaches && !ICONS[c.teaches.icon]) fail(id, `teaches.icon ${c.teaches.icon} is not an icon in art.js`);
  if(!Array.isArray(c.hints) || c.hints.length !== 3) fail(id, 'needs exactly 3 hints');
  if(!Array.isArray(c.goals) || c.goals.length !== 3 || c.goals[0].kind !== 'win') fail(id, 'needs 3 goals, the first {kind:"win"}');
  (c.goals || []).forEach(g => { if(!GOAL_KINDS.has(g.kind)) fail(id, `unknown goal kind ${g.kind}`); });
  const e = c.enemy || {};
  cardErrors(e.cards).forEach(m => fail(id, `enemy ${m}`));
  if(!Array.isArray(e.notes) || !Array.isArray(e.cards) || e.notes.length !== e.cards.length) fail(id, 'enemy.notes must have one note per enemy card');
  for(const [what, prog] of [['start', c.start], ['solution', c.solution], ...(c.fails || []).map((f, j) => [`fails[${j}]`, f.cards])]){
    if(prog === null || prog === undefined){ if(what !== 'start') fail(id, `${what} missing`); continue; }
    const errs = cardErrors(prog);
    errs.forEach(m => fail(id, `${what} ${m}`));
    if(errs.length) continue;
    if(what !== 'start' && prog.length > max) fail(id, `${what} has ${prog.length} cards, the cell allows ${max}`);
    if(what !== 'start' || prog.length) lockedUse(prog, L).forEach(m => fail(id, `${what} ${m}`));
  }
});
if(problems.length){ console.log('DATA PROBLEMS\n  ' + problems.join('\n  ')); process.exit(1); }

/* ---------- 2. the fights ---------- */
const mk = a => a.map(x => E.mk(...x));
function fights(prog, c, tag){
  const base = {...E.RULES};
  if(c.shield) E.setRules(SHIELD);
  try{ return Array.from({length:N}, (_, k) => E.runMatch(mk(prog), mk(c.enemy.cards), {seed:`${c.id}:${tag}:${k}`})); }
  finally{ E.setRules(base); }
}
const cleared = (r, c) => r.winner === 0 && (!c.roundLimit || r.rounds <= c.roundLimit);
function goalMet(g, r, prog, c){
  if(!cleared(r, c)) return false;
  const max = g.kind === 'rounds' ? (g.max || E.MAX_ROUNDS) : g.kind === 'cards' ? (g.max || E.MAX_CARDS) : (g.max || 0);
  switch(g.kind){
    case 'win': return true;
    case 'ko': return r.reason !== 'round limit';
    case 'life': return r.life[0] >= (g.min || 0);
    case 'rounds': return r.rounds <= max;
    case 'cards': return prog.length <= max;
    case 'think': return r.stats[0].think <= max;
    case 'hurt': return r.stats[1].dealt <= max;
    case 'crumble': return r.stats[0].crumble <= max;
  }
  return false;
}
const rate = (rs, f) => rs.filter(f).length / rs.length;
console.log(`Story check: "${STORY.title || 'story'}", ${STORY.chapters.length} cells, ${N} games per program\n`);
console.log('cell  title                shield  solution  rounds  stars        wrong(max)  previous  one-move best');
STORY.chapters.forEach((c, k) => {
  const L = library(k), need = c.shield ? 0.95 : 0.80;
  const sol = fights(c.solution, c, 'sol'), solRate = rate(sol, r => cleared(r, c));
  const stars = c.goals.slice(1).map(g => rate(sol, r => goalMet(g, r, c.solution, c)));
  const wrong = (c.fails || []).map((f, j) => rate(fights(f.cards, c, 'fail' + j), r => cleared(r, c)));
  const prev = k ? STORY.chapters[k - 1].solution : null;
  const prevRate = prev && !lockedUse(prev, L).length ? rate(fights(prev, c, 'prev'), r => cleared(r, c)) : null;
  const plain = [...L.moves].map(m => [E.MOVES[m].name, rate(fights([['OUT', m, Math.min(5, L.power)]], c, 'm' + m), r => cleared(r, c))]).sort((a, b) => b[1] - a[1]);
  const avg = sol.reduce((s, r) => s + r.rounds, 0) / sol.length;
  if(solRate < need) fail(c.id, `solution clears ${pct(solRate).trim()} of games (needs ${pct(need).trim()})`);
  wrong.forEach((w, j) => { if(w > 0.20) fail(c.id, `wrong program ${j + 1} clears ${pct(w).trim()} (max 20%): ${c.fails[j].why}`); });
  console.log(`${c.id}   ${c.title.slice(0, 20).padEnd(20)} ${c.shield ? 'yes' : 'NO '}     ${pct(solRate)}    ${avg.toFixed(1).padStart(5)}   ${stars.map(pct).join(' ')}    ${wrong.length ? pct(Math.max(...wrong)) : ' -- '}        ${prevRate === null ? ' -- ' : pct(prevRate)}      ${plain.length ? `${plain[0][0]} ${pct(plain[0][1]).trim()}` : '--'}`);
});
if(problems.length){ console.log('\nFAILED\n  ' + problems.join('\n  ')); process.exit(1); }
console.log('\nAll cells pass.');
