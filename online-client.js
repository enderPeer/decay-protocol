/* ============================================================
   ONLINE 1v1 — play a friend on another device.
   Rooms live on the arena server. Each player locks in a program;
   when both are in, both browsers run the same seeded battle.
   ============================================================ */
G.online = {status:'idle', code:'', token:'', room:null, joinCode:'', name:'', error:'', busy:false, played:0, timer:null, copied:false};
G.returnTo = null;
try{ G.online.name = localStorage.getItem('decay-protocol-online-name') || ''; }catch(e){}

/* Seat tokens are kept per browser tab, so two tabs on one device are two different players.
   A copy in localStorage lets a new tab of this browser take its seat back once the room is full. */
const seatKey = code => 'decay-protocol-seat-' + code;
const seatFor = (code, any) => { try{ return sessionStorage.getItem(seatKey(code)) || (any ? localStorage.getItem(seatKey(code)) : null); }catch(e){ return null; } };
const saveSeat = (code, token) => { try{ sessionStorage.setItem(seatKey(code), token); localStorage.setItem(seatKey(code), token); }catch(e){} };
const dropSeat = code => { try{ sessionStorage.removeItem(seatKey(code)); localStorage.removeItem(seatKey(code)); }catch(e){} };
const inviteLink = () => `${location.origin}${location.pathname}#room=${G.online.code}`;
const onlineRedraw = () => { if(G.screen === 'online') render(); };
const seatHeaders = () => ({'X-Player-Token':G.online.token});
/* The room and seat a request was sent from: an answer that arrives after you left that room is dropped. */
const seatNow = () => G.online.code + ':' + G.online.token;

async function ensureServer(){ if(!G.arena.base) G.arena.base = await withTimeout(arenaBase(), 10000); }
async function onlineApi(path, opts = {}){ await ensureServer(); return arenaApi(path, opts); }

/* ---------- connecting & rooms ---------- */
async function onlineEnter(){
  const O = G.online;
  G.screen = 'online'; G.returnTo = null; O.error = '';
  if(O.code && O.token){ if(!O.room) O.status = 'connecting'; render(); await onlineRefresh(true); onlinePoll(); return; }
  O.status = 'connecting'; render();
  try{ await ensureServer(); O.status = 'lobby'; }
  catch(e){ O.status = 'offline'; O.error = friendly(e); G.arena.base = null; }
  onlineRedraw();
}
function setRoom(room, token){
  const O = G.online;
  O.room = room; O.code = room.code; O.status = 'room';
  if(token) O.token = token;
  saveSeat(room.code, O.token);
  try{ localStorage.setItem('decay-protocol-online-name', O.name); }catch(e){}
  try{ history.replaceState(null, '', '#room=' + room.code); }catch(e){}
}
async function onlineCreate(){
  const O = G.online;
  if(O.busy) return;
  O.busy = true; O.error = ''; render();
  try{
    const r = await onlineApi('/api/rooms', {method:'POST', body:JSON.stringify({name:O.name})});
    O.played = 0; setRoom(r.room, r.token);
  }catch(e){ O.error = friendly(e); }
  O.busy = false; onlineRedraw(); onlinePoll();
}
async function onlineJoin(){
  const O = G.online, code = O.joinCode.trim().toUpperCase();
  if(!/^[A-Z0-9]{5}$/.test(code)){ O.error = 'Room codes have 5 letters or numbers.'; render(); return; }
  O.busy = true; O.error = ''; render();
  try{
    let saved = seatFor(code), r;
    if(!saved) r = await onlineApi(`/api/rooms/${code}/join`, {method:'POST', body:JSON.stringify({name:O.name})})
      .catch(e => { if(/two players/.test(e.message) && (saved = seatFor(code, true))) return null; throw e; });   // full, but maybe with our seat (the link opened in a new tab)
    if(saved){
      O.code = code; O.token = saved;
      setRoom(await onlineApi(`/api/rooms/${code}`, {headers:seatHeaders()}));
    } else {
      O.played = 0; setRoom(r.room, r.token);
    }
  }catch(e){ O.error = friendly(e); }
  O.busy = false; onlineRedraw(); onlinePoll();
}
async function onlineRefresh(force){
  const O = G.online, sent = seatNow();
  if(!O.code || !O.token) return;
  const before = JSON.stringify([O.room, O.error]);
  try{
    const room = await onlineApi(`/api/rooms/${O.code}`, {headers:seatHeaders()});
    if(seatNow() !== sent) return;
    O.room = room; O.status = 'room'; O.error = '';
    if(maybeStartBattle()) return;
  }catch(e){
    if(seatNow() !== sent) return;
    O.error = friendly(e);
    if(/No room|not a player/.test(O.error)){ dropSeat(O.code); Object.assign(O, {code:'', token:'', room:null, status:'lobby'}); }
    else if(!O.room) O.status = 'offline';   // a saved seat but no answer yet: show the offline card (Try again); the poll keeps trying
  }
  if(force || JSON.stringify([O.room, O.error]) !== before) onlineRedraw();
}
/* While you look at the room, check for your opponent every 1.5 s. */
function onlinePoll(){
  const O = G.online;
  clearTimeout(O.timer);
  if(!O.code || !O.token) return;
  O.timer = setTimeout(async () => {
    if(G.screen !== 'online') return;
    if(document.visibilityState !== 'hidden') await onlineRefresh();
    if(G.screen === 'online') onlinePoll();
  }, 1500);
}
async function onlineLock(){
  const O = G.online, sent = seatNow();
  if(O.busy) return;
  O.busy = true; O.error = ''; render();
  try{
    const cards = arenaProgram().map(c => [c.op, ...c.f]);
    const room = await onlineApi(`/api/rooms/${O.code}/program`, {method:'POST', headers:seatHeaders(), body:JSON.stringify({cards})});
    if(seatNow() === sent){ O.room = room; O.busy = false; if(maybeStartBattle()) return; }
  }catch(e){ if(seatNow() === sent) O.error = friendly(e); }
  O.busy = false; onlineRedraw();
}
async function onlineNext(){
  const O = G.online, sent = seatNow();
  G.auto = false;
  try{ const room = await onlineApi(`/api/rooms/${O.code}/next`, {method:'POST', headers:seatHeaders(), body:JSON.stringify({match:O.played})}); if(seatNow() !== sent) return; O.room = room; O.error = ''; }
  catch(e){ if(seatNow() !== sent) return; O.error = friendly(e); }
  G.screen = 'online'; render(); onlinePoll();
}
function onlineLeave(){
  const O = G.online;
  clearTimeout(O.timer);   // the seat stays saved: the server keeps it, so entering the code again takes you back to it
  Object.assign(O, {code:'', token:'', room:null, status:'lobby', played:0, error:''});
  try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
  render();
}
async function onlineCopy(){
  const O = G.online;
  try{ await navigator.clipboard.writeText(inviteLink()); O.copied = true; }catch(e){ O.copied = 'manual'; }
  render();
  setTimeout(() => { if(O.copied === true){ O.copied = false; onlineRedraw(); } }, 2500);
}

