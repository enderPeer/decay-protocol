/* ============================================================
   STORY MODE — a campaign that teaches the game one function at
   a time. Every cell holds an enemy program constructed around
   one new card, move, sensor or rule (story-data.js), and a coach
   explains each round in plain words: what both programs thought,
   why the moves did what they did, and what decayed.
   It wires itself into ui.js by wrapping a few of its functions,
   the same way ai-lab.js and online-client.js wrap ACT handlers.
   ============================================================ */
const STORY_SAVE = 'decay-protocol-story';
const STORY_RULES = {...RULES};                    // the normal rules, restored for every other battle
const STORY_SHIELD = {decayScale:0, focusEvap:0};  // a shielded cell: no decay, stored focus stays put

/* Programs are [op, ...fields] lists in story-data.js and in storage; only well-formed ones are trusted. */
const FIELD_OK = {
  reg:v => v === 'A' || v === 'B', num:v => Number.isInteger(v) && v >= -9 && v <= 20, var:v => VARS.includes(v),
  val:v => v === 'A' || v === 'B' || (Number.isInteger(v) && v >= 0 && v <= 20), cond:v => CONDS.includes(v),
  line:v => Number.isInteger(v) && v >= 1 && v <= MAX_CARDS, move:v => Number.isInteger(v) && v >= 0 && v <= 8,
};
const stValid = a => Array.isArray(a) && a.length <= MAX_CARDS && a.every(x => Array.isArray(x) && OPS[x[0]]
  && x.length === OPS[x[0]].fields.length + 1 && OPS[x[0]].fields.every((t, k) => FIELD_OK[t](x[k + 1])));
const stCards = a => a.map(x => mk(...x));
const stArr = cards => cards.map(c => [c.op, ...c.f]);
const paras = x => Array.isArray(x) ? x : x ? [String(x)] : [];   // text may be one string or a list of paragraphs
const stChapterOk = c => !!(c && c.id && c.title && c.teaches && c.enemy && stValid(c.enemy.cards) && Array.isArray(c.goals) && c.goals.length);
const HAS_STORY = typeof STORY !== 'undefined' && !!STORY && Array.isArray(STORY.chapters) && STORY.chapters.length > 0 && STORY.chapters.every(stChapterOk);
if(typeof STORY !== 'undefined' && !HAS_STORY) console.warn('story-data.js is malformed, so story mode is switched off.');

/* Saved progress (SP): stars per cell, your program per cell, the concepts already explained.
   Every change re-reads the store first, so two open tabs do not undo each other's progress. */
let STORY_STORE = true;   // false when the browser blocks storage: progress then lasts for this visit
function storyRead(){
  let s = null;
  try{ s = JSON.parse(localStorage.getItem(STORY_SAVE) || 'null'); }
  catch(e){ if(!(e instanceof SyntaxError)){ STORY_STORE = false; return null; } }
  const out = {stars:{}, progs:{}, seen:[]};
  if(s && typeof s === 'object'){
    for(const [id, v] of Object.entries(s.stars || {})) if(Array.isArray(v)) out.stars[id] = [0, 1, 2].map(k => !!v[k]);
    for(const [id, v] of Object.entries(s.progs || {})) if(stValid(v)) out.progs[id] = v;
    if(Array.isArray(s.seen)) out.seen = s.seen.filter(x => typeof x === 'string');
  }
  return out;
}
const SP = storyRead() || {stars:{}, progs:{}, seen:[]};
function storyCommit(change){
  const s = STORY_STORE && storyRead();
  if(s){
    change(s);
    try{ localStorage.setItem(STORY_SAVE, JSON.stringify(s)); Object.assign(SP, s); return; }
    catch(e){ STORY_STORE = false; }
  }
  change(SP);
}

/* This visit only: where you are, hints and solutions shown, and the one fight story mode started
   (fight): the coach, the scoring and the results only ever look at that fight. */
const SC = {view:'map', idx:0, hints:{}, sol:{}, carried:null, ex:[null, null], coach:null, trace:null, record:null, tally:null, resetArm:0, fight:null};

/* ---------- chapters, progress and the growing card library ---------- */
const stCh = (k = SC.idx) => STORY.chapters[k];
const stFighting = () => !!(SC.fight && G.players && SC.fight.players === G.players);
const stFightCh = () => STORY.chapters[SC.fight ? SC.fight.idx : SC.idx];
const stStars = c => SP.stars[c.id] || [false, false, false];
const stCleared = c => !!stStars(c)[0];
const stOpen = k => k === 0 || (k > 0 && k < STORY.chapters.length && stCleared(STORY.chapters[k - 1]));
const stNext = () => STORY.chapters.findIndex(c => !stCleared(c));
const stTotal = () => STORY.chapters.reduce((s, c) => s + stStars(c).filter(Boolean).length, 0);
const stMentor = () => STORY.mentor || {name:'Archivist', avatar:'p2'};
const stCell = k => `Cell ${pad(k + 1)}`;
const stMax = c => Math.min(MAX_CARDS, c.maxCards || MAX_CARDS);
/* Every act that has a chapter, in play order, named from STORY.acts where it is listed there. */
const stActs = () => [...new Set(STORY.chapters.map(c => c.act))].map(id => (STORY.acts || []).find(a => a.id === id) || {id, title:'', blurb:''});
const stActName = a => a.id === undefined || a.id === null || a.id === '' ? (a.title || 'Cells') : `Act ${a.id}${a.title ? ' · ' + a.title : ''}`;

/* Everything unlocked up to and including chapter k; `fresh` is what chapter k adds. */
function stLibrary(k = SC.idx){
  const L = {ops:new Set(), moves:new Set(), vars:new Set(), power:CAP, fresh:{ops:new Set(), moves:new Set(), vars:new Set()}};
  STORY.chapters.slice(0, k + 1).forEach((c, j) => {
    const u = c.unlock || {};
    for(const key of ['ops', 'moves', 'vars']) (u[key] || []).forEach(x => { L[key].add(x); if(j === k) L.fresh[key].add(x); });
    if(u.power) L.power = Math.max(L.power, u.power);
  });
  L.regs = L.ops.has('SET') || L.ops.has('LOAD');
  return L;
}
/* Your starting program: the chapter's scaffold, or the program you ended the previous cell with. */
function stStart(k){
  const c = STORY.chapters[k];
  if(Array.isArray(c.start)) return {cards:c.start, from:null};
  for(let j = k - 1; j >= 0; j--){
    const prev = STORY.chapters[j], saved = SP.progs[prev.id];
    if(stValid(saved)) return saved.length <= stMax(c) ? {cards:saved, from:j} : {cards:[], from:j, tooLong:true};
    if(Array.isArray(prev.start)) return {cards:prev.start.length <= stMax(c) ? prev.start : [], from:null};
  }
  return {cards:[], from:null};
}
function stProgram(k){
  const c = STORY.chapters[k], saved = SP.progs[c.id];
  SC.carried = null;
  if(stValid(saved) && saved.length <= stMax(c)) return stCards(saved);
  const st = stStart(k);
  if(st.from !== null) SC.carried = {idx:k, from:st.from, tooLong:!!st.tooLong};
  return stCards(st.cards);
}
function stStore(){
  const c = stCh(), arr = stArr(G.builds[0] || []);
  if(JSON.stringify(SP.progs[c.id]) !== JSON.stringify(arr)) storyCommit(s => { s.progs[c.id] = arr; });
}

