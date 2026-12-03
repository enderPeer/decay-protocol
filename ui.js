/* ============================================================
   UI — shared helpers, state, and the welcome / opponent /
   guide / hand-over screens.
   ============================================================ */
const $ = s => document.querySelector(s);
function tint(hex, a){ const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
const badge = (ico, color, cls = 'badge-ico') => `<span class="${cls}" style="background:${tint(color, .16)};color:${color}">${icon(ico)}</span>`;
const opColor = op => CATS[OPS[op].cat].color;
const opBadge = op => badge(OPS[op].icon, opColor(op), 'opbadge');
const moveBadge = (m, cls = 'mi') => badge(MOVES[m].key, MOVES[m].color, cls);
const DIFF_NAME = ['', 'Easy', 'Medium', 'Hard'];
/* The thinking-cost rule in words; RULES.freeThoughts comes from the balance study (engine.js). */
const thinkRule = (short = false) => RULES.freeThoughts
  ? (short ? `the first ${RULES.freeThoughts} lines each round are free, then every line costs 1 life` : `The first ${RULES.freeThoughts} lines your program runs each round are free; every line after that burns 1 life.`)
  : (short ? 'every line costs 1 life' : 'Every line your program runs burns 1 life.');
const diffBar = d => `<span class="diff" title="Difficulty: ${DIFF_NAME[d]}">${[1,2,3].map(k => `<i class="${k <= d ? 'on' : ''}"></i>`).join('')}</span>`;

const G = {
  screen:'home', lastScreen:null, mode:'ai', bot:'burn', buildIdx:0,
  builds:[[], []], names:['Player', 'Burn Bot'], avatars:['p1', 'burn'],
  players:null, round:0, log:[], busy:false, auto:false, speed:90,
  over:null, overHidden:false, clash:null, guideBack:'home',
};

/* ---------- local save of your program (ignored if storage is blocked) ---------- */
const SAVE_KEY = 'decay-protocol-program';
function saveProgram(){ try{ localStorage.setItem(SAVE_KEY, JSON.stringify(G.builds[0].map(c => [c.op, ...c.f]))); }catch(e){} }
function loadProgram(){
  try{
    const a = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if(Array.isArray(a) && a.length && a.every(x => OPS[x[0]])) return a.map(x => mk(...x));
  }catch(e){}
  return null;
}

const NAV = [['home', 'home', 'Home'], ['zone', 'globe', 'The Zone'], ['online', 'users', 'Online 1v1'], ['arena', 'trophy', 'Arena'], ['lab', 'cpu', 'AI Lab'], ['guide', 'book', 'How to play']];
function topbar(){
  return `<header class="topbar">
    <button class="brand" data-a="home" aria-label="DECAY//PROTOCOL home"><span class="logo">${icon('rad')}</span><span>DECAY<b>//</b>PROTOCOL</span></button>
    <span class="brand-unit">UNIT//74</span>
    <nav class="nav">${NAV.map(([a, ic, label]) => `
      <button class="btn ghost sm ${G.screen === a ? 'is-active' : ''}" data-a="${a}" title="${label}" ${G.screen === a ? 'aria-current="page"' : ''}>${icon(ic)} ${label}</button>`).join('')}
      <button class="btn ghost sm sound-toggle ${FX.on ? '' : 'off'}" data-a="sound" title="${FX.on ? 'Sound is on' : 'Sound is off'}" aria-label="Sound" aria-pressed="${FX.on}">${icon(FX.on ? 'sound' : 'mute')}</button>
    </nav>
  </header>`;
}

/* ---------- welcome ---------- */
function renderHome(){
  const steps = [
    ['code', '#5b9ec2', 'Write a program', 'Snap instruction cards together: LOAD what you see, IF something is true JUMP, then OUT a move. Your deck is the fighter.'],
    ['cpu',  '#e05a47', 'Thinking costs life', `${thinkRule()} Clever beats long, and a loop that never decides thinks itself to death.`],
    ['rad',  '#b8e038', 'Everything decays', 'Cards are radioactive. They mutate and crumble over time, so keep your code running, REPAIR it, or adapt to what it becomes.'],
  ];
  const cost = RULES.freeThoughts ? `${RULES.freeThoughts} free lines, then −1 life each` : '−1 life per instruction';
  return `${topbar()}<main class="page">
    <section class="hero">
      <div>
        <span class="pill">${icon('rad')} A programmable card battler</span>
        <h1>Write the fighter.<br>Watch it think.<br><span class="accent-decay">Watch it decay.</span></h1>
        <p class="lead">Your deck is a tiny computer program that duels another program. Thinking costs life, and every card slowly mutates. Nothing you build lasts forever.</p>
        <div class="cta">
          <button class="btn primary lg" data-a="quick">${icon('play')} Quick match</button>
          <button class="btn lg" data-a="bots">${icon('bot')} Choose an opponent</button>
          <button class="btn lg" data-a="zone">${icon('globe')} Enter the Zone</button>
        </div>
        <p class="faint" style="font-size:13px;margin-top:12px">Quick match hands you a ready-made program against an easy bot. No setup needed.</p>
      </div>
      <div class="hero-art">${heroArt(cost)}</div>
    </section>
    ${ACT.story ? storyBanner() : ''}

    <div class="section-title"><h2>How it works</h2><button class="btn ghost sm" data-a="guide">Full rules ${icon('next')}</button></div>
    <div class="steps">${steps.map(([ic, c, t, d], k) => `
      <div class="card step"><span class="num">0${k + 1}</span>${badge(ic, c)}<h3>${t}</h3><div class="muted" style="font-size:14px">${d}</div></div>`).join('')}
    </div>

    <div class="section-title"><h2>The eight moves</h2><span class="muted" style="font-size:14px">Rock-paper-scissors with a power dial</span></div>
    <div class="moves-grid">${MOVES.slice(1).map(m => `
      <div class="move-tile" style="--mc:${m.color}">${moveArt(m.key, m.color)}<div><b>${m.name}</b><span class="d">${m.short}</span></div></div>`).join('')}
    </div>

    <div class="section-title"><h2>Pick a way to play</h2></div>
    <div class="modes">
      <button class="card zn-feature" data-a="zone">${badge('globe', '#b8e038')}<div><span class="pill">${icon('spark')} New · mouse and keyboard</span><h3>The Zone: an open-world arena fighter</h3>
        <p>Your program becomes a fighter. Every card grows a body part, every OUT card is an ability, and your code keeps running live while you fight wild specimens and arena champions in 3D.</p></div></button>
      <button class="card" data-a="quick">${badge('play', '#67c97a')}<h3>Quick match</h3><p>Jump straight in with a starter program against an easy bot.</p></button>
      <button class="card" data-a="bots">${badge('bot', '#e59a24')}<h3>Versus a bot</h3><p>Pick one of the bot programs, then write your own to beat it.</p></button>
      <button class="card" data-a="pvp">${badge('users', '#5b9ec2')}<h3>Two players</h3><p>Each of you writes a program in secret on this screen, then watch them fight.</p></button>
      <button class="card" data-a="online">${badge('users', '#5ab8a8')}<h3>Online 1v1</h3><p>Play a friend on another device: share a room code, lock in your programs, watch the duel.</p></button>
      <button class="card" data-a="lab">${badge('cpu', '#b8e038')}<h3>AI Lab</h3><p>Fight or watch bots that evolved by playing each other millions of times on a GPU cluster.</p></button>
      <button class="card" data-a="arena">${badge('trophy', '#d18352')}<h3>Online arena</h3><p>Upload your program to the live server and climb the shared leaderboard.</p></button>
    </div>
    <p class="footer">DECAY//PROTOCOL · a game about code, cost and entropy</p>
  </main>`;
}

/* ---------- opponent select ---------- */
function botCard(k){
  const b = PRESETS[k];
  return `<button class="card bot" data-a="pick-bot" data-bot="${k}">
    <div class="head"><div class="avatar">${avatar(k)}</div>
      <div><h3 style="margin:0">${b.name}</h3>
      <div class="muted" style="font-size:12.5px;display:flex;gap:8px;align-items:center">${diffBar(b.diff)} ${DIFF_NAME[b.diff]} · ${b.make().length} card${b.make().length > 1 ? 's' : ''}</div></div>
    </div>
    <div class="muted" style="font-size:14px">${b.desc}</div>
    <div class="tags">${b.tags.map(t => `<span class="pill">${t}</span>`).join('')}</div>
    <div class="matchup">
      <div>${icon('check', 'good')} Beats: <b>${b.beats}</b></div>
      <div>${icon('x', 'bad')} Weak to: <b>${b.weak}</b></div>
    </div>
  </button>`;
}
function renderBots(){
  return `${topbar()}<main class="page">
    <button class="btn ghost sm" data-a="home">${icon('back')} Back</button>
    <div class="build-head"><div>
      <span class="eyebrow">${icon('bot')} Versus a bot · step 1 of 2</span>
      <h1>Choose your opponent</h1>
      <p class="muted" style="margin:6px 0 0">Every bot is just a deck of logic cards, and you'll see its code during the fight. Read it, then out-think it.</p>
    </div></div>
    <div class="bots">
      ${Object.keys(PRESETS).map(botCard).join('')}
      <button class="card bot" data-a="pick-bot" data-bot="random">
        <div class="head"><div class="avatar">${avatar('random')}</div>
          <div><h3 style="margin:0">Mystery bot</h3><div class="muted" style="font-size:12.5px">Revealed when the fight starts</div></div></div>
        <div class="muted" style="font-size:14px">A random opponent from the roster. A good test for a program that should handle anything.</div>
        <div class="tags"><span class="pill">${icon('dice')} Surprise</span></div>
      </button>
    </div>
  </main>`;
}

/* ---------- how to play ---------- */
function renderGuide(){
  const toc = [['g-goal','target','Goal'],['g-round','cpu','A round'],['g-ops','code','Instructions'],['g-moves','strike','Moves'],['g-power','gem','Power & focus'],['g-decay','rad','Decay'],['g-tips','bulb','Tips']];
  const sec = (id, ico, color, title, body) => `<section id="${id}" class="card">${''}<h2>${badge(ico, color, 'opbadge')} ${title}</h2>${body}</section>`;
  const round = [
    ['Both programs run', 'Each program starts at line 01. Registers A and B keep their values from last round.'],
    ['Thinking costs life', `${thinkRule()} The cost is paid as the lines run.`],
    ['A move is committed', `The first OUT reached commits a move and a power. Running off the end of the code, or hitting ${STEP_LIMIT} steps, means a Stall: no move at all.`],
    ['Moves resolve', 'Both moves hit at the same time. Damage and healing are applied.'],
    ['Decay ticks', 'Every card may decay, mutate or crumble. Any REPAIRs that ran this round are applied.'],
    ['Check for a winner', `A program at 0 life loses. After ${MAX_ROUNDS} rounds, the one with more life wins.`],
  ];
  const beats = {1:['Feint, Focus','Guard, Counter'],2:['Strike, Drain','Feint'],3:['Guard, Counter','Strike'],4:['Strike, Drain','Feint, Focus, Heal'],5:['—','anything that hits (+50%)'],6:['—','pressure'],7:['Focus, Heal','Guard, Counter'],8:['—','—']};
  const tips = [
    `Thinking is cheap until it isn't: ${thinkRule(true)}. Keep the usual path short.`,
    'Put your most common path near the top so it costs fewer lines to reach an OUT.',
    'LOAD FOE_LAST plus IF lets you react to what the enemy just did.',
    'Code that never runs rots 3× faster than code that does. Trim dead branches.',
    'A crumbled card shifts every line below it up, so jumps land somewhere new.',
    'REPAIR undoes mutations too. One well-placed REPAIR keeps a key IF honest.',
  ];
  return `${topbar()}<main class="page">
    <button class="btn ghost sm" data-a="guide-back">${icon('back')} Back</button>
    <div class="build-head"><div><span class="eyebrow">${icon('book')} Rulebook</span><h1>How to play</h1>
      <p class="muted" style="margin:6px 0 0">Five minutes to learn. The rest is figuring out what to write.</p></div>
      <button class="btn primary" data-a="quick">${icon('play')} Try a quick match</button></div>
    <div class="guide">
      <nav class="toc">${toc.map(([id, ic, t]) => `<button data-a="scroll" data-id="${id}">${icon(ic)} ${t}</button>`).join('')}</nav>
      <div>
        ${sec('g-goal', 'target', '#67c97a', 'Goal', `<p>Bring the other program to <b>0 life</b>. Both sides start with <b>${START_LIFE} life</b>.</p>
          <p>You never play cards by hand during the fight. Before it starts, you arrange up to <b>${MAX_CARDS} instruction cards</b> into a program, and that program plays every round for you.</p>`)}
        ${sec('g-round', 'cpu', '#d18352', 'A round, step by step', `<div class="timeline">${round.map(([t, d], k) => `<div class="tl"><span class="dot">${k + 1}</span><div><b>${t}</b><span>${d}</span></div></div>`).join('')}</div>`)}
        ${sec('g-ops', 'code', '#5b9ec2', 'Instructions', `<p>A and B are two number registers. IF compares A with B.</p>
          <table class="tbl"><tr><th>Card</th><th>What it does</th><th>Half-life</th></tr>
          ${Object.entries(OPS).map(([k, o]) => `<tr><td class="k"><span class="inline">${opBadge(k)}<code>${o.label}</code></span></td><td>${o.desc}</td><td><span class="hl">${icon('hourglass')}${o.hl} rounds</span></td></tr>`).join('')}</table>
          <p style="margin-top:12px">LOAD can read: ${VARS.map(v => `<code>${v}</code>`).join(', ')}. Move codes for comparisons: ${MOVES.map((m, k) => `<code>${k}</code>&nbsp;${m.name}`).join(', ')}.</p>`)}
        ${sec('g-moves', 'strike', '#e05a47', 'The eight moves', `<table class="tbl"><tr><th>Move</th><th>Effect</th><th>Strong against</th><th>Weak against</th></tr>
          ${MOVES.slice(1).map((m, k) => `<tr><td class="k"><span class="inline">${moveArt(m.key, m.color, 'sm')}<b>${m.name}</b></span></td><td>${m.short}</td><td>${beats[k + 1][0]}</td><td>${beats[k + 1][1]}</td></tr>`).join('')}</table>`)}
        ${sec('g-power', 'gem', '#5ab8a8', 'Power & focus', `<p>The number after a move is its <b>power</b>. Power up to <b>${CAP}</b> is free. Anything above ${CAP} is paid 1:1 from your stored <b>focus</b>.</p>
          <p>Focus builds up with the Focus move (up to ${CAP} per round, ${FOCUS_MAX} stored). Heal turns it into life. Stored focus is unstable: each point has a ${FOCUS_EVAP * 100}% chance to evaporate every round.</p>`)}
        ${sec('g-decay', 'rad', '#b8e038', 'Decay: nothing lasts forever', `<p>Every card has a <b>half-life</b>, its stability in rounds. Each round, every card may suffer a decay event:</p>
          <div class="timeline">
            <div class="tl"><span class="dot">${icon('hourglass')}</span><div><b>It loses integrity</b><span>Cards start with ●●●. Each decay event costs one pip.</span></div></div>
            <div class="tl"><span class="dot">${icon('spark')}</span><div><b>70% of the time it also mutates</b><span>A number, register, comparison, jump target or move drifts. Sometimes the opcode itself changes: SWAP becomes ADD, JUMP becomes IF.</span></div></div>
            <div class="tl"><span class="dot">${icon('crack')}</span><div><b>At zero integrity it crumbles</b><span>The card leaves your program and every line below it moves up one.</span></div></div>
          </div>
          <p style="margin-top:12px"><b>Use it or lose it.</b> Lines that ran this round decay at half speed. Dead code that never runs decays 1.5× faster. Background radiation also rises ${RAD_GROWTH * 100}% every round.</p>
          <p><b>REPAIR → n</b> restores line n to full integrity <i>and</i> to its original printed form, undoing mutations. It counts as a line like any other.</p>`)}
        ${sec('g-tips', 'bulb', '#e59a24', 'Tips', `<div class="tips">${tips.map(t => `<div class="tip">${icon('bulb')}<span>${t}</span></div>`).join('')}</div>`)}
      </div>
    </div>
  </main>`;
}

/* ---------- two-player hand-over ---------- */
function renderHandoff(){
  return `${topbar()}<main class="page"><div class="card handoff">
    <div class="big">${icon('lock')}</div>
    <span class="eyebrow">Two players · hand-over</span>
    <h1 style="margin:8px 0 6px">Pass the device to ${esc(G.names[1])}</h1>
    <p class="muted">${esc(G.names[0])}'s program is locked in and hidden. ${esc(G.names[0])}, look away while ${esc(G.names[1])} writes theirs.</p>
    <div class="cta" style="justify-content:center">
      <button class="btn primary lg" data-a="handoff-ok">${icon('eyeoff')} I'm ${esc(G.names[1])}, show my editor</button>
    </div>
  </div></main>`;
}

/* ============================================================
   UI — program editor, battle screen, round flow and input.
   ============================================================ */

/* ---------- program editor ---------- */
/* The creature (creature.js) is optional: an arena server started before that file existed
   does not serve it, and the game must still work without it. */
const hasCreature = () => typeof creatureSVG === 'function';
function fieldHTML(ci, fi, type, v){
  const o = (val, label) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
  const d = `data-ci="${ci}" data-fi="${fi}" data-t="${type}"`;
  switch(type){
    case 'reg':  return `<select ${d} aria-label="register">${o('A','A')}${o('B','B')}</select>`;
    case 'num':  return `<input type="number" min="-9" max="20" value="${v}" ${d} aria-label="number">`;
    case 'var':  return `<select ${d} aria-label="source">${VARS.map(x => o(x, x)).join('')}</select>`;
    case 'val':  return `<select ${d} aria-label="value">${o('A','A')}${o('B','B')}${Array.from({length:13}, (_, k) => o(k, k)).join('')}</select>`;
    case 'cond': return `<select ${d} aria-label="comparison">${CONDS.map(x => o(x, 'A ' + x + ' B')).join('')}</select>`;
    case 'line': return `<select ${d} aria-label="line">${Array.from({length:MAX_CARDS}, (_, k) => o(k + 1, 'line ' + pad(k + 1))).join('')}</select>`;
    case 'move': return `<select ${d} aria-label="move">${MOVES.slice(1).map((m, k) => o(k + 1, m.name)).join('')}</select>`;
  }
  return '';
}
function lineFields(c, ci){
  const F = (fi, t) => fieldHTML(ci, fi, t, c.f[fi]), L = s => `<span class="lbl">${s}</span>`;
  switch(c.op){
    case 'SET':  return F(0,'reg') + L('←') + F(1,'num');
    case 'LOAD': return F(0,'reg') + L('←') + F(1,'var');
    case 'ADD':  return F(0,'reg') + L('+=') + F(1,'val');
    case 'SUB':  return F(0,'reg') + L('−=') + F(1,'val');
    case 'SWAP': return L('swap A ⇄ B');
    case 'JIF':  return F(0,'cond') + L('then go to') + F(1,'line');
    case 'JMP':  return L('go to') + F(0,'line');
    case 'OUT':  return F(0,'move') + L('power') + F(1,'val');
    case 'REP':  return L('fix') + F(0,'line');
  }
  return '';
}
/* Friendly checks so new players see problems before the fight does. */
function analyse(cards){
  const issues = [], firstOut = cards.findIndex(c => c.op === 'OUT');
  if(!cards.length) issues.push({line:-1, text:'Your program is empty, so it will Stall every round.'});
  else if(firstOut < 0) issues.push({line:-1, text:'There is no OUT card, so your program can never commit a move.'});
  cards.forEach((c, k) => {
    const tgt = c.op === 'JIF' ? c.f[1] : (c.op === 'JMP' || c.op === 'REP') ? c.f[0] : null;
    if(tgt && tgt > cards.length) issues.push({line:k, text:`Line ${pad(k + 1)} points to line ${pad(tgt)}, which doesn't exist${c.op === 'REP' ? '' : ', so that path will Stall'}.`});
    if(c.op === 'JMP' && tgt === k + 1) issues.push({line:k, text:`Line ${pad(k + 1)} jumps to itself: an endless loop that thinks itself to death.`});
  });
  const avgHl = cards.length ? cards.reduce((s, c) => s + OPS[c.op].hl, 0) / cards.length : 0;
  return {issues, firstOut, avgHl};
}

function renderBuild(){
  const i = G.buildIdx, cards = G.builds[i], pvp = G.mode === 'pvp';
  const A = analyse(cards), bad = new Set(A.issues.map(x => x.line)), full = cards.length >= MAX_CARDS;
  const groups = Object.keys(CATS).map(cat => `<div class="lib-group"><div class="eyebrow" style="color:${CATS[cat].color}">${CATS[cat].name}</div>
    ${Object.entries(OPS).filter(([, o]) => o.cat === cat).map(([k, o]) => `<button class="lib-item" style="--c:${CATS[cat].color}" data-a="add" data-op="${k}" ${full ? 'disabled' : ''} title="Add ${o.label} to your program">
      ${opBadge(k)}<span class="t"><b>${o.label}</b><small>${o.desc}</small></span><span class="hl" title="Half-life">${icon('hourglass')}${o.hl}</span></button>`).join('')}</div>`).join('');
  const rows = cards.length ? cards.map((c, ci) => `
    <div class="pline ${bad.has(ci) ? 'bad' : ''} ${c.id === G.justAdded ? 'fresh' : ''}" data-l="${ci}" style="--c:${opColor(c.op)}">
      <span class="ln">${pad(ci + 1)}</span>${opBadge(c.op)}
      <span class="opname" style="color:${opColor(c.op)}">${OPS[c.op].label}</span>
      <span class="fields">${lineFields(c, ci)}</span>
      <span class="hl" title="Half-life: ${OPS[c.op].hl} rounds">${icon('hourglass')}${OPS[c.op].hl}</span>
      <span class="tools">
        <button class="btn ghost icon" data-a="up" data-ci="${ci}" ${ci === 0 ? 'disabled' : ''} title="Move up" aria-label="Move line ${ci + 1} up">${icon('up')}</button>
        <button class="btn ghost icon" data-a="down" data-ci="${ci}" ${ci === cards.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move line ${ci + 1} down">${icon('down')}</button>
        <button class="btn ghost icon" data-a="del" data-ci="${ci}" title="Remove" aria-label="Remove line ${ci + 1}">${icon('trash')}</button>
      </span>
    </div>`).join('') : `<div class="empty-state">${icon('code')}<h3 style="margin:4px 0">No cards yet</h3>
      <p style="margin:0 0 14px">Add instructions from the library, or start from a ready-made program.</p>
      <div class="cta" style="justify-content:center;margin:0"><button class="btn sm" data-a="preset" data-k="mender">${icon('plus')} Self-Healing Mender</button><button class="btn sm" data-a="preset" data-k="ghost">${icon('plus')} Ghost-Step Feinter</button></div></div>`;
  const stab = Math.round(Math.max(0, Math.min(1, (A.avgHl - 4) / 6)) * 100);
  const cost = A.firstOut < 0 ? '—' : `${thinkCost(A.firstOut + 1)} life / round`;
  const zone = G.returnTo === 'zone';   // opened from the Zone's compiler terminal (zone.js)
  const eyebrow = zone ? `${icon('globe')} The Zone · compiler terminal` : pvp ? `${icon('users')} Two players · editor ${i + 1} of 2`
    : G.returnTo === 'online' ? `${icon('users')} Online room · your program` : `${icon('bot')} Versus a bot · step 2 of 2`;
  const title = pvp ? `<input class="textin" data-name="${i}" value="${esc(G.names[i])}" maxlength="18" aria-label="Your name" style="font-size:22px;font-weight:700;width:260px">` : 'Write your program';
  const opp = pvp || G.returnTo ? '' : `<span class="pill" style="padding:3px 12px 3px 3px;font-size:13px"><span class="avatar sm">${avatar(G.bot)}</span> vs ${esc(G.names[1])}</span>`;
  return `${topbar()}<main class="page wide">
    <button class="btn ghost sm" data-a="build-back">${icon('back')} Back</button>
    <div class="build-head">
      <div><span class="eyebrow">${eyebrow}</span><h1>${title}</h1></div>
      <div class="cta" style="margin:0;align-items:center">${opp}
        <button class="btn primary lg" data-a="start">${zone ? icon('globe') + ' Deploy to the Zone' : G.returnTo === 'online' ? icon('users') + ' Back to room' : pvp && i === 0 ? icon('lock') + ' Lock in & pass' : icon('play') + ' Start battle'}</button></div>
    </div>
    <div class="build-grid">
      <aside class="card lib"><h3>${icon('plus')} Card library</h3><p class="muted" style="font-size:13px;margin:0 0 12px">Click a card to add it to the end of your program.</p>${groups}</aside>
      <section>
        <div class="hint">${icon('info')}<span>Lines run top to bottom from <b>01</b> until an <b>OUT</b> commits a move. Use <b>LOAD</b> + <b>IF</b> to react to the fight. ${thinkRule()}</span></div>
        ${A.issues.map(x => `<div class="hint warn">${icon('info')}<span>${x.text}</span></div>`).join('')}
        <div class="card" style="padding:14px"><div class="eyebrow" style="margin-bottom:10px">${icon('code')} ${pvp ? esc(G.names[i]) + '’s' : 'Your'} program · ${cards.length}/${MAX_CARDS} cards</div><div class="prog">${rows}</div></div>
      </section>
      <aside>
        ${hasCreature() ? specimenPanel() : ''}
        <div class="card">
          <h3>${icon('cpu')} Program stats</h3>
          <div class="statrow"><span class="muted">Cards</span><b>${cards.length} / ${MAX_CARDS}</b></div>
          <div class="statrow" title="Lines run on the straight path down to the first OUT"><span class="muted">Cost to first OUT</span><b>${cost}</b></div>
          <div class="statrow" style="display:block"><div style="display:flex;justify-content:space-between"><span class="muted">Stability (avg half-life)</span><b>${A.avgHl ? A.avgHl.toFixed(1) : '—'}</b></div>
            <div class="meter" style="margin-top:6px"><i style="width:${stab}%;background:linear-gradient(90deg,var(--amber),var(--phosphor))"></i></div></div>
          <div class="statrow"><span class="muted">REPAIR cards</span><b>${cards.filter(c => c.op === 'REP').length}</b></div>
        </div>
        <div class="card" style="margin-top:16px">
          <h3>${icon('spark')} Starter programs</h3>
          <p class="muted" style="font-size:13px;margin:0 0 8px">Loading one replaces the current program.</p>
          ${Object.entries(PRESETS).map(([k, b]) => `<button class="preset" data-a="preset" data-k="${k}"><span class="avatar sm">${avatar(k)}</span><span><b>${b.name}</b><small>${b.make().length} card${b.make().length > 1 ? 's' : ''} · ${b.tags[0]}</small></span></button>`).join('')}
          <button class="btn ghost sm" data-a="clear" style="margin-top:6px">${icon('trash')} Clear program</button>
          <details class="ref"><summary>Reference: LOAD sources &amp; move codes</summary>
            <div class="reflist">${VARS.map(v => `<div><code>${v}</code> <span class="muted">${VAR_DESC[v]}</span></div>`).join('')}</div>
            <div class="reflist" style="margin-top:8px">${MOVES.map((m, k) => `<div><code>${k}</code> ${m.name}</div>`).join('')}</div>
          </details>
        </div>
      </aside>
    </div>
  </main>`;
}

/* ---------- battle screen ---------- */
const LOG_ICON = {info:'info', think:'cpu', note:'info', result:'heart', mut:'spark', dec:'hourglass', crumble:'crack', repair:'rep', focus:'gem', death:'skull', yield:'yield', win:'trophy'};
const SPEEDS = [['Slow', 220], ['Normal', 90], ['Fast', 25], ['Instant', 0]];

function codeLine(i, p, c, idx){
  const m = isMutated(c);
  const tip = `${OPS[c.op].desc} Half-life ${OPS[c.op].hl}, integrity ${Math.max(0, c.integ)}/${MAX_INTEG}.${m ? ' Mutated from: ' + fmt(c.orig) : ''}`;
  return `<div class="cl i${c.integ} ${c.flash} ${p.ranIds.has(c.id) && !c.flash ? 'ran' : ''}" id="cl-${i}-${idx}" style="--c:${opColor(c.op)}" title="${esc(tip)}">
    <span class="n">${pad(idx + 1)}</span>${opBadge(c.op)}<span class="tx">${esc(fmt(c))}${m ? ' <span class="mut">✱</span>' : ''}</span>
    <span class="hl">${icon('hourglass')}${OPS[c.op].hl}</span><span class="pips">${[0, 1, 2].map(k => `<i class="${k < c.integ ? 'on' : ''}"></i>`).join('')}</span></div>`;
}
function fighter(i){
  const p = G.players[i], pct = Math.max(0, p.life / START_LIFE * 100), low = p.life < START_LIFE * .25;
  const pips = Array.from({length:Math.max(5, p.focus)}, (_, k) => `<i class="${k < p.focus ? 'on' : ''}"></i>`).join('');
  const role = G.mode === 'ai' ? (i === 0 ? 'Your program' : 'Bot program')
    : G.mode === 'story' ? (i === 0 ? 'Your program' : 'Hostile program')
    : G.mode === 'online' ? (i === G.online.room.you ? 'Your program' : 'Opponent') : `Player ${i + 1}`;
  const code = p.cards.length ? p.cards.map((c, idx) => codeLine(i, p, c, idx)).join('')
    : `<div class="empty-state" style="padding:18px">${icon('crack')}<div>Every card has decayed.<br>This program can only Stall.</div></div>`;
  return `<section class="card fighter">
    <div class="who"><div class="avatar">${avatar(G.avatars[i])}</div><div style="min-width:0"><h2>${esc(p.name)}</h2><small>${role} · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}</small></div></div>
    <div class="lifebar" title="Life"><div class="fill ${low ? 'low' : ''}" id="fill-${i}" style="width:${pct}%"></div><div class="txt">${icon('heart')}<span id="life-${i}">${Math.max(0, p.life)} / ${START_LIFE}</span></div></div>
    <div class="chips">
      <span class="chip" title="Stored focus: pays for power above ${CAP}, or for Heal">${icon('gem')}<span class="focus-pips">${pips}</span><b>${p.focus}</b></span>
      <span class="chip" title="Registers keep their values between rounds">A <b>${p.regs.A}</b> · B <b>${p.regs.B}</b></span>
      <span class="chip" title="Last move">${icon(MOVES[p.lastMove].key)} ${MOVES[p.lastMove].name}</span>
    </div>
    <div class="chips" style="margin-top:-2px">
      <span class="chip" title="Total life spent thinking">${icon('cpu')} <b>${p.st.think}</b> thought</span>
      <span class="chip" title="Mutations so far">${icon('spark')} <b>${p.st.mut}</b></span>
      <span class="chip" title="Cards crumbled">${icon('crack')} <b>${p.st.crumble}</b></span>
    </div>
    ${hasCreature() ? fighterCreature(i) : ''}
    <div class="eyebrow" style="margin-top:6px">${icon('code')} Program</div>
    <div class="code" id="code-${i}">${code}</div>
  </section>`;
}
function moveCard(i){
  const P = G.players, c = G.clash;
  if(!c) return `<div class="mv ${G.busy ? 'thinking' : ''}" id="mv-${i}"><div class="owner">${esc(P[i].name)}</div>
    ${moveArt('cpu', 'var(--line-strong)', 'lg')}<div class="nm faint">${G.busy ? 'Thinking…' : 'Ready'}</div><div class="pw">&nbsp;</div></div>`;
  const M = MOVES[c.o[i].move];
  return `<div class="mv ${c.fresh ? 'pop' : ''}" id="mv-${i}" style="--mc:${M.color}"><div class="owner">${esc(P[i].name)}</div>${moveArt(M.key, M.color, 'lg')}
    <div class="nm" style="color:${M.color}">${M.name}</div><div class="pw">power ${c.pw[i]}</div>
    ${c.dmg[i] ? `<span class="dmg minus">−${c.dmg[i]}</span>` : ''}${c.heal[i] ? `<span class="dmg plus">+${c.heal[i]}</span>` : ''}</div>`;
}
function overModal(){
  const o = G.over, P = G.players, w = o.winner;
  const head = w >= 0 ? `<div class="avatar lg" style="margin:0 auto">${avatar(G.avatars[w])}</div>` : `<div class="bigico">${icon('skull')}</div>`;
  const lost = (G.mode === 'ai' && w === 1) || (G.mode === 'online' && w !== G.online.room.you);
  const color = w < 0 ? 'var(--ink-dim)' : lost ? 'var(--crimson)' : 'var(--phosphor)';
  const buttons = G.mode === 'online'
    ? `<button class="btn primary" data-a="online-next">${icon('counter')} Next match</button>
      <button class="btn" data-a="online-room">${icon('users')} Back to room</button>
      <button class="btn ghost" data-a="view-board">${icon('code')} View board</button>`
    : `<button class="btn primary" data-a="rematch">${icon('counter')} Rematch</button>
      <button class="btn" data-a="rebuild">${icon('edit')} Edit program</button>
      <button class="btn ghost" data-a="view-board">${icon('code')} View board</button>
      <button class="btn ghost" data-a="home">${icon('home')} Home</button>`;
  return `<div class="overlay"><div class="card modal" role="dialog" aria-label="${esc(o.title)}">
    ${head}
    <div class="eyebrow" style="margin-top:14px">${icon(w >= 0 ? 'trophy' : 'skull')} After ${G.round} round${G.round === 1 ? '' : 's'}</div>
    <h2 style="color:${color}">${esc(o.title)}</h2><p class="muted" style="margin:0">${esc(o.sub)}</p>
    <div class="stats">${P.map((p, i) => `<div class="card"><div style="display:flex;align-items:center;gap:8px;margin-bottom:4px"><span class="avatar sm">${avatar(G.avatars[i])}</span><b>${esc(p.name)}</b></div>
      <div class="statrow"><span class="muted">${icon('heart')} Life left</span><b>${Math.max(0, p.life)}</b></div>
      <div class="statrow"><span class="muted">${icon('cpu')} Spent thinking</span><b>${p.st.think}</b></div>
      <div class="statrow"><span class="muted">${icon('spark')} Mutations</span><b>${p.st.mut}</b></div>
      <div class="statrow"><span class="muted">${icon('crack')} Cards lost</span><b>${p.st.crumble}</b></div></div>`).join('')}</div>
    <div class="cta" style="justify-content:center;margin-top:0">${buttons}</div>
  </div></div>`;
}
function renderBattle(){
  const c = G.clash, over = G.over, rad = (1 + G.round * RAD_GROWTH).toFixed(2);
  const notes = c ? c.notes.map(t => `<div class="note">${icon('info')}<span>${esc(t)}</span></div>`).join('')
    : `<div class="note">${icon('info')}<span>${G.round ? 'Both programs are thinking…' : `Press <b>Run round</b> to execute both programs. Each highlighted line is a thought: ${thinkRule(true)}.`}</span></div>`;
  return `${topbar()}<main class="page wide">
    <div class="battle-bar">
      <button class="btn ghost sm" data-a="leave">${icon('back')} Leave</button>
      <div class="round-info"><span class="eyebrow">Round</span><span class="r">${G.round}<span class="faint" style="font-size:14px"> / ${MAX_ROUNDS}</span></span>
        <div class="meter rprog"><i style="width:${G.round / MAX_ROUNDS * 100}%;background:linear-gradient(90deg,var(--amber),var(--isotope))"></i></div></div>
      <span class="rad" title="Background radiation multiplies every card's chance to decay">${icon('rad')} ×${rad}</span>
      <span class="spacer"></span>
      <span class="muted" style="font-size:13px">Speed</span>
      <div class="seg">${SPEEDS.map(([n, v]) => `<button class="${G.speed === v ? 'on' : ''}" data-a="speed" data-v="${v}">${n}</button>`).join('')}</div>
    </div>
    <div class="battle-grid">
      ${fighter(0)}
      <section class="card arena">
        <div class="clash">${moveCard(0)}<div class="vs">VS</div>${moveCard(1)}</div>
        <div class="notes">${notes}</div>
        ${over && G.overHidden ? `<div class="over-banner"><span><b>${esc(over.title)}</b> <span class="muted">${esc(over.sub)}</span></span><button class="btn sm primary" data-a="show-over">Results</button></div>` : ''}
        <div class="controls">
          <button class="btn primary" data-a="run" ${G.busy || over || G.auto ? 'disabled' : ''}>${icon('play')} Run round <span class="kbd">Space</span></button>
          <button class="btn ${G.auto ? 'on' : ''}" data-a="auto" ${over ? 'disabled' : ''}>${G.auto ? icon('pause') + ' Pause' : icon('ffwd') + ' Auto-play'}</button>
        </div>
        <div class="eyebrow" style="margin-bottom:6px">${icon('book')} Battle log</div>
        <div class="log">${G.log.map(e => `<div class="le ${e.type}"><span class="rd">R${e.round}</span>${icon(LOG_ICON[e.type] || 'info')}<div>${e.html}</div></div>`).join('')}</div>
      </section>
      ${fighter(1)}
    </div>
  </main>${over && !G.overHidden ? overModal() : ''}`;
}

/* ---------- round flow ---------- */
function addLog(type, html){ G.log.unshift({type, round:G.round, html}); if(G.log.length > 300) G.log.pop(); }
function setLife(i, v){
  const t = document.getElementById(`life-${i}`), f = document.getElementById(`fill-${i}`);
  if(t) t.textContent = `${Math.max(0, v)} / ${START_LIFE}`;
  if(f){ f.style.width = Math.max(0, v / START_LIFE * 100) + '%'; f.classList.toggle('low', v < START_LIFE * .25); }
}
function endGame(w, title, sub){
  const P = G.players;
  if(!title) title = w < 0 ? 'Draw' : G.mode === 'ai' ? (w === 0 ? 'Victory!' : 'Defeat')
    : G.mode === 'online' ? (w === G.online.room.you ? 'Victory!' : 'Defeat') : `${P[w].name} wins!`;
  G.over = {winner:w, title, sub}; G.overHidden = false; G.auto = false;
  addLog(w < 0 ? 'death' : 'win', `<b>${esc(title)}</b> ${esc(sub)}`);
  const mine = G.mode === 'ai' || G.mode === 'story' ? 0 : G.mode === 'online' ? G.online.room.you : -1;   // -1: nobody's side to take
  FX.end(w < 0 ? 'draw' : mine < 0 || w === mine ? 'win' : 'lose');
}
function startBattle(){
  useRng(null);   // normal games use fresh randomness; online 1v1 seeds it right after this
  if(G.mode === 'ai' && G.bot === 'custom' && G.custom){   // an opponent loaded from the online arena
    G.builds[1] = G.custom.cards.map(a => mk(...a)); G.names[1] = G.custom.name; G.avatars = ['p1', G.custom.avatar || 'random'];
  } else if(G.mode === 'ai'){
    const keys = Object.keys(PRESETS), k = G.bot === 'random' ? keys[rnd(keys.length)] : G.bot;
    if(G.bot === 'random') G.bot = k;   // revealed: Rematch and the editor mean this bot now (picking Mystery bot again re-rolls)
    G.builds[1] = PRESETS[k].make(); G.names[1] = PRESETS[k].name; G.avatars = ['p1', k];
  } else G.avatars = ['p1', 'p2'];
  G.players = [0, 1].map(i => newPlayer(G.names[i], G.mode === 'pvp' || i === 0, G.builds[i]));
  Object.assign(G, {round:0, log:[], over:null, overHidden:false, clash:null, auto:false, busy:false, screen:'battle'});
  addLog('info', `Programs loaded: <b>${esc(G.names[0])}</b> (${G.builds[0].length} cards) vs <b>${esc(G.names[1])}</b> (${G.builds[1].length} cards). Radiation nominal.`);
  render();
}
async function playRound(){
  if(G.busy || G.over) return;
  G.busy = true;
  const P = G.players;
  G.round++;
  P.forEach(p => p.cards.forEach(c => c.flash = ''));
  const r = [exec(P[0], ctxFor(P[0], P[1], G.round)), exec(P[1], ctxFor(P[1], P[0], G.round))];
  G.clash = null; render();
  FX.round();

  // 1. animate both programs thinking, line by line
  const start = [P[0].life, P[1].life], n = Math.max(r[0].trace.length, r[1].trace.length);
  if(G.speed > 0) for(let k = 0; k < n; k++){
    for(const i of [0, 1]){
      if(k >= r[i].trace.length) continue;
      document.querySelectorAll(`#code-${i} .cl.active`).forEach(e => e.classList.remove('active'));
      if(hasCreature()) creatureStep(i, r[i].trace[k]);
      const el = document.getElementById(`cl-${i}-${r[i].trace[k]}`);
      if(el) el.classList.add('active', 'ran');
      FX.tick(i);
      setLife(i, start[i] - thinkCost(k + 1));
    }
    await sleep(G.speed);
    if(G.players !== P) return;   // the player left and another fight replaced this one: stop touching it
  }
  for(const i of [0, 1]){
    const p = P[i], t = r[i].trace.length;
    p.life = start[i] - r[i].cost; p.regs = r[i].regs; p.ranIds = r[i].executed; p.st.think += r[i].cost;
    const what = r[i].out ? `<b style="color:${MOVES[r[i].out.move].color}">${MOVES[r[i].out.move].name}</b> ×${r[i].out.raw}` : `<span style="color:var(--crimson)">${r[i].reason}</span>`;
    addLog('think', `<b>${esc(p.name)}</b> thought ${t} step${t === 1 ? '' : 's'} (−${r[i].cost} life) → ${what}`);
  }
  const thinkDead = [0, 1].filter(i => r[i].died);
  if(thinkDead.length){
    thinkDead.forEach(i => addLog('death', `<b>${esc(P[i].name)}</b> thought itself to death.`));
    if(thinkDead.length === 2) endGame(-1, 'Double burnout', 'Both programs spent their last life thinking.');
    else endGame(1 - thinkDead[0], null, `${P[thinkDead[0]].name} thought itself to death.`);
    G.busy = false; render(); return;
  }

  // 2. resolve the two committed moves
  const o = r.map(x => x.out ? {...x.out} : {move:0, raw:0});
  const yields = [0, 1].filter(i => o[i].move === 8);
  if(yields.length){
    G.clash = {o, pw:[0, 0], dmg:[0, 0], heal:[0, 0], notes:[], fresh:true};
    yields.forEach(i => { P[i].life = Math.ceil(P[i].life / 2); addLog('yield', `<b>${esc(P[i].name)}</b> yielded and keeps ${P[i].life} life.`); });
    if(yields.length === 2) endGame(-1, 'Mutual surrender', 'Both programs yielded in the same round.');
    else endGame(1 - yields[0], null, `${P[yields[0]].name} yielded, keeping ${P[yields[0]].life} life.`);
    G.busy = false; render(); FX.clash(P, o, G.clash); return;
  }
  const res = resolve(P, o);
  G.clash = {o, ...res, fresh:true};
  res.notes.forEach(t => addLog('note', esc(t)));
  addLog('result', [0, 1].map(i => `<b>${esc(P[i].name)}</b> ${res.dmg[i] ? `<span style="color:var(--crimson)">−${res.dmg[i]}</span>` : '±0'}${res.heal[i] ? ` <span style="color:var(--phosphor)">+${res.heal[i]}</span>` : ''}`).join(' · '));
  render();
  FX.clash(P, o, res);
  await sleep(G.speed > 0 ? 550 : 0);
  if(G.players !== P) return;

  // 3. radioactive decay, then repairs
  const events = [...decayPlayer(P[0], G.round), ...decayPlayer(P[1], G.round), ...applyRepairs(P[0], r[0].repairs), ...applyRepairs(P[1], r[1].repairs)];
  events.forEach(e => addLog(e.type, e.html));
  render();
  FX.decay(events);
  if(P.some(p => p.cards.some(c => c.dead))){
    await sleep(G.speed > 0 ? 950 : 0);
    if(G.players !== P) return;
    P.forEach(p => p.cards = p.cards.filter(c => !c.dead));
  }

  // 4. winner?
  const dead = [0, 1].filter(i => P[i].life <= 0);
  if(dead.length === 2) endGame(-1, 'Draw', 'Both programs went dark in the same round.');
  else if(dead.length === 1) endGame(1 - dead[0], null, `${P[dead[0]].name} was reduced to 0 life.`);
  else if(G.round >= MAX_ROUNDS){
    if(P[0].life === P[1].life) endGame(-1, 'Draw', `Round limit reached with ${P[0].life} life each.`);
    else { const w = P[0].life > P[1].life ? 0 : 1; endGame(w, null, `Round limit reached: ${P[w].life} vs ${P[1 - w].life} life.`); }
  }
  G.busy = false; render();
}
async function autoRun(){
  while(G.auto && !G.over && G.screen === 'battle'){
    await playRound();
    await sleep(G.speed > 0 ? 600 : 40);
  }
  G.auto = false;
  if(G.screen === 'battle' && !G.over) render();   // a finished game is already drawn: again would replay the result window's entrance
}

/* ---------- rendering & input ---------- */
const SCREENS = {home:renderHome, bots:renderBots, guide:renderGuide, handoff:renderHandoff, build:renderBuild, battle:renderBattle};
/* A redraw replaces every control, so the one with keyboard focus is found again in the new page by its tag and
   data-* attributes (the nth of several alike) and focused, caret and all. Otherwise each press would throw a
   keyboard player back to the top of the page. */
const ctlKey = el => el.tagName + JSON.stringify(el.dataset);
const ctlsLike = k => [...$('#app').querySelectorAll('button, input, select')].filter(e => ctlKey(e) === k);
/* Only focus the browser shows as keyboard focus is kept (:focus-visible, which a text box always has). A button
   clicked with the mouse lets go of it as before: still focused, it would take the Space and Escape meant for the
   battle (Space pressing it again). A browser without :focus-visible keeps the old behaviour. */
const keyFocus = el => { try{ return el.matches(':focus-visible'); }catch(e){ return false; } };
/* The battle log and opened <details> panels are rebuilt too. The log keeps the entries its reader scrolled to in
   view (new ones arrive on top; a reader at the very top keeps seeing the newest), and an opened panel stays open,
   found again by its summary text (the nth of several alike). */
const panels = () => { const seen = {}; return [...$('#app').querySelectorAll('details')].map(d => { const t = d.querySelector('summary')?.textContent; seen[t] = (seen[t] || 0) + 1; return [d, t + '#' + seen[t]]; }); };
function render(){
  G.redrawDue = false;
  const a = document.activeElement, k = a && $('#app').contains(a) && Object.keys(a.dataset || {}).length && keyFocus(a) ? ctlKey(a) : null;
  const n = k ? ctlsLike(k).indexOf(a) : -1, caret = n >= 0 && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  const log = $('#app .log'), logTop = log ? log.scrollTop : 0, logH = logTop && log.scrollHeight, open = new Set(panels().filter(p => p[0].open).map(p => p[1]));
  $('#app').innerHTML = SCREENS[G.screen]();
  const f = n >= 0 && ctlsLike(k)[n];
  if(f && !f.disabled){ f.focus({preventScroll:true}); if(caret) f.setSelectionRange(...caret); }
  const log2 = logTop && $('#app .log');
  if(log2) log2.scrollTop = logTop + log2.scrollHeight - logH;
  if(open.size) for(const [d, t] of panels()) if(open.has(t)) d.open = true;
  FX.scene(G.screen);
  if(G.screen !== G.lastScreen){ window.scrollTo(0, 0); G.lastScreen = G.screen; G.shownAt = performance.now(); }
  if(G.clash) G.clash.fresh = false;
  G.justAdded = null;
}
const starter = () => loadProgram() || PRESETS.mender.make();
const ACT = {
  home:        () => { G.auto = false; G.screen = 'home'; },
  guide:       () => { if(G.screen !== 'guide') G.guideBack = G.screen; G.screen = 'guide'; },
  'guide-back':() => { G.screen = G.guideBack || 'home'; },
  scroll:      b => { document.getElementById(b.dataset.id)?.scrollIntoView({behavior:'smooth', block:'start'}); return true; },
  quick:       () => { G.mode = 'ai'; G.bot = 'leech'; G.names = ['Player', PRESETS.leech.name]; G.builds = [PRESETS.mender.make(), []]; startBattle(); return true; },
  bots:        () => { G.screen = 'bots'; },
  pvp:         () => { G.mode = 'pvp'; G.names = ['Player 1', 'Player 2']; G.builds = [PRESETS.mender.make(), PRESETS.mender.make()]; G.buildIdx = 0; G.screen = 'build'; },
  'pick-bot':  b => { const k = b.dataset.bot; G.mode = 'ai'; G.bot = k; G.names = ['Player', k === 'random' ? 'Mystery bot' : PRESETS[k].name]; G.builds = [starter(), []]; G.buildIdx = 0; G.screen = 'build'; },
  add:         b => { const c = G.builds[G.buildIdx]; if(c.length < MAX_CARDS){ c.push(mk(b.dataset.op, ...DEF[b.dataset.op](c.length))); G.justAdded = c[c.length - 1].id; } },
  up:          b => { const c = G.builds[G.buildIdx], k = +b.dataset.ci; [c[k - 1], c[k]] = [c[k], c[k - 1]]; },
  down:        b => { const c = G.builds[G.buildIdx], k = +b.dataset.ci; [c[k + 1], c[k]] = [c[k], c[k + 1]]; },
  del:         b => { G.builds[G.buildIdx].splice(+b.dataset.ci, 1); },
  preset:      b => { G.builds[G.buildIdx] = PRESETS[b.dataset.k].make(); },
  clear:       () => { G.builds[G.buildIdx] = []; },
  'build-back':() => { G.screen = G.mode === 'ai' ? 'bots' : 'home'; },
  start:       () => { if(G.mode === 'pvp' && G.buildIdx === 0) G.screen = 'handoff'; else { startBattle(); return true; } },
  'handoff-ok':() => { G.buildIdx = 1; G.screen = 'build'; },
  run:         () => { playRound(); return true; },
  auto:        () => { G.auto = !G.auto; if(G.auto){ autoRun(); return true; } },
  speed:       b => { G.speed = +b.dataset.v; },
  rematch:     () => { startBattle(); return true; },
  rebuild:     () => { G.auto = false; G.buildIdx = 0; if(G.mode === 'ai') G.builds[0] = loadProgram() || G.builds[0]; G.screen = 'build'; },   // your saved program, not the starter a Quick match lent you: the editor saves what it shows
  leave:       () => { G.auto = false; G.screen = G.bot === 'custom' && G.mode === 'ai' ? 'arena' : G.mode === 'ai' ? 'bots' : 'home'; },
  'view-board':() => { G.overHidden = true; },
  'show-over': () => { G.overHidden = false; },
  sound:       () => { FX.toggle(); },
};
document.addEventListener('click', e => {
  if(e.detail > 1 && performance.now() - (G.shownAt || 0) < 500) return;   // the rest of a double-click whose first click opened this screen
  const b = e.target.closest('[data-a]');
  if(!b || b.disabled || !ACT[b.dataset.a]) return;
  const handled = ACT[b.dataset.a](b);
  if(G.screen === 'build' && G.mode === 'ai' && G.buildIdx === 0) saveProgram();
  if(!handled) render();
});
document.addEventListener('change', e => {
  const t = e.target;
  if(t.dataset.name !== undefined){ const k = +t.dataset.name; G.names[k] = t.value.trim().slice(0, 18) || `Player ${k + 1}`; return; }
  if(!t.dataset.t) return;
  const c = G.builds[G.buildIdx][+t.dataset.ci], ty = t.dataset.t;
  let v = t.value;
  if(ty === 'num') v = Math.max(-9, Math.min(20, parseInt(v, 10) || 0));
  else if(ty === 'line' || ty === 'move') v = +v;
  else if(ty === 'val') v = (v === 'A' || v === 'B') ? v : +v;
  c.f[+t.dataset.fi] = v; c.orig = {op:c.op, f:[...c.f]};
  if(G.mode === 'ai' && G.buildIdx === 0) saveProgram();
  if(G.pressing) G.redrawDue = true; else render();
});
/* A number box commits its value when it loses focus, usually because a button is being pressed. Redrawing then
   would swap that button out from under the pointer and its click would never arrive, so during a press the
   redraw waits for the release. mousedown and mouseup bracket the focus move for a finger tap too (its pointerup
   comes first); a press that turns into a drag ends with dragend instead. A press on a select does not count:
   its menu can keep the release from reaching the page. */
document.addEventListener('mousedown', e => { G.pressing = !e.target.closest('select'); }, true);
for(const ev of ['mouseup', 'dragend']) document.addEventListener(ev, () => { G.pressing = false; if(G.redrawDue) setTimeout(() => { if(G.redrawDue) render(); }); }, true);
document.addEventListener('keydown', e => {
  if(G.screen !== 'battle' || e.target.closest('input,select,textarea,button')) return;
  if(e.code === 'Space'){ e.preventDefault(); if(!G.busy && !G.over && !G.auto) playRound(); }
  if(e.key === 'Escape' && G.over && !G.overHidden){ G.overHidden = true; render(); }
});

render();