/* ---------- the battle: same seed on both screens ---------- */
function maybeStartBattle(){
  const O = G.online, r = O.room;
  if(!(r && r.phase === 'ready' && r.battle && O.played !== r.match && G.screen === 'online')) return false;
  O.played = r.match;
  clearTimeout(O.timer);
  G.mode = 'online'; G.bot = null; G.custom = null;
  G.names = r.players.map((p, i) => i === r.you ? `${p.name} (you)` : p.name);
  G.builds = r.battle.programs.map(cards => cards.map(a => mk(...a)));
  startBattle();                                  // resets randomness for normal games…
  useRng(mulberry32(hashSeed(r.battle.seed)));    // …then seeds it so both screens see the same battle
  addLog('info', `Online match ${r.match} in room <b>${esc(r.code)}</b>. Both screens play this exact battle.`);
  render();
  return true;
}

/* ---------- screens ---------- */
function onlineStatusPill(status){
  return status === 'offline' ? '<span class="live off"><i></i> Server offline</span>'
       : status === 'connecting' ? '<span class="live wait"><i></i> Connecting…</span>'
       : '<span class="live"><i></i> Server online</span>';
}
function renderOnline(){
  const O = G.online;
  if(O.status === 'room' && O.room) return renderRoom(O, O.room);
  const body = O.status === 'offline' ? `<div class="card empty-state">${icon('rad')}<h3 style="margin:6px 0">The game server is offline</h3>
      <p style="margin:0 auto 14px;max-width:460px">Online play runs on the host's PC through a Cloudflare tunnel, so it only works while that PC is on. You can still play two players on one screen from the home page.</p>
      ${O.error ? `<p class="faint" style="font-size:13px;margin:0 0 14px">${esc(O.error)}</p>` : ''}
      <button class="btn primary" data-a="online">${icon('counter')} Try again</button></div>`
    : `<div class="online-grid">
      <div class="card">${badge('plus', '#e59a24')}<h3>Create a room</h3>
        <p class="muted" style="font-size:14px;margin:0 0 12px">You get a 5-character code and a link to send to your opponent.</p>
        <label class="field"><span>Your name</span><input class="textin" data-online="name" maxlength="20" value="${esc(O.name)}" placeholder="Player 1"></label>
        <button class="btn primary" data-a="online-create" ${O.busy || O.status !== 'lobby' ? 'disabled' : ''}>${icon('play')} Create room</button></div>
      <div class="card">${badge('users', '#5b9ec2')}<h3>Join a room</h3>
        <p class="muted" style="font-size:14px;margin:0 0 12px">Got a code or a link from a friend? Enter the code here.</p>
        <label class="field"><span>Room code</span><input class="textin mono codein" data-online="joinCode" maxlength="5" value="${esc(O.joinCode)}" placeholder="ABCDE" autocomplete="off"></label>
        <label class="field"><span>Your name</span><input class="textin" data-online="name" maxlength="20" value="${esc(O.name)}" placeholder="Player 2"></label>
        <button class="btn primary" data-a="online-join" ${O.busy || O.status !== 'lobby' ? 'disabled' : ''}>${icon('next')} Join room</button></div>
    </div>`;
  return `${topbar()}<main class="page">
    <div class="build-head">
      <div><span class="eyebrow">${icon('users')} Online · 1 vs 1</span><h1>Play a friend online</h1>
        <p class="muted" style="margin:6px 0 0;max-width:660px">Each of you writes a program on your own device and locks it in. When both are in, the duel plays on both screens, identical down to every mutation.</p></div>
      ${onlineStatusPill(O.status)}
    </div>
    ${body}
    ${O.error && O.status !== 'offline' ? `<div class="error">${esc(O.error)}</div>` : ''}
    <div class="hint" style="margin-top:18px">${icon('info')}<span>Sitting next to each other? <b>Two players</b> on the home page works on a single screen without the server.</span></div>
  </main>`;
}
function renderRoom(O, r){
  const me = r.you, opp = 1 - me, P = r.players;
  const finished = r.phase === 'ready' && O.played === r.match;
  const state = p => !p.joined ? '<span class="live wait"><i></i> Waiting to join</span>'
    : p.locked && !finished ? '<span class="live"><i></i> Program locked in</span>'
    : finished ? '<span class="live"><i></i> Match finished</span>'
    : '<span class="live wait"><i></i> Writing program…</span>';
  const seat = i => `<div class="card seat ${i === me ? 'mine' : ''}">
      <div class="who"><span class="avatar">${avatar(i ? 'p2' : 'p1')}</span>
        <span><b>${P[i].joined ? esc(P[i].name) : 'Open seat'}${i === me ? ' <span class="pill" style="padding:1px 8px;font-size:11px">you</span>' : ''}</b><small>Player ${i + 1}</small></span></div>
      <div style="margin-top:12px">${state(P[i])}</div></div>`;
  const prog = arenaProgram();
  const preview = prog.slice(0, 6).map((c, i) => `<div class="cl" style="--c:${opColor(c.op)}"><span class="n">${pad(i + 1)}</span>${opBadge(c.op)}<span class="tx">${esc(fmt(c))}</span></div>`).join('')
    + (prog.length > 6 ? `<div class="faint" style="font-size:12px;padding:2px 8px">+ ${prog.length - 6} more line${prog.length - 6 > 1 ? 's' : ''}</div>` : '');
  const action = finished ? `<button class="btn primary" data-a="online-next">${icon('counter')} Start match ${r.match + 1}</button>`
    : P[me].locked ? `<button class="btn" data-a="online-lock" ${O.busy ? 'disabled' : ''}>${icon('lock')} Locked in · send again</button>`
    : `<button class="btn primary" data-a="online-lock" ${O.busy ? 'disabled' : ''}>${icon('lock')} Lock in my program</button>`;
  const next = !P[opp].joined ? 'Send the code or the invite link to your opponent. This page updates by itself.'
    : finished ? `Match ${r.match} is over. Start the next one when you are both ready; you can change your program first.`
    : P[me].locked && !P[opp].locked ? `Waiting for ${esc(P[opp].name)} to lock in…`
    : !P[me].locked && P[opp].locked ? `${esc(P[opp].name)} is ready. Lock in your program to start the battle.`
    : 'Pick or edit your program, then lock it in. Your opponent cannot see it until the battle starts.';
  const shown = r.history.filter(h => h.match !== r.match || finished).reverse();
  const results = shown.length ? shown.map(h => `<div class="statrow"><span class="muted">Match ${h.match}</span>
      <b>${h.winner < 0 ? 'Draw' : esc(P[h.winner].name || 'Player ' + (h.winner + 1)) + ' won'}</b><span class="faint" style="font-size:12.5px">${h.rounds} round${h.rounds === 1 ? '' : 's'}</span></div>`).join('')
    : '<p class="faint" style="margin:0;font-size:14px">No matches played yet.</p>';
  // The server's totals count every match (history holds only the last 12); a result not watched yet stays hidden.
  const hidden = r.phase === 'ready' && !finished ? r.history.find(h => h.match === r.match) : null;
  const wins = i => P[i].wins - (hidden && hidden.winner === i ? 1 : 0);
  const draws = r.draws - (hidden && hidden.winner < 0 ? 1 : 0);
  return `${topbar()}<main class="page">
    <button class="btn ghost sm" data-a="online-leave">${icon('back')} Leave room</button>
    <div class="build-head">
      <div><span class="eyebrow">${icon('users')} Online room · match ${r.match}</span><h1 class="roomcode">${esc(r.code)}</h1></div>
      <div class="cta" style="margin:0;align-items:center">
        <button class="btn" data-a="online-copy">${icon(O.copied === true ? 'check' : 'code')} ${O.copied === true ? 'Link copied' : 'Copy invite link'}</button></div>
    </div>
    ${O.copied === 'manual' ? `<div class="hint">${icon('info')}<span>Copy this link and send it: <code>${esc(inviteLink())}</code></span></div>` : ''}
    <div class="seats">${seat(0)}
      <div class="vs-big"><span class="vs">VS</span><div class="score mono">${wins(0)} – ${wins(1)}</div>${draws ? `<small class="muted">${draws} draw${draws > 1 ? 's' : ''}</small>` : ''}</div>
      ${seat(1)}</div>
    <div class="online-grid" style="margin-top:16px">
      <div class="card"><h3>${icon('code')} Your program</h3>
        <p class="muted" style="font-size:13px;margin:0 0 10px">${prog.length} card${prog.length > 1 ? 's' : ''} from your editor.</p>
        <div class="code" style="margin-bottom:12px">${preview}</div>
        <div class="cta" style="margin-top:0">${action}<button class="btn" data-a="online-edit">${icon('edit')} Edit program</button></div>
        ${O.error ? `<div class="error">${esc(O.error)}</div>` : ''}</div>
      <div class="card"><h3>${icon('info')} What happens now</h3><p class="muted" style="margin:0 0 16px">${next}</p>
        <h3>${icon('trophy')} Results</h3>${results}</div>
    </div>
  </main>`;
}

