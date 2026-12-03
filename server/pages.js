// Server-rendered (dynamic) pages for the arena. Same look as the game: shared styles.css + art.js.
'use strict';
const E = require('../engine.js');
const A = require('../art.js');
A.setAssetBase('/');   // pages live under /arena/..., so asset paths must start at the root
const { esc, pad, MOVES, OPS, CATS } = E;

const PAGES_URL = process.env.PAGES_URL || 'https://enderpeer.github.io/decay-protocol/';
const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cg fill='%23b8e038'%3E%3Ccircle cx='12' cy='12' r='2'/%3E%3Cpath d='M7 3.34A10 10 0 0 1 17 3.34L13.75 8.97A3.5 3.5 0 0 0 10.25 8.97Z'/%3E%3Cpath d='M22 12A10 10 0 0 1 17 20.66L13.75 15.03A3.5 3.5 0 0 0 15.5 12Z'/%3E%3Cpath d='M7 20.66A10 10 0 0 1 2 12L8.5 12A3.5 3.5 0 0 0 10.25 15.03Z'/%3E%3C/g%3E%3C/svg%3E";

const tint = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
const badge = (ico, color, cls = 'opbadge') => `<span class="${cls}" style="background:${tint(color, .16)};color:${color}">${A.icon(ico)}</span>`;
const opColor = op => CATS[OPS[op].cat].color;
const pct = x => `${Math.round(x * 100)}%`;
const moveChip = m => `<span class="inline">${badge(MOVES[m].key, MOVES[m].color)}<b style="color:${MOVES[m].color}">${MOVES[m].name}</b></span>`;
const who = (p, size = 'sm') => `<a class="who" href="/arena/p/${esc(p.id)}"><span class="avatar ${size}">${A.avatar(p.avatar)}</span><span><b>${esc(p.name)}</b><small>by ${esc(p.author)}${p.house ? ' · house bot' : ''}</small></span></a>`;
const scorebar = s => `<div class="scorebar"><div class="meter"><i style="width:${(s * 100).toFixed(1)}%;background:linear-gradient(90deg,var(--amber),var(--phosphor))"></i></div><b class="mono">${pct(s)}</b></div>`;
function ago(iso){
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if(s < 60) return 'just now';
  if(s < 3600) return `${Math.floor(s / 60)} min ago`;
  if(s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} days ago`;
}

const FONTS = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=IBM+Plex+Mono:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap';
function layout(title, body, {refresh, board} = {}){
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · DECAY//PROTOCOL</title>
<link rel="icon" href="${FAVICON}">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="/styles.css">${refresh ? `\n<meta http-equiv="refresh" content="${refresh}">` : ''}
</head>
<body>
<header class="topbar">
  <a class="brand" href="/arena"><span class="logo">${A.icon('rad')}</span><span>DECAY<b>//</b>PROTOCOL</span></a>
  <span class="brand-unit">ARENA//LIVE</span>
  <nav class="nav">
    <a class="btn ghost sm ${board ? 'is-active' : ''}" href="/arena" title="Leaderboard" ${board ? 'aria-current="page"' : ''}>${A.icon('trophy')} Leaderboard</a>
    <a class="btn ghost sm" href="/" title="Play">${A.icon('play')} Play</a>
  </nav>
</header>
<main class="page">${body}
  <p class="footer">Live arena server, reached through a Cloudflare tunnel · The game is also on <a href="${esc(PAGES_URL)}">GitHub Pages</a></p>
</main>
</body>
</html>`;
}

function leaderboard(st){
  const rows = st.rows, top = rows[0];
  const stat = (k, v) => `<div class="card stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
  const body = `
  <div class="build-head">
    <div><span class="live"><i></i> Live · refreshes every 30 s</span>
      <h1>Arena leaderboard</h1>
      <p class="muted" style="margin:6px 0 0">Every program fights every other program ${st.gamesPerPair} times. Score is wins plus half the draws, out of all games played.</p></div>
    <a class="btn primary lg" href="/#arena">${A.icon('plus')} Enter your program</a>
  </div>
  <div class="statgrid">
    ${stat('Programs', rows.length)}${stat('Games played', st.games.toLocaleString('en'))}
    ${stat('Top program', top ? esc(top.name) : '—')}${stat('Last change', st.updated ? ago(st.updated) : '—')}
  </div>
  <div class="card" style="padding:6px 10px">
    <table class="lb"><thead><tr><th>#</th><th>Program</th><th class="hide-sm">Record W-L-D</th><th>Score</th><th class="hide-sm">Cards</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="rank r${r.rank}">${r.rank}</td><td>${who(r)}</td>
      <td class="hide-sm mono">${r.w}-${r.l}-${r.d}</td><td>${scorebar(r.score)}</td><td class="hide-sm mono">${r.size}</td></tr>`).join('')}
    </tbody></table>
  </div>`;
  return layout('Arena leaderboard', body, {refresh:30, board:true});
}

