/* ============================================================
   ENGINE — rules, interpreter, combat and radioactive decay.
   No DOM access in here.
   ============================================================ */
const DECAY_SCALE = 0.55;   // default for RULES.decayScale: how radioactive cards are
const FOCUS_EVAP = 0.10;    // default for RULES.focusEvap: chance for each stored focus point to evaporate per round
/* Tunable rules (the balance study on the cluster tries different values).
   freeThoughts: instructions per round that cost no life; decayScale: decay speed;
   focusEvap: focus evaporation (story mode's shielded cells set both decay rules to 0). */
// Defaults chosen by the balance study on the GPU cluster (ai/balance.json): with 5 free thoughts
// evolved programs actually read the fight and branch, and a half-strength Drain heal keeps Drain
// from dominating long games. drainHeal: share of Drain damage that is healed.
const RULES = {freeThoughts:5, decayScale:DECAY_SCALE, drainHeal:0.5, focusEvap:FOCUS_EVAP};
function setRules(r){ Object.assign(RULES, r || {}); }
const thinkCost = steps => Math.max(0, steps - RULES.freeThoughts);
const START_LIFE = 60, CAP = 5, STEP_LIMIT = 40, MAX_ROUNDS = 25, MAX_CARDS = 14,
      MAX_INTEG = 3, FOCUS_MAX = 12, RAD_GROWTH = 0.04;

const MOVES = [
  {key:'stall',   name:'Stall',   color:'#7c8276', short:'No move: the program never decided.'},
  {key:'strike',  name:'Strike',  color:'#e05a47', short:'Deal X damage. Double damage into a Feint.'},
  {key:'guard',   name:'Guard',   color:'#5b9ec2', short:'Absorb up to 2×X from a Strike or Drain.'},
  {key:'feint',   name:'Feint',   color:'#e5a336', short:'Deal X, slipping past Guard and Counter. Loses to Strike.'},
  {key:'counter', name:'Counter', color:'#d18352', short:'Reflect a Strike or Drain back, plus X.'},
  {key:'focus',   name:'Focus',   color:'#5ab8a8', short:'Store X focus (max 5 per round). Take +50% damage.'},
  {key:'heal',    name:'Heal',    color:'#67c97a', short:'Turn up to X stored focus into life.'},
  {key:'drain',   name:'Drain',   color:'#cc6677', short:'Deal X/2 and heal half of what you dealt.'},
  {key:'yield',   name:'Yield',   color:'#93968a', short:'Surrender, keeping half your life.'},
];
const VARS = ['MY_LIFE','FOE_LIFE','MY_FOCUS','FOE_FOCUS','ROUND','FOE_LAST','FOE_POW','MY_LAST','RAND'];
const VAR_DESC = {
  MY_LIFE:'your life', FOE_LIFE:'enemy life', MY_FOCUS:'your stored focus', FOE_FOCUS:'enemy stored focus',
  ROUND:'current round', FOE_LAST:'enemy’s last move (as a code)', FOE_POW:'enemy’s last power',
  MY_LAST:'your last move (as a code)', RAND:'a random number 0–9'
};
const CONDS = ['<','<=','==','!=','>=','>'];
const CATS = {
  data:{name:'Data',         color:'#5ab8a8'},
  sense:{name:'Sensors',     color:'#e5a336'},
  math:{name:'Math',         color:'#d18352'},
  flow:{name:'Control flow', color:'#5b9ec2'},
  act:{name:'Action',        color:'#67c97a'},
  fix:{name:'Maintenance',   color:'#cc6677'},
};
const OPS = {
  SET:  {label:'SET',    icon:'set',  cat:'data',  hl:8,  desc:'Put a number into register A or B.',                  fields:['reg','num']},
  LOAD: {label:'LOAD',   icon:'load', cat:'sense', hl:6,  desc:'Read a fact about the fight into a register.',        fields:['reg','var']},
  ADD:  {label:'ADD',    icon:'add',  cat:'math',  hl:7,  desc:'Add a register or a number.',                         fields:['reg','val']},
  SUB:  {label:'SUB',    icon:'sub',  cat:'math',  hl:7,  desc:'Subtract a register or a number.',                    fields:['reg','val']},
  SWAP: {label:'SWAP',   icon:'swap', cat:'math',  hl:9,  desc:'Exchange the values of A and B.',                     fields:[]},
  JIF:  {label:'IF',     icon:'jif',  cat:'flow',  hl:5,  desc:'Compare A with B. If true, jump to a line.',          fields:['cond','line']},
  JMP:  {label:'JUMP',   icon:'jmp',  cat:'flow',  hl:5,  desc:'Always jump to a line.',                              fields:['line']},
  OUT:  {label:'OUT',    icon:'out',  cat:'act',   hl:4,  desc:'Commit a move with a power. Thinking ends here.',     fields:['move','val']},
  REP:  {label:'REPAIR', icon:'rep',  cat:'fix',   hl:10, desc:'Restore a line to full integrity and its original form.', fields:['line']},
};
const DEF = {
  SET:()=>['A',1], LOAD:()=>['A','FOE_LAST'], ADD:()=>['A','B'], SUB:()=>['A',1], SWAP:()=>[],
  JIF:n=>['==', Math.min(MAX_CARDS, n+3)], JMP:()=>[1], OUT:()=>[1,3], REP:()=>[1],
};