/* ---------- goals (goal 1 clears the cell, goals 2 and 3 are bonus stars) ---------- */
const goalMax = g => g.kind === 'rounds' ? (g.max || MAX_ROUNDS) : g.kind === 'cards' ? (g.max || MAX_CARDS) : (g.max || 0);
const GOAL_TEXT = {
  win:() => 'Win the fight',
  ko:() => 'Win by knockout, before the round limit',
  rounds:g => `Win within ${goalMax(g)} round${goalMax(g) === 1 ? '' : 's'}`,
  life:g => `Win with at least ${g.min || 0} life left`,
  cards:g => `Win with ${goalMax(g)} card${goalMax(g) === 1 ? '' : 's'} or fewer`,
  think:g => goalMax(g) ? `Spend at most ${goalMax(g)} life on thinking` : 'Never pay for thinking',
  hurt:g => goalMax(g) ? `Take at most ${goalMax(g)} damage` : 'Take no damage at all',
  crumble:g => goalMax(g) ? `Lose at most ${goalMax(g)} card${goalMax(g) === 1 ? '' : 's'} to decay` : 'Lose no cards to decay',
};
const goalText = g => g.text || (GOAL_TEXT[g.kind] || (() => g.kind))(g);
function goalMet(g, r){
  if(!r.win) return false;
  switch(g.kind){
    case 'win': return true;
    case 'ko': return r.ko;
    case 'life': return r.life >= (g.min || 0);
    case 'rounds': case 'cards': case 'think': case 'hurt': case 'crumble': return r[g.kind] <= goalMax(g);
  }
  return false;
}
/* During a fight: how a goal is going, and whether it is already out of reach. */
function goalLive(g){
  const P = G.players;
  if(g.kind === 'life') return {state:'open', note:`${Math.max(0, P[0].life)} life`};
  const n = {rounds:G.round, hurt:P[1].st.dealt, think:P[0].st.think, crumble:P[0].st.crumble, cards:G.builds[0].length}[g.kind];
  if(n === undefined) return {state:'open', note:''};
  const failed = n > goalMax(g) || (g.kind === 'rounds' && n >= goalMax(g) && !G.busy);   // the last allowed round has been played
  return {state:failed ? 'fail' : 'open', note:{rounds:`round ${n}`, hurt:`${n} taken`, think:`${n} spent`, crumble:`${n} lost`, cards:`${n} cards`}[g.kind]};
}

/* ---------- small renderers ---------- */
const stStarRow = (marks, cls = '') => `<span class="st-stars ${cls}" role="img" aria-label="${marks.filter(Boolean).length} of 3 stars">${[0, 1, 2].map(k => `<i class="${marks[k] ? 'on' : ''}">${icon('st-star')}</i>`).join('')}</span>`;
const stIcon = c => c.teaches && ICONS[c.teaches.icon] ? c.teaches.icon : 'spark';
function stTeachColor(ic){
  const m = MOVES.find(x => x.key === ic);
  if(m) return m.color;
  const op = Object.keys(OPS).find(k => OPS[k].icon === ic);
  if(op) return opColor(op);
  return {rad:'#b8e038', cpu:'#d18352', gem:'#5ab8a8', heart:'#67c97a', dice:'#e5a336', target:'#e05a47', hourglass:'#e59a24'}[ic] || '#e59a24';
}
const stTeach = (c, cls = 'opbadge') => badge(stIcon(c), stTeachColor(stIcon(c)), cls);
const stLabel = c => c.teaches.label || OPS[c.teaches.icon] && OPS[c.teaches.icon].label || '';
function stCode(cards, notes){
  return `<div class="code st-code">${cards.map((a, i) => { const card = {op:a[0], f:a.slice(1)};
    return `<div class="st-line"><div class="cl" style="--c:${opColor(card.op)}"><span class="n">${pad(i + 1)}</span>${opBadge(card.op)}<span class="tx">${esc(fmt(card))}</span></div>${notes && notes[i] ? `<div class="st-note">${notes[i]}</div>` : ''}</div>`; }).join('')}</div>`;
}
/* The enemy as a specimen, if the creature module (creature.js) is loaded. */
function stSpecimen(c){
  if(typeof creatureSVG !== 'function') return '';
  try{ return `<div class="br-specimen">${typeof crDefs === 'function' ? crDefs() : ''}${creatureSVG(stCards(c.enemy.cards), {live:true, label:`${c.enemy.name}, assembled from its program`})}</div>`; }
  catch(e){ return ''; }
}
/* Your own program growing into a creature in the editor, as in the normal editor (creature.js). */
function stOwnSpecimen(){
  if(typeof specimenPanel !== 'function') return '';
  try{ return `<div class="st-specimen">${specimenPanel()}</div>`; }
  catch(e){ return ''; }
}
function stConditions(c){
  const out = [c.shield ? `<span class="pill st-shield">${icon('guard')} Shielded: nothing decays</span>` : `<span class="pill st-hot">${icon('rad')} Radiation: cards decay</span>`];
  if(stMax(c) < MAX_CARDS) out.push(`<span class="pill">${icon('code')} ${stMax(c)} cards at most</span>`);
  if(c.roundLimit) out.push(`<span class="pill">${icon('hourglass')} Win within ${c.roundLimit} rounds</span>`);
  return out.join('');
}
const stGoalRow = (g, met, cls, extra = '', tag = '') => `<div class="${cls} ${met ? 'met' : ''}">${icon('st-star')}<span>${esc(goalText(g))}${extra}</span>${tag}<span class="st-sr">${met ? ' (done)' : ' (not done yet)'}</span></div>`;

/* ---------- home banner (called from renderHome in ui.js) ---------- */
function storyBanner(){
  if(!HAS_STORY) return '';
  try{
    const n = STORY.chapters.length, done = STORY.chapters.filter(stCleared).length, next = stNext();
    const started = done > 0 || Object.keys(SP.progs).length > 0, c = next >= 0 ? STORY.chapters[next] : null;
    const faces = STORY.chapters.slice(0, 6).map(x => `<span class="avatar sm">${avatar(x.enemy.avatar)}</span>`).join('');
    const go = !c ? `${icon('trophy')} Replay the story` : started ? `${icon('play')} Continue · ${stCell(next)}` : `${icon('play')} Start the story`;
    const sub = !c ? 'Every cell is cleared. Go back for the stars you missed.' : `Next: <b>${esc(c.title)}</b> · new: ${esc(stLabel(c))}`;
    return `<section class="card story-banner">
      <div class="sb-faces" aria-hidden="true">${faces}</div>
      <div class="sb-text">
        <span class="eyebrow">${icon('st-route')} Story mode · ${n} cells</span>
        <h2>${esc(STORY.title || 'Story mode')}</h2>
        <p class="muted">${STORY.tagline || 'Learn the game one function at a time. Each cell holds an enemy built around one new card, move or rule.'}</p>
        ${started ? `<div class="sb-prog"><div class="meter"><i style="width:${done / n * 100}%;background:linear-gradient(90deg,var(--amber),var(--isotope))"></i></div>
          <span class="mono">${done}/${n} cleared · ${stTotal()}/${n * 3} ${icon('st-star')}<span class="st-sr"> stars</span></span></div>` : ''}
      </div>
      <div class="sb-go"><button class="btn primary lg" data-a="story-continue">${go}</button><small class="muted">${sub}</small></div>
    </section>`;
  }catch(e){ console.error(e); return ''; }
}