function program(d){
  const p = d.program, s = d.standing;
  const code = p.cards.map((a, i) => {
    const c = {op:a[0], f:a.slice(1)};
    return `<div class="cl" style="--c:${opColor(c.op)}"><span class="n">${pad(i + 1)}</span>${badge(OPS[c.op].icon, opColor(c.op))}<span class="tx">${esc(E.fmt(c))}</span><span class="hl">${A.icon('hourglass')}${OPS[c.op].hl}</span></div>`;
  }).join('');
  const ups = d.matchups.map(m => `<tr><td>${who(m.opponent)}</td><td class="mono hide-sm">${m.w}-${m.l}-${m.d}</td><td>${scorebar(m.score)}</td>
    <td><a class="btn sm" href="/arena/replay/${esc(p.id)}/${esc(m.opponent.id)}/0">${A.icon('play')} Replay</a></td></tr>`).join('');
  const body = `
  <a class="btn ghost sm" href="/arena">${A.icon('back')} Leaderboard</a>
  <div class="build-head">
    <div style="display:flex;gap:16px;align-items:center">
      <span class="avatar lg">${A.avatar(p.avatar)}</span>
      <div><span class="eyebrow">${A.icon('trophy')} Rank ${s.rank} of ${d.matchups.length + 1}</span>
      <h1>${esc(p.name)}</h1><p class="muted" style="margin:4px 0 0">by ${esc(p.author)}${p.house ? ' · house bot' : ''} · ${p.size} cards · record ${s.w}-${s.l}-${s.d} · score ${pct(s.score)}</p></div>
    </div>
  </div>
  <div class="arena-grid">
    <div class="card"><h3>${A.icon('code')} Matchups</h3>
      <table class="lb"><thead><tr><th>Opponent</th><th class="hide-sm">W-L-D</th><th>Score</th><th></th></tr></thead><tbody>${ups}</tbody></table></div>
    <div class="card"><h3>${A.icon('code')} Program</h3><div class="code">${code}</div>
      <p class="muted" style="font-size:13px;margin:12px 0 0">Every program in the arena is public: reading your opponent's code is part of the game.</p></div>
  </div>`;
  return layout(p.name, body);
}

function replay(rp){
  const [p0, p1] = rp.players, r = rp.result;
  const verdict = r.winner < 0 ? 'Draw' : `${esc(rp.players[r.winner].name)} wins`;
  const side = (rec, i) => {
    const why = rec.why[i] ? `<div class="ev crumble">${esc(rec.why[i])}</div>` : '';
    return `${moveChip(rec.out[i])}<div class="ev">power ${rec.pw[i]} · thought ${rec.steps[i]} step${rec.steps[i] === 1 ? '' : 's'}</div>${why}`;
  };
  const delta = (rec, i) => `${rec.dmg[i] ? `<span style="color:var(--crimson)">−${rec.dmg[i]}</span>` : ''}${rec.heal[i] ? ` <span style="color:var(--phosphor)">+${rec.heal[i]}</span>` : ''}`;
  const rows = r.log.map(rec => `<tr>
    <td class="rank">${rec.round}</td>
    <td>${side(rec, 0)}</td><td>${side(rec, 1)}</td>
    <td class="mono">${rec.life[0]} ${delta(rec, 0)}<br>${rec.life[1]} ${delta(rec, 1)}</td>
    <td class="hide-sm">${[...rec.notes.map(n => `<div class="ev">${esc(n)}</div>`), ...rec.events.map(e => `<div class="ev ${esc(e.type)}">${esc(e.text)}</div>`)].join('') || '<span class="faint">—</span>'}</td>
  </tr>`).join('');
  const games = Array.from({length:rp.games}, (_, k) => `<a class="btn sm ${k === rp.k ? 'on' : ''}" href="/arena/replay/${esc(rp.ids[0])}/${esc(rp.ids[1])}/${k}">Game ${k + 1}</a>`).join('');
  const body = `
  <a class="btn ghost sm" href="/arena/p/${esc(p0.id)}">${A.icon('back')} ${esc(p0.name)}</a>
  <div class="build-head">
    <div><span class="eyebrow">${A.icon('play')} Replay · game ${rp.k + 1} of ${rp.games}</span>
      <h1>${esc(p0.name)} <span class="faint">vs</span> ${esc(p1.name)}</h1>
      <p class="muted" style="margin:4px 0 0"><b style="color:var(--ink)">${verdict}</b> after ${r.rounds} round${r.rounds === 1 ? '' : 's'} (${esc(r.reason)}). Final life ${r.life[0]} – ${r.life[1]}.</p></div>
  </div>
  <div class="games" style="margin-bottom:14px">${games}</div>
  <div class="card" style="padding:6px 10px">
    <table class="lb"><thead><tr><th>Round</th><th>${esc(p0.name)}</th><th>${esc(p1.name)}</th><th>Life</th><th class="hide-sm">What happened</th></tr></thead><tbody>${rows}</tbody></table>
  </div>`;
  return layout(`${p0.name} vs ${p1.name}`, body);
}

function notFound(msg = 'That page does not exist.'){
  return layout('Not found', `<div class="card handoff"><div class="big">${A.icon('crack')}</div><h1>Nothing here</h1><p class="muted">${esc(msg)}</p>
    <div class="cta" style="justify-content:center"><a class="btn primary" href="/arena">${A.icon('trophy')} Leaderboard</a><a class="btn" href="/">${A.icon('play')} Play the game</a></div></div>`);
}

module.exports = {leaderboard, program, replay, notFound};
