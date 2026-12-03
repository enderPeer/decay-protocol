/* ============================================================
   AI LAB — bots that taught themselves. Programs evolved through
   self-play on the GPU cluster's CPUs (ai/evolve.js); the final
   tournament (ai/tournament.js) wrote champions.js.
   ============================================================ */
const HAS_CHAMPS = typeof CHAMPIONS !== 'undefined' && CHAMPIONS.list && CHAMPIONS.list.length > 0;
if(HAS_CHAMPS){
  for(const c of CHAMPIONS.list){
    PRESETS[c.key] = {name:c.name, diff:3, tags:['Evolved', `Rank #${c.rank}`], desc:c.desc, beats:c.beats, weak:c.weak,
                      champion:true, make:() => c.cards.map(a => mk(...a))};
  }
}

const big = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : n.toLocaleString('en');

/* ---------- small SVG line chart ---------- */
function lineChart(series, {w = 560, h = 190, yLabel = '', yMax = null, fmtY = v => v} = {}){
  const pts = series.flatMap(s => s.points);
  if(!pts.length) return '';
  const xMax = Math.max(...pts.map(p => p[0])) || 1;
  const top = yMax ?? (Math.max(...pts.map(p => p[1])) || 1);
  const L = 40, R = 10, T = 12, B = 26;
  const X = x => L + x / xMax * (w - L - R), Y = y => h - B - y / top * (h - T - B);
  const grid = [0, .5, 1].map(f => `<line x1="${L}" x2="${w - R}" y1="${Y(top * f)}" y2="${Y(top * f)}" stroke="${f ? '#2a3028' : '#3d463a'}" stroke-dasharray="${f ? '2 4' : ''}"/>
      <text x="${L - 6}" y="${Y(top * f) + 4}" text-anchor="end" fill="#9e9a8d" font-size="11">${fmtY(top * f)}</text>`).join('');
  const lines = series.map(s => `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" points="${s.points.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" class="chart" role="img" aria-label="${esc(yLabel)} over generations">
    ${grid}${lines}
    <text x="${L}" y="${h - 6}" fill="#9e9a8d" font-size="11">generation 0</text>
    <text x="${w - R}" y="${h - 6}" text-anchor="end" fill="#9e9a8d" font-size="11">${xMax.toLocaleString('en')}</text></svg>`;
}

/* ---------- AI vs AI ---------- */
function labWatch(a, b){
  const A = PRESETS[a], B = PRESETS[b];
  G.mode = 'watch'; G.bot = null; G.custom = null; G.watch = [a, b];
  G.names = [A.name, B.name]; G.builds = [A.make(), B.make()];
  startBattle();
  G.avatars = [a, b];
  G.players.forEach(p => { p.human = false; });
  addLog('info', `AI vs AI: <b>${esc(A.name)}</b> against <b>${esc(B.name)}</b>. Both programs evolved through self-play.`);
  G.auto = true; render(); autoRun();
}

/* ---------- screen ---------- */
function renderLab(){
  if(!HAS_CHAMPS) return `${topbar()}<main class="page"><div class="card empty-state">${icon('cpu')}<h3>No champions yet</h3><p>Run ai/evolve.js and ai/tournament.js to fill the AI Lab.</p></div></main>`;
  const C = CHAMPIONS, ft = (C.rules && C.rules.freeThoughts) || 0;
  const colors = {'island-a':'#e59a24', 'island-b':'#5ab8a8'};
  const series = idx => Object.entries(C.history).map(([run, rows]) => ({name:run, color:colors[run] || '#cc6677', points:rows.map(r => [r[0], r[idx]])}));
  const legend = Object.keys(C.history).map(run => `<span class="legend"><i style="background:${colors[run] || '#cc6677'}"></i>${run === 'island-a' ? 'Island A (rig A)' : run === 'island-b' ? 'Island B (rig B)' : esc(run)}</span>`).join('');
  const champCard = c => {
    const next = C.list[c.rank % C.list.length];
    const code = c.cards.slice(0, 7).map((a, i) => { const card = {op:a[0], f:a.slice(1)};
      return `<div class="cl" style="--c:${opColor(card.op)}"><span class="n">${pad(i + 1)}</span>${opBadge(card.op)}<span class="tx">${esc(fmt(card))}</span></div>`; }).join('')
      + (c.cards.length > 7 ? `<div class="faint" style="font-size:12px;padding:2px 8px">+ ${c.cards.length - 7} more</div>` : '');
    return `<div class="card bot champ">
      <div class="head"><div class="avatar">${avatar(c.key)}</div>
        <div style="min-width:0"><h3 style="margin:0">${esc(c.name)}</h3>
        <div class="muted" style="font-size:12.5px">${c.island === 'island-a' ? 'Island A' : 'Island B'} · generation ${c.gen.toLocaleString('en')} · ${c.cards.length} cards</div></div>
        <span class="rankbadge" title="Rank in the final tournament">#${c.rank}</span></div>
      <div class="scorebar" title="Score in the final round robin"><div class="meter"><i style="width:${(c.score * 100).toFixed(1)}%;background:linear-gradient(90deg,var(--amber),var(--phosphor))"></i></div><b class="mono">${Math.round(c.score * 100)}%</b></div>
      <p class="muted" style="font-size:13.5px;margin:0">${esc(c.desc)}</p>
      <details><summary>Show its program</summary><div class="code" style="margin-top:8px">${code}</div></details>
      <div class="cta" style="margin-top:2px">
        <button class="btn primary sm" data-a="lab-fight" data-k="${c.key}">${icon('strike')} Fight it</button>
        <button class="btn sm" data-a="lab-watch" data-k="${c.key}" data-k2="${next.key}">${icon('play')} Watch vs ${esc(next.name)}</button>
      </div></div>`;
  };
  const bal = C.balance && C.balance.length ? `<div class="card" style="margin-top:16px">
      <h3>${icon('rad')} Balance study: why the rules changed</h3>
      <p class="muted" style="font-size:14px;margin:0 0 12px">The same evolution ran under different rules on rig B. Under the old rules, evolved programs never thought at all:
        every winner was a single blind <code>OUT</code>. Making the first ${ft} instruction${ft === 1 ? '' : 's'} of each round free made programs read the fight and branch, and made games longer.</p>
      <table class="tbl"><tr><th>Rules tried</th><th>Instructions per turn</th><th>Thinking per champion</th><th>Game length</th><th>Beats plain bots</th></tr>
      ${C.balance.map(b => `<tr${b.chosen ? ' class="chosen"' : ''}><td>${esc(b.label)}${b.chosen ? ' <span class="pill" style="padding:1px 8px">now in the game</span>' : ''}</td>
        <td class="mono">${b.stepsPerTurn}</td><td class="mono">${b.thinkStepsPerChamp}</td><td class="mono">${b.avgRounds} rounds</td><td class="mono">${Math.round(b.vsPure * 100)}%</td></tr>`).join('')}
      </table></div>` : '';
  return `${topbar()}<main class="page wide">
    <div class="build-head"><div><span class="eyebrow">${icon('cpu')} AI Lab</span><h1>Bots that taught themselves</h1>
      <p class="muted" style="margin:6px 0 0;max-width:720px">Programs evolved by playing each other ${big(C.trainingGames || 0)} times on the cluster's CPUs. Every generation trained against
        a hall of fame of the best programs so far, and a newcomer only got in by beating them. These are the strongest results.</p></div>
      <button class="btn primary" data-a="lab-fight" data-k="${C.list[0].key}">${icon('strike')} Fight the champion</button></div>
    <div class="statgrid">
      <div class="card stat"><div class="k">Generations evolved</div><div class="v">${C.generations.toLocaleString('en')}</div></div>
      <div class="card stat"><div class="k">Games played in training</div><div class="v">${big(C.trainingGames || 0)}</div></div>
      <div class="card stat"><div class="k">Hall of fame entrants</div><div class="v">${C.entrants}</div></div>
      <div class="card stat"><div class="k">Free thoughts per round</div><div class="v">${ft}</div></div>
    </div>
    <div class="lab-charts">
      <div class="card"><h3>${icon('trophy')} Hall of fame size</h3><p class="muted" style="font-size:13px;margin:0 0 6px">Each step up is a program that beat every recent champion.</p>${lineChart(series(2), {yLabel:'hall of fame'})}${legend}</div>
      <div class="card"><h3>${icon('target')} Best score against the current opponents</h3><p class="muted" style="font-size:13px;margin:0 0 6px">It drops as the hall of fame gets stronger: the opponents improve too.</p>${lineChart(series(1), {yLabel:'best score', yMax:1, fmtY:v => Math.round(v * 100) + '%'})}${legend}</div>
    </div>
    <div class="section-title"><h2>The champions</h2><span class="muted" style="font-size:14px">Ranked by a final round robin of ${C.finalGames ? C.finalGames.toLocaleString('en') + ' games' : 'every entrant'}</span></div>
    <div class="bots">${C.list.map(champCard).join('')}</div>
    ${bal}
  </main>`;
}

SCREENS.lab = renderLab;
Object.assign(ACT, {
  lab:         () => { G.auto = false; G.returnTo = null; G.screen = 'lab'; },   // like the other top-bar pages: an editor opened from a room is left behind
  'lab-fight': b => { const k = b.dataset.k; G.mode = 'ai'; G.bot = k; G.names = ['Player', PRESETS[k].name]; G.builds = [starter(), []]; startBattle(); return true; },
  'lab-watch': b => { labWatch(b.dataset.k, b.dataset.k2); return true; },
});
wrapAct('rematch', (b, base) => G.mode === 'watch' ? (labWatch(...G.watch), true) : base(b));
wrapAct('leave', (b, base) => { if(G.mode === 'watch'){ G.auto = false; G.screen = 'lab'; return; } return base(b); });
wrapAct('rebuild', (b, base) => { if(G.mode === 'watch'){ G.auto = false; G.screen = 'lab'; return; } return base(b); });