let UID = 1;
function mk(op, ...f){ return {id:UID++, op, f:[...f], integ:MAX_INTEG, flash:'', orig:{op, f:[...f]}}; }
const clone = cards => cards.map(c => mk(c.op, ...c.f));
const pad = n => String(n).padStart(2, '0');
/* All randomness goes through R so the arena can replay games from a seed. */
let R = Math.random;
function useRng(f){ R = f || Math.random; }
const rnd = n => Math.floor(R() * n);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

function fmt(c){
  const f = c.f;
  switch(c.op){
    case 'SET':  return `SET ${f[0]} ← ${f[1]}`;
    case 'LOAD': return `LOAD ${f[0]} ← ${f[1]}`;
    case 'ADD':  return `ADD ${f[0]} += ${f[1]}`;
    case 'SUB':  return `SUB ${f[0]} −= ${f[1]}`;
    case 'SWAP': return 'SWAP A ⇄ B';
    case 'JIF':  return `IF A ${f[0]} B → ${pad(f[1])}`;
    case 'JMP':  return `JUMP → ${pad(f[0])}`;
    case 'OUT':  return `OUT ${MOVES[f[0]].name} ×${f[1]}`;
    case 'REP':  return `REPAIR → ${pad(f[0])}`;
  }
  return c.op;
}
const isMutated = c => c.op !== c.orig.op || c.f.length !== c.orig.f.length || c.f.some((v, i) => v !== c.orig.f[i]);