/* ---------- story map ---------- */
function stMap(){
  const n = STORY.chapters.length, done = STORY.chapters.filter(stCleared).length, next = stNext(), m = stMentor(), all = done === n;
  const lib = stLibrary(all ? n - 1 : next), repair = lib.ops.has('REP');
  const cell = (c, k) => {
    const open = stOpen(k), clear = stCleared(c), cur = k === next, stars = stStars(c).filter(Boolean).length;
    const label = `${stCell(k)}: ${c.title}. New: ${stLabel(c)}. ${open ? `${stars} of 3 stars` : 'Locked'}${cur ? '. Next to play' : ''}`;
    return `<button class="card sm-cell ${open ? '' : 'locked'} ${clear ? 'clear' : ''} ${cur ? 'current' : ''}" data-a="story-open" data-k="${k}" ${open ? '' : 'disabled'} aria-label="${esc(label)}">
      <div class="sm-top"><span class="sm-no">${stCell(k)}</span>${open ? stStarRow(stStars(c)) : `<span class="sm-lock">${icon('lock')} Locked</span>`}</div>
      <div class="sm-mid"><span class="avatar">${avatar(open ? c.enemy.avatar : 'random')}</span>
        <div style="min-width:0"><h3>${esc(c.title)}</h3><small>${open ? 'vs ' + esc(c.enemy.name) : 'Clear ' + stCell(k - 1) + ' to open it'}</small></div></div>
      <div class="sm-new">${stTeach(c)}<span><small>New</small><b>${esc(stLabel(c))}</b></span></div>
      <div class="sm-tags">${c.shield ? `<span>${icon('guard')} Shielded</span>` : `<span class="hot">${icon('rad')} Radiation</span>`}${cur ? '<span class="cur">Next</span>' : ''}</div>
    </button>`;
  };
  const acts = stActs().map(a => {
    const list = STORY.chapters.map((c, k) => [c, k]).filter(([c]) => c.act === a.id);
    return `<section class="sm-act"><div class="section-title"><h2>${esc(stActName(a))}</h2>${a.blurb ? `<span class="muted">${a.blurb}</span>` : ''}</div>
      <div class="sm-grid">${list.map(([c, k]) => cell(c, k)).join('')}</div></section>`;
  }).join('');
  const intro = paras(all ? STORY.epilogue || STORY.prologue : STORY.prologue);
  const notes = SP.seen.filter(k => CONCEPTS[k]);
  const resetArmed = Date.now() - SC.resetArm < 4000;
  return `${topbar()}<main class="page wide story">
    <div class="build-head">
      <div><span class="eyebrow">${icon('st-route')} Story mode</span><h1>${esc(STORY.title || 'Story mode')}</h1>
        ${STORY.tagline ? `<p class="muted" style="margin:6px 0 0;max-width:760px">${STORY.tagline}</p>` : ''}</div>
      <div class="cta" style="margin:0">${all ? '' : `<button class="btn primary lg" data-a="story-open" data-k="${next}">${icon('play')} ${done || Object.keys(SP.progs).length ? 'Continue' : 'Start'} · ${stCell(next)}</button>`}</div>
    </div>
    <div class="sm-status">
      ${intro.length ? `<div class="card br-msg sm-intro"><div class="br-from"><span class="avatar">${avatar(m.avatar)}</span><div><span class="eyebrow">${all ? 'Final log' : 'Incoming'} · ${esc(m.name)}</span></div></div>${intro.map(p => `<p>${p}</p>`).join('')}</div>` : ''}
      <div class="sm-side">
        <div class="card sm-prog">
          <div class="statrow"><span class="muted">Cells cleared</span><b>${done} / ${n}</b></div>
          <div class="meter" style="margin:6px 0 10px"><i style="width:${done / n * 100}%;background:linear-gradient(90deg,var(--amber),var(--isotope))"></i></div>
          <div class="statrow"><span class="muted">Stars</span><b>${stTotal()} / ${n * 3}</b></div>
          <div class="statrow"><span class="muted">Cards unlocked</span><b>${lib.ops.size} / ${Object.keys(OPS).length}</b></div>
          <button class="btn ghost sm ${resetArmed ? 'danger' : ''}" data-a="story-reset" style="margin-top:8px">${icon('trash')} ${resetArmed ? 'Click again to erase all story progress' : 'Reset story progress'}</button>
          ${STORY_STORE ? '' : '<p class="faint" style="font-size:12px;margin:8px 0 0">This browser blocks storage, so progress lasts only until you close the page.</p>'}
        </div>
        ${notes.length ? `<div class="card sm-notes"><h3>${icon('book')} Field notes</h3>${notes.map(k => `<div class="st-fnote"><b>${CONCEPTS[k][0]}.</b> ${CONCEPTS[k][1](repair)}</div>`).join('')}</div>` : ''}
      </div>
    </div>
    ${acts}
  </main>`;
}

/* ---------- briefing ---------- */
function stBrief(){
  const c = stCh(), k = SC.idx, act = stActs().find(a => a.id === c.act), m = stMentor(), L = stLibrary(k);
  const fresh = [...[...L.fresh.ops].map(o => OPS[o].label), ...[...L.fresh.moves].map(x => MOVES[x].name), ...[...L.fresh.vars]];
  const lesson = c.lesson || {}, intro = k === 0 ? paras(STORY.prologue) : [];
  const go = `<button class="btn primary lg" data-a="story-edit">${icon('code')} Write your program</button>`;
  return `${topbar()}<main class="page wide story">
    <button class="btn ghost sm" data-a="story-map">${icon('back')} Story map</button>
    <div class="build-head">
      <div><span class="eyebrow">${icon('st-route')} ${esc(stActName(act))} · ${stCell(k)}</span><h1>${esc(c.title)}</h1></div>
      <div class="cta" style="margin:0">${stCleared(c) ? stStarRow(stStars(c), 'lg') : ''}${go}</div>
    </div>
    <div class="br-grid">
      <div class="br-main">
        <section class="card br-msg">
          <div class="br-from"><span class="avatar">${avatar(m.avatar)}</span><div><span class="eyebrow">Incoming · ${esc(m.name)}</span><small class="muted">Briefing for ${stCell(k)}</small></div></div>
          ${intro.length ? `<div class="br-prologue">${intro.map(p => `<p>${p}</p>`).join('')}</div>` : ''}${paras(c.brief).map(p => `<p>${p}</p>`).join('')}
        </section>
        <section class="card br-lesson" style="--tc:${stTeachColor(stIcon(c))}">
          <div class="br-lhead">${stTeach(c, 'badge-ico')}<div><span class="eyebrow">New function</span><h2>${esc(lesson.title || stLabel(c))}</h2></div></div>
          ${paras(lesson.body).map(p => `<p>${p}</p>`).join('')}
          ${stValid(lesson.example) && lesson.example.length ? `<div class="eyebrow" style="margin-top:6px">${icon('code')} Example</div>${stCode(lesson.example, lesson.exampleNotes)}` : ''}
          ${fresh.length ? `<div class="br-unlock">${icon('plus')} <span>Added to your card library: ${fresh.map(x => `<b>${esc(x)}</b>`).join(', ')}</span></div>` : ''}
        </section>
      </div>
      <aside class="br-side">
        <section class="card br-enemy">
          <div class="br-who"><span class="avatar lg">${avatar(c.enemy.avatar)}</span>
            <div style="min-width:0"><span class="eyebrow">${icon('target')} Hostile program</span><h2>${esc(c.enemy.name)}</h2><small class="muted">${esc(c.enemy.title || '')}</small></div></div>
          ${c.enemy.desc ? `<p class="muted" style="margin:10px 0 4px">${c.enemy.desc}</p>` : ''}
          ${stSpecimen(c)}
          <div class="eyebrow" style="margin-top:10px">${icon('code')} Its program · ${c.enemy.cards.length} card${c.enemy.cards.length === 1 ? '' : 's'}</div>
          ${stCode(c.enemy.cards, c.enemy.notes)}
        </section>
        <section class="card br-goals">
          <h3>${icon('target')} Objectives</h3>
          ${c.goals.map((g, j) => stGoalRow(g, stStars(c)[j], 'br-goal', j ? '' : ' <small class="muted">(clears the cell)</small>')).join('')}
          <div class="tags" style="margin-top:10px">${stConditions(c)}</div>
          <div class="br-go">${go}</div>
        </section>
      </aside>
    </div>
  </main>`;
}