/* ---------- wiring into the game ---------- */
SCREENS.online = renderOnline;
const wrapAct = (name, fn) => { const base = ACT[name]; ACT[name] = b => fn(b, base); };
Object.assign(ACT, {
  online:          () => { onlineEnter(); return true; },
  'online-create': () => { onlineCreate(); return true; },
  'online-join':   () => { onlineJoin(); return true; },
  'online-lock':   () => { onlineLock(); return true; },
  'online-next':   () => { onlineNext(); return true; },
  'online-room':   () => { G.auto = false; onlineEnter(); return true; },
  'online-leave':  () => { onlineLeave(); return true; },
  'online-copy':   () => { onlineCopy(); return true; },
  'online-edit':   () => { ACT['pick-bot']({dataset:{bot:'burn'}}); G.returnTo = 'online'; },
});
// Leaving an online battle, or the editor opened from a room, goes back to the room.
wrapAct('leave', (b, base) => { if(G.mode === 'online'){ G.auto = false; onlineEnter(); return true; } return base(b); });
for(const k of ['build-back', 'start']) wrapAct(k, (b, base) => { if(G.returnTo === 'online'){ onlineEnter(); return true; } return base(b); });
for(const k of ['home', 'arena', 'bots', 'quick', 'pvp']) wrapAct(k, (b, base) => { G.returnTo = null; return base(b); });
// Back from How to play to the room: watch it again (the poll stops while the room is off screen).
wrapAct('guide-back', (b, base) => { base(b); if(G.screen === 'online'){ onlineEnter(); return true; } });
document.addEventListener('input', e => {
  const f = e.target.dataset && e.target.dataset.online;
  if(f) G.online[f] = f === 'joinCode' ? e.target.value.toUpperCase() : e.target.value;
});
// Invite links look like …/#room=ABCDE. Opened in a tab that already shows the game, only the hash changes.
function openInvite(){
  const m = location.hash.match(/^#room=([A-Za-z0-9]{5})$/);
  if(!m || m[1].toUpperCase() === G.online.code) return;   // not an invite, or the room this tab is already in
  const O = G.online, code = m[1].toUpperCase(), saved = seatFor(code);
  clearTimeout(O.timer);   // another room's link: leave the one you were in (its seat stays saved)
  Object.assign(O, {joinCode:code, code:saved ? code : '', token:saved || '', room:null, played:0});
  onlineEnter();
}
openInvite();
window.addEventListener('hashchange', openInvite);