/* ---------- bot / starter programs ---------- */
const PRESETS = {
  burn: {name:'Burn Bot', diff:3, tags:['Aggro','1 card'],
    desc:'One card, almost no thinking. Hits for 5 every single round.',
    beats:'Feinters, Chameleon, Power Siphon', weak:'Self-Healing Mender (Counter)',
    make:()=>[mk('OUT',1,5)]},
  ghost: {name:'Ghost-Step Feinter', diff:2, tags:['Tempo','Mind games'],
    desc:'Alternates Strike and Feint so reactive bots are always one beat behind.',
    beats:'Mender, Chameleon, Power Siphon', weak:'Burn Bot',
    make:()=>[mk('LOAD','A','MY_LAST'), mk('SET','B',1), mk('JIF','==',5), mk('OUT',1,5), mk('OUT',3,4)]},
  leech: {name:'Leech-Loop Punisher', diff:1, tags:['Control','Over-thinker'],
    desc:'Counters strikers, banks focus and heals — but pays dearly for all that thinking.',
    beats:'Nobody, honestly', weak:'Almost everything',
    make:()=>[
      mk('LOAD','A','MY_LIFE'), mk('SET','B',12), mk('JIF','<=',14),
      mk('LOAD','A','FOE_LAST'), mk('SET','B',1), mk('JIF','==',11),
      mk('LOAD','A','MY_FOCUS'), mk('SET','B',3), mk('JIF','>=',13),
      mk('OUT',5,3), mk('SET','A',4), mk('OUT',4,'A'), mk('OUT',6,'A'), mk('OUT',8,0)]},
  chameleon: {name:'Chameleon', diff:2, tags:['Random','Unreadable'],
    desc:'Rolls dice every round — Strike, Feint or Drain. You cannot read its intent.',
    beats:'Mender, Leech-Loop', weak:'Burn Bot, Ghost-Step',
    // RAND 0-3 jumps to Strike, 4-6 to Feint; 7-9 falls through, so Drain must sit right after the last IF.
    make:()=>[mk('LOAD','A','RAND'), mk('SET','B',4), mk('JIF','<',7), mk('SET','B',7), mk('JIF','<',8), mk('OUT',7,6), mk('OUT',1,4), mk('OUT',3,4)]},
  mender: {name:'Self-Healing Mender', diff:2, tags:['Defensive','Self-repair'],
    desc:'Counters strikes, charges focus, and spends a REPAIR each heal to fight its own decay.',
    beats:'Burn Bot, Leech-Loop', weak:'Feints and combos',
    make:()=>[
      mk('LOAD','A','FOE_LAST'), mk('SET','B',1), mk('JIF','==',8),
      mk('LOAD','A','MY_FOCUS'), mk('SET','B',4), mk('JIF','>=',9),
      mk('OUT',5,4), mk('OUT',4,3), mk('REP',3), mk('OUT',6,'A')]},
  siphon: {name:'Power Siphon', diff:3, tags:['Combo','Burst'],
    desc:'Banks focus, then unloads an over-cap Strike paid for with it.',
    beats:'Mender, Chameleon, Leech-Loop', weak:'Burn Bot, Ghost-Step',
    make:()=>[mk('LOAD','A','MY_FOCUS'), mk('SET','B',6), mk('JIF','>=',5), mk('OUT',5,5), mk('ADD','A',5), mk('OUT',1,'A')]},
};

/* ---------- players & interpreter ---------- */
function newPlayer(name, human, cards){
  return {name, human, life:START_LIFE, focus:0, regs:{A:0, B:0}, cards:clone(cards),
          lastMove:0, lastPow:0, ranIds:new Set(), st:{think:0, mut:0, crumble:0, dealt:0}};
}
function ctxFor(p, q, round){
  return {MY_LIFE:p.life, FOE_LIFE:q.life, MY_FOCUS:p.focus, FOE_FOCUS:q.focus, ROUND:round,
          FOE_LAST:q.lastMove, FOE_POW:q.lastPow, MY_LAST:p.lastMove, RAND:rnd(10)};
}
function cmp(a, c, b){
  switch(c){ case '<':return a<b; case '<=':return a<=b; case '==':return a===b; case '!=':return a!==b; case '>=':return a>=b; case '>':return a>b; }
  return false;
}
const clampReg = v => Math.max(-999, Math.min(999, v | 0));