/* ---------- the story editor: the normal editor, limited to what you have unlocked ---------- */
function stField(ci, fi, type, v, L){
  const o = (val, label) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
  const d = `data-ci="${ci}" data-fi="${fi}" data-t="${type}"`, keep = list => list.some(x => String(x) === String(v)) ? list : [v, ...list];
  switch(type){
    case 'reg':  return `<select ${d} aria-label="register">${o('A', 'A')}${o('B', 'B')}</select>`;
    case 'num':  return `<input type="number" min="-9" max="20" value="${esc(v)}" ${d} aria-label="number">`;
    case 'var':  return `<select ${d} aria-label="source">${keep(VARS.filter(x => L.vars.has(x))).map(x => o(x, x)).join('')}</select>`;
    case 'val':  return `<select ${d} aria-label="value">${keep([...(L.regs ? ['A', 'B'] : []), ...Array.from({length:L.power + 1}, (_, k) => k)]).map(x => o(x, x)).join('')}</select>`;
    case 'cond': return `<select ${d} aria-label="comparison">${CONDS.map(x => o(x, 'A ' + x + ' B')).join('')}</select>`;
    case 'line': return `<select ${d} aria-label="line">${Array.from({length:MAX_CARDS}, (_, k) => o(k + 1, 'line ' + pad(k + 1))).join('')}</select>`;
    case 'move': return `<select ${d} aria-label="move">${keep([1, 2, 3, 4, 5, 6, 7, 8].filter(x => L.moves.has(x))).map(x => o(x, MOVES[x] ? MOVES[x].name : x)).join('')}</select>`;
  }
  return '';
}
function stFields(c, ci, L){
  const F = (fi, t) => stField(ci, fi, t, c.f[fi], L), T = s => `<span class="lbl">${s}</span>`;
  switch(c.op){
    case 'SET':  return F(0, 'reg') + T('←') + F(1, 'num');
    case 'LOAD': return F(0, 'reg') + T('←') + F(1, 'var');
    case 'ADD':  return F(0, 'reg') + T('+=') + F(1, 'val');
    case 'SUB':  return F(0, 'reg') + T('−=') + F(1, 'val');
    case 'SWAP': return T('swap A ⇄ B');
    case 'JIF':  return F(0, 'cond') + T('then go to') + F(1, 'line');
    case 'JMP':  return T('go to') + F(0, 'line');
    case 'OUT':  return F(0, 'move') + T('power') + F(1, 'val');
    case 'REP':  return T('fix') + F(0, 'line');
  }
  return '';
}
function stBuild(){
  const c = stCh(), k = SC.idx, L = stLibrary(k), cards = G.builds[0], max = stMax(c), full = cards.length >= max, over = cards.length > max;
  stStore();
  const A = analyse(cards), bad = new Set(A.issues.map(x => x.line)), shown = SC.hints[c.id] || 0;
  /* the cards you have, by category; the ones still to come sit folded at the bottom */
  const groups = Object.keys(CATS).map(cat => {
    const ops = Object.entries(OPS).filter(([op, o]) => o.cat === cat && L.ops.has(op));
    return ops.length ? `<div class="lib-group"><div class="eyebrow" style="color:${CATS[cat].color}">${CATS[cat].name}</div>${ops.map(([op, o]) => `
      <button class="lib-item ${L.fresh.ops.has(op) ? 'st-fresh' : ''}" style="--c:${CATS[cat].color}" data-a="add" data-op="${op}" ${full ? 'disabled' : ''} title="Add ${o.label} to your program">
        ${opBadge(op)}<span class="t"><b>${o.label}${L.fresh.ops.has(op) ? ' <i class="st-newtag">New</i>' : ''}</b><small>${o.desc}</small></span><span class="hl" title="Half-life">${icon('hourglass')}${o.hl}</span></button>`).join('')}</div>` : '';
  }).join('');
  const locked = Object.keys(OPS).filter(op => !L.ops.has(op));
  const later = locked.length ? `<div class="lib-group st-later"><div class="eyebrow">${icon('lock')} Later in the story</div><div class="tags">${locked.map(op => `<span class="pill">${OPS[op].label}</span>`).join('')}</div></div>` : '';
  const codes = L.vars.has('FOE_LAST') || L.vars.has('MY_LAST');   // these sensors read a move as its number
  const moves = [...L.moves].sort((a, b) => a - b).map(x => `<span class="pill ${L.fresh.moves.has(x) ? 'st-fresh' : ''}" style="color:${MOVES[x].color}">${icon(MOVES[x].key)} ${codes ? `<code>${x}</code> ` : ''}${MOVES[x].name}</span>`).join('');
  const sensors = [...L.vars].map(v => `<div class="${L.fresh.vars.has(v) ? 'st-fresh-row' : ''}"><code>${v}</code> <span class="muted">${esc(VAR_DESC[v])}</span></div>`).join('');
  const rows = cards.length ? cards.map((cd, ci) => `
    <div class="pline ${bad.has(ci) ? 'bad' : ''} ${cd.id === G.justAdded ? 'fresh' : ''}" data-l="${ci}" style="--c:${opColor(cd.op)}">
      <span class="ln">${pad(ci + 1)}</span>${opBadge(cd.op)}
      <span class="opname" style="color:${opColor(cd.op)}">${OPS[cd.op].label}</span>
      <span class="fields">${stFields(cd, ci, L)}</span>
      <span class="hl" title="Half-life: ${OPS[cd.op].hl} rounds">${icon('hourglass')}${OPS[cd.op].hl}</span>
      <span class="tools">
        <button class="btn ghost icon" data-a="up" data-ci="${ci}" ${ci === 0 ? 'disabled' : ''} title="Move up" aria-label="Move line ${ci + 1} up">${icon('up')}</button>
        <button class="btn ghost icon" data-a="down" data-ci="${ci}" ${ci === cards.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move line ${ci + 1} down">${icon('down')}</button>
        <button class="btn ghost icon" data-a="del" data-ci="${ci}" title="Remove" aria-label="Remove line ${ci + 1}">${icon('trash')}</button>
      </span>
    </div>`).join('') : `<div class="empty-state">${icon('code')}<h3 style="margin:4px 0">No cards yet</h3><p style="margin:0">Click a card in the library to add it to your program.</p></div>`;
  const cost = A.firstOut < 0 ? '—' : `${A.firstOut + 1} line${A.firstOut ? 's' : ''} · ${thinkCost(A.firstOut + 1) ? thinkCost(A.firstOut + 1) + ' life' : 'free'}`;
  const hints = paras(c.hints), car = SC.carried && SC.carried.idx === k ? SC.carried : null;
  const notices = [
    car && !car.tooLong ? `<div class="hint">${icon('counter')}<span>This is the program you ended ${stCell(car.from)} with. Keep what still works and change the rest.</span></div>` : '',
    car && car.tooLong ? `<div class="hint warn">${icon('info')}<span>Your program from ${stCell(car.from)} has more than ${max} cards, the limit in this cell, so you start with an empty program.</span></div>` : '',
    over ? `<div class="hint warn">${icon('info')}<span>This cell allows at most ${max} cards. Remove ${cards.length - max} before the fight.</span></div>` : '',
  ].join('');
  const solution = !stValid(c.solution) ? '' : SC.sol[c.id]
    ? `<div class="st-sol"><div class="eyebrow">${icon('code')} A program that works</div>${stCode(c.solution)}<button class="btn sm" data-a="story-use-solution" title="Replaces your program">${icon('edit')} Put it in my editor</button></div>`
    : `<button class="btn ghost sm" data-a="story-solution">${icon('bulb')} Still stuck? Show a program that works</button>`;
  return `${topbar()}<main class="page wide story">
    <button class="btn ghost sm" data-a="story-brief">${icon('back')} Briefing</button>
    <div class="build-head">
      <div><span class="eyebrow">${icon('st-route')} ${stCell(k)} · ${esc(c.title)}</span><h1>Write your program</h1></div>
      <div class="cta" style="margin:0;align-items:center">
        <span class="pill" style="padding:3px 12px 3px 3px;font-size:13px"><span class="avatar sm">${avatar(c.enemy.avatar)}</span> vs ${esc(c.enemy.name)}</span>
        <button class="btn primary lg" data-a="story-fight" ${over ? 'disabled' : ''}>${icon('play')} Start battle</button></div>
    </div>
    <div class="build-grid">
      <aside class="card lib"><h3>${icon('plus')} Card library</h3>
        <p class="muted" style="font-size:13px;margin:0 0 12px">Click a card to add it to the end of your program. New cards arrive as the story goes on.</p>
        ${groups}
        <div class="lib-group"><div class="eyebrow">Moves for OUT${codes ? ' · with their numbers' : ''}</div><div class="tags">${moves}</div>
          ${codes ? '<p class="faint" style="font-size:12px;margin:6px 0 0">FOE_LAST and MY_LAST read a move as its number, so <code>IF A == B</code> with B = 3 asks “was it a Feint?”</p>' : ''}</div>
        ${sensors ? `<div class="lib-group"><div class="eyebrow">Sensors for LOAD</div><div class="reflist">${sensors}</div></div>` : ''}
        <div class="lib-group"><div class="eyebrow">Power</div><span class="muted" style="font-size:12.5px">0 to ${L.power}${L.power > CAP ? ` (above ${CAP} is paid from stored focus)` : ''}</span></div>
        ${later}
      </aside>
      <section>
        <div class="hint">${icon('bulb')}<span>New in this cell: <b>${esc(stLabel(c))}</b> (the briefing explains it). Lines run top to bottom from <b>01</b> until an <b>OUT</b> commits a move. ${thinkRule()}</span></div>
        ${notices}
        ${A.issues.map(x => `<div class="hint warn">${icon('info')}<span>${x.text}</span></div>`).join('')}
        <div class="card" style="padding:14px"><div class="eyebrow" style="margin-bottom:10px">${icon('code')} Your program · ${cards.length}/${max} cards</div><div class="prog">${rows}</div>
          <div class="st-tools"><button class="btn ghost sm" data-a="story-restart" title="Go back to the program this cell started with">${icon('counter')} Reset to start</button><button class="btn ghost sm" data-a="story-clear">${icon('trash')} Clear</button>
            <span class="muted" style="font-size:12.5px;margin-left:auto">To the first OUT: <b>${cost}</b></span></div></div>
      </section>
      <aside>
        <div class="card st-mission">
          <h3>${icon('target')} Objectives</h3>
          ${c.goals.map((g, j) => stGoalRow(g, stStars(c)[j], 'br-goal')).join('')}
          <div class="tags" style="margin-top:10px">${stConditions(c)}</div>
        </div>
        <div class="card" style="margin-top:16px">
          <h3>${icon('bulb')} Hints</h3>
          ${hints.slice(0, shown).map((h, j) => `<div class="st-hint"><b>${j + 1}</b><span>${h}</span></div>`).join('')}
          ${shown < hints.length ? `<button class="btn sm" data-a="story-hint">${icon('bulb')} ${shown ? 'Another hint' : 'Show a hint'} (${shown}/${hints.length})</button>` : solution}
        </div>
        <div class="card" style="margin-top:16px">
          <h3><span class="avatar sm">${avatar(c.enemy.avatar)}</span> ${esc(c.enemy.name)}</h3>
          ${c.enemy.desc ? `<p class="muted" style="font-size:13px;margin:0 0 6px">${c.enemy.desc}</p>` : ''}
          ${stCode(c.enemy.cards, c.enemy.notes)}
        </div>
        ${stOwnSpecimen()}
      </aside>
    </div>
  </main>`;
}
function stAdd(b){
  const op = b.dataset.op, cards = G.builds[0], L = stLibrary(), max = stMax(stCh());
  if(!L.ops.has(op) || cards.length >= max) return;
  const f = DEF[op](cards.length);
  if(op === 'OUT' && (L.fresh.moves.size || !L.moves.has(f[0]))) f[0] = [...L.fresh.moves][0] || (L.moves.has(1) ? 1 : [...L.moves][0] || 1);
  if(op === 'LOAD' && (L.fresh.vars.size || !L.vars.has(f[1]))) f[1] = [...L.fresh.vars][0] || VARS.find(v => L.vars.has(v)) || 'FOE_LAST';
  if((op === 'ADD' || op === 'SUB') && typeof f[1] === 'string' && !L.regs) f[1] = 1;
  cards.push(mk(op, ...f));
  G.justAdded = cards[cards.length - 1].id;
}

