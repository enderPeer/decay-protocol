/* ============================================================
   ONLINE ARENA — the in-game screen that talks to the arena server.
   The server runs on the host PC behind a Cloudflare quick tunnel;
   start-online.ps1 publishes its current address in online.json.
   ============================================================ */
G.arena = {base:null, status:'idle', rows:[], info:null, error:'', fightError:'', busy:false, result:null, name:'', author:''};
G.custom = null;

const ARENA_FORM = 'decay-protocol-arena-form', OWNER = 'decay-protocol-owner';
try{
  const f = JSON.parse(localStorage.getItem(ARENA_FORM) || '{}') || {};
  G.arena.name = String(f.name || ''); G.arena.author = String(f.author || '');
}catch(e){}

/* A random key kept in this browser proves which uploads are yours. */
function ownerKey(){
  const make = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  try{ let k = localStorage.getItem(OWNER); if(!k){ k = make(); localStorage.setItem(OWNER, k); } return k; }
  catch(e){ return G.arena.tmpKey || (G.arena.tmpKey = make()); }
}
const arenaProgram = () => loadProgram() || PRESETS.mender.make();
// A failed fetch reads "Failed to fetch" in Chrome, "Load failed" in Safari and "NetworkError ..." in Firefox.
const friendly = e => /Failed to fetch|Load failed|NetworkError/.test((e && e.message) || '') ? 'Could not reach the arena server.' : (e && e.message) || 'Something went wrong.';
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('The arena server did not answer in time.')), ms))]);

/* Same server when the game is served by it; otherwise read the published tunnel address. */
async function arenaBase(){
  if(/^https?:$/.test(location.protocol) && !/github\.io$/i.test(location.hostname)){
    try{ const r = await fetch('/api/health', {cache:'no-store'}); if(r.ok) return location.origin; }catch(e){}
  }
  const r = await fetch('online.json?t=' + Date.now(), {cache:'no-store'});
  if(!r.ok) throw new Error('No arena address has been published yet.');
  const j = await r.json();
  if(!j.arena) throw new Error('The arena server is not running right now.');
  return String(j.arena).replace(/\/+$/, '');
}
async function arenaApi(path, opts = {}){
  const headers = opts.body ? {'Content-Type':'application/json'} : {};
  const r = await withTimeout(fetch(G.arena.base + path, {...opts, headers:{...headers, ...(opts.headers || {})}}), 20000);
  const j = await r.json().catch(() => ({}));
  if(!r.ok) throw new Error(j.error || `The server answered ${r.status}.`);
  return j;
}
const arenaRedraw = () => { if(G.screen === 'arena') render(); };

async function arenaLoad(){
  const A = G.arena;
  A.status = 'loading'; A.error = ''; A.fightError = ''; arenaRedraw();
  try{
    if(!A.base) A.base = await withTimeout(arenaBase(), 10000);
    const [info, lb] = await Promise.all([arenaApi('/api/health'), arenaApi('/api/leaderboard')]);
    Object.assign(A, {info, rows:lb.rows, status:'online'});
  }catch(e){
    Object.assign(A, {status:'offline', error:friendly(e), base:null});
  }
  arenaRedraw();
}
async function arenaSubmit(){
  const A = G.arena;
  if(!A.name.trim()){ A.error = 'Give your program a name first.'; render(); return; }
  A.busy = true; A.error = ''; A.result = null; render();
  try{
    const cards = arenaProgram().map(c => [c.op, ...c.f]);
    A.result = await arenaApi('/api/programs', {method:'POST', body:JSON.stringify({name:A.name, author:A.author, ownerKey:ownerKey(), cards})});
    try{ localStorage.setItem(ARENA_FORM, JSON.stringify({name:A.name, author:A.author})); }catch(e){}
    A.rows = (await arenaApi('/api/leaderboard')).rows;
    A.info = await arenaApi('/api/health');
  }catch(e){ A.error = friendly(e); }
  A.busy = false; render();
}
/* Fight any arena program right here in the browser. */
async function arenaFight(id){
  G.arena.fightError = '';
  try{
    const d = await arenaApi('/api/programs/' + encodeURIComponent(id));
    if(G.screen !== 'arena') return;   // the player moved on (another mode, the Zone) while this loaded
    G.custom = {name:d.program.name, avatar:d.program.avatar, cards:d.program.cards};
    G.mode = 'ai'; G.bot = 'custom'; G.names = ['Player', d.program.name]; G.builds = [starter(), []];
    startBattle();
  }catch(e){
    // Shown above the list: the upload form's error box sits far below it on phones. A program that
    // was replaced or removed since the list loaded leaves the list too.
    G.arena.fightError = friendly(e);
    if(/not found/i.test(G.arena.fightError)) G.arena.rows = G.arena.rows.filter(r => r.id !== id);
    arenaRedraw();
    document.getElementById('arena-fight-error')?.scrollIntoView({block:'nearest'});
  }
}