/* Runs one player's program for one round. Each executed line costs 1 life. */
function exec(p, ctx){
  const regs = {...p.regs}, trace = [], executed = new Set(), repairs = [];
  const cards = p.cards, budget = p.life;
  const val = v => (v === 'A' || v === 'B') ? regs[v] : v;
  let pc = 0, out = null, reason = '';
  while(true){
    if(thinkCost(trace.length) >= budget){ reason = 'thought itself to death'; break; }
    if(trace.length >= STEP_LIMIT){ reason = 'overheated (step limit)'; break; }
    if(pc < 0 || pc >= cards.length){ reason = cards.length ? 'ran off the end of its code' : 'has no code left'; break; }
    const c = cards[pc], f = c.f;
    trace.push(pc); executed.add(c.id);
    switch(c.op){
      case 'SET':  regs[f[0]] = clampReg(f[1]); pc++; break;
      case 'LOAD': regs[f[0]] = clampReg(ctx[f[1]]); pc++; break;
      case 'ADD':  regs[f[0]] = clampReg(regs[f[0]] + val(f[1])); pc++; break;
      case 'SUB':  regs[f[0]] = clampReg(regs[f[0]] - val(f[1])); pc++; break;
      case 'SWAP': [regs.A, regs.B] = [regs.B, regs.A]; pc++; break;
      case 'JIF':  pc = cmp(regs.A, f[0], regs.B) ? f[1] - 1 : pc + 1; break;
      case 'JMP':  pc = f[0] - 1; break;
      case 'REP':  if(cards[f[0] - 1]) repairs.push(cards[f[0] - 1].id); pc++; break;
      case 'OUT':  out = {move:f[0], raw:val(f[1])}; break;
    }
    if(out) break;
  }
  const cost = thinkCost(trace.length);
  return {trace, out, reason, executed, regs, repairs, cost, died: cost >= budget};
}

/* Power up to CAP is free; anything above CAP is paid 1:1 from stored focus. */
function spendPower(p, move, raw){
  raw = Math.max(0, Math.floor(raw));
  if(move === 6){ const amt = Math.min(raw, p.focus); p.focus -= amt; return amt; }
  if(move === 5) return Math.min(raw, CAP);
  if(move === 0 || move === 8) return 0;
  const base = Math.min(raw, CAP), extra = Math.min(raw - base, p.focus);
  p.focus -= extra;
  return base + extra;
}

/* Resolves both committed moves at once. Returns damage, healing and plain-text notes. */
function resolve(P, o){
  const pw = [0,1].map(i => spendPower(P[i], o[i].move, o[i].raw));
  const dmg = [0,0], heal = [0,0], notes = [];
  for(const i of [0,1]){
    const j = 1 - i, mi = o[i].move, mj = o[j].move, pi = pw[i], pj = pw[j], A = P[i].name, D = P[j].name;
    if(mi === 1){
      if(mj === 4){ dmg[i] += pi + pj; notes.push(`${D} countered: ${pi}+${pj} damage reflected into ${A}.`); }
      else if(mj === 2){ const d = Math.max(0, pi - 2*pj); dmg[j] += d; notes.push(`${D}'s Guard absorbed ${pi - d} of ${pi}.`); }
      else if(mj === 3){ dmg[j] += 2*pi; notes.push(`${A}'s Strike caught the Feint — double damage.`); }
      else dmg[j] += pi;
    } else if(mi === 3){
      if(mj !== 1){ dmg[j] += pi; if(mj === 2 || mj === 4) notes.push(`${A}'s Feint slipped past the ${MOVES[mj].name}.`); }
    } else if(mi === 7){
      let d = Math.ceil(pi / 2);
      if(mj === 4){ dmg[i] += d + pj; notes.push(`${D} countered the Drain: ${d}+${pj} reflected.`); }
      else { if(mj === 2) d = Math.max(0, d - 2*pj); dmg[j] += d; heal[i] += Math.ceil(d * RULES.drainHeal); }
    } else if(mi === 6){ heal[i] += pi; }
    else if(mi === 4 && mj !== 1 && mj !== 7){ notes.push(`${A}'s Counter had nothing to reflect.`); }
  }
  for(const i of [0,1]) if(o[i].move === 5 && dmg[i] > 0){ dmg[i] = Math.ceil(dmg[i] * 1.5); notes.push(`${P[i].name} was hit while focusing (+50%).`); }
  for(const i of [0,1]){
    const p = P[i];
    p.life = Math.min(START_LIFE, p.life - dmg[i] + heal[i]);
    if(o[i].move === 5) p.focus = Math.min(FOCUS_MAX, p.focus + pw[i]);
    P[1 - i].st.dealt += dmg[i];
    p.lastMove = o[i].move; p.lastPow = pw[i];
  }
  return {pw, dmg, heal, notes};
}