/* ---------- the fight ---------- */
function stFight(){
  const c = stCh();
  if(!G.builds[0] || G.builds[0].length > stMax(c)) return;
  stStore();
  Object.assign(G, {mode:'story', bot:null, custom:null, returnTo:null, buildIdx:0});
  G.names = ['Operator', c.enemy.name];
  G.builds = [G.builds[0], stCards(c.enemy.cards)];
  startBattle();
  G.avatars = ['p1', c.enemy.avatar || 'random'];
  render();
}
const stNewTally = () => ({absorbed:0, reflected:0, caught:0, idleCounter:0, idleGuard:0, stall:0, emptyHeal:0, hitFocus:0, capped:0});

/* What a round's thinking looked like, step by step, with register values and IF results (mirrors exec()). */
function stNarrate(x){
  if(!x) return null;
  const regs = {...x.regs}, val = v => (v === 'A' || v === 'B') ? regs[v] : v, steps = [];
  const asMove = (k, v) => (k === 'FOE_LAST' || k === 'MY_LAST') && MOVES[v] ? ` (${MOVES[v].name})` : k === 'RAND' ? ' (dice)' : '';
  for(const pc of x.r.trace){
    const c = x.cards[pc];
    if(!c) break;
    const f = c.f;
    let what = '';
    switch(c.op){
      case 'SET':  regs[f[0]] = clampReg(f[1]); what = `${f[0]} = ${regs[f[0]]}`; break;
      case 'LOAD': regs[f[0]] = clampReg(x.ctx[f[1]]); what = `${f[0]} = ${regs[f[0]]}${asMove(f[1], regs[f[0]])}`; break;
      case 'ADD':  regs[f[0]] = clampReg(regs[f[0]] + val(f[1])); what = `${f[0]} = ${regs[f[0]]}`; break;
      case 'SUB':  regs[f[0]] = clampReg(regs[f[0]] - val(f[1])); what = `${f[0]} = ${regs[f[0]]}`; break;
      case 'SWAP': [regs.A, regs.B] = [regs.B, regs.A]; what = `A = ${regs.A}, B = ${regs.B}`; break;
      case 'JIF':  { const t = cmp(regs.A, f[0], regs.B); what = `${regs.A} ${f[0]} ${regs.B}: ${t ? `<b>yes</b>, jump to ${pad(f[1])}` : 'no, next line'}`; break; }
      case 'JMP':  what = `jump to ${pad(f[0])}`; break;
      case 'REP':  what = !x.cards[f[0] - 1] ? `there is no line ${pad(f[0])}, so nothing to repair`
        : RULES.decayScale ? `line ${pad(f[0])} is restored after decay, if it decayed` : 'nothing decays in this cell, so nothing to repair'; break;
      case 'OUT':  what = `<b>${MOVES[f[0]] ? MOVES[f[0]].name : '?'} ×${val(f[1])}</b>`; break;
    }
    steps.push({ln:pc + 1, op:c.op, text:fmt(c), what});
  }
  return steps;
}
/* Short notes shown the first time something happens in the story (the field notes on the map keep them). */
const CONCEPTS = {
  think:['Thinking costs life', () => `Only the first ${RULES.freeThoughts} lines a program runs each round are free. Every line after that costs 1 life, and a program that cannot afford its thinking dies.`],
  stall:['Stall', () => 'No move at all: the program ran off the end of its code, had no OUT on that path, or hit the 40-step limit.'],
  power:['Power above 5', () => `Power up to ${CAP} is free. Every point above ${CAP} is paid 1:1 from stored focus, so without focus the move runs at ${CAP}.`],
  dec:['Decay', () => `A card lost one of its ${MAX_INTEG} integrity pips. Lines that ran this round decay at half speed; lines that never run rot 1.5× faster, and radiation rises every round.`],
  mut:['Mutation', repair => `Decay changed the card itself: a number, register, comparison, jump target or move drifted. The ✱ marks it. ${repair ? 'REPAIR restores the original.' : 'Later in the story, REPAIR can restore it.'}`],
  crumble:['Crumbled', () => 'At zero integrity a card turns to dust. Every line below it moves up one, so jumps that pointed past it now land somewhere else.'],
  repair:['Repair', () => 'REPAIR → n restored line n to full integrity and its original form, after the decay of this round.'],
  focus:['Focus evaporates', () => `Stored focus is unstable: each point has a ${Math.round(FOCUS_EVAP * 100)}% chance to evaporate every round.`],
};
/* Turns the round that just ended into plain sentences (mirrors resolve() in engine.js). */
function stExplain(round, before){
  const P = G.players, c = G.clash, T = SC.tally || (SC.tally = stNewTally()), lines = [], seen = new Set();
  const nm = i => i === 0 ? 'you' : `<b>${esc(P[1].name)}</b>`, Nm = i => i === 0 ? 'You' : nm(1);
  const pos = i => i === 0 ? 'your' : `<b>${esc(P[1].name)}</b>’s`, Pos = i => i === 0 ? 'Your' : pos(1);
  const mv = k => `<b style="color:${MOVES[k].color}">${MOVES[k].name}</b>`, cost = i => SC.ex[i] ? SC.ex[i].r.cost : 0;
  for(const i of [0, 1]){
    const x = SC.ex[i];
    if(!x) continue;
    const r = x.r, n = r.trace.length, free = Math.min(n, RULES.freeThoughts);
    if(r.cost) seen.add('think');
    if(!r.out && !r.died){ seen.add('stall'); if(i === 0) T.stall++; }
    lines.push({cls:'cx-think', html:`${Nm(i)} ran ${n} line${n === 1 ? '' : 's'}${r.cost ? ` (${free} free, then <b class="st-neg">${r.cost} life</b> for the rest)` : n ? ' (free)' : ''}${
      r.died ? ', and paying for that thinking cost its last life.' : r.out ? `, then committed ${mv(r.out.move)} ×${r.out.raw}.` : `, then stalled: it ${esc(r.reason)}.`}`});
  }
  if(c && c.o && c.o.some(x => x.move === 8)){           // a surrender ends the fight before any move lands
    if(c.o[0].move === 8 && c.o[1].move === 8) lines.push({cls:'cx-clash', html:'Both programs yielded in the same round: a mutual surrender is a draw, and each keeps half its life.'});
    else for(const i of [0, 1]) if(c.o[i].move === 8) lines.push({cls:'cx-clash', html:`${Nm(i)} yielded: a surrender loses at once, keeping half ${i ? 'its' : 'your'} life.`});
  } else if(c && c.o){
    const o = c.o, pw = c.pw || [0, 0], dmg = c.dmg || [0, 0], heal = c.heal || [0, 0];
    const lost = [0, 1].map(i => Math.max(0, before[i].life - cost(i) - dmg[i] + heal[i] - START_LIFE));   // healing the life cap threw away
    for(const i of [0, 1]){
      const j = 1 - i, mi = o[i].move, mj = o[j].move, pi = pw[i], pj = pw[j], raw = Math.max(0, Math.floor(o[i].raw || 0)), say = s => lines.push({cls:'cx-clash', html:s});
      if([1, 2, 3, 4, 7].includes(mi) && raw > CAP){
        seen.add('power');
        const extra = pi - CAP;
        if(extra <= 0 && i === 0) T.capped++;
        say(extra >= raw - CAP ? `${Pos(i)} ${MOVES[mi].name} ×${raw}: ${CAP} is free and the other ${extra} came out of stored focus.`
          : extra > 0 ? `${Pos(i)} ${MOVES[mi].name} ×${raw}: only ${extra} focus was stored to pay above ${CAP}, so it ran at ${pi}.`
          : `${Pos(i)} ${MOVES[mi].name} ×${raw}: no stored focus to pay above ${CAP}, so it ran at ${CAP}.`);
      }
      if(mi === 1){
        if(mj === 4){ if(i === 0) T.reflected++; say(`${Pos(i)} Strike ${pi} hit ${pos(j)} Counter ${pj} and bounced back: ${pi} + ${pj} = <b class="st-neg">${pi + pj}</b> damage to ${nm(i)}.`); }
        else if(mj === 2){ const d = Math.max(0, pi - 2 * pj); if(i === 0 && !d) T.absorbed++;
          say(`${Pos(j)} Guard ${pj} absorbs up to ${2 * pj} (twice its power): ${d ? `${pi - d} of ${pos(i)} Strike ${pi} absorbed, <b class="st-neg">${d}</b> got through` : `all of ${pos(i)} Strike ${pi} was absorbed`}.`); }
        else if(mj === 3) say(`${Pos(i)} Strike ${pi} caught ${pos(j)} Feint: a Strike deals double into a Feint, <b class="st-neg">${2 * pi}</b> damage.`);
        else say(`${Pos(i)} Strike hit for <b class="st-neg">${pi}</b>.`);
      } else if(mi === 3){
        if(mj === 1){ if(i === 0) T.caught++; say(`${Pos(i)} Feint ran into a Strike: a Feint deals nothing when the other side Strikes.`); }
        else if(mj === 2 || mj === 4) say(`${Pos(i)} Feint ${pi} slipped past ${pos(j)} ${MOVES[mj].name}: <b class="st-neg">${pi}</b> damage.`);
        else say(`${Pos(i)} Feint hit for <b class="st-neg">${pi}</b>.`);
      } else if(mi === 7){
        const d0 = Math.ceil(pi / 2);
        if(mj === 4){ if(i === 0) T.reflected++; say(`${Pos(i)} Drain ${pi} was countered: ${d0} + ${pj} = <b class="st-neg">${d0 + pj}</b> reflected into ${nm(i)}.`); }
        else { const d = mj === 2 ? Math.max(0, d0 - 2 * pj) : d0;
          say(`${Pos(i)} Drain ${pi} deals half its power (${d0})${mj === 2 ? `, minus up to ${2 * pj} for the Guard` : ''}: <b class="st-neg">${d}</b> damage, and ${nm(i)} heal${i ? 's' : ''} <b class="st-pos">${heal[i] - lost[i]}</b>${lost[i] ? ` (life cannot go above ${START_LIFE})` : ''}.`); }
      } else if(mi === 6){
        if(!pi && i === 0) T.emptyHeal++;
        say(!pi ? `${Pos(i)} Heal found no stored focus, so nothing was healed.`
          : `${Nm(i)} turned ${pi} stored focus into <b class="st-pos">${heal[i] - lost[i]} life</b>${lost[i] ? ` (life cannot go above ${START_LIFE}, so ${lost[i]} of it was wasted)` : ''}.`);
      } else if(mi === 5){
        const store = Math.min(FOCUS_MAX, before[i].focus + pi), got = store - before[i].focus;
        if(dmg[i] && i === 0) T.hitFocus++;
        say(`${Nm(i)} focused: +${got} stored focus (now ${store}).${raw > CAP ? ` Focus stores at most ${CAP} a round.` : ''}${got < pi ? ` The store is full at ${FOCUS_MAX}.` : ''}${
          dmg[i] ? ` Hit while focusing, so damage taken is ×1.5: <b class="st-neg">${dmg[i]}</b>.` : ''}`);
      } else if(mi === 4 && mj !== 1 && mj !== 7 && mj !== 3){
        if(i === 0) T.idleCounter++;
        say(`${Pos(i)} Counter had nothing to reflect: it only answers Strike and Drain.`);
      } else if(mi === 2 && mj !== 1 && mj !== 7 && mj !== 3){
        if(i === 0) T.idleGuard++;
        say(`${Pos(i)} Guard had nothing to block.`);
      }
    }
  }
  const life = [0, 1].map(i => [before[i].life, Math.max(0, P[i].life)]);
  lines.push({cls:'cx-life', html:`Life: you ${life[0][0]} → <b>${life[0][1]}</b> · ${esc(P[1].name)} ${life[1][0]} → <b>${life[1][1]}</b>`});
  const decay = G.log.filter(e => e.round === round && ['mut', 'dec', 'crumble', 'repair', 'focus'].includes(e.type)).reverse();
  decay.forEach(e => seen.add(e.type));
  const learn = G.over ? [] : [...seen].filter(k => CONCEPTS[k] && !SP.seen.includes(k)).slice(0, 2);   // the results screen would hide them
  if(learn.length) storyCommit(s => { s.seen = [...new Set([...s.seen, ...learn])]; });
  return {round, lines, decay:decay.map(e => ({type:e.type, html:e.html})), learn, traces:[stNarrate(SC.ex[0]), stNarrate(SC.ex[1])]};
}
const stTraceOn = () => SC.trace !== null ? SC.trace : stFightCh().enemy.cards.length > 1 || (G.builds[0] || []).length > 1;