function renderArena(){
  const A = G.arena, saved = loadProgram(), prog = saved || arenaProgram(), per = A.info ? A.info.gamesPerPair : 8, myId = A.result && A.result.program.id;
  const pill = {online:'<span class="live"><i></i> Server online</span>', loading:'<span class="live wait"><i></i> Connecting…</span>',
                offline:'<span class="live off"><i></i> Server offline</span>', idle:'<span class="live wait"><i></i> Not connected</span>'}[A.status];
  const pctOf = s => Math.round(s * 100);
  const board = A.status === 'online' ? `${A.fightError ? `<div class="error" id="arena-fight-error" style="margin:0 0 12px">${esc(A.fightError)}</div>` : ''}
    <div class="card" style="padding:6px 10px"><table class="lb">
      <thead><tr><th>#</th><th>Program</th><th class="hide-sm">W-L-D</th><th>Score</th><th></th></tr></thead><tbody>
      ${A.rows.map(r => `<tr class="${r.id === myId ? 'me' : ''}"><td class="rank r${r.rank}">${r.rank}</td>
        <td><div class="who"><span class="avatar sm">${avatar(r.avatar)}</span><span><b>${esc(r.name)}</b><small>by ${esc(r.author)}${r.house ? ' · house bot' : ''}</small></span></div></td>
        <td class="hide-sm mono">${r.w}-${r.l}-${r.d}</td>
        <td><div class="scorebar"><div class="meter"><i style="width:${(r.score * 100).toFixed(1)}%;background:linear-gradient(90deg,var(--amber),var(--phosphor))"></i></div><b class="mono">${pctOf(r.score)}%</b></div></td>
        <td><button class="btn sm" data-a="arena-fight" data-id="${esc(r.id)}" title="Play against this program in your browser">${icon('strike')} Fight</button></td></tr>`).join('')}
      </tbody></table></div>`
    : A.status === 'offline' ? `<div class="card empty-state">${icon('rad')}<h3 style="margin:6px 0">The arena server is offline</h3>
        <p style="margin:0 auto 14px;max-width:460px">It runs on the host's PC through a Cloudflare tunnel, so it can only be reached while that PC is on. Everything else in the game works without it.</p>
        ${A.error ? `<p class="faint" style="font-size:13px;margin:0 0 14px">${esc(A.error)}</p>` : ''}
        <button class="btn primary" data-a="arena-refresh">${icon('counter')} Try again</button></div>`
    : `<div class="card empty-state">${icon('cpu')}<h3 style="margin:6px 0">Connecting to the arena…</h3></div>`;
  const preview = prog.slice(0, 6).map((c, i) => `<div class="cl" style="--c:${opColor(c.op)}"><span class="n">${pad(i + 1)}</span>${opBadge(c.op)}<span class="tx">${esc(fmt(c))}</span></div>`).join('')
    + (prog.length > 6 ? `<div class="faint" style="font-size:12px;padding:2px 8px">+ ${prog.length - 6} more line${prog.length - 6 > 1 ? 's' : ''}</div>` : '');
  const res = A.result;
  const result = res ? `<div class="upload-result"><h3>${icon('trophy')} Ranked #${res.standing.rank} of ${res.total}</h3>
      <div>Score <b>${pctOf(res.standing.score)}%</b> · record <b class="mono">${res.standing.w}-${res.standing.l}-${res.standing.d}</b>${res.replaced ? ' · replaced your earlier version' : ''}</div>
      ${res.best[0] ? `<div class="muted" style="margin-top:6px">Strongest against <b style="color:var(--ink)">${esc(res.best[0].opponent.name)}</b> (${pctOf(res.best[0].score)}%), weakest against <b style="color:var(--ink)">${esc(res.worst[0].opponent.name)}</b> (${pctOf(res.worst[0].score)}%).</div>` : ''}
      ${A.base ? `<a class="btn sm" style="margin-top:10px" href="${esc(A.base)}/arena/p/${esc(res.program.id)}" target="_blank" rel="noopener">${icon('code')} Matchups &amp; replays</a>` : ''}</div>` : '';
  const stats = A.status === 'online' && A.info ? `<div class="statgrid">
      <div class="card stat"><div class="k">Programs</div><div class="v">${A.info.programs}</div></div>
      <div class="card stat"><div class="k">Games played</div><div class="v">${A.info.games.toLocaleString('en')}</div></div>
      <div class="card stat"><div class="k">Leader</div><div class="v">${A.rows[0] ? esc(A.rows[0].name) : '—'}</div></div>
      <div class="card stat"><div class="k">Server</div><div class="v" style="font-size:13px;padding-top:9px">${esc(A.base.replace(/^https?:\/\//, ''))}</div></div></div>` : '';
  return `${topbar()}<main class="page wide">
    <div class="build-head">
      <div><span class="eyebrow">${icon('trophy')} Online</span><h1>Arena</h1>
        <p class="muted" style="margin:6px 0 0;max-width:660px">Upload your program and it fights every other program on the server ${per} times. Press <b>Fight</b> to play any of them yourself.</p></div>
      <div class="cta" style="margin:0;align-items:center">${pill}
        <button class="btn sm" data-a="arena-refresh" ${A.status === 'loading' ? 'disabled' : ''}>${icon('counter')} Refresh</button>
        ${A.base ? `<a class="btn sm" href="${esc(A.base)}/arena" target="_blank" rel="noopener">${icon('trophy')} Live leaderboard page</a>` : ''}</div>
    </div>
    ${stats}
    <div class="arena-grid">
      <section>${board}</section>
      <aside>
        <div class="card">
          <h3>${icon('plus')} Enter your program</h3>
          <p class="muted" style="font-size:13px;margin:0 0 10px">${saved ? `Uploads the program you last saved in the editor (${prog.length} card${prog.length > 1 ? 's' : ''}).`
            /* Saves are per site (GitHub Pages and the server copy each keep their own), so say when this one has none. */
            : `No program is saved in this browser${location.host ? ` on ${esc(location.host)}` : ''} yet, so this uploads the starter program, ${esc(PRESETS.mender.name)}. Use <b>Edit program</b> to write your own.`}</p>
          <div class="code" style="margin-bottom:12px">${preview}</div>
          <label class="field"><span>Program name</span><input class="textin" data-arena="name" maxlength="24" value="${esc(A.name)}" placeholder="e.g. Glass Cannon"></label>
          <label class="field"><span>Your name (optional)</span><input class="textin" data-arena="author" maxlength="24" value="${esc(A.author)}" placeholder="anonymous"></label>
          <div class="cta" style="margin-top:4px">
            <button class="btn primary" data-a="arena-submit" ${A.busy || A.status !== 'online' ? 'disabled' : ''}>${A.busy ? icon('cpu') + ' Fighting everyone…' : icon('play') + ' Upload &amp; fight'}</button>
            <button class="btn" data-a="arena-edit">${icon('edit')} Edit program</button>
          </div>
          ${A.error && A.status === 'online' ? `<div class="error">${esc(A.error)}</div>` : ''}
          ${result}
        </div>
        <div class="card" style="margin-top:16px">
          <h3>${icon('info')} How the arena works</h3>
          <ul class="muted" style="font-size:13.5px;margin:0;padding-left:18px;display:grid;gap:6px">
            <li>Every program plays every other one ${per} times, decay included.</li>
            <li>Score is wins plus half the draws, out of all games played.</li>
            <li>Upload again under the same name to replace your entry. You can have up to 3.</li>
            <li>All arena programs are public. Reading the enemy's code is part of the game.</li>
          </ul>
        </div>
      </aside>
    </div>
  </main>`;
}

SCREENS.arena = renderArena;
Object.assign(ACT, {
  arena:           () => { G.auto = false; G.screen = 'arena'; arenaLoad(); return true; },
  'arena-refresh': () => { arenaLoad(); return true; },
  'arena-submit':  () => { arenaSubmit(); return true; },
  'arena-fight':   b => { arenaFight(b.dataset.id); return true; },
  'arena-edit':    () => { ACT['pick-bot']({dataset:{bot:'burn'}}); },
});
document.addEventListener('input', e => { const f = e.target.dataset && e.target.dataset.arena; if(f) G.arena[f] = e.target.value; });
if(location.hash === '#arena'){ G.screen = 'arena'; arenaLoad(); }