/* ---------- radioactive decay ---------- */
function mutate(c, len){
  const f = c.f, r = R(), flip = x => x === 'A' ? 'B' : 'A', sgn = () => R() < .5 ? -1 : 1;
  const line = v => Math.max(1, Math.min(Math.max(len, 1), v));
  switch(c.op){
    case 'SET':  if(r < .3) f[0] = flip(f[0]); else f[1] = Math.max(-9, Math.min(20, f[1] + sgn() * (1 + rnd(2)))); break;
    case 'LOAD': if(r < .3) f[0] = flip(f[0]); else f[1] = VARS[(VARS.indexOf(f[1]) + sgn() + VARS.length) % VARS.length]; break;
    case 'ADD': case 'SUB':
      if(r < .35) c.op = c.op === 'ADD' ? 'SUB' : 'ADD';
      else if(typeof f[1] === 'string') f[1] = flip(f[1]);
      else f[1] = Math.max(0, f[1] + sgn());
      break;
    case 'SWAP': c.op = 'ADD'; c.f = ['A','B']; break;
    case 'JIF':  if(r < .5) f[0] = CONDS[(CONDS.indexOf(f[0]) + sgn() + CONDS.length) % CONDS.length]; else f[1] = line(f[1] + sgn()); break;
    case 'JMP':  if(r < .5) f[0] = line(f[0] + sgn()); else { c.op = 'JIF'; c.f = [CONDS[rnd(6)], f[0]]; } break;
    case 'OUT':
      if(r < .5){ if(f[0] !== 8) f[0] = ((f[0] - 1 + sgn() + 7) % 7) + 1; }
      else if(typeof f[1] === 'string') f[1] = flip(f[1]);
      else f[1] = Math.max(0, f[1] + sgn());
      break;
    case 'REP':  f[0] = line(f[0] + sgn()); break;
  }
}

/* One decay tick for a player. Returns log events {type, html}. */
function decayPlayer(p, round){
  const rad = 1 + round * RAD_GROWTH, events = [], who = `<b>${esc(p.name)}</b>`;
  p.cards.forEach((c, idx) => {
    const base = 1 - Math.pow(0.5, 1 / OPS[c.op].hl);
    const prob = RULES.decayScale * base * (p.ranIds.has(c.id) ? 0.5 : 1.5) * rad;
    if(R() >= prob) return;
    c.integ--;
    const before = fmt(c);
    if(c.integ <= 0){
      c.flash = 'f-crumble'; c.dead = true; p.st.crumble++;
      events.push({type:'crumble', html:`${who} line ${pad(idx+1)} <code>${esc(before)}</code> crumbled to dust.`});
    } else if(R() < .7 && (mutate(c, p.cards.length), fmt(c) !== before)){
      c.flash = 'f-mut'; p.st.mut++;
      events.push({type:'mut', html:`${who} line ${pad(idx+1)} mutated: <code>${esc(before)}</code> → <code>${esc(fmt(c))}</code>`});
    } else {   // also a mutation that changed nothing (Yield keeps its move, a value already at its limit)
      c.flash = 'f-dec';
      events.push({type:'dec', html:`${who} line ${pad(idx+1)} <code>${esc(before)}</code> decayed (${c.integ}/${MAX_INTEG}).`});
    }
  });
  let lost = 0;
  for(let k = 0; k < p.focus; k++) if(R() < RULES.focusEvap) lost++;
  if(lost){ p.focus -= lost; events.push({type:'focus', html:`${who} lost ${lost} stored focus to decay.`}); }
  return events;
}

/* REPAIR runs after decay: dust cannot be repaired. */
function applyRepairs(p, ids){
  const events = [];
  for(const id of ids){
    const c = p.cards.find(x => x.id === id && !x.dead);
    if(c && (c.integ < MAX_INTEG || isMutated(c))){
      c.integ = MAX_INTEG; c.op = c.orig.op; c.f = [...c.orig.f]; c.flash = 'f-rep';
      events.push({type:'repair', html:`<b>${esc(p.name)}</b> repaired <code>${esc(fmt(c))}</code>.`});
    }
  }
  return events;
}