/* ---------- the coach: a fixed-height strip above the fight, the explanation right above Run round,
   and each program's thinking under its own code ---------- */
function stCoachStrip(withBody){
  const c = stFightCh(), m = stMentor(), k = SC.coach;
  const goals = c.goals.map((g, j) => {
    const L = goalLive(g), met = G.over && SC.record ? SC.record.met[j] : false, st = G.over ? (met ? 'met' : 'fail') : L.state;
    return `<span class="cx-goal ${st}" title="${esc(goalText(g))}">${icon('st-star')}<span>${esc(goalText(g))}${L.note && !G.over ? ` · ${esc(L.note)}` : ''}</span><span class="st-sr">${st === 'met' ? ' (done)' : st === 'fail' ? ' (missed)' : ''}</span></span>`;
  }).join('');
  const head = G.busy ? `Round ${G.round}: both programs are thinking…` : k ? `Round ${k.round}, explained${withBody ? '' : ' below'}` : c.roundLimit ? `Win within ${c.roundLimit} rounds` : 'Before the first round';
  return `<section class="card coach">
    <div class="cx-head"><span class="avatar sm">${avatar(m.avatar)}</span>
      <div class="cx-title"><span class="eyebrow">${esc(m.name)} · ${stCell(SC.fight.idx)} · ${esc(c.title)}</span><h3>${head}</h3></div>
      ${k ? `<button class="btn ghost sm" data-a="story-trace" aria-pressed="${stTraceOn()}">${icon('code')} ${stTraceOn() ? 'Hide' : 'Show'} the thinking</button>` : ''}
    </div>
    <div class="cx-goals">${goals}</div>
    ${withBody ? `<div class="cx-body">${stCoachBody()}</div>` : ''}
  </section>`;
}
function stCoachBody(){
  const c = stFightCh(), k = SC.coach, repair = stLibrary(SC.fight.idx).ops.has('REP');
  if(!k) return `${c.watch ? `<p class="cx-lead">${c.watch}</p>` : ''}<p class="cx-tip">Press <b>Run round</b> <span class="kbd">Space</span> for one round, or <b>Auto-play</b>. Each round is explained here; <b>Show the thinking</b> replays both programs line by line under their code.</p>`;
  return `<div class="cx-explain ${G.busy ? 'stale' : ''}">
    <ul class="cx-lines">${k.lines.map(l => `<li class="${l.cls}">${l.html}</li>`).join('')}</ul>
    ${k.decay.length ? `<div class="cx-decay"><div class="eyebrow">${icon('rad')} Decay this round</div>${k.decay.slice(0, 4).map(e => `<div class="le ${e.type}">${icon(LOG_ICON[e.type] || 'info')}<div>${e.html}</div></div>`).join('')}${k.decay.length > 4 ? `<div class="faint" style="font-size:12px">+ ${k.decay.length - 4} more in the battle log</div>` : ''}</div>` : ''}
    ${k.learn.map(x => `<div class="cx-learn"><span class="st-newtag">New</span><b>${CONCEPTS[x][0]}.</b> ${CONCEPTS[x][1](repair)}</div>`).join('')}
    ${k.paused ? `<p class="cx-tip">${icon('pause')} Auto-play paused so you can read the new note. Press <b>Auto-play</b> to go on.</p>` : ''}
  </div>`;
}
function stTrace(i){
  const k = SC.coach, steps = k && k.traces[i];
  if(!steps) return '';
  const shown = steps.length > 12 ? [...steps.slice(0, 10), null, steps[steps.length - 1]] : steps;
  return `<div class="cx-tr"><div class="eyebrow">${icon('cpu')} ${i ? 'Its' : 'Your'} thinking in round ${k.round}</div>${shown.map(s => s
    ? `<div class="cx-row" style="--c:${opColor(s.op)}"><span class="n">${pad(s.ln)}</span><code>${esc(s.text)}</code><span class="w">${s.what}</span></div>`
    : `<div class="cx-row cx-more">… ${steps.length - 11} more lines …</div>`).join('') || '<div class="cx-row cx-more">No lines ran.</div>'}</div>`;
}

