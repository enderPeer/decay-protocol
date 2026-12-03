/* ============================================================
   ZONE COMBAT — the card game, running live in the open world.
   A program compiles into a fighter: every OUT card is a limb
   that IS an ability, every other card a passive. The engine's
   own interpreter keeps running as the fighter's kernel: each
   cycle it reads the fight, primes a move, charges life for
   thinking, and radioactive decay rewrites the cards — and with
   them the body and its abilities.
   This file owns everything that moves or gets hit: physics, the
   move state machines, hit resolution, needles, arena duels and
   the AI, which simply acts on what its own program primed.
   Line numbers in kits, intents and events are 0-based card
   indices, like the engine's trace (shown as line index + 1).
   No DOM access in here; Node can load it for tests.
   ============================================================ */
const ZCombat = (() => {
  /* ---------- tuning: seconds and metres ---------- */
  const C = Object.freeze({
    CYCLE:2, GRAVITY:24, WALK:6, SPRINT:9.5, JUMP_V:9,
    SENSOR:24, SENSOR_EYE:6,
    HURT_ENGAGE:4,            // a hit keeps a fighter engaged this long
    OUT_OF_COMBAT:5,          // not engaged for this long: out of combat (regen, no kernel)
    REGEN:1.5, FOCUS_EVAP:6,  // out of combat: life per second, and one focus point lost every 6 s
    LEASH:70, LEASH_HOME:6, LEASH_REGEN:15, WANDER:25,
    STRIKE_WINDUP:.16, STRIKE_ACTIVE:.1, STRIKE_RECOVER:.22, CHAIN_RESET:.9, BUFFER:.25,
    STRIKE_ARC:110, GUARD_ARC:120, REACH:1, REACH_POWER:.08, KNOCKBACK:4,
    GUARD_RAISE:.08, GUARD_SPEED:.45,
    FEINT_DIST:6, FEINT_POWER:.25, FEINT_DASH:.22, FEINT_RECOVER:.25, FEINT_CD:1.2, FEINT_REACH:.5,
    COUNTER_WINDOW:.4, COUNTER_THREAT:.1, COUNTER_RECOVER:.35, COUNTER_CD:1,
    FOCUS_RAISE:.12, FOCUS_SPEED:.3, FOCUS_TAKEN:1.5,
    HEAL_CAST:.35, HEAL_CD:2,
    DRAIN_CAST:.12, DRAIN_CD:1.4, NEEDLE_SPEED:30, NEEDLE_RANGE:24, NEEDLE_RADIUS:.35, NEEDLE_TURN:2,
    YIELD_CAST:1.5, YIELD_DESPAWN:3,
    STAGGER_DMG:12, STAGGER:.35,
    SYNC:1.5, CRIT:1.5,
    STEP:1 / 60, MAX_DT:.25,  // physics sub-step, and the most one update may simulate
  });
  const MOVE_KEYS = Object.freeze({1:'LMB', 2:'RMB', 3:'Q', 4:'E', 5:'F', 6:'C', 7:'R', 8:'X'});
  const STATE_OF = ['idle', 'strike', 'guard', 'feint', 'counter', 'focus', 'heal', 'drain', 'yielding'];
  const COOLDOWN = [0, 0, 0, C.FEINT_CD, C.COUNTER_CD, 0, C.HEAL_CD, C.DRAIN_CD, 0];
  const STRIKE_COS = Math.cos(C.STRIKE_ARC / 2 * Math.PI / 180), GUARD_COS = Math.cos(C.GUARD_ARC / 2 * Math.PI / 180);
  const STEEP = Math.cos(50 * Math.PI / 180);   // ground steeper than 50° cannot be walked up
  const NEEDLE_COLOR = ZM.hex(MOVES[7].color);

  const clamp = ZM.clamp, lerp = ZM.lerp;
  const rand = () => R();                        // engine.js's generator, so a seeded useRng replays the Zone too
  const isReg = v => v === 'A' || v === 'B';
  const fin = (v, d = 0) => Number.isFinite(v) ? v : d;
  const held = m => m === 2 || m === 5;          // Guard and Focus are held; every other move is pressed
  const emit = (sim, e) => { sim.events.push(e); return e; };

  /* ---------- compile: program → kit ---------- */
  const EYE_PERK = {FOE_LAST:'Intent reader', MY_LAST:'Intent reader', FOE_LIFE:'Crosshair', MY_LIFE:'Heartbeat', MY_FOCUS:'Focus lens',
                    FOE_FOCUS:'Focus lens', FOE_POW:'Threat sense', ROUND:'Clockwork', RAND:'Dice'};
  const PERK_TEXT = {
    'Intent reader':'See which move an enemy has primed.',
    'Crosshair':'+15% damage against targets below half life (up to +45%).',
    'Heartbeat':'Double life regeneration out of combat, and +1 life every kernel cycle while below a quarter of your life.',
    'Focus lens':'+30% focus gained while channelling (up to +90%).',
    'Threat sense':'Counter windows stay open 0.1 s longer and Guard absorbs 1 more (up to 3 eyes).',
    'Clockwork':'−10% on every cooldown (up to −40%).',
    'Dice':'+12% chance of a critical hit for ×1.5 damage (up to 48%).',
  };
  const PUPIL = {beat:'beating pupil', cross:'crosshair pupil', gem:'gem pupil', ring:'ring pupil', clock:'clock hand',
                 scan:'scanning slit', slit:'slit pupil', twin:'twin pupils', dice:'dice pupils'};
  const WEAPON = ['Stub', 'Strike claw', 'Guard shield', 'Feint sickle', 'Counter mirror', 'Focus crystal', 'Heal pod', 'Drain needle', 'Yield flag'];
  const MOVE_TEXT = ['',
    'A melee swing at foes in front of you.',
    'Blocks Strikes and Drains from the front while held.',
    'A dash through a foe that slips past Guard and Counter, but a Strike reads it.',
    'A short window that reflects a Strike or Drain back at its owner.',
    'Stores focus while held; you take +50% damage meanwhile.',
    'Turns stored focus into life.',
    'A homing needle that heals you for half the damage it deals.',
    'A 1.5 s channel: you escape to the Lab, a specimen surrenders.'];

  function abilityAmount(m, p){
    switch(m){
      case 1: case 3: return `${p} damage`;
      case 2: return `absorbs ${2 * p}`;
      case 4: return `reflects +${p}`;
      case 5: return `+${Math.min(p, CAP)} focus per cycle`;
      case 6: return `up to ${p} life from focus`;
      case 7: { const d = Math.ceil(p / 2); return `${d} damage, heals ${Math.ceil(d * RULES.drainHeal)}`; }
    }
    return 'leave the fight';
  }

  /* One row of the compile screen: what this card grew into and what it does in a fight. */
  function reportRow(c, line, kit, spikes){
    const f = c.f || [], op = OPS[c.op];
    const row = {line, op:c.op, text:fmt(c), kind:CR_KIND[c.op] || 'core', element:'', ability:'', detail:'', key:null,
                 color:op ? CATS[op.cat].color : '#8c9184'};
    const s = n => n === 1 ? '' : 's';
    switch(c.op){
      case 'OUT': {
        const limb = kit.limbs.find(l => l.cardId === c.id);
        if(!limb){ row.element = 'Limb stub'; row.ability = 'None'; row.detail = 'This OUT card names no move, so it does nothing.'; break; }
        const m = limb.move, M = MOVES[m], n = kit.byMove[m].length, reg = isReg(limb.power), p = reg ? 0 : limb.power;
        const talons = reg ? 2 : 1 + Math.floor(p / 4);
        row.element = m === 1 ? `Strike claw (${talons} talon${s(talons)}${reg ? ', pulsing' : ''})` : WEAPON[m] + (reg ? ' (pulsing)' : '');
        row.ability = `${M.name} · ${reg && m !== 8 ? `power from register ${limb.power}` : abilityAmount(m, p)}`;
        const d = [`${limb.key}.`];
        if(n > 1) d.push(held(m) ? `The strongest of your ${n} ${M.name} limbs is used.` : `Part of a ${n}-limb ${M.name} chain.`);
        d.push(MOVE_TEXT[m]);
        if(reg && m !== 8) d.push(`Its power is read from register ${limb.power} when used.`);
        else if(p > CAP && m === 5) d.push(`Focus stores at most ${CAP} per cycle.`);
        else if(p > CAP && m !== 6 && m !== 8) d.push(`Power above ${CAP} costs ${p - CAP} stored focus.`);
        row.detail = d.join(' '); row.key = limb.key; row.color = M.color;
        break;
      }
      case 'LOAD': {
        const [col, pupil] = CR_EYE[f[1]] || ['#e5a336', 'beat'], perk = EYE_PERK[f[1]];
        row.element = `Sensor eye (${f[0] === 'B' ? 'narrow, ' : ''}${PUPIL[pupil] || 'pupil'})`;
        row.ability = perk || 'Sensor';
        row.detail = `${perk ? PERK_TEXT[perk] + ' ' : ''}+${C.SENSOR_EYE} m sensor range.`;
        row.color = col;
        break;
      }
      case 'SET':
        row.element = `Core plate (holds ${f[1]})`; row.ability = '+4 max life'; row.detail = 'Every core plate adds 4 max life.';
        break;
      case 'ADD': case 'SUB': {
        const n = isReg(f[1]) ? 0 : Math.max(0, Math.floor(+f[1] || 0));
        if(isReg(f[1])){
          row.element = 'Core plate with a conduit'; row.ability = '+4 max life';
          row.detail = `A conduit that ${c.op === 'ADD' ? 'adds' : 'subtracts'} register ${f[1]}: it only gives the core's 4 max life.`;
        } else if(!n){
          row.element = 'Core plate'; row.ability = '+4 max life'; row.detail = `It ${c.op === 'ADD' ? 'adds' : 'takes'} 0, so it grows nothing. Every core plate adds 4 max life.`;
        } else if(c.op === 'ADD'){
          row.element = `Core plate with ${n} spike${s(n)}`; row.ability = 'Thorns';
          row.detail = `+4 max life. A Strike that hits you costs the attacker 1 life per 3 spikes (${Math.min(12, spikes)} spike${s(Math.min(12, spikes))} in all, up to 12: −${kit.thorns} life).`;
        } else {
          row.element = `Core plate with ${n} vent${s(n)}`; row.ability = `Vents · +${3 * n}% speed`;
          row.detail = '+4 max life. Every vent adds 3% move speed (up to +24% in all).';
        }
        break;
      }
      case 'SWAP':
        row.element = 'Core plate with a gyro ring'; row.ability = 'Stabilizer'; row.detail = '+4 max life. You suffer no knockback and no stagger.';
        break;
      case 'JIF': {
        const cond = String(f[0]), shape = cond === '==' ? 'twin tips' : cond === '!=' ? 'forked tips' : cond[0] === '<' ? 'bent back' : 'bent forward';
        row.element = `Feeler (${shape}, reaching line ${pad(f[1])})`; row.ability = 'Reflex';
        row.detail = '6% chance to dodge a Strike, Feint or Drain hit on instinct (up to 30% with 5 feelers).';
        break;
      }
      case 'JMP':
        row.element = `Tail segment (${(f[0] | 0) <= line + 1 ? 'curls back' : 'reaches ahead'})`; row.ability = 'Air jump';
        row.detail = '+1 air jump (up to 3) and +8% jump height.';
        break;
      case 'REP':
        row.element = `Repair drone (tends line ${pad(f[0])})`; row.ability = 'Repair';
        row.detail = `When this line runs, line ${pad(f[0])} is restored to its original form. Heals 1 life every kernel cycle in combat.`;
        break;
    }
    return row;
  }

  /* Cards → kit: abilities from the OUT limbs, passives and stats from everything else. */
  function compile(cards){
    cards = Array.isArray(cards) ? cards : [];
    const kit = {maxLife:START_LIFE, walk:C.WALK, sprint:C.SPRINT, jumpV:C.JUMP_V, airJumps:0, sensorRange:C.SENSOR,
      reflex:0, thorns:0, stabilizer:false, cdMul:1, crit:0, crosshair:0, focusMul:1, threat:0, heartbeat:false, intentReader:false,
      limbs:[], byMove:{1:[], 2:[], 3:[], 4:[], 5:[], 6:[], 7:[], 8:[]},
      eyes:[], cores:[], feelers:[], tails:[], drones:[], report:[], summary:null};
    const perks = {}, num = v => Math.max(0, Math.floor(+v || 0));
    let spikes = 0, vents = 0;
    cards.forEach((c, line) => {
      const f = c.f || [];
      switch(c.op){
        case 'OUT': {
          const move = f[0] | 0;
          if(move < 1 || move > 8) break;
          const limb = {cardId:c.id, line, move, power:isReg(f[1]) ? f[1] : num(f[1]), key:MOVE_KEYS[move]};
          kit.limbs.push(limb); kit.byMove[move].push(limb);
          break;
        }
        case 'LOAD': {
          const perk = EYE_PERK[f[1]] || null;
          kit.eyes.push({cardId:c.id, line, fact:f[1], perk});
          if(perk) perks[perk] = (perks[perk] || 0) + 1;
          break;
        }
        case 'JIF': kit.feelers.push({cardId:c.id, line, cond:f[0], target:(f[1] | 0) - 1}); break;
        case 'JMP': kit.tails.push({cardId:c.id, line, target:(f[0] | 0) - 1}); break;
        case 'REP': kit.drones.push({cardId:c.id, line, target:(f[0] | 0) - 1}); break;
        default: {   // SET, ADD, SUB, SWAP: a core plate
          const reg = isReg(f[1]);
          const kind = c.op === 'SWAP' ? 'gyro' : c.op === 'SET' ? 'plate' : reg ? 'conduit' : c.op === 'ADD' ? 'spikes' : 'vents';
          const n = kind === 'plate' ? (+f[1] || 0) : kind === 'spikes' || kind === 'vents' ? num(f[1]) : 0;
          kit.cores.push({cardId:c.id, line, op:c.op, kind, n});
          if(kind === 'spikes') spikes += n;
          else if(kind === 'vents') vents += n;
          else if(kind === 'gyro') kit.stabilizer = true;
        }
      }
    });
    const count = k => perks[k] || 0, speed = 1 + Math.min(.24, .03 * vents);
    kit.maxLife = START_LIFE + 4 * kit.cores.length;
    kit.thorns = Math.floor(Math.min(12, spikes) / 3);
    kit.walk = C.WALK * speed; kit.sprint = C.SPRINT * speed;
    kit.airJumps = Math.min(3, kit.tails.length);
    kit.jumpV = C.JUMP_V * Math.sqrt(1 + .08 * kit.tails.length);   // jump height grows with v², so +8% height per segment
    kit.sensorRange = C.SENSOR + C.SENSOR_EYE * kit.eyes.length;
    kit.reflex = Math.min(.3, .06 * kit.feelers.length);
    kit.intentReader = count('Intent reader') > 0;
    kit.crosshair = Math.min(.45, .15 * count('Crosshair'));
    kit.heartbeat = count('Heartbeat') > 0;
    kit.focusMul = 1 + Math.min(.9, .3 * count('Focus lens'));
    kit.threat = Math.min(3, count('Threat sense'));
    kit.cdMul = 1 - Math.min(.4, .1 * count('Clockwork'));
    kit.crit = Math.min(.48, .12 * count('Dice'));
    kit.report = cards.map((c, line) => reportRow(c, line, kit, spikes));
    kit.summary = {cards:cards.length, limbs:kit.limbs.length, eyes:kit.eyes.length, cores:kit.cores.length,
                   feelers:kit.feelers.length, tails:kit.tails.length, drones:kit.drones.length};
    return kit;
  }

  /* ---------- fighters ---------- */
  /* Body size: the body module's own measurement when it is loaded, so hits and collisions match what is
     drawn; otherwise a formula with the same ranges (bigger programs grow bigger bodies). */
  function measure(cards){
    if(typeof ZBody !== 'undefined' && ZBody && typeof ZBody.measure === 'function'){
      const m = ZBody.measure(cards);
      if(m && m.radius > 0 && m.height > 0 && Number.isFinite(m.radius + m.height))
        return {radius:clamp(m.radius, .3, 2.5), height:clamp(m.height, .8, 6), hover:clamp(fin(m.hover, .35), 0, 2)};
    }
    const n = clamp(cards.length / MAX_CARDS, 0, 1);
    return {radius:clamp(.6 + .8 * Math.sqrt(n), .6, 1.4), height:clamp(1.8 + 1.6 * n, 1.8, 3.4), hover:.3 + .15 * n};
  }

  /* AI skill by tier 1..5: reaction delay, aim error, strafing, turn rate; tier 3+ also plays the mind games. */
  function newAI(tier){
    const k = (tier - 1) / 4;
    return {react:lerp(.45, .1, k), aimErr:lerp(.22, .02, k), strafe:lerp(.15, .6, k), turn:lerp(6, 14, k), smart:tier >= 3,
      mx:0, mz:0, sprint:false, faceYaw:null, holdGuard:false, holdFocus:false, jump:false,
      pend:0, pendT:0, intent:null, aggro:null, leash:false, strafeDir:1, strafeT:0,
      wpX:0, wpZ:0, wpOn:false, wpT:0, waitT:0, chkT:0, chkX:0, chkZ:0, detourT:0, detourSide:1,
      counterWait:0, backT:0, twitchT:0, twX:0, twZ:0, twT:0};
  }
  // Runtime bookkeeping that is not part of the fighter contract.
  const newSys = () => ({kb:[0, 0], buf:0, bufT:0, jumpBuf:0, coyote:0, outT:C.OUT_OF_COMBAT, focusAcc:0, evapT:0,
    used:new Set(), usedMove:false, strikeT:99, staggerT:0, despawnT:0, removed:false, lastFoe:null, autoT:0, heldGuard:false, heldFocus:false,
    ctx:{MY_LIFE:0, FOE_LIFE:0, MY_FOCUS:0, FOE_FOCUS:0, ROUND:0, FOE_LAST:0, FOE_POW:0, MY_LAST:0, RAND:0}});
  const vec3 = (a, d) => [fin(a && a[0], d[0]), fin(a && a[1], d[1]), fin(a && a[2], d[2])];
  /* A source line the engine can run without throwing: a real op (OPS.constructor is no card), an OUT that names
     a move (fmt indexes MOVES with it), and IF/JUMP targets that are whole numbers (exec computes pc from them). */
  function runnable(a){
    if(!Array.isArray(a) || typeof a[0] !== 'string' || !Object.prototype.hasOwnProperty.call(OPS, a[0])) return false;
    switch(a[0]){
      case 'OUT': return Number.isInteger(a[1]) && a[1] >= 0 && a[1] < MOVES.length;
      case 'JIF': return Number.isInteger(a[2]);
      case 'JMP': return Number.isInteger(a[1]);
    }
    return true;
  }

  let nextId = 1;
  function createFighter(o = {}){
    const src = Array.isArray(o.source) ? o.source : Array.isArray(o.cards) ? o.cards.filter(Boolean).map(c => [c.op, ...(c.f || [])]) : [];
    const source = src.filter(runnable).map(a => a.slice());
    const cards = source.map(a => mk(...a)), nm = crName(cards), isPlayer = !!o.isPlayer;
    const tier = clamp(Math.round(fin(o.tier, 3)), 1, 5), pos = vec3(o.pos, [0, 0, 0]), yaw = ZM.wrap(fin(o.yaw));
    const f = {
      id:nextId++, name:o.name || nm.name, cls:nm.cls, progName:o.progName || (isPlayer ? 'Your program' : 'Program'),
      presetKey:o.presetKey || null, team:o.team || (isPlayer ? 'player' : 'wild'), isPlayer, tier,
      source, prog:null, kit:null, maxLife:START_LIFE,
      pos, vel:[0, 0, 0], yaw, onGround:false, jumpsLeft:0,
      radius:1, height:2.4, hover:.35, home:vec3(o.home, pos),
      state:'idle', phase:null, stateT:0, action:null,
      cooldowns:new Float32Array(9), chain:new Int8Array(9),
      target:null, lockTarget:null, engaged:false, lastHurtT:-1e9,
      intent:null, kernel:{t:C.CYCLE, cycle:0, trace:[], cost:0, out:null, reason:''},
      autopilot:false, alive:true, defeated:false, cardsVersion:0,
      ctrl:{mx:0, mz:0, sprint:false, jump:false, aimYaw:yaw, aimPitch:0, guard:false, focus:false},
      stats:{dealt:0, taken:0, kills:0}, duel:null, hurtT:1e9,
      ai:newAI(tier), sys:newSys(),
    };
    boot(f, cards);
    return f;
  }
  /* A freshly compiled program at full life: a new fighter, a respawn and a repair bay all start here. */
  function boot(f, cards){
    f.prog = newPlayer(f.progName, f.isPlayer, cards);
    refit(f);
    f.prog.life = f.maxLife;
  }
  /* (Re)compile the kit and resize the body after the cards changed. */
  function refit(f){
    const cards = f.prog.cards;
    f.kit = compile(cards);
    f.maxLife = f.kit.maxLife;
    if(f.prog.life > f.maxLife) f.prog.life = f.maxLife;
    const m = measure(cards);
    f.radius = m.radius; f.height = m.height; f.hover = m.hover;
    for(let mv = 1; mv <= 8; mv++){ const n = f.kit.byMove[mv].length; f.chain[mv] = n ? f.chain[mv] % n : 0; }
    f.cls = crName(cards).cls;
    f.cardsVersion++;
  }
  const fresh = f => f.source.map(a => mk(...a));

  /* Clears everything a fight leaves behind: actions, timers, targets, the kernel's state. */
  function calm(f){
    stopAction(f);
    f.state = 'idle'; f.phase = null; f.stateT = 0;
    f.cooldowns.fill(0); f.chain.fill(0);
    f.target = null; f.engaged = false; f.lastHurtT = -1e9; f.intent = null;
    Object.assign(f.kernel, {t:C.CYCLE, cycle:0, trace:[], cost:0, out:null, reason:''});
    const s = f.sys;
    s.kb[0] = s.kb[1] = 0; s.buf = s.bufT = s.jumpBuf = s.focusAcc = s.evapT = s.staggerT = s.despawnT = 0;
    s.outT = C.OUT_OF_COMBAT; s.used.clear(); s.usedMove = false; s.strikeT = 99; s.lastFoe = null;
    const ai = f.ai;
    ai.pend = 0; ai.intent = null; ai.aggro = null; ai.leash = false; ai.wpOn = false; ai.waitT = 0; ai.holdGuard = ai.holdFocus = false;
  }

  /* ---------- the simulation ---------- */
  function createSim(world){ return {world:world || null, fighters:[], projectiles:[], events:[], time:0, duels:[]}; }

  function add(sim, f){
    if(!sim || !f) return f;
    if(!sim.fighters.includes(f)) sim.fighters.push(f);
    f.sys.removed = false;
    settle(sim, f);
    return f;
  }
  // Puts a fighter that starts on (or just under) the ground onto it.
  function settle(sim, f){
    const w = sim.world;
    if(!w || typeof w.height !== 'function') return;
    const h = w.height(f.pos[0], f.pos[2]);
    if(Number.isFinite(h) && f.pos[1] <= h + .05){ f.pos[1] = h; f.vel[1] = 0; f.onGround = true; f.jumpsLeft = f.kit.airJumps; }
  }

  /* Takes a fighter out of the sim and lets go of every reference to it. */
  function remove(sim, f){
    if(!sim || !f) return;
    const i = sim.fighters.indexOf(f);
    if(i >= 0) sim.fighters.splice(i, 1);
    f.sys.removed = true;
    forget(sim, f);
    leaveDuel(sim, f);
  }
  function forget(sim, f){
    for(const g of sim.fighters){
      if(g.target === f) g.target = null;
      if(g.lockTarget === f) g.lockTarget = null;
      if(g.ai.aggro === f) g.ai.aggro = null;
      if(g.sys.lastFoe === f) g.sys.lastFoe = null;
    }
    for(const p of sim.projectiles) if(p.target === f) p.target = null;
  }

  /* Respawn: the original program, full life, a clean slate, at pos. */
  function reset(sim, f, pos, yaw){
    if(!f) return;
    if(sim){ leaveDuel(sim, f); forget(sim, f); }
    calm(f);
    boot(f, fresh(f));
    f.pos[0] = fin(pos && pos[0], f.home[0]); f.pos[1] = fin(pos && pos[1], f.home[1]); f.pos[2] = fin(pos && pos[2], f.home[2]);
    f.vel.fill(0); f.yaw = ZM.wrap(fin(yaw, f.yaw)); f.ctrl.aimYaw = f.yaw;
    f.onGround = false; f.jumpsLeft = 0; f.lockTarget = null;
    f.alive = true; f.defeated = false; f.hurtT = 1e9;
    f.stats.dealt = f.stats.taken = f.stats.kills = 0;
    if(sim){ settle(sim, f); emit(sim, {type:'recompile', who:f}); }
  }

  /* Repair bay: the original program and full life, where the fighter stands. Stored focus and the
     program's statistics carry over; the kernel primes again on its next cycle. */
  function repair(sim, f){
    if(!f || !f.alive || f.defeated) return;
    const old = f.prog;
    stopAction(f);
    boot(f, fresh(f));
    f.prog.focus = old.focus; f.prog.st = old.st;
    f.intent = null;
    if(sim) emit(sim, {type:'recompile', who:f});
  }

  /* ---------- hostility and arena duels ---------- */
  /* Players fight everything else; wild specimens and champions never fight each other — except two
     fighters that share an arena duel, whatever their teams. */
  function hostile(a, b){
    if(!a || !b || a === b) return false;
    if(a.duel != null && a.duel === b.duel) return true;
    return (a.team === 'player') !== (b.team === 'player');
  }
  // Hostile, alive, in the sim, and on the same side of every arena barrier.
  const canFight = (a, b) => hostile(a, b) && b.alive && !b.defeated && !b.sys.removed && a.duel === b.duel;

  function startDuel(sim, a, b, arena){
    if(!sim || !a || !b || !arena) return null;
    leaveDuel(sim, a); leaveDuel(sim, b); endDuel(sim, arena.id);
    const d = {id:arena.id, arena, a, b};
    sim.duels.push(d);
    a.duel = b.duel = arena.id;
    for(const f of [a, b]){ f.ai.leash = false; f.ai.aggro = null; f.target = f === a ? b : a; }
    return d;
  }
  function endDuel(sim, arenaId){
    if(!sim) return;
    const k = sim.duels.findIndex(d => d.id === arenaId);
    if(k >= 0) endDuelAt(sim, k);
  }
  function endDuelAt(sim, k){
    const d = sim.duels[k];
    sim.duels.splice(k, 1);
    if(d.a.duel === d.id) d.a.duel = null;
    if(d.b.duel === d.id) d.b.duel = null;
  }
  // A duel ends as soon as one side falls or yields; the barrier must not hold the other side.
  function leaveDuel(sim, f){
    for(let k = sim.duels.length - 1; k >= 0; k--) if(sim.duels[k].a === f || sim.duels[k].b === f) endDuelAt(sim, k);
  }
  function duelFoe(sim, f){
    for(const d of sim.duels) if(d.id === f.duel){ const o = d.a === f ? d.b : d.a; return canFight(f, o) ? o : null; }
    return null;
  }

  /* ---------- the kernel: the program runs live ---------- */
  const standing = f => f.alive && !f.defeated;
  const distXZ = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]);

  function kernelClock(sim, f, dt){
    const k = f.kernel;
    if((k.t -= dt) > 0) return;
    k.t = Math.max(k.t + C.CYCLE, dt);
    tick(sim, f);
  }

  /* One kernel cycle, in the card game's order: think and pay for it, prime a move, decay, repair. */
  function tick(sim, f){
    const p = f.prog, k = f.kernel, s = f.sys, foe = f.target;
    // The cycle that just ended used no move at all: that was a Stall, exactly as in the card game.
    if(!s.usedMove){ p.lastMove = 0; p.lastPow = 0; }
    k.cycle++;
    const ctx = s.ctx;
    ctx.MY_LIFE = Math.ceil(p.life); ctx.FOE_LIFE = foe ? Math.ceil(Math.max(0, foe.prog.life)) : 0;
    ctx.MY_FOCUS = Math.floor(p.focus); ctx.FOE_FOCUS = foe ? Math.floor(foe.prog.focus) : 0;
    ctx.ROUND = k.cycle; ctx.FOE_LAST = foe ? foe.prog.lastMove : 0; ctx.FOE_POW = foe ? foe.prog.lastPow : 0;
    ctx.MY_LAST = p.lastMove; ctx.RAND = rnd(10);
    const r = exec(p, ctx);
    p.regs = r.regs; p.life -= r.cost; p.st.think += r.cost;
    k.trace = r.trace; k.cost = r.cost; k.out = r.out; k.reason = r.reason;
    const last = r.trace.length ? r.trace[r.trace.length - 1] : -1, card = r.out ? p.cards[last] : null;
    f.intent = r.out ? {move:r.out.move, raw:r.out.raw, line:last, cardId:card ? card.id : null, reason:''}
                     : {move:0, raw:0, line:-1, cardId:null, reason:r.reason};
    const traceIds = r.trace.map(i => p.cards[i].id);
    // Lines that ran decay slower (engine rule); so do the limbs used since the last cycle.
    for(const id of s.used) r.executed.add(id);
    p.ranIds = r.executed; s.used.clear(); s.usedMove = false;
    if(r.died){ kernelEvent(sim, f, r, traceIds); die(sim, f, null, 'thought itself to death'); return; }

    // Radioactive decay, then REPAIR (dust cannot be repaired), then the dust falls off.
    const ev = decayPlayer(p, k.cycle).concat(applyRepairs(p, r.repairs));
    if(ev.length) emit(sim, {type:'decay', who:f, list:ev.map(e => ({type:e.type, html:e.html, text:plain(e.html)}))});
    let changed = ev.some(e => e.type === 'mut' || e.type === 'repair');
    if(p.cards.some(c => c.dead)){
      emit(sim, {type:'crumble', who:f, cardIds:p.cards.filter(c => c.dead).map(c => c.id)});
      p.cards = p.cards.filter(c => !c.dead);
      changed = true;
    }
    if(changed){ refit(f); emit(sim, {type:'recompile', who:f}); }
    if(f.intent.cardId != null) f.intent.line = p.cards.findIndex(c => c.id === f.intent.cardId);

    if(f.kit.drones.length) heal(sim, f, f.kit.drones.length, 'drone');
    if(f.kit.heartbeat && p.life < f.maxLife * .25) heal(sim, f, 1, 'heartbeat');
    kernelEvent(sim, f, r, traceIds);
  }
  const kernelEvent = (sim, f, r, traceIds) => emit(sim, {type:'kernel', who:f, cycle:f.kernel.cycle, trace:r.trace, out:r.out,
    reason:r.reason, cost:r.cost, intent:f.intent, traceIds});

  /* ---------- senses: targets and engagement ---------- */
  function sense(sim, f, dt){
    const s = f.sys, ai = f.ai;
    if(!standing(f)){ f.engaged = false; f.target = null; return; }
    if(f.lockTarget && !canFight(f, f.lockTarget)) f.lockTarget = null;
    if(ai.aggro && !canFight(f, ai.aggro)) ai.aggro = null;
    f.target = f.duel != null ? duelFoe(sim, f) : ai.leash ? null : f.isPlayer ? playerTarget(sim, f, dt) : aiTarget(sim, f);
    const hurt = sim.time - f.lastHurtT < C.HURT_ENGAGE;
    const eng = f.duel != null || (!ai.leash && (hurt || (f.isPlayer ? threatened(sim, f) : !!f.target)));
    if(eng !== f.engaged) setEngaged(sim, f, eng);
    if(f.target) s.lastFoe = f.target;
    if(eng){ s.outT = 0; s.evapT = 0; return; }
    if((s.outT += dt) < C.OUT_OF_COMBAT) return;
    // Out of combat: the kernel rests, life regenerates, stored focus slowly evaporates.
    if(s.outT - dt < C.OUT_OF_COMBAT) rest(f);
    const p = f.prog;
    if(p.life < f.maxLife) p.life = Math.min(f.maxLife, p.life + C.REGEN * (f.kit.heartbeat ? 2 : 1) * dt);
    if(p.focus > 0 && (s.evapT += dt) >= C.FOCUS_EVAP){ s.evapT -= C.FOCUS_EVAP; p.focus--; }
  }
  // Leaving combat: nothing stays primed, and the next fight starts like a new game (no last move to read).
  function rest(f){
    f.intent = null; f.prog.lastMove = f.prog.lastPow = 0;
    f.sys.used.clear(); f.sys.usedMove = false;
  }
  function setEngaged(sim, f, on){
    f.engaged = on;
    if(!on){ emit(sim, {type:'disengage', who:f, foe:f.sys.lastFoe}); return; }
    // A new fight (not a short break in the same one): the cycle count starts over and the first thought comes quickly.
    if(f.sys.outT >= C.OUT_OF_COMBAT){ f.kernel.cycle = 0; f.kernel.t = .3 + .4 * rand(); }
    emit(sim, {type:'engage', who:f, foe:f.target || f.ai.aggro || null});
  }
  /* The player is in combat while something within sensor range is after it. A specimen that has not
     noticed you does not count: every LOAD eye widens the sensor range, and an eye-heavy program would
     otherwise pay thinking cost and decay just for walking past. Champions waiting in their ring only
     fight when challenged. */
  function threatened(sim, f){
    const r = f.kit.sensorRange;
    for(const g of sim.fighters) if(canFight(f, g) && g.target === f && distXZ(f, g) <= r) return true;
    return false;
  }
  function aiTarget(sim, f){
    const ai = f.ai, cur = f.target;
    if(ai.aggro) return ai.aggro;                // whoever hit it last has its attention, until the leash snaps
    if(cur && canFight(f, cur) && distXZ(f, cur) <= f.kit.sensorRange * 1.3) return cur;
    if(f.team !== 'wild') return null;           // champions wait to be challenged (or hit)
    let best = null, bd = f.kit.sensorRange;
    for(const g of sim.fighters){ if(!canFight(f, g)) continue; const d = distXZ(f, g); if(d <= bd){ bd = d; best = g; } }
    return best;
  }
  /* The player's lock-on target, else the hostile nearest to where the player aims. Re-picked a few
     times a second, and only for a clearly better one, so the target frame does not flicker. */
  // Distance, tripled for a foe straight behind the aim (fx, fz): lower is a better pick.
  function aimScore(f, g, fx, fz){
    const dx = g.pos[0] - f.pos[0], dz = g.pos[2] - f.pos[2], d = Math.hypot(dx, dz);
    return d * (2 - (dx * fx + dz * fz) / (d || 1));
  }
  function playerTarget(sim, f, dt){
    if(f.lockTarget) return f.lockTarget;
    const s = f.sys, r = f.kit.sensorRange, cur = f.target && canFight(f, f.target) && distXZ(f, f.target) <= r ? f.target : null;
    if(cur && (s.autoT -= dt) > 0) return cur;
    s.autoT = .25;
    const ay = fin(f.ctrl.aimYaw, f.yaw), fx = Math.sin(ay), fz = Math.cos(ay);   // a NaN aim must not blind the auto target
    let best = cur, bs = cur ? aimScore(f, cur, fx, fz) * .8 : Infinity;
    for(const g of sim.fighters){
      if(g === cur || !canFight(f, g) || distXZ(f, g) > r) continue;
      const sc = aimScore(f, g, fx, fz);
      if(sc < bs){ bs = sc; best = g; }
    }
    return best;
  }

  /* ---------- abilities: power, limbs, casting ---------- */
  const rawPower = (f, limb) => Math.max(0, Math.floor(fin(isReg(limb.power) ? f.prog.regs[limb.power] : limb.power)));
  // In sync with your code: the limb is the very card the kernel primed this cycle.
  const synced = (f, limb) => !!f.intent && f.intent.cardId != null && f.intent.cardId === limb.cardId && f.intent.move === limb.move;

  /* What a cast would do now, without spending anything: the same arithmetic as engine.js spendPower
     (above CAP paid from stored focus, Heal limited by focus, Focus capped), then SYNC. */
  const PV = {power:0, sync:false, focusCost:0};
  function preview(f, limb){
    const raw = rawPower(f, limb), focus = Math.max(0, Math.floor(f.prog.focus)), m = limb.move;
    let power, cost = 0;
    if(m === 6) power = cost = Math.min(raw, focus);
    else if(m === 5) power = Math.min(raw, CAP);
    else if(m === 8) power = 0;
    else { const base = Math.min(raw, CAP); cost = Math.min(raw - base, focus); power = base + cost; }
    PV.sync = synced(f, limb);
    PV.power = PV.sync ? Math.ceil(power * C.SYNC) : power;
    PV.focusCost = cost;
    return PV;
  }
  /* The HUD asks for every slot every frame: it passes its own object as `out` (filled and returned), so nothing is
     allocated per frame; without one a new object comes back. */
  function powerPreview(f, limb, out){
    const o = out && typeof out === 'object' ? out : {power:0, sync:false, focusCost:0};
    if(!f || !f.prog || !limb){ o.power = 0; o.sync = false; o.focusCost = 0; return o; }
    const p = preview(f, limb);
    o.power = p.power; o.sync = p.sync; o.focusCost = p.focusCost;
    return o;
  }

  /* The limb the next press of a move would use: Guard and Focus raise the strongest (counting SYNC),
     the others walk their chain in program order; a Strike chain starts over after a pause. */
  function limbFor(f, move){
    const list = f && f.kit && f.kit.byMove[move];
    if(!list || !list.length) return null;
    if(held(move)){
      let best = list[0], bp = -1;
      for(const l of list){ const p = preview(f, l).power; if(p > bp){ best = l; bp = p; } }
      return best;
    }
    return list[move === 1 && f.sys.strikeT > C.CHAIN_RESET ? 0 : f.chain[move] % list.length];
  }
  const cooldown = (f, move) => f && f.cooldowns && move >= 0 && move <= 8 ? Math.max(0, f.cooldowns[move]) : 0;

  /* Can this move start right now? Holds and the Yield channel give way to anything; a Strike's
     recovery can be cancelled into a Feint or Counter, a Feint's into a Strike or Counter. */
  function canStart(f, move){
    if(!standing(f) || f.state === 'stagger' || f.cooldowns[move] > 0) return false;
    const a = f.action;
    if(!a) return true;
    if(a.move === move) return false;
    switch(a.move){
      case 2: case 5: case 8: return true;
      case 1: return f.phase === 'recover' && (move === 3 || move === 4);
      case 3: return f.phase === 'recover' && (move === 1 || move === 4);
    }
    return false;
  }
  function tryCast(sim, f, move, limb, aimYaw){
    limb = limb || limbFor(f, move);
    if(!limb || !canStart(f, move)) return false;
    cast(sim, f, move, limb, aimYaw);
    return true;
  }

  function cast(sim, f, move, limb, aimYaw){
    const p = f.prog, s = f.sys;
    stopAction(f);
    let power = spendPower(p, move, rawPower(f, limb));
    const sync = synced(f, limb);
    if(sync) power = Math.ceil(power * C.SYNC);
    const a = {move, cardId:limb.cardId, line:limb.line, power, sync, t:0, dur:0, limb, yaw:f.yaw, speed:0, window:0, done:false, hits:null};
    f.action = a;
    setState(f, STATE_OF[move]);
    f.phase = 'windup';
    f.cooldowns[move] = COOLDOWN[move] * f.kit.cdMul;
    const list = f.kit.byMove[move], i = list.indexOf(limb);
    if(i >= 0) f.chain[move] = (i + 1) % list.length;
    p.lastMove = move; p.lastPow = power; s.used.add(limb.cardId); s.usedMove = true;
    switch(move){
      case 1: a.dur = C.STRIKE_WINDUP + C.STRIKE_ACTIVE + C.STRIKE_RECOVER; a.hits = []; s.strikeT = 0; break;
      case 2: a.dur = C.GUARD_RAISE; break;
      case 3: {
        // the dash goes where you steer (or where you face); the AI aims it through its target
        const c = f.ctrl, steer = Math.hypot(fin(c.mx), fin(c.mz)) > .2;
        a.yaw = aimYaw !== undefined ? aimYaw : !aiDriven(f) && steer ? Math.atan2(c.mx, c.mz) : f.yaw;
        a.dur = C.FEINT_DASH + C.FEINT_RECOVER; a.speed = (C.FEINT_DIST + C.FEINT_POWER * power) / C.FEINT_DASH;
        f.phase = 'active';
        break;
      }
      case 4: a.window = C.COUNTER_WINDOW + C.COUNTER_THREAT * f.kit.threat; a.dur = a.window + C.COUNTER_RECOVER; f.phase = 'active'; break;
      case 5: a.dur = C.FOCUS_RAISE; break;
      case 6: a.dur = C.HEAL_CAST; break;
      case 7: a.dur = C.DRAIN_CAST; if(aimYaw !== undefined) a.yaw = aimYaw; break;
      case 8: a.dur = C.YIELD_CAST; break;
    }
    emit(sim, {type:'cast', who:f, move, power, sync, cardId:limb.cardId, line:limb.line});
    return a;
  }

  /* Ends the current action without its finishing effect (a cancel, a stagger, a death). */
  function stopAction(f){
    const a = f.action;
    if(!a) return;
    if(a.move === 1) f.sys.strikeT = 0;          // the Strike chain timer runs from the end of the swing
    if(a.move === 3 && f.phase === 'active') endDash(f, a);
    f.action = null; f.phase = null;
    if(standing(f) && f.state !== 'stagger') setState(f, 'idle');
  }
  // Leaving a dash keeps walking speed, not dash speed.
  function endDash(f, a){
    const sp = Math.min(f.kit.walk, Math.hypot(f.vel[0], f.vel[2]));
    f.vel[0] = Math.sin(a.yaw) * sp; f.vel[2] = Math.cos(a.yaw) * sp;
  }
  function setState(f, st){ if(f.state !== st){ f.state = st; f.stateT = 0; } }
  const holding = (f, m) => aiDriven(f) ? (m === 2 ? f.ai.holdGuard : f.ai.holdFocus) : !!(m === 2 ? f.ctrl.guard : f.ctrl.focus);

  /* Advances the running action through its phases. */
  function updateAction(sim, f, dt){
    const a = f.action;
    if(!a) return;
    f.sys.usedMove = true;                       // a move that is still running counts as used this cycle
    a.t += dt;
    switch(a.move){
      case 1: {
        const t1 = C.STRIKE_WINDUP, t2 = t1 + C.STRIKE_ACTIVE;
        if(a.t < t1) f.phase = 'windup';
        else if(a.t < t2){ f.phase = 'active'; swing(sim, f, a); }
        else if(a.t < a.dur) f.phase = 'recover';
        else stopAction(f);
        break;
      }
      case 2: case 5:
        if(!holding(f, a.move) || !f.kit.byMove[a.move].length){ stopAction(f); break; }
        if(a.t < a.dur){ f.phase = 'windup'; break; }
        f.phase = 'hold';
        if(a.move === 5) gainFocus(sim, f, a.power / C.CYCLE * f.kit.focusMul * dt);
        break;
      case 3:                                    // the dash itself moves in physics(), which also checks what it passes through
        if(a.t < C.FEINT_DASH) break;
        if(f.phase === 'active'){ endDash(f, a); f.phase = 'recover'; }
        if(a.t >= a.dur) stopAction(f);
        break;
      case 4:
        if(f.phase === 'active' && a.t >= a.window){ a.done = true; f.phase = 'recover'; emit(sim, {type:'whiff', who:f, move:4}); }
        if(a.t >= a.dur) stopAction(f);
        break;
      case 6:
        if(a.t < a.dur) break;
        if(a.power > 0) heal(sim, f, a.power, 'heal'); else emit(sim, {type:'whiff', who:f, move:6});
        stopAction(f);
        break;
      case 7:
        if(a.t < a.dur) break;
        fireNeedle(sim, f, a);
        stopAction(f);
        break;
      case 8:
        if(a.t >= a.dur) finishYield(sim, f);
        break;
    }
  }

  function gainFocus(sim, f, amount){
    const s = f.sys, p = f.prog;
    if(p.focus >= FOCUS_MAX){ s.focusAcc = 0; return; }
    s.focusAcc += amount;
    let n = 0;
    while(s.focusAcc >= 1 && p.focus < FOCUS_MAX){ s.focusAcc -= 1; p.focus++; n++; }
    if(n) emit(sim, {type:'focus', who:f, amount:n});
  }

  /* ---------- hit resolution ---------- */
  const IP = [0, 0, 0];                          // impact point scratch
  const chestY = f => f.pos[1] + f.hover + (f.height - f.hover) * .5;
  function impact(t, fx, fz){
    const dx = fx - t.pos[0], dz = fz - t.pos[2], d = Math.hypot(dx, dz) || 1;
    IP[0] = t.pos[0] + dx / d * t.radius * .8; IP[1] = chestY(t); IP[2] = t.pos[2] + dz / d * t.radius * .8;
    return IP;
  }
  const overlapY = (a, b) => b.pos[1] < a.pos[1] + a.height && a.pos[1] < b.pos[1] + b.height;
  // Is the point (x, z) inside f's frontal arc (cosine of the half-angle)?
  function facing(f, x, z, cos){
    const dx = x - f.pos[0], dz = z - f.pos[2], d = Math.hypot(dx, dz);
    return d < 1e-6 || (dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw)) / d >= cos;
  }
  const guardUp = f => !!f.action && f.action.move === 2 && f.phase === 'hold';
  const counterOpen = f => !!f.action && f.action.move === 4 && f.phase === 'active' && !f.action.done;
  const dashing = f => !!f.action && f.action.move === 3 && f.phase === 'active';
  const striking = f => !!f.action && f.action.move === 1 && (f.phase === 'windup' || f.phase === 'active');
  const focusing = f => !!f.action && f.action.move === 5;

  /* The attacker's own multipliers on a damage move: Dice crits and the Crosshair against a wounded target. */
  let wasCrit = false;                          // set by boost(): whether that hit rolled a critical (no allocation per hit)
  function boost(a, t, p){
    let m = 1;
    wasCrit = a.kit.crit > 0 && rand() < a.kit.crit;
    if(wasCrit) m *= C.CRIT;
    if(a.kit.crosshair > 0 && t.prog.life < t.maxLife / 2) m *= 1 + a.kit.crosshair;
    return Math.ceil(p * m);
  }

  // A Strike's active frames: every foe in reach and inside the frontal arc is hit once.
  function swing(sim, f, a){
    for(const g of sim.fighters){
      if(g === f || a.hits.includes(g) || !canFight(f, g) || !overlapY(f, g)) continue;
      if(distXZ(f, g) > f.radius + g.radius + C.REACH + C.REACH_POWER * a.power || !facing(f, g.pos[0], g.pos[2], STRIKE_COS)) continue;
      a.hits.push(g);
      strikeHit(sim, f, g, a);
      if(!standing(f) || f.action !== a) return;  // reflected to death, or staggered out of the swing
    }
  }
  function strikeHit(sim, f, t, a){
    if(counterOpen(t)){ reflect(sim, t, f, a.power + t.action.power); return; }
    let dmg = boost(f, t, a.power), absorbed = 0;
    const crit = wasCrit;
    if(guardUp(t) && facing(t, f.pos[0], f.pos[2], GUARD_COS)){ absorbed = Math.min(dmg, 2 * t.action.power + t.kit.threat); dmg -= absorbed; }
    else if(dashing(t)) dmg *= 2;                // a Strike reads a Feint: double damage
    if(dmg > 0 && dodge(sim, t, f)) return;
    const p = impact(t, f.pos[0], f.pos[2]);
    const dealt = hurt(sim, f, t, 1, 'strike', dmg, absorbed, crit, a.sync, p[0], p[1], p[2]);
    if(standing(t) && !t.kit.stabilizer) shove(t, f, dealt > 0 ? C.KNOCKBACK : C.KNOCKBACK / 2);
    if(dealt > 0 && t.kit.thorns > 0 && standing(f)){
      const q = impact(f, t.pos[0], t.pos[2]);
      hurt(sim, t, f, 0, 'thorns', t.kit.thorns, 0, false, false, q[0], q[1], q[2]);
    }
  }
  // A Feint dash meets its first foe: damage that ignores Guard and Counter, unless the foe is mid-Strike.
  function feintHit(sim, f, t, a){
    a.done = true;
    if(striking(t)){ emit(sim, {type:'whiff', who:f, move:3, by:t}); return; }
    const dmg = boost(f, t, a.power), crit = wasCrit;
    if(dmg > 0 && dodge(sim, t, f)) return;     // like every hit: the feelers only twitch for one that would hurt
    const p = impact(t, f.pos[0], f.pos[2]);
    hurt(sim, f, t, 3, 'feint', dmg, 0, crit, a.sync, p[0], p[1], p[2]);
  }
  function needleHit(sim, n, t){
    const from = n.from, live = !!from && standing(from) && !from.sys.removed;
    if(counterOpen(t)){ reflect(sim, t, live ? from : null, Math.ceil(n.power / 2) + t.action.power); return; }
    let d = boost(from, t, Math.ceil(n.power / 2)), absorbed = 0;
    const crit = wasCrit;
    if(guardUp(t) && facing(t, n.pos[0], n.pos[2], GUARD_COS)){ absorbed = Math.min(d, 2 * t.action.power + t.kit.threat); d -= absorbed; }
    if(d > 0 && dodge(sim, t, from)) return;
    hurt(sim, from, t, 7, 'drain', d, absorbed, crit, n.sync, n.pos[0], n.pos[1], n.pos[2]);
    // The shooter heals from what it drained (before the Focus penalty, as in engine.js resolve).
    if(d > 0 && live) heal(sim, from, Math.ceil(d * RULES.drainHeal), 'drain');
  }
  /* An open Counter window sends the hit back: the counterer takes nothing, the attacker takes dmg. */
  function reflect(sim, c, to, dmg){
    const a = c.action;
    a.done = true; a.t = Math.max(a.t, a.window); c.phase = 'recover';
    emit(sim, {type:'counter', who:c, against:to});
    if(to && standing(to)){ const p = impact(to, c.pos[0], c.pos[2]); hurt(sim, c, to, 4, 'reflect', dmg, 0, false, a.sync, p[0], p[1], p[2]); }
  }
  /* Feelers: a chance to sidestep a hit that would hurt. */
  function dodge(sim, t, from){
    if(!(t.kit.reflex > 0) || rand() >= t.kit.reflex) return false;
    const dx = t.pos[0] - (from ? from.pos[0] : t.pos[0] - 1), dz = t.pos[2] - (from ? from.pos[2] : t.pos[2]), d = Math.hypot(dx, dz) || 1;
    const side = rand() < .5 ? -1 : 1;
    t.sys.kb[0] += -dz / d * side * 6; t.sys.kb[1] += dx / d * side * 6;
    emit(sim, {type:'reflex', who:t, from:from || null});
    return true;
  }
  function shove(t, from, speed){
    const dx = t.pos[0] - from.pos[0], dz = t.pos[2] - from.pos[2], d = Math.hypot(dx, dz) || 1;
    t.sys.kb[0] += dx / d * speed; t.sys.kb[1] += dz / d * speed;
  }

  /* Every point of damage goes through here: Focus penalty, life, stats, stagger, death. */
  function hurt(sim, from, to, move, kind, dmg, absorbed, crit, sync, x, y, z){
    if(!standing(to)) return 0;
    dmg = Math.max(0, Math.ceil(fin(dmg)));
    if(dmg > 0 && focusing(to)) dmg = Math.ceil(dmg * C.FOCUS_TAKEN);
    to.prog.life -= dmg;
    to.lastHurtT = sim.time;
    if(from && from !== to && hostile(to, from)) to.ai.aggro = from;
    emit(sim, {type:'hit', from:from || null, to, move, kind, dmg, absorbed, blocked:dmg === 0 && absorbed > 0, crit, sync, x, y, z});
    if(!dmg) return 0;
    to.hurtT = 0; to.stats.taken += dmg;
    if(from){ from.stats.dealt += dmg; from.prog.st.dealt += dmg; }
    if(to.prog.life <= 0){ die(sim, to, from, 'was reduced to 0 life'); return dmg; }
    if(to.action && to.action.move === 8) stopAction(to);     // any damage breaks a Yield channel
    if(dmg >= C.STAGGER_DMG && !to.kit.stabilizer) stagger(sim, to);
    return dmg;
  }
  function heal(sim, f, amount, source){
    const n = Math.min(Math.max(0, amount), f.maxLife - f.prog.life);
    if(!(n > 0) || !standing(f)) return 0;
    f.prog.life += n;
    emit(sim, {type:'heal', who:f, amount:n, source});
    return n;
  }
  function stagger(sim, f){
    stopAction(f);
    setState(f, 'stagger'); f.phase = null; f.sys.staggerT = C.STAGGER;
    emit(sim, {type:'stagger', who:f});
  }
  function die(sim, f, by, reason){
    if(!f.alive) return;
    stopAction(f);
    f.alive = false; f.defeated = true; f.engaged = false; f.prog.life = 0;
    setState(f, 'dead'); f.phase = null; f.intent = null;
    leaveDuel(sim, f);
    if(by && by !== f) by.stats.kills++;
    emit(sim, {type:'death', who:f, by:by || null, reason});
  }
  /* Yield completes. The player escapes to the Lab and the fight is over; a specimen surrenders,
     counts as defeated and walks off, despawning a little later. Both keep half their life. */
  function finishYield(sim, f){
    stopAction(f);
    f.prog.life = Math.ceil(f.prog.life / 2);
    leaveDuel(sim, f);
    forget(sim, f);
    if(f.isPlayer){
      const w = sim.world, sp = w && w.spawn;
      const x = sp ? fin(sp.x, f.home[0]) : f.home[0], z = sp ? fin(sp.z, f.home[2]) : f.home[2];
      f.pos[0] = x; f.pos[2] = z; f.pos[1] = w && typeof w.height === 'function' ? fin(w.height(x, z), f.home[1]) : f.home[1];
      f.vel.fill(0); f.sys.kb[0] = f.sys.kb[1] = 0;
      if(sp && Number.isFinite(sp.yaw)) f.yaw = sp.yaw;
      f.lockTarget = null; f.target = null; f.lastHurtT = -1e9; f.engaged = false;
      f.sys.outT = C.OUT_OF_COMBAT; f.kernel.cycle = 0;
      rest(f);
      emit(sim, {type:'yield', who:f, escape:true});
      return;
    }
    f.defeated = true; f.engaged = false; f.intent = null; f.ai.aggro = null;
    setState(f, 'yielded'); f.phase = null;
    f.sys.despawnT = C.YIELD_DESPAWN;
    emit(sim, {type:'yield', who:f});
  }

  /* ---------- AI: it acts on what its own program primed ---------- */
  // Specimens and champions always think for themselves; the player only on autopilot, and only while there is a foe.
  const aiDriven = f => !f.isPlayer || (f.autopilot && !!f.target && standing(f));

  function intentLimb(f){
    const it = f.intent, list = it && it.move > 0 ? f.kit.byMove[it.move] : null;
    if(!list || !list.length) return null;
    for(const l of list) if(l.cardId === it.cardId) return l;
    return list[0];                              // the primed card mutated or crumbled since: another limb of that move, out of sync
  }

  /* Reaction time: a move the AI wants only fires once it has wanted it for its tier's reaction delay. */
  function trigger(f, move, dt){
    const ai = f.ai;
    if(move !== ai.pend){ ai.pend = move; ai.pendT = move ? ai.react * (.75 + .5 * rand()) : 0; return false; }
    return move !== 0 && (ai.pendT -= dt) <= 0;
  }

  function think(sim, f, dt){
    const ai = f.ai;
    ai.mx = ai.mz = 0; ai.sprint = false; ai.holdGuard = ai.holdFocus = false;
    if(!f.alive) return;
    if(f.defeated){                              // surrendered: walk away from the fight
      const o = f.sys.lastFoe;
      if(o){ const dx = f.pos[0] - o.pos[0], dz = f.pos[2] - o.pos[2], d = Math.hypot(dx, dz) || 1; ai.mx = dx / d * .6; ai.mz = dz / d * .6; }
      return;
    }
    if(f.action && f.action.move === 8){ ai.pend = 0; return; }   // channelling a Yield: stand still and let it finish
    if(!f.isPlayer && f.duel == null){
      const dh = Math.hypot(f.pos[0] - f.home[0], f.pos[2] - f.home[2]);
      if(!ai.leash && dh > C.LEASH){ ai.leash = true; ai.aggro = null; f.target = null; ai.pend = 0; }
      if(ai.leash){ goHome(f, dh, dt); unstick(f, dt); return; }
    }
    if(!f.target){ ai.pend = 0; if(!f.isPlayer) wander(f, dt); unstick(f, dt); return; }
    if(ai.intent !== f.intent){ ai.intent = f.intent; ai.backT = 0; ai.counterWait = 0; }   // a new cycle: a fresh plan
    fight(sim, f, f.target, dt);
    unstick(f, dt);
  }

  /* One step of a fight, following the kernel's intent for the whole cycle. */
  function fight(sim, f, t, dt){
    const ai = f.ai, a = f.action, dx = t.pos[0] - f.pos[0], dz = t.pos[2] - f.pos[2], d = Math.hypot(dx, dz) || 1e-6;
    const ux = dx / d, uz = dz / d;
    ai.faceYaw = Math.atan2(dx, dz);
    if((ai.strafeT -= dt) <= 0){ ai.strafeDir = rand() < .5 ? -1 : 1; ai.strafeT = 1 + rand() * 1.5; }
    const limb = intentLimb(f), plan = !f.intent ? -1 : limb ? f.intent.move : 0;
    let want = 0, radial = 0, side = 0, tx = 0, tz = 0;
    switch(plan){
      case -1:                                   // no thought yet: close in and wait for the kernel
        radial = d > 6 ? 1 : d < 3 ? -1 : 0;
        break;
      case 1: {                                  // Strike: close to reach, swing whenever ready, strafe a little
        const reach = f.radius + t.radius + C.REACH + C.REACH_POWER * preview(f, limb).power;
        radial = d > reach * .7 ? 1 : d < reach * .35 ? -.6 : 0;
        side = d < reach * 2.5 ? ai.strafe * .5 : 0;
        if(ai.smart && guardUp(t) && facing(t, f.pos[0], f.pos[2], GUARD_COS)) side = ai.strafe * 1.3;   // circle round a raised guard
        if(d <= reach * .95 && facing(f, t.pos[0], t.pos[2], STRIKE_COS) && canStart(f, 1)) want = 1;
        break;
      }
      case 2:                                    // Guard: hold it facing the target, drift to about 4 m
        ai.holdGuard = true;
        radial = d > 5 ? 1 : d < 3 ? -1 : 0; side = ai.strafe * .3;
        if(!(a && a.move === 2) && canStart(f, 2)) want = 2;
        break;
      case 3:                                    // Feint: from 5–7 m dash right through the target, then reposition
        if(f.cooldowns[3] > 0 || (a && a.move === 3)){ radial = d < 4.5 ? -1 : d > 8 ? 1 : 0; side = ai.strafe + .2; break; }
        radial = d < 5 ? -1 : d > 7 ? 1 : 0; side = ai.strafe * .4;
        if(d >= 4.2 && d <= 7.6 && canStart(f, 3) && !(ai.smart && striking(t))) want = 3;
        break;
      case 4: {                                  // Counter: hover close, open the window when a Strike or needle comes
        radial = d > 3.3 ? 1 : d < 2.3 ? -1 : 0; side = ai.strafe * .4;
        if(a && a.move === 4){ ai.counterWait = 0; break; }
        ai.counterWait += dt;
        // A Strike windup (0.16 s) is shorter than most reactions, so the AI also reads a striker that is in reach
        // and ready to swing; its tier's reaction delay still decides whether the window opens in time.
        const reach = t.radius + f.radius + C.REACH + C.REACH_POWER * (t.action ? t.action.power : CAP) + .5;
        const strikeComing = d <= reach && (striking(t) || (t.kit.byMove[1].length > 0 && canStart(t, 1)));
        if((strikeComing || needleSoon(sim, f) || ai.counterWait >= 1.2) && canStart(f, 4)) want = 4;
        break;
      }
      case 5: {                                  // Focus: back off to 8 m, then channel
        const on = !!a && a.move === 5;
        if(d < 8 && !on && ai.backT < 1.2){ radial = -1; ai.sprint = true; ai.backT += dt; break; }
        ai.holdFocus = true;
        if(!on && canStart(f, 5)) want = 5;
        if(d < 6) radial = -1;
        break;
      }
      case 6:                                    // Heal: back off and cast, if there is focus to heal with
        if(f.prog.focus <= 0){ radial = d < 5 ? -1 : 0; side = ai.strafe * .3; break; }
        if(d < 6 && ai.backT < .8){ radial = -1; ai.sprint = true; ai.backT += dt; break; }
        if(canStart(f, 6)) want = 6;
        break;
      case 7:                                    // Drain: keep 8–14 m, fire whenever ready, strafe
        radial = d > 14 ? 1 : d < 8 ? -1 : 0; side = ai.strafe;
        if(d <= C.NEEDLE_RANGE * .9 && facing(f, t.pos[0], t.pos[2], STRIKE_COS) && canStart(f, 7)) want = 7;
        break;
      case 8:                                    // Yield: channel the surrender
        if(canStart(f, 8)) want = 8;
        break;
      default:                                   // Stall (or the primed limb is gone): idle and twitch
        if((ai.twitchT -= dt) <= 0){ const ang = rand() * ZM.TAU; ai.twX = Math.sin(ang) * .7; ai.twZ = Math.cos(ang) * .7; ai.twT = .18; ai.twitchT = .6 + rand() * .9; }
        if(ai.twT > 0){ ai.twT -= dt; tx = ai.twX; tz = ai.twZ; }
        radial = d < 2.5 ? -1 : 0;
    }
    const sx = -uz * ai.strafeDir, sz = ux * ai.strafeDir;
    let mx = ux * radial + sx * side + tx, mz = uz * radial + sz * side + tz;
    const m = Math.hypot(mx, mz);
    if(m > 1){ mx /= m; mz /= m; }
    ai.mx = mx; ai.mz = mz;
    if(radial > 0 && d > 5) ai.sprint = true;   // chase at full speed, or a fleeing foe is never caught
    if(trigger(f, want, dt)){
      ai.pend = 0;
      if(want === 4) ai.counterWait = 0;
      tryCast(sim, f, want, limb, want === 3 || want === 7 ? ai.faceYaw + (rand() * 2 - 1) * ai.aimErr : undefined);
    }
  }
  // A hostile needle will arrive within the AI's reaction time plus a little: time to open the Counter.
  function needleSoon(sim, f){
    for(const n of sim.projectiles){
      if(n.dead || !hostile(n.from, f)) continue;
      const dx = f.pos[0] - n.pos[0], dy = chestY(f) - n.pos[1], dz = f.pos[2] - n.pos[2], dist = Math.hypot(dx, dy, dz) || 1;
      const closing = (n.vel[0] * dx + n.vel[1] * dy + n.vel[2] * dz) / dist;
      if(closing > 1 && (dist - f.radius) / closing < .3 + f.ai.react) return true;
    }
    return false;
  }
  /* Roams around home within C.WANDER metres, pausing now and then. */
  function wander(f, dt){
    const ai = f.ai;
    if(ai.waitT > 0){ ai.waitT -= dt; return; }
    if(!ai.wpOn){
      const ang = rand() * ZM.TAU, r = 4 + rand() * (C.WANDER - 4);
      ai.wpX = f.home[0] + Math.sin(ang) * r; ai.wpZ = f.home[2] + Math.cos(ang) * r; ai.wpOn = true; ai.wpT = 0;
    }
    const dx = ai.wpX - f.pos[0], dz = ai.wpZ - f.pos[2], d = Math.hypot(dx, dz);
    if(d < 1.5 || (ai.wpT += dt) > 12){ ai.wpOn = false; ai.waitT = 1 + rand() * 3; return; }
    ai.mx = dx / d * .45; ai.mz = dz / d * .45; ai.faceYaw = Math.atan2(dx, dz);
  }
  /* Leash: too far from home, it drops the fight, walks back and heals to full on the way. */
  function goHome(f, dh, dt){
    const ai = f.ai, p = f.prog;
    p.life = Math.min(f.maxLife, p.life + C.LEASH_REGEN * dt);
    if(dh < C.LEASH_HOME){ ai.leash = false; p.life = f.maxLife; return; }
    const dx = f.home[0] - f.pos[0], dz = f.home[2] - f.pos[2];
    ai.mx = dx / dh; ai.mz = dz / dh; ai.sprint = true; ai.faceYaw = Math.atan2(dx, dz);
  }
  /* Walking into a wall: if it barely moved for half a second, it veers off (and sometimes hops) for a moment. */
  function unstick(f, dt){
    const ai = f.ai, want = Math.hypot(ai.mx, ai.mz);
    if(ai.detourT > 0){
      ai.detourT -= dt;
      const c = Math.cos(1.2), s = Math.sin(1.2) * ai.detourSide, mx = ai.mx;
      ai.mx = mx * c - ai.mz * s; ai.mz = mx * s + ai.mz * c;
    }
    if((ai.chkT += dt) < .5) return;
    const moved = Math.hypot(f.pos[0] - ai.chkX, f.pos[2] - ai.chkZ);
    if(want > .3 && !f.action && moved < want * f.kit.walk * ai.chkT * .15){
      ai.detourT = .8; ai.detourSide = rand() < .5 ? -1 : 1;
      if(f.onGround && rand() < .35) ai.jump = true;
    }
    ai.chkX = f.pos[0]; ai.chkZ = f.pos[2]; ai.chkT = 0;
  }

  /* ---------- the player's hands ---------- */
  /* Edge input: 1 Strike, 3 Feint, 4 Counter, 6 Heal, 7 Drain, 8 Yield. A press that cannot start yet
     (mid-action, recovering, on cooldown) is buffered briefly and fires as soon as it can. */
  function press(sim, f, move){
    if(!sim || !f || !standing(f) || !(move >= 1 && move <= 8) || held(move)) return false;
    if(aiDriven(f) && move !== 8) return false;  // autopilot is fighting; only Yield (escape) stays in your hands
    if(!f.kit.byMove[move].length) return false;
    if(tryCast(sim, f, move)) return true;
    f.sys.buf = move; f.sys.bufT = C.BUFFER;
    return true;
  }
  /* Every step: buffered presses, and the held Guard (RMB) or Focus (F). A Yield channel gives way to a press,
     but not to a button that was already held when it began: holding Guard and pressing X must still escape. */
  function control(sim, f){
    const s = f.sys, c = f.ctrl, guard = !!c.guard, focus = !!c.focus, wasGuard = s.heldGuard, wasFocus = s.heldFocus;
    s.heldGuard = guard; s.heldFocus = focus;
    if(!standing(f)) return;
    if(s.buf && tryCast(sim, f, s.buf)) s.buf = 0;
    const a = f.action, yielding = !!a && a.move === 8;
    if(guard){ if(!(a && a.move === 2) && !(yielding && wasGuard)) tryCast(sim, f, 2); }
    else if(focus && !(a && a.move === 5) && !(yielding && wasFocus)) tryCast(sim, f, 5);
  }

  /* ---------- physics ---------- */
  const COL = [0, 0], NRM = [0, 1, 0];
  // How fast a fighter may walk while it does something.
  function speedMul(f){
    if(!f.alive || f.state === 'stagger') return 0;
    const a = f.action;
    if(!a) return 1;
    switch(a.move){
      case 1: return f.phase === 'recover' ? .6 : .35;
      case 2: return C.GUARD_SPEED;
      case 5: return C.FOCUS_SPEED;
      case 7: return .6;
      case 8: return .25;
    }
    return .5;                                   // Feint and Counter recovery, Heal cast
  }

  function physics(sim, f, dt){
    const w = sim.world, s = f.sys, pos = f.pos, vel = f.vel, kb = s.kb, a = f.action, ai = f.ai;
    const x0 = pos[0], y0 = pos[1], z0 = pos[2], driven = aiDriven(f);
    let mx = 0, mz = 0, sprint = false;
    if(f.alive && f.state !== 'stagger'){
      if(driven){ mx = ai.mx; mz = ai.mz; sprint = ai.sprint; }
      else { mx = fin(f.ctrl.mx); mz = fin(f.ctrl.mz); sprint = !!f.ctrl.sprint; }
    }
    const ml = Math.hypot(mx, mz);
    if(ml > 1){ mx /= ml; mz /= ml; }

    // Facing: the AI turns toward what it attends to; an engaged (or acting) player faces the aim, else the way it walks.
    if(standing(f)){
      if(driven){ if(ai.faceYaw !== null) f.yaw = ZM.turn(f.yaw, ai.faceYaw, ai.turn * dt); }
      else if(f.engaged || a) f.yaw = ZM.wrap(fin(f.ctrl.aimYaw, f.yaw));
      else if(ml > .1) f.yaw = ZM.dampAngle(f.yaw, Math.atan2(mx, mz), 12, dt);
    } else if(f.alive && ml > .1) f.yaw = ZM.dampAngle(f.yaw, Math.atan2(mx, mz), 6, dt);

    // Horizontal velocity: a dash moves at its own speed, everything else accelerates toward the wanted velocity.
    if(dashing(f)){ vel[0] = Math.sin(a.yaw) * a.speed; vel[2] = Math.cos(a.yaw) * a.speed; }
    else {
      const speed = (sprint && !a ? f.kit.sprint : f.kit.walk) * speedMul(f), acc = (f.onGround ? 60 : 16) * dt;
      let dvx = mx * speed - vel[0], dvz = mz * speed - vel[2];
      const dl = Math.hypot(dvx, dvz);
      if(dl > acc){ dvx *= acc / dl; dvz *= acc / dl; }
      vel[0] += dvx; vel[2] += dvz;
    }
    if(f.onGround && w && typeof w.normal === 'function'){   // no walking up cliffs
      const n = w.normal(pos[0], pos[2], NRM);
      if(n && n[1] < STEEP){
        const hl = Math.hypot(n[0], n[2]) || 1, ex = n[0] / hl, ez = n[2] / hl, up = vel[0] * ex + vel[2] * ez;
        if(up < 0){ vel[0] -= ex * up; vel[2] -= ez * up; }
      }
    }

    // Jumps: from the ground (or just after leaving it), then the tail's air jumps. Drops a raised guard or focus.
    if(s.jumpBuf > 0 && standing(f) && f.state !== 'stagger' && (!a || held(a.move) || f.phase === 'recover')){
      const ground = f.onGround || s.coyote > 0;
      if(ground || f.jumpsLeft > 0){
        if(a && held(a.move)) stopAction(f);
        if(!ground) f.jumpsLeft--;
        vel[1] = f.kit.jumpV; f.onGround = false; s.coyote = 0; s.jumpBuf = 0;
      }
    }

    // Integrate; knockback rides on top of the walk and fades fast.
    const fade = Math.exp(-dt / .12);
    pos[0] += (vel[0] + kb[0]) * dt; pos[2] += (vel[2] + kb[1]) * dt;
    kb[0] *= fade; kb[1] *= fade;
    if(f.onGround && vel[1] <= 0) vel[1] = 0;
    else { const v0 = vel[1]; vel[1] -= C.GRAVITY * dt; pos[1] += (v0 + vel[1]) * .5 * dt; }   // exact under constant gravity: same jump at any frame rate
    if(f.alive) collide(w, f);

    // Ground: land, or stay glued to it walking downhill (a small snap that grows with speed), or fall.
    const h = w && typeof w.height === 'function' ? w.height(pos[0], pos[2]) : 0;
    if(Number.isFinite(h)){
      const snap = f.onGround && vel[1] <= 0 ? .3 + Math.hypot(vel[0], vel[2]) * dt * 1.5 : 0;
      if(pos[1] <= h + snap){ pos[1] = h; if(vel[1] < 0) vel[1] = 0; f.onGround = true; f.jumpsLeft = f.kit.airJumps; }
      else if(f.onGround){ f.onGround = false; s.coyote = .1; }
    }

    if(dashing(f) && !a.done) dashThrough(sim, f, a, x0, z0);
    if(standing(f) && !f.action && f.state !== 'stagger') setState(f, Math.hypot(vel[0], vel[2]) > .5 ? 'move' : 'idle');
    if(!Number.isFinite(pos[0] + pos[1] + pos[2] + vel[0] + vel[1] + vel[2] + kb[0] + kb[1])){   // never let a NaN spread
      const ok = Number.isFinite(x0 + y0 + z0);
      pos[0] = ok ? x0 : f.home[0]; pos[1] = ok ? y0 : f.home[1]; pos[2] = ok ? z0 : f.home[2];
      vel.fill(0); kb[0] = kb[1] = 0;
    }
  }
  // Out of the world's colliders and border, without bouncing: velocity into the wall is dropped.
  function collide(w, f){
    if(!w || typeof w.collide !== 'function') return;
    const pos = f.pos, vel = f.vel, kb = f.sys.kb;
    w.collide(pos[0], pos[2], f.radius, pos[1], COL);
    const px = COL[0] - pos[0], pz = COL[1] - pos[2];
    if(!(px || pz) || !Number.isFinite(px + pz)) return;
    const pl = Math.hypot(px, pz), nx = px / pl, nz = pz / pl;
    const vn = vel[0] * nx + vel[2] * nz, kn = kb[0] * nx + kb[1] * nz;
    if(vn < 0){ vel[0] -= nx * vn; vel[2] -= nz * vn; }
    if(kn < 0){ kb[0] -= nx * kn; kb[1] -= nz * kn; }
    pos[0] = COL[0]; pos[2] = COL[1];
  }
  // The first foe a Feint dash passes through this step (swept from where it started the step).
  function dashThrough(sim, f, a, x0, z0){
    const x1 = f.pos[0], z1 = f.pos[2], dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
    for(const g of sim.fighters){
      if(g === f || !canFight(f, g) || !overlapY(f, g)) continue;
      const t = l2 > 0 ? clamp(((g.pos[0] - x0) * dx + (g.pos[2] - z0) * dz) / l2, 0, 1) : 0;
      if(Math.hypot(x0 + dx * t - g.pos[0], z0 + dz * t - g.pos[2]) > f.radius + g.radius + C.FEINT_REACH) continue;
      feintHit(sim, f, g, a);
      return;
    }
  }

  /* Bodies do not overlap: push every touching pair apart (a dashing fighter passes through). */
  const solid = f => f.alive && f.state !== 'yielded' && !dashing(f);
  function separate(sim){
    const F = sim.fighters, w = sim.world;
    for(let i = 0; i < F.length; i++){
      const a = F[i];
      if(!solid(a)) continue;
      for(let j = i + 1; j < F.length; j++){
        const b = F[j];
        if(!solid(b) || !overlapY(a, b)) continue;
        const dx = b.pos[0] - a.pos[0], dz = b.pos[2] - a.pos[2], min = a.radius + b.radius, d2 = dx * dx + dz * dz;
        if(d2 >= min * min) continue;
        let d = Math.sqrt(d2), nx, nz;
        if(d > 1e-6){ nx = dx / d; nz = dz / d; }
        else { const ang = (a.id * 2.399 + b.id) % ZM.TAU; nx = Math.sin(ang); nz = Math.cos(ang); d = 0; }   // exactly on top: split deterministically
        const push = (min - d) / 2;
        a.pos[0] -= nx * push; a.pos[2] -= nz * push; b.pos[0] += nx * push; b.pos[2] += nz * push;
        collide(w, a); collide(w, b);
      }
    }
  }
  /* Arena barriers: duellists stay inside the ring, everyone else stays out. */
  function barriers(sim){
    for(const d of sim.duels){
      const A = d.arena, r = Math.max(2, fin(A.r, 16)), cx = fin(A.x), cz = fin(A.z);
      for(const f of sim.fighters){
        if(!f.alive) continue;
        const inside = f.duel === d.id, dx = f.pos[0] - cx, dz = f.pos[2] - cz, dist = Math.hypot(dx, dz);
        const lim = inside ? Math.max(0, r - f.radius) : r + f.radius;
        if(inside ? dist <= lim : dist >= lim) continue;
        const nx = dist > 1e-6 ? dx / dist : 1, nz = dist > 1e-6 ? dz / dist : 0, ox = inside ? nx : -nx, oz = inside ? nz : -nz;
        f.pos[0] = cx + nx * lim; f.pos[2] = cz + nz * lim;
        const vn = f.vel[0] * ox + f.vel[2] * oz, kn = f.sys.kb[0] * ox + f.sys.kb[1] * oz;
        if(vn > 0){ f.vel[0] -= ox * vn; f.vel[2] -= oz * vn; }
        if(kn > 0){ f.sys.kb[0] -= ox * kn; f.sys.kb[1] -= oz * kn; }
      }
    }
  }

  /* ---------- Drain needles ---------- */
  let nextNeedle = 1;
  /* The needle leaves from the side its limb grows on. Limbs alternate right and left down the body, the first on the
     right (SPEC §6, as zone-body.js draws them), counting every OUT card the way the body does, a Stall stub included. */
  function limbSide(f, cardId){
    const cards = f.prog.cards;
    let k = 0;
    for(let i = 0; i < cards.length && cards[i].id !== cardId; i++) if(cards[i].op === 'OUT') k++;
    return k % 2 ? -1 : 1;                       // 1: the right, which is local −X
  }
  function fireNeedle(sim, f, a){
    const side = limbSide(f, a.limb.cardId), sy = Math.sin(f.yaw), cy = Math.cos(f.yaw), r = f.radius;
    const ox = f.pos[0] + sy * r * .8 - cy * side * r * .6, oy = chestY(f), oz = f.pos[2] + cy * r * .8 + sy * side * r * .6;
    const lock = f.lockTarget && canFight(f, f.lockTarget) ? f.lockTarget : null, tgt = lock || (f.target && canFight(f, f.target) ? f.target : null);
    let yaw, pitch;
    if(aiDriven(f)){                             // the AI aims at its target's chest (its aim error is already in a.yaw)
      yaw = a.yaw;
      pitch = tgt ? Math.atan2(chestY(tgt) - oy, Math.max(1, Math.hypot(tgt.pos[0] - ox, tgt.pos[2] - oz))) : 0;
    } else { yaw = fin(f.ctrl.aimYaw, f.yaw); pitch = clamp(fin(f.ctrl.aimPitch), -1.2, 1.2); }
    const cp = Math.cos(pitch), sp = C.NEEDLE_SPEED;
    const n = {id:nextNeedle++, from:f, move:7, power:a.power, pos:[ox, oy, oz], vel:[Math.sin(yaw) * cp * sp, Math.sin(pitch) * sp, Math.cos(yaw) * cp * sp],
      age:0, range:C.NEEDLE_RANGE, radius:C.NEEDLE_RADIUS, color:NEEDLE_COLOR.slice(), dead:false, target:tgt, sync:a.sync, dist:0, duel:f.duel};
    sim.projectiles.push(n);
    emit(sim, {type:'projectile', p:n});
  }
  // Turn the needle toward its target's chest by at most C.NEEDLE_TURN radians per second.
  function homeIn(n, t, dt){
    const v = n.vel, sp = Math.hypot(v[0], v[1], v[2]) || 1;
    let dx = t.pos[0] - n.pos[0], dy = chestY(t) - n.pos[1], dz = t.pos[2] - n.pos[2];
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;
    const vx = v[0] / sp, vy = v[1] / sp, vz = v[2] / sp, cos = clamp(vx * dx + vy * dy + vz * dz, -1, 1), ang = Math.acos(cos), sin = Math.sin(ang);
    const stepA = C.NEEDLE_TURN * dt;
    if(ang <= stepA){ v[0] = dx * sp; v[1] = dy * sp; v[2] = dz * sp; return; }
    if(sin < 1e-4) return;                       // exactly backwards: no defined plane to turn in this step
    const kw = Math.sin(stepA) / sin, kv = Math.cos(stepA) - cos * kw;   // slerp weights
    const nx = vx * kv + dx * kw, ny = vy * kv + dy * kw, nz = vz * kv + dz * kw, nl = Math.hypot(nx, ny, nz) || 1;
    v[0] = nx / nl * sp; v[1] = ny / nl * sp; v[2] = nz / nl * sp;
  }
  function touches(n, g){
    const cy = clamp(n.pos[1], g.pos[1], g.pos[1] + g.height), dx = n.pos[0] - g.pos[0], dy = n.pos[1] - cy, dz = n.pos[2] - g.pos[2], r = g.radius + n.radius;
    return dx * dx + dy * dy + dz * dz <= r * r;
  }
  function crossesBarrier(sim, ax, az, bx, bz){
    for(const d of sim.duels){
      const A = d.arena, r = fin(A.r, 16), x = fin(A.x), z = fin(A.z);
      if((Math.hypot(ax - x, az - z) < r) !== (Math.hypot(bx - x, bz - z) < r)) return true;
    }
    return false;
  }
  function needles(sim, dt){
    const w = sim.world;
    for(const n of sim.projectiles){
      if(n.dead) continue;
      n.age += dt;
      if(n.target && (!standing(n.target) || n.target.sys.removed)) n.target = null;
      if(n.target) homeIn(n, n.target, dt);
      const ox = n.pos[0], oz = n.pos[2];
      n.pos[0] += n.vel[0] * dt; n.pos[1] += n.vel[1] * dt; n.pos[2] += n.vel[2] * dt;
      n.dist += C.NEEDLE_SPEED * dt;
      if(n.dist >= n.range || !Number.isFinite(n.pos[0] + n.pos[1] + n.pos[2])){ n.dead = true; continue; }
      if(w && typeof w.height === 'function' && n.pos[1] <= w.height(n.pos[0], n.pos[2])){ n.dead = true; continue; }
      if(crossesBarrier(sim, ox, oz, n.pos[0], n.pos[2])){ n.dead = true; continue; }
      for(const g of sim.fighters){
        if(g === n.from || !standing(g) || g.duel !== n.duel || !hostile(n.from, g) || !touches(n, g)) continue;
        n.dead = true;
        needleHit(sim, n, g);
        break;
      }
    }
  }

  /* ---------- the step ---------- */
  function timers(f, dt){
    const s = f.sys, c = f.ctrl;
    f.stateT += dt; f.hurtT += dt;
    for(let m = 1; m <= 8; m++) if(f.cooldowns[m] > 0) f.cooldowns[m] = Math.max(0, f.cooldowns[m] - dt);
    if(!(f.action && f.action.move === 1)) s.strikeT += dt;
    if(s.bufT > 0 && (s.bufT -= dt) <= 0) s.buf = 0;
    // Jump presses are edges: kept for a moment, so a press just before landing still jumps.
    if(c.jump || f.ai.jump){ s.jumpBuf = .12; c.jump = false; f.ai.jump = false; }
    else if(s.jumpBuf > 0) s.jumpBuf -= dt;
    if(s.coyote > 0) s.coyote -= dt;
    if(f.state === 'stagger' && (s.staggerT -= dt) <= 0) setState(f, 'idle');
  }
  // Yielded specimens leave the sim a few seconds after they surrender.
  function despawns(sim, dt){
    for(let i = sim.fighters.length - 1; i >= 0; i--){
      const f = sim.fighters[i];
      if(f.state !== 'yielded' || (f.sys.despawnT -= dt) > 0) continue;
      emit(sim, {type:'despawn', who:f});
      remove(sim, f);
    }
  }
  function step(sim, dt){
    sim.time += dt;
    const P = sim.projectiles, F = sim.fighters;
    let j = 0;                                   // needles that ended last step go now (zone.js saw them dead for a frame)
    for(let i = 0; i < P.length; i++) if(!P[i].dead) P[j++] = P[i];
    P.length = j;
    for(const f of F) timers(f, dt);
    for(const f of F) sense(sim, f, dt);
    for(const f of F) if(f.engaged && standing(f)) kernelClock(sim, f, dt);
    for(const f of F) if(aiDriven(f)) think(sim, f, dt); else control(sim, f);
    for(const f of F) updateAction(sim, f, dt);
    for(const f of F) physics(sim, f, dt);
    separate(sim);
    barriers(sim);
    needles(sim, dt);
    despawns(sim, dt);
  }
  /* Advances everything by dt seconds, in fixed sub-steps of at most C.STEP (a long frame is capped). */
  function update(sim, dt){
    if(!sim || !(dt > 0)) return;
    dt = Math.min(dt, C.MAX_DT);
    const n = Math.ceil(dt / C.STEP - 1e-9), h = dt / n;
    for(let i = 0; i < n; i++) step(sim, h);
  }

  return {C, MOVE_KEYS, compile, createSim, createFighter, add, remove, update, press, limbFor, powerPreview, cooldown, hostile,
          reset, repair, startDuel, endDuel};
})();

if(typeof module !== 'undefined' && module.exports) module.exports = ZCombat;