/* ---------- seeded randomness & headless matches (used by the online arena) ---------- */
function mulberry32(a){
  return function(){
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashSeed(str){
  let h = 2166136261 >>> 0;
  for(const ch of String(str)){ h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const plain = html => String(html).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/* Plays one full game without any UI. Same rules and order as the in-browser battle.
   opts.seed makes it reproducible; opts.record keeps a round-by-round log for replays. */
function runMatch(cardsA, cardsB, opts = {}){
  const names = opts.names || ['A', 'B'];
  const prev = R;
  if(opts.seed !== undefined) R = mulberry32(hashSeed(opts.seed));
  try{
    const P = [newPlayer(names[0], false, cardsA), newPlayer(names[1], false, cardsB)];
    const log = [];
    let round = 0, winner = null, reason = '';
    while(winner === null){
      round++;
      const r = [exec(P[0], ctxFor(P[0], P[1], round)), exec(P[1], ctxFor(P[1], P[0], round))];
      for(const i of [0, 1]){
        const p = P[i], t = r[i].trace.length;
        p.life -= r[i].cost; p.regs = r[i].regs; p.ranIds = r[i].executed; p.st.think += r[i].cost;
      }
      const rec = opts.record ? {round, steps:r.map(x => x.trace.length), out:r.map(x => x.out ? x.out.move : 0),
                                  why:r.map(x => x.out ? '' : x.reason), pw:[0, 0], dmg:[0, 0], heal:[0, 0], notes:[], events:[]} : null;
      const died = [0, 1].filter(i => r[i].died);
      const o = r.map(x => x.out ? {...x.out} : {move:0, raw:0});
      const yields = [0, 1].filter(i => o[i].move === 8);
      if(died.length){
        winner = died.length === 2 ? -1 : 1 - died[0]; reason = 'thought itself to death';
      } else if(yields.length){
        yields.forEach(i => { P[i].life = Math.ceil(P[i].life / 2); });
        winner = yields.length === 2 ? -1 : 1 - yields[0]; reason = 'yielded';
      } else {
        const res = resolve(P, o);
        const ev = [...decayPlayer(P[0], round), ...decayPlayer(P[1], round), ...applyRepairs(P[0], r[0].repairs), ...applyRepairs(P[1], r[1].repairs)];
        P.forEach(p => { p.cards = p.cards.filter(c => !c.dead); });
        if(rec) Object.assign(rec, {pw:res.pw, dmg:res.dmg, heal:res.heal, notes:res.notes, events:ev.map(e => ({type:e.type, text:plain(e.html)}))});
        const dead = [0, 1].filter(i => P[i].life <= 0);
        if(dead.length){ winner = dead.length === 2 ? -1 : 1 - dead[0]; reason = 'reduced to 0 life'; }
        else if(round >= MAX_ROUNDS){ winner = P[0].life === P[1].life ? -1 : (P[0].life > P[1].life ? 0 : 1); reason = 'round limit'; }
      }
      if(rec){ rec.life = P.map(p => Math.max(0, p.life)); log.push(rec); }
    }
    return {winner, reason, rounds:round, life:P.map(p => Math.max(0, p.life)), stats:P.map(p => ({...p.st})), log:opts.record ? log : undefined};
  } finally { R = prev; }
}

/* Lets Node (the arena server) load this same file. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports){
  module.exports = {RULES, setRules, thinkCost, START_LIFE, CAP, STEP_LIMIT, MAX_ROUNDS, MAX_CARDS, MAX_INTEG, FOCUS_MAX, RAD_GROWTH, FOCUS_EVAP,
    MOVES, VARS, VAR_DESC, CONDS, CATS, OPS, PRESETS, mk, clone, fmt, pad, esc, plain, isMutated,
    newPlayer, exec, resolve, decayPlayer, applyRepairs, runMatch, useRng, hashSeed, mulberry32};
}