/* ---------- the end of a story fight ---------- */
function stRecord(w){
  const P = G.players, c = stFightCh(), o = G.clash && G.clash.o;
  const r = {win:w === 0, ko:w === 0 && (P[1].life <= 0 || !!(o && o[1] && o[1].move === 8)), rounds:G.round, life:Math.max(0, P[0].life),
             cards:G.builds[0].length, think:P[0].st.think, hurt:P[1].st.dealt, crumble:P[0].st.crumble};
  const met = c.goals.map(g => goalMet(g, r)), old = stStars(c);
  storyCommit(s => { const prev = s.stars[c.id] || []; s.stars[c.id] = [0, 1, 2].map(k => !!met[k] || !!prev[k]); });
  let hint = null;
  const hints = paras(c.hints);
  if(!r.win && hints.length){
    const k = Math.min(hints.length - 1, SC.hints[c.id] || 0);
    hint = hints[k]; SC.hints[c.id] = Math.max(SC.hints[c.id] || 0, k + 1);
  }
  SC.record = {r, met, fresh:met.map((x, k) => x && !old[k]), first:met[0] && !old[0], hint};
}
function stDiagnose(){
  const T = SC.tally || stNewTally(), P = G.players, c = stFightCh(), s = n => n === 1 ? '' : 's';
  if(G.over && G.over.title === 'Out of time') return `The ${c.roundLimit}-round limit ran out before ${esc(c.enemy.name)} went down. A faster plan is needed.`;
  const tips = [
    [T.absorbed, `Guard absorbed your Strike completely ${T.absorbed} time${s(T.absorbed)}. Guard blocks twice its power; some moves ignore Guard.`],
    [T.reflected, `${T.reflected} of your attacks hit a Counter and bounced back at you. Counter only answers Strike and Drain.`],
    [T.caught, `Your Feint ran into a Strike ${T.caught} time${s(T.caught)}: it dealt nothing and you took double.`],
    [T.idleCounter, `Your Counter had nothing to reflect ${T.idleCounter} time${s(T.idleCounter)}. It only works against Strike and Drain.`],
    [T.idleGuard, `Your Guard blocked nothing ${T.idleGuard} time${s(T.idleGuard)}.`],
    [T.stall, `Your program stalled ${T.stall} time${s(T.stall)}: it never reached an OUT on that path.`],
    [T.emptyHeal, `Your Heal found no stored focus ${T.emptyHeal} time${s(T.emptyHeal)}. Focus first, then Heal.`],
    [T.hitFocus, `You were hit while focusing ${T.hitFocus} time${s(T.hitFocus)} (damage ×1.5).`],
    [T.capped, `Power above ${CAP} found no stored focus ${T.capped} time${s(T.capped)}, so it ran at ${CAP}.`],
    [P[0].st.think >= 6 ? P[0].st.think : 0, `You spent ${P[0].st.think} life on thinking. Only the first ${RULES.freeThoughts} lines each round are free.`],
    [P[0].st.crumble, `${P[0].st.crumble} of your cards crumbled to dust. Lines that never run rot faster, and REPAIR keeps a key line alive.`],
  ].filter(t => t[0] > 0).sort((a, b) => b[0] - a[0]);
  return tips.length ? tips[0][1] : `Read ${esc(c.enemy.name)}’s program again: what does it do each round, and what beats that?`;
}
function stOverModal(){
  const o = G.over, P = G.players, idx = SC.fight.idx, c = STORY.chapters[idx], m = stMentor();
  const rec = SC.record || {met:[false, false, false], fresh:[false, false, false], r:{}};
  const win = o.winner === 0, draw = o.winner < 0, next = STORY.chapters[idx + 1];
  const goals = c.goals.map((g, k) => stGoalRow(g, rec.met[k], 'so-goal', '', rec.fresh[k] ? '<b class="st-newtag">New</b>' : '')).join('');
  const story = win
    ? `<div class="so-msg"><span class="avatar sm">${avatar(m.avatar)}</span><div><span class="eyebrow">${esc(m.name)}</span><p>${c.debrief || ''}</p>
        ${next ? `<p class="muted" style="margin:6px 0 0">Next: <b>${esc(next.title)}</b> · new: ${esc(stLabel(next))}</p>` : ''}</div></div>`
    : `<div class="so-msg lose"><span class="avatar sm">${avatar(m.avatar)}</span><div><span class="eyebrow">What went wrong</span><p>${stDiagnose()}</p>
        ${rec.hint ? `<p class="so-hint">${icon('bulb')}<span>${rec.hint}</span></p>` : ''}</div></div>`;
  const buttons = win
    ? `${next ? `<button class="btn primary" data-a="story-next">${icon('next')} Next: ${esc(next.title)}</button>` : `<button class="btn primary" data-a="story-map">${icon('trophy')} Story complete</button>`}
       <button class="btn" data-a="rematch">${icon('counter')} Replay</button>
       <button class="btn ghost" data-a="rebuild">${icon('edit')} Edit program</button>
       <button class="btn ghost" data-a="view-board">${icon('code')} View board</button>`
    : `<button class="btn primary" data-a="rebuild">${icon('edit')} Edit program</button>
       <button class="btn" data-a="rematch">${icon('counter')} Retry</button>
       <button class="btn ghost" data-a="story-map">${icon('st-route')} Story map</button>
       <button class="btn ghost" data-a="view-board">${icon('code')} View board</button>`;
  return `<div class="overlay"><div class="card modal story-over ${win ? 'win' : draw ? 'draw' : 'lose'}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}" tabindex="-1">
    <div class="so-faces"><span class="avatar lg">${avatar('p1')}</span><span class="so-vs">${win ? icon('check') : icon('x')}</span><span class="avatar lg ${win ? 'down' : ''}">${avatar(c.enemy.avatar)}</span></div>
    <div class="eyebrow" style="margin-top:14px">${icon(win ? 'trophy' : 'skull')} ${stCell(idx)} · after ${G.round} round${G.round === 1 ? '' : 's'}</div>
    <h2>${esc(o.title)}</h2><p class="muted" style="margin:0">${esc(o.sub)}</p>
    <div class="so-goals">${goals}</div>
    ${story}
    <div class="so-stats"><span>${icon('heart')} ${Math.max(0, P[0].life)} life left</span><span>${icon('strike')} ${P[0].st.dealt} dealt</span><span>${icon('guard')} ${P[1].st.dealt} taken</span><span>${icon('cpu')} ${P[0].st.think} spent thinking</span></div>
    <div class="cta" style="justify-content:center;margin-top:0">${buttons}</div>
  </div></div>`;
}

/* ---------- wiring into the game ---------- */
if(HAS_STORY){
  Object.assign(ICONS, {
    'st-route':'<circle cx="5" cy="18" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="19" cy="15" r="2"/><path d="M6 16.2l5-8.4M13.2 7.8l4.7 5.5"/>',
    'st-star':'<path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.5l-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/>',
  });
  NAV.splice(1, 0, ['story', 'st-route', 'Story']);
  SCREENS.story = () => {
    try{ return SC.view === 'brief' ? stBrief() : SC.view === 'build' ? stBuild() : stMap(); }
    catch(e){
      console.error(e);
      return `${topbar()}<main class="page"><div class="card empty-state">${icon('crack')}<h3>This part of the story could not be drawn</h3><p>${esc(e.message)}</p><button class="btn" data-a="home">${icon('home')} Home</button></div></main>`;
    }
  };

  const stEnter = (view, k) => {
    if(k !== undefined) SC.idx = Math.max(0, Math.min(STORY.chapters.length - 1, k));
    Object.assign(G, {auto:false, mode:'story', screen:'story', returnTo:null});
    SC.view = view; SC.fight = null;                // leaving a fight gives it up: its last round no longer counts
    if(view === 'build'){ G.builds = [stProgram(SC.idx), stCards(stCh().enemy.cards)]; G.buildIdx = 0; }
    window.scrollTo(0, 0);
  };
  Object.assign(ACT, {
    story:                () => { stEnter('map'); },
    'story-continue':     () => { const k = stNext(); k < 0 ? stEnter('map') : stEnter('brief', k); },
    'story-open':         b => { const k = +b.dataset.k; if(stOpen(k)) stEnter('brief', k); },
    'story-map':          () => { stEnter('map'); },
    'story-brief':        () => { stEnter('brief'); },
    'story-edit':         () => { stEnter('build'); },
    'story-fight':        () => { stFight(); return true; },
    'story-next':         () => { const k = SC.idx + 1; stOpen(k) ? stEnter('brief', k) : stEnter('map'); },
    'story-hint':         () => { const c = stCh(); SC.hints[c.id] = Math.min(paras(c.hints).length, (SC.hints[c.id] || 0) + 1); },
    'story-solution':     () => { SC.sol[stCh().id] = true; },
    'story-use-solution': () => { const c = stCh(); if(stValid(c.solution)) G.builds[0] = stCards(c.solution); },
    'story-restart':      () => {
      const st = stStart(SC.idx);
      SC.carried = st.from !== null ? {idx:SC.idx, from:st.from, tooLong:!!st.tooLong} : null;
      G.builds[0] = stCards(st.cards);
    },
    'story-clear':        () => { G.builds[0] = []; },
    'story-trace':        () => { SC.trace = !stTraceOn(); },
    'story-reset':        () => {
      if(Date.now() - SC.resetArm < 4000){ storyCommit(s => { s.stars = {}; s.progs = {}; s.seen = []; }); Object.assign(SC, {resetArm:0, hints:{}, sol:{}, carried:null}); return; }
      SC.resetArm = Date.now();
      setTimeout(() => { if(G.screen === 'story' && SC.view === 'map') render(); }, 4100);
    },
  });
  const stWrap = (name, fn) => { const base = ACT[name]; ACT[name] = b => fn(b, base); };
  stWrap('add', (b, base) => G.screen === 'story' ? stAdd(b) : base(b));
  for(const name of ['leave', 'rebuild']) stWrap(name, (b, base) => {
    if(!stFighting()) return base(b);
    stEnter('build', SC.fight.idx);
    G.players = null;                               // a round still animating stops at its next step (ui.js playRound)
  });
  stWrap('rematch', (b, base) => stFighting() ? (stFight(), true) : base(b));

  /* A screen-reader announcement per round, outside #app so render() does not recreate it. */
  const stLive = document.createElement('div');
  stLive.className = 'st-sr'; stLive.setAttribute('aria-live', 'polite');
  document.body.appendChild(stLive);
  const stAnnounce = () => { if(SC.coach) stLive.textContent = plain(`Round ${SC.coach.round}. ${SC.coach.lines.map(l => l.html).join(' ')} ${G.over ? `${G.over.title}. ${G.over.sub}` : ''}`); };

  /* ui.js functions this mode hooks into. Each wrapper passes straight through unless the current fight is the story's. */
  const baseStart = startBattle, baseExec = exec, baseRound = playRound, baseEnd = endGame, baseOver = overModal, baseBattle = SCREENS.battle;
  startBattle = function(){                        // shielded cells switch decay off; every other battle gets the normal rules back
    const story = G.mode === 'story';
    setRules(story && stCh().shield ? {...STORY_RULES, ...STORY_SHIELD} : STORY_RULES);
    SC.fight = null;
    if(story) Object.assign(SC, {coach:null, ex:[null, null], record:null, tally:stNewTally()});
    const out = baseStart.apply(this, arguments);
    if(story) SC.fight = {players:G.players, idx:SC.idx};
    return out;
  };
  exec = function(p, ctx){                         // remembers what each program saw and did, for the coach
    const r = baseExec(p, ctx);
    if(stFighting()){
      const i = G.players.indexOf(p);
      if(i >= 0) SC.ex[i] = {r, ctx:{...ctx}, regs:{...p.regs}, cards:p.cards.map(c => ({op:c.op, f:[...c.f]}))};
    }
    return r;
  };
  playRound = async function(){
    if(!stFighting() || G.busy || G.over) return baseRound.apply(this, arguments);
    const c = stFightCh(), limit = `${c.enemy.name} was still standing after ${c.roundLimit} rounds.`;
    if(c.roundLimit && G.round >= c.roundLimit){ endGame(1, 'Out of time', limit); render(); return; }   // never play past the cell's limit
    const players = G.players, round = G.round + 1, before = players.map(p => ({life:p.life, focus:p.focus}));
    SC.ex = [null, null];
    await baseRound.apply(this, arguments);
    if(!stFighting() || G.players !== players || G.round !== round) return;   // the fight was left mid-round
    SC.coach = stExplain(round, before);
    if(SC.coach.learn.length && G.auto){ G.auto = false; SC.coach.paused = true; }   // hold Auto-play so the new note can be read
    if(!G.over && c.roundLimit && G.round >= c.roundLimit) endGame(1, 'Out of time', limit);   // even if the rulebook is open
    stAnnounce();
    if(G.screen !== 'battle') return;
    render();
    /* focus the dialog, not a button: Space and Escape then still reach ui.js (Escape hides the results; a focused
       button would swallow both, and Space would press it), screen readers announce the dialog, Tab reaches its buttons */
    if(G.over && !G.overHidden){ const d = document.querySelector('.story-over'); if(d) d.focus({preventScroll:true}); }
  };
  endGame = function(w, title, sub){
    if(!stFighting()) return baseEnd.apply(this, arguments);
    if(!title) title = w < 0 ? 'Stalemate' : w === 0 ? 'Cell cleared' : 'Containment failed';
    stRecord(w);
    return baseEnd.call(this, w, title, sub);
  };
  overModal = function(){ return stFighting() ? stOverModal() : baseOver.apply(this, arguments); };
  SCREENS.battle = function(){
    let h = baseBattle.apply(this, arguments);
    if(!stFighting()) return h;
    /* string slicing, not String.replace, so a "$" in campaign text cannot rewrite the page */
    const at = (s, i, html) => i < 0 ? s : s.slice(0, i) + html + s.slice(i);
    const a = h.indexOf('<div class="notes">'), ends = ['<div class="over-banner"', '<div class="controls">'].map(x => h.indexOf(x, a)).filter(x => a >= 0 && x > a);
    const inArena = a >= 0 && ends.length > 0;
    if(inArena) h = h.slice(0, a) + `<div class="notes st-notes">${stCoachBody()}</div>` + h.slice(Math.min(...ends));
    h = at(h, h.indexOf('<div class="battle-grid">'), stCoachStrip(!inArena));
    if(stTraceOn()) for(const i of [0, 1]){ const k = h.indexOf(`id="code-${i}"`); h = at(h, k < 0 ? -1 : h.indexOf('</section>', k), stTrace(i)); }
    if(stFightCh().shield){
      const r = h.search(/<span class="rad"[^>]*>/), e = r < 0 ? -1 : h.indexOf('</span>', r);
      if(e > 0) h = h.slice(0, r) + `<span class="rad st-shield" title="Shielded cell: no decay, stored focus stays put">${icon('guard')} Shielded</span>` + h.slice(e + 7);
    }
    return h;
  };

  /* Another tab saved progress: show it here too (but never redraw an editor mid-edit). */
  window.addEventListener('storage', e => {
    if(e.key !== STORY_SAVE && e.key !== null) return;
    const s = storyRead();
    if(s){ Object.assign(SP, s); if(G.screen === 'home' || (G.screen === 'story' && SC.view !== 'build')) render(); }
  });
  if(/^#story\b/.test(location.hash)) stEnter('map');
  render();
}
