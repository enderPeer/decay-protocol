/* ============================================================
   ZONE HUD — everything drawn over the 3D view of the Zone:
   your specimen's frame, the target, the minimap, the kernel (your
   program running live, line by line), the ability bar grown from
   your OUT cards, the feed, floating names and damage numbers,
   banners, and four screens: compile, pause, death and map.
     ZHud.mount(root, api)     api {onResume, onEditProgram, onExit, onRespawn, onDeploy, onSettings}
     ZHud.update(view)         every frame
     ZHud.event(e)             every combat event (SPEC §3.3) and zone event
     ZHud.showCompile(f) · showPause(settings) · hidePause() · showDeath(info)
     ZHud.toggleMap(world, player) · toggleKernel() · banner(title, sub, tone) · toast(text)
     ZHud.modal() · unmount()
   update() runs every frame, so it only reads JS objects, writes
   the DOM only when a shown value changed, and never reads layout.
   Floating labels and damage numbers come from fixed pools and move
   by transform alone. Sizes live in zone.css (prefix .zn-).
   ============================================================ */
const ZHud = (() => {
  /* ---------- constants ---------- */
  const KEYS = {1:'LMB', 2:'RMB', 3:'Q', 4:'E', 5:'F', 6:'C', 7:'R', 8:'X'};   // SPEC §2.5, used when ZCombat is absent
  const MOVE_STATE = ['', 'strike', 'guard', 'feint', 'counter', 'focus', 'heal', 'drain', 'yielding'];
  const HOLD = [false, false, true, false, false, true, false, false, false];       // Guard and Focus use the strongest limb, not a chain
  const OVER_CAP = [false, true, true, true, true, false, false, true, false];      // moves whose power above CAP is paid from focus
  const LABEL_RANGE = 45, LABELS = 12, NUMS = 28, NUM_LIFE = 1.05;
  // The stack above the ability bar (prompt, Yield cast bar, autopilot hint, toasts) must stay below the middle
  // 30% of the screen at every size: two toasts at most, one while the cast bar shows.
  const FEED_MAX = 7, FEED_LIFE = 7.2, TOAST_MAX = 2, TOAST_LIFE = 2.8, YIELD_TIME = 1.5;
  const MINI_RANGE = 150, MINI_PX = 360, MAP_PX = 1024;
  const OP_CODE = {IF:'JIF', JUMP:'JMP', REPAIR:'REP'};   // report rows may name ops by their card label
  const FEED_ICON = {think:'cpu', kern:'cpu', mut:'spark', dec:'hourglass', crumble:'crack', repair:'rep', focus:'gem', death:'skull',
                     yield:'yield', win:'trophy', lose:'skull', note:'info', zone:'rad', guard:'guard', counter:'counter'};
  const TONES = new Set(['good', 'bad', 'info', 'iso']);
  const CONTROLS = [
    [['W', 'A', 'S', 'D'], 'Move, relative to the camera'], [['Shift'], 'Sprint (hold)'],
    [['Space'], 'Jump. Each tail segment adds an air jump'], [['Mouse'], 'Look. Click the game to capture the mouse, wheel to zoom'],
    [['LMB'], 'Strike', 1], [['RMB'], 'Guard (hold)', 2], [['Q'], 'Feint', 3], [['E'], 'Counter', 4],
    [['F'], 'Focus (hold)', 5], [['C'], 'Heal', 6], [['R'], 'Drain', 7], [['X'], 'Yield: escape to the Lab', 8],
    [['T', 'MMB'], 'Lock on or switch target. T on the same target releases'], [['Tab'], 'Autopilot: your program fights by itself'],
    [['G'], 'Use a terminal or repair bay, challenge an arena'], [['M'], 'Map'], [['K'], 'Show or hide the kernel'], [['Esc'], 'Pause'],
  ];
  const EMPTY = [], DASH = [5, 6], SOLID = [];

  let H = null;   // the mounted HUD, null while unmounted

  /* ---------- small helpers ---------- */
  const isNum = v => typeof v === 'number' && isFinite(v);
  const num = (v, d = 0) => isNum(v) ? v : d;
  // table lookups keyed by event or report data: only own keys ("constructor" is not an op) and real move codes
  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const moveOk = m => Number.isInteger(m) && m >= 0 && m <= 8;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const clock = () => performance.now() / 1000;
  const zc = () => typeof ZCombat !== 'undefined' && ZCombat ? ZCombat : null;
  const call = (fn, arg) => { if(typeof fn === 'function') fn(arg); };
  const sfx = name => { if(typeof ZSfx !== 'undefined' && ZSfx && typeof ZSfx.play === 'function') ZSfx.play(name); };
  const name = f => esc(f && f.name ? f.name : 'Specimen');
  const lifeOf = f => f && f.prog ? num(f.prog.life) : 0;
  const focusOf = f => f && f.prog ? num(f.prog.focus) : 0;
  const maxLifeOf = f => Math.max(1, num(f && f.maxLife, f && f.kit ? num(f.kit.maxLife, START_LIFE) : START_LIFE));
  const isMe = f => !!(f && typeof f === 'object' && (f === H.player || f.isPlayer === true));
  const colorOk = c => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c);
  const opOf = op => own(OPS, op) ? op : own(OP_CODE, op) ? OP_CODE[op] : null;
  const badgeOf = op => { const k = opOf(op); return k ? opBadge(k) : '<span class="opbadge"></span>'; };
  const cardText = c => !c || !own(OPS, c.op) || !Array.isArray(c.f) ? String(c && c.op || '?') : c.op === 'OUT' && !moveOk(c.f[0]) ? 'OUT ?' : fmt(c);
  const keyOf = m => { const z = zc(); return z && z.MOVE_KEYS && z.MOVE_KEYS[m] || KEYS[m]; };
  const cycleLen = () => { const z = zc(); return z && z.C && num(z.C.CYCLE) > 0 ? z.C.CYCLE : 2; };
  const frac = v => isNum(v) && v > 0 ? (v > 1 ? v / 100 : v) : 0;   // a chance given as 0.12 or as 12 (%)
  const worldSize = w => w && isNum(w.size) && w.size > 0 ? w.size : 1600;   // metres across (SPEC §5)
  // zone.css's HUD pixel (--u), for the few placements made in script; read on resize, never per frame
  const hudUnit = () => typeof innerWidth === 'number' && typeof innerHeight === 'number' && innerWidth > 0 && innerHeight > 0
    ? clamp(.3 + Math.min(innerWidth / 1829, innerHeight / 1029), 1, 1.75) : 1;
  function onResize(){ if(H) H.u = hudUnit(); }
  const pct = v => Math.round(v * 100);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function elem(tag, cls, html){
    const e = document.createElement(tag);
    if(cls) e.className = cls;
    if(html) e.innerHTML = html;
    return e;
  }
  /* A champion given as a PRESETS key, a fighter or a plain name. An arena names its champion by key
     and a fallback key for when that program is missing (the evolved champions need champions.js). */
  function champName(c, fallback){
    if(!c) return 'the champion';
    if(typeof c === 'string') return own(PRESETS, c) ? PRESETS[c].name : own(PRESETS, fallback) ? PRESETS[fallback].name : c;
    return c.progName || c.name || 'the champion';
  }

  /* ---------- limbs, powers, cooldowns (ZCombat when present, else the fighter's own fields) ---------- */
  const groupCache = new WeakMap();
  const limbsOf = (f, m) => kitLimbs(f && f.kit, m);
  /* How many limbs each move has: the shape of the ability bar. */
  function limbSig(kit){ let s = ''; for(let m = 1; m <= 8; m++) s += `${kitLimbs(kit, m).length},`; return s; }
  function kitLimbs(kit, m){
    if(!kit || typeof kit !== 'object') return EMPTY;
    let g = kit.byMove;
    if(!g){                                   // kits without byMove: group once per kit, never per frame
      g = groupCache.get(kit);
      if(!g){
        g = {};
        for(let k = 1; k <= 8; k++) g[k] = [];
        (Array.isArray(kit.limbs) ? kit.limbs : EMPTY).forEach(l => { if(l && moveOk(l.move) && l.move > 0) g[l.move].push(l); });
        groupCache.set(kit, g);
      }
    }
    return Array.isArray(g[m]) ? g[m] : EMPTY;
  }
  const powerOf = (f, l) => isNum(l.power) ? l.power : f && f.prog && f.prog.regs ? num(f.prog.regs[l.power]) : 0;
  function nextLimb(f, m){
    const z = zc();
    if(z && typeof z.limbFor === 'function') return z.limbFor(f, m) || null;
    const ls = limbsOf(f, m);
    if(!ls.length) return null;
    if(HOLD[m]){ let best = ls[0]; for(let i = 1; i < ls.length; i++) if(powerOf(f, ls[i]) > powerOf(f, best)) best = ls[i]; return best; }
    return ls[clamp(f.chain ? num(f.chain[m]) : 0, 0, ls.length - 1)];
  }
  const PREVIEW = {power:0, sync:false, focusCost:0};   // reused every frame: ZCombat fills it in place (its `out`), as does the fallback
  function preview(f, l){
    const z = zc();
    if(z && typeof z.powerPreview === 'function'){ const r = z.powerPreview(f, l, PREVIEW); if(r) return r; }
    const raw = Math.max(0, Math.floor(powerOf(f, l))), foc = Math.floor(focusOf(f)), m = l.move;
    PREVIEW.focusCost = OVER_CAP[m] ? Math.min(Math.max(0, raw - CAP), foc) : m === 6 ? Math.min(raw, foc) : 0;
    PREVIEW.power = m === 8 ? 0 : m === 5 ? Math.min(raw, CAP) : m === 6 ? PREVIEW.focusCost : Math.min(raw, CAP) + PREVIEW.focusCost;
    PREVIEW.sync = !!(f.intent && f.intent.cardId != null && f.intent.cardId === l.cardId);
    if(PREVIEW.sync) PREVIEW.power = Math.ceil(PREVIEW.power * 1.5);
    return PREVIEW;
  }
  function cooldownOf(f, m){
    const z = zc();
    if(z && typeof z.cooldown === 'function') return num(z.cooldown(f, m));
    return f.cooldowns ? num(f.cooldowns[m]) : 0;
  }
  function hostile(a, b){
    const z = zc();
    if(z && typeof z.hostile === 'function') return !!z.hostile(a, b);
    return a.team !== b.team && (a.team === 'player' || b.team === 'player');
  }

  /* ---------- the skeleton ---------- */
  function slotHTML(m){
    const M = MOVES[m];
    return `<div class="zn-slot" data-m="${m}" style="--mc:${M.color}">
      <div class="zn-slot-art">${moveArt(M.key, M.color, 'sm')}<i class="zn-cd"></i><span class="zn-cd-t"></span><span class="zn-fc"></span></div>
      <span class="zn-key">${keyOf(m)}</span><b class="zn-slot-nm">${M.name}</b><span class="zn-slot-pw"></span><span class="zn-sync-tag">Sync</span></div>`;
  }
  function skeleton(){
    const pips = '<i></i>'.repeat(FOCUS_MAX);
    const bar = cls => `<div class="zn-life ${cls}"><i class="zn-ghost"></i><i class="zn-fill"></i><span class="zn-life-t"></span></div>`;
    return `<div class="zn-vig"></div><div class="zn-labels"></div><div class="zn-nums"></div>
<div class="zn-cross" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></div>
<section class="zn-panel zn-me zn-off" aria-label="Your specimen">
  <div class="zn-me-hd"><b class="zn-me-name"></b><span class="zn-me-cls"></span><span class="zn-auto" title="Autopilot: your program fights by itself">${icon('cpu')} Auto</span></div>
  ${bar('zn-me-life')}
  <div class="zn-me-row"><span class="zn-pips">${pips}</span><span class="zn-me-foc"></span></div>
  <div class="zn-me-kern"><span class="zn-me-cyc"></span><span class="zn-kbar"><i></i></span><span class="zn-me-think"></span></div>
</section>
<section class="zn-panel zn-tgt zn-off" aria-label="Target">
  <div class="avatar zn-tgt-av"></div>
  <div class="zn-tgt-body">
    <div class="zn-tgt-hd"><b class="zn-tgt-name"></b><span class="zn-tgt-lock" title="Locked on">${icon('lock')}</span><span class="zn-tgt-tier"></span><span class="zn-tgt-dist"></span></div>
    <div class="zn-tgt-sub"></div>
    ${bar('zn-tgt-life')}
    <div class="zn-tgt-row"><span class="zn-pips">${pips}</span><span class="zn-intent"></span></div>
  </div>
</section>
<div class="zn-arena zn-off"></div>
<section class="zn-panel zn-mini" aria-label="Minimap">
  <div class="zn-mini-box"><canvas class="zn-mini-cv" width="${MINI_PX}" height="${MINI_PX}"></canvas>
    <span class="zn-cmp zn-cn">N</span><span class="zn-cmp zn-ce">E</span><span class="zn-cmp zn-cs">S</span><span class="zn-cmp zn-cw">W</span></div>
  <div class="zn-mini-ft"><span class="zn-biome"></span><span class="zn-progress"></span></div>
</section>
<section class="zn-panel zn-kern" aria-label="Kernel">
  <div class="zn-kern-hd"><span class="zn-kern-t"></span><span class="zn-key">K</span></div>
  <div class="zn-kern-list"></div>
  <div class="zn-kern-ft"></div>
</section>
<div class="zn-feed"></div><div class="zn-banners"></div>
<div class="zn-low">
  <div class="zn-prompt zn-off"></div>
  <div class="zn-cast zn-off"><span>Escaping to the Lab</span><span class="zn-cast-bar"><i></i></span></div>
  <div class="zn-autohint zn-off">${icon('cpu')} Autopilot: your program fights by itself <span class="zn-key">Tab</span></div>
  <div class="zn-toasts"></div>
</div>
<div class="zn-abar">${[1, 2, 3, 4, 5, 6, 7, 8].map(slotHTML).join('')}</div>
<div class="zn-fps"></div>
<div class="zn-modal"></div>`;
  }
  /* Element references for one bar (player and target share the markup). */
  const barRefs = el => ({el, fill:el.querySelector('.zn-fill'), ghost:el.querySelector('.zn-ghost'), txt:el.querySelector('.zn-life-t'), life:-1, max:-1, low:null, snap:0});

  function mount(root, api){
    if(H) unmount();
    if(!root || typeof root.appendChild !== 'function') return;
    const el = elem('div', 'zn-hud', skeleton());
    root.appendChild(el);
    const q = s => el.querySelector(s), qa = (s, from = el) => Array.from(from.querySelectorAll(s));
    const E = {
      vig:q('.zn-vig'), labels:q('.zn-labels'), nums:q('.zn-nums'),
      me:q('.zn-me'), meName:q('.zn-me-name'), meCls:q('.zn-me-cls'), meFoc:q('.zn-me-foc'), meCyc:q('.zn-me-cyc'),
      meThink:q('.zn-me-think'), kbar:q('.zn-kbar i'),
      tg:q('.zn-tgt'), tgAv:q('.zn-tgt-av'), tgName:q('.zn-tgt-name'), tgSub:q('.zn-tgt-sub'), tgTier:q('.zn-tgt-tier'), tgDist:q('.zn-tgt-dist'), intent:q('.zn-intent'),
      arena:q('.zn-arena'), mini:q('.zn-mini-cv'), biome:q('.zn-biome'), progress:q('.zn-progress'),
      kern:q('.zn-kern'), kernT:q('.zn-kern-t'), kernList:q('.zn-kern-list'), kernFt:q('.zn-kern-ft'),
      feed:q('.zn-feed'), toasts:q('.zn-toasts'), banners:q('.zn-banners'), prompt:q('.zn-prompt'),
      cast:q('.zn-cast'), castBar:q('.zn-cast-bar i'), autohint:q('.zn-autohint'), fps:q('.zn-fps'), modal:q('.zn-modal'),
    };
    H = {
      root, el, api:api || {}, E, player:null, target:null, project:null, view:null, now:clock(),
      me:{f:null, name:null, cls:null, show:false, bar:barRefs(q('.zn-me-life')), pips:qa('.zn-pips i', E.me), foc:-1, ap:null, eng:null, cyc:-1, cost:-1, kq:-1},
      tg:{f:null, show:false, bar:barRefs(q('.zn-tgt-life')), pips:qa('.zn-pips i', E.tg), nm:null, cls:null, foc:-1, dist:-1, lock:null, im:null, iraw:null, ir:null, why:null},
      bar:{kit:null, regA:0, regB:0, slots:[]},
      kern:{f:null, ver:null, dirty:true, lines:[], ids:[], snap:new Map(), anim:null, ran:[], primed:-1, cycle:null, cost:null, eng:null, regA:null, regB:null, fm:null, fraw:null, fwhy:null, empty:null},
      labels:[], nums:[], mini:{world:null, t:-1, ctx:null, cone:null}, mapImg:null, mapTimer:0,
      feed:[], toasts:[], bq:[], ban:null, modal:null, compileFor:null, set:null, hl:null, mapMe:null, u:hudUnit(),
      misc:{prompt:null, pkey:null, auto:null, cast:null, castQ:-1, arOn:false, arN:null, arC:null, arT:null, pgW:-1, pgT:-1, pgD:-1,
            biome:null, biomeT:-1, fps:-1, fpsT:-1, hurt:0, vq:-1, low:null, modalOpen:false},
      kernHidden:false, conquered:new Set(),
    };
    for(let m = 1; m <= 8; m++){
      const s = el.querySelector(`.zn-slot[data-m="${m}"]`);
      H.bar.slots[m] = {el:s, pw:s.querySelector('.zn-slot-pw'), cd:s.querySelector('.zn-cd'), cdT:s.querySelector('.zn-cd-t'), fc:s.querySelector('.zn-fc'),
                        n:-1, idx:-2, reg:false, sync:null, primed:null, on:null, fire:null, fireT:-9, fcN:-1, short:null, cdQ:-1, cdTen:-1, dur:0, cdPrev:0};
    }
    for(let i = 0; i < LABELS; i++){
      const l = elem('div', 'zn-lbl zn-off', '<div class="zn-lbl-in"><span class="zn-lbl-nm"><span class="zn-lbl-int"></span><span class="zn-lbl-t"></span></span><span class="zn-lbl-bar"><i></i></span></div>');
      E.labels.appendChild(l);
      H.labels.push({el:l, int:l.querySelector('.zn-lbl-int'), t:l.querySelector('.zn-lbl-t'), bar:l.querySelector('.zn-lbl-bar i'), f:null, on:false, x:NaN, y:NaN, q:-1, k:-1, m:-2});
    }
    for(let i = 0; i < NUMS; i++){
      const n = elem('div', 'zn-num zn-off', '<div class="zn-num-in"><b></b><small></small></div>');
      E.nums.appendChild(n);
      H.nums.push({el:n, b:n.querySelector('b'), s:n.querySelector('small'), cls:'', active:false, on:false, t0:0, x:0, y:0, z:0, dx:0, dy:0, tx:NaN, ty:NaN, op:-1,
                   at:false, sx:0, sy:0});
    }
    const c = E.mini.getContext ? E.mini.getContext('2d') : null;
    if(c){
      H.mini.ctx = c;
      const g = c.createRadialGradient(MINI_PX / 2, MINI_PX / 2, 4, MINI_PX / 2, MINI_PX / 2, 70);
      g.addColorStop(0, 'rgba(242,180,75,.32)'); g.addColorStop(1, 'rgba(242,180,75,0)');
      H.mini.cone = g;   // the player is always at the centre, so one gradient serves every frame
    }
    el.addEventListener('click', onClick);
    el.addEventListener('input', onSetting);
    el.addEventListener('change', onSetting);
    el.addEventListener('mouseover', onHover);
    if(typeof addEventListener === 'function') addEventListener('resize', onResize);
    // A screen owns its mouse: clicks and drags on it must not reach the game (strike, guard, pointer capture).
    for(const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel', 'contextmenu', 'dblclick']) E.modal.addEventListener(t, stopEvent);
  }
  function stopEvent(e){ e.stopPropagation(); }

  function unmount(){
    if(!H) return;
    clearTimeout(H.mapTimer);
    H.el.removeEventListener('click', onClick);
    H.el.removeEventListener('input', onSetting);
    H.el.removeEventListener('change', onSetting);
    H.el.removeEventListener('mouseover', onHover);
    if(typeof removeEventListener === 'function') removeEventListener('resize', onResize);
    H.el.remove();
    H = null;
  }

  /* ============================================================
     per frame
     ============================================================ */
  function update(view){
    if(!H || !view || typeof view !== 'object') return;
    const t = clock(), dt = Math.max(0, t - H.now), p = view.player && typeof view.player === 'object' ? view.player : null;
    H.now = t; H.view = view; H.player = p;
    H.target = view.target && typeof view.target === 'object' ? view.target : null;
    H.project = typeof view.project === 'function' ? view.project : null;
    framePlayer(p, t);
    frameTarget(p, H.target, !!view.locked);
    frameBar(p, t);
    frameKernel(p, t);
    frameLabels(p, Array.isArray(view.fighters) ? view.fighters : EMPTY);
    frameNums(t);
    frameMini(p, view, t);
    frameMisc(p, view, t, dt);
    if(H.modal === 'map') frameMap(p);
  }

  /* ---------- bars and pips ---------- */
  /* The ghost's slow trail shows damage. A bar that starts showing someone else must jump to their
     life instead, or switching to a wounded target would look like a hit: transitions go off for
     this frame and come back on the next one (setBar counts the frames down). */
  function snapBar(b){ b.ghost.style.transition = 'none'; b.snap = 2; b.life = -1; }
  function setBar(b, life, max){
    if(b.snap && --b.snap === 0) b.ghost.style.transition = '';
    life = Math.max(0, Math.ceil(life));
    if(b.life === life && b.max === max) return;
    b.life = life; b.max = max;
    const f = clamp(life / max, 0, 1), s = `scaleX(${f.toFixed(3)})`;
    b.fill.style.transform = s;
    b.ghost.style.transform = s;   // the ghost trails behind by a CSS transition: the chunk you just lost
    b.txt.textContent = `${life} / ${max}`;
    const low = f < .25;
    if(b.low !== low){ b.low = low; b.el.classList.toggle('zn-lo', low); }
  }
  /* prev and n are both within 0..pips.length (callers clamp); prev < 0 redraws every pip. */
  function setPips(pips, prev, n){
    if(prev < 0){ for(let i = 0; i < pips.length; i++) pips[i].classList.toggle('on', i < n); return; }
    for(let i = Math.min(prev, n); i < Math.max(prev, n); i++) pips[i].classList.toggle('on', i < n);
  }

  /* ---------- your specimen (top left) ---------- */
  function framePlayer(p, t){
    const S = H.me, E = H.E, show = !!p;
    if(S.show !== show){ S.show = show; E.me.classList.toggle('zn-off', !show); }
    if(!p) return;
    if(S.f !== p || S.name !== p.name || S.cls !== p.cls){
      S.f = p; S.name = p.name; S.cls = p.cls;
      E.meName.textContent = p.name || 'Your specimen';
      E.meCls.textContent = p.cls ? `${p.cls} class` : '';
    }
    setBar(S.bar, lifeOf(p), maxLifeOf(p));
    const foc = clamp(Math.floor(focusOf(p)), 0, FOCUS_MAX);
    if(S.foc !== foc){ setPips(S.pips, S.foc, foc); S.foc = foc; E.meFoc.textContent = `${foc} focus`; }
    const ap = !!p.autopilot;
    if(S.ap !== ap){ S.ap = ap; E.me.classList.toggle('zn-ap', ap); }
    const k = p.kernel && typeof p.kernel === 'object' ? p.kernel : null, eng = !!p.engaged;
    const cyc = k ? num(k.cycle) : 0, cost = k ? num(k.cost) : 0;
    if(S.eng !== eng || S.cyc !== cyc || S.cost !== cost){
      S.eng = eng; S.cyc = cyc; S.cost = cost;
      E.me.classList.toggle('zn-idle', !eng);
      E.meCyc.textContent = eng ? (cyc ? `Cycle ${cyc}` : 'Kernel on') : 'Kernel idle';
      E.meThink.textContent = eng ? (cyc ? `−${cost} life` : '') : 'out of combat';
      E.meThink.classList.toggle('zn-cost', eng && cost > 0);
    }
    // the bar fills toward the next kernel cycle
    const kq = eng && k ? Math.round(clamp(1 - num(k.t) / cycleLen(), 0, 1) * 100) : 0;
    if(S.kq !== kq){ S.kq = kq; E.kbar.style.transform = `scaleX(${kq / 100})`; }
  }

  /* ---------- the target (top centre) ---------- */
  function frameTarget(p, f, locked){
    const S = H.tg, E = H.E, show = !!(f && f.alive !== false && f !== p);
    if(S.show !== show){ S.show = show; E.tg.classList.toggle('zn-off', !show); }
    if(!show){ S.f = null; return; }
    const fresh = S.f !== f;
    if(fresh){
      S.f = f;
      E.tgAv.innerHTML = avatar(f.presetKey || 'random');
      E.tg.classList.toggle('zn-champ', f.team === 'champion');
      E.tgTier.textContent = isNum(f.tier) ? `tier ${f.tier}` : '';   // up with the distance: the line below is full
      S.foc = -1; S.dist = -1; S.im = null;
      snapBar(S.bar);
    }
    if(fresh || S.nm !== f.name || S.cls !== f.cls){   // decay rewrites the cards, and with them the class
      S.nm = f.name; S.cls = f.cls;
      E.tgName.textContent = f.name || 'Unknown specimen';
      // class · program · team, e.g. "Channeler · Self-Healing Mender · Champion": it fits the frame at 1280×720
      E.tgSub.textContent = [f.cls || '', f.progName || '', f.team === 'champion' ? 'Champion' : f.team === 'wild' ? 'Wild' : ''].filter(Boolean).join(' · ');
    }
    setBar(S.bar, lifeOf(f), maxLifeOf(f));
    const foc = clamp(Math.floor(focusOf(f)), 0, FOCUS_MAX);
    if(S.foc !== foc){ setPips(S.pips, S.foc, foc); S.foc = foc; }
    const d = p && p.pos && f.pos ? Math.round(Math.hypot(f.pos[0] - p.pos[0], f.pos[2] - p.pos[2])) : -1;
    if(S.dist !== d){ S.dist = d; E.tgDist.textContent = d >= 0 ? `${d} m` : ''; }
    if(S.lock !== locked){ S.lock = locked; E.tg.classList.toggle('zn-locked', locked); }
    // The intent chip: the target's primed move, readable only with an Intent reader eye (LOAD FOE_LAST / MY_LAST).
    // m: −1 unreadable, −2 nothing primed yet (the kernel has not run), 0 Stall, 1..8 a move
    const reader = !!(p && p.kit && p.kit.intentReader), it = f.intent && typeof f.intent === 'object' ? f.intent : null;
    const m = !reader ? -1 : !it ? -2 : moveOk(it.move) ? it.move : 0, raw = it ? it.raw : null, why = it ? it.reason : null;
    if(S.im !== m || S.iraw !== raw || S.ir !== reader || S.why !== why){
      S.im = m; S.iraw = raw; S.ir = reader; S.why = why;
      const M = MOVES[Math.max(0, m)];
      E.intent.style.setProperty('--mc', m > 0 ? M.color : 'var(--line-strong)');
      E.intent.className = `zn-intent${m === -1 ? ' zn-unk' : m < 1 ? ' zn-stall' : ''}`;
      E.intent.title = m === -1 ? 'Intent unknown. A LOAD card that reads FOE_LAST or MY_LAST grows an eye that can read it.' : 'The move its program has primed';
      E.intent.innerHTML = m === -1 ? '<span class="zn-intent-q">?</span><span>Intent</span>'
        : m === -2 ? '<span class="zn-intent-q">…</span><span>Not primed yet</span>'
        : m === 0 ? `${moveArt('stall', MOVES[0].color, 'sm')}<span>Stall${why ? ` · ${esc(why)}` : ''}</span>`
        : `${moveArt(M.key, M.color, 'sm')}<span><b>${M.name}</b> ×${esc(raw)}</span>`;
    }
  }

  /* ---------- the ability bar: one slot per move, built from the OUT limbs ---------- */
  function powersHTML(p, ls, idx){
    return ls.map((l, i) => {
      const v = isNum(l.power) ? l.power : `${esc(l.power)}<sub>${powerOf(p, l)}</sub>`;
      return i === idx ? `<b>${v}</b>` : `<span>${v}</span>`;
    }).join('<i>·</i>');
  }
  function frameBar(p, t){
    const B = H.bar, kit = p && p.kit || null;
    const regs = p && p.prog && p.prog.regs, regA = regs ? num(regs.A) : 0, regB = regs ? num(regs.B) : 0;
    const kitNew = kit !== B.kit, regsNew = regA !== B.regA || regB !== B.regB;
    B.kit = kit; B.regA = regA; B.regB = regB;
    const intentId = p && p.intent && p.intent.cardId != null ? p.intent.cardId : null;
    for(let m = 1; m <= 8; m++){
      const s = B.slots[m], ls = p ? limbsOf(p, m) : EMPTY, n = ls.length;
      if(s.n !== n){
        s.n = n;
        s.el.classList.toggle('zn-none', !n);
        s.el.title = n ? '' : `No OUT ${MOVES[m].name} card in your program`;
      }
      const limb = n ? nextLimb(p, m) : null, idx = limb ? ls.indexOf(limb) : -1;
      if(kitNew || s.idx !== idx || (regsNew && s.reg)){
        s.idx = idx;
        s.reg = false;
        for(let i = 0; i < n; i++) if(!isNum(ls[i].power)) s.reg = true;
        s.pw.innerHTML = n ? `${n > 1 ? `<em>×${n}</em>` : ''}${powersHTML(p, ls, idx)}` : 'no card';
      }
      const pr = limb ? preview(p, limb) : null, sync = !!(pr && pr.sync);
      let primed = false;
      if(!sync && intentId !== null) for(let i = 0; i < n; i++) if(ls[i].cardId === intentId){ primed = true; break; }
      if(s.sync !== sync){ s.sync = sync; s.el.classList.toggle('zn-sync', sync); }
      if(s.primed !== primed){ s.primed = primed; s.el.classList.toggle('zn-primed', primed); }
      // the focus-cost mark: this limb asks for more than CAP, the rest comes out of stored focus
      const raw = limb ? Math.max(0, Math.floor(powerOf(p, limb))) : 0, over = OVER_CAP[m] && raw > CAP ? raw - CAP : 0;
      const short = over > 0 && (pr ? num(pr.focusCost) : 0) < over;
      if(s.fcN !== over || s.short !== short){
        s.fcN = over; s.short = short;
        s.fc.textContent = over ? `◆${over}` : '';
        s.fc.className = `zn-fc${short ? ' zn-short' : ''}`;
        s.fc.title = over ? (short ? `Needs ${over} focus above power ${CAP}: not enough stored, so the move is weaker` : `Pays ${over} stored focus for the power above ${CAP}`) : '';
      }
      // cooldown sweep: remember the length of each cooldown when it starts
      const cd = p && n ? cooldownOf(p, m) : 0;
      if(cd > s.cdPrev + .05 || cd > s.dur) s.dur = cd;
      s.cdPrev = cd;
      // cooldowns are Float32Array values (1.2 is stored as 1.2000000477): shave the noise before rounding up
      const q = cd > 0 && s.dur > 0 ? Math.round(cd / s.dur * 100) : 0, ten = cd > .05 ? Math.ceil(cd * 10 - 1e-3) : 0;
      if(s.cdQ !== q){ s.cdQ = q; s.cd.style.transform = `scaleY(${q / 100})`; }
      if(s.cdTen !== ten){ s.cdTen = ten; s.cdT.textContent = ten ? (ten / 10).toFixed(1) : ''; }
      const on = !!(p && (p.state === MOVE_STATE[m] || p.action && p.action.move === m));
      if(s.on !== on){ s.on = on; s.el.classList.toggle('zn-on', on); }
      const fire = t - s.fireT < .2;
      if(s.fire !== fire){ s.fire = fire; s.el.classList.toggle('zn-fire', fire); }
    }
  }

  /* ---------- the kernel panel: your program, running live ---------- */
  function kernLine(c, i, flash){
    const op = opOf(c.op), integ = clamp(Math.round(num(c.integ, MAX_INTEG)), 0, MAX_INTEG);
    let pips = '';
    for(let k = 0; k < MAX_INTEG; k++) pips += `<i class="${k < integ ? 'on' : ''}"></i>`;
    return `<div class="cl i${integ}${flash ? ' ' + flash : ''}" style="--c:${op ? opColor(op) : 'var(--line-strong)'}"><span class="n">${pad(i + 1)}</span>${badgeOf(c.op)}`
      + `<span class="tx">${esc(cardText(c))}${c.orig && isMutated(c) ? ' <span class="mut">✱</span>' : ''}</span><span class="pips">${pips}</span></div>`;
  }
  /* Rebuild the list from the cards; lines that changed since the last build flash the
     battle screen's way (mutated, decayed, repaired), found by comparing card snapshots. */
  function rebuildKernel(p){
    const K = H.kern, cards = p.prog && Array.isArray(p.prog.cards) ? p.prog.cards : EMPTY, snap = new Map();
    let html = '';
    for(let i = 0; i < cards.length; i++){
      const c = cards[i], f = Array.isArray(c.f) ? c.f.join(',') : '', integ = num(c.integ, MAX_INTEG), was = K.snap.get(c.id);
      let flash = '';
      if(was){
        if(was.op !== c.op || was.f !== f) flash = c.orig && isMutated(c) ? 'f-mut' : 'f-rep';
        else if(integ < was.integ) flash = 'f-dec';
        else if(integ > was.integ) flash = 'f-rep';
      }
      snap.set(c.id, {op:c.op, f, integ});
      html += kernLine(c, i, flash);
    }
    K.snap = snap;
    K.ids = cards.map(c => c.id);
    const empty = !cards.length;
    H.E.kernList.innerHTML = empty ? `<div class="zn-kern-empty">${icon('crack')} Every card has decayed. Your program can only Stall.</div>` : html;
    K.lines = empty ? [] : Array.from(H.E.kernList.children);
    K.ran = []; K.primed = -1; K.dirty = false;
  }
  function frameKernel(p, t){
    const K = H.kern, E = H.E;
    if(!p){ if(K.f){ K.f = null; E.kernList.innerHTML = ''; K.lines = []; K.anim = null; K.snap = new Map(); } return; }
    if(K.f !== p){ K.f = p; K.dirty = true; K.anim = null; K.snap = new Map(); }
    if(K.ver !== p.cardsVersion){ K.ver = p.cardsVersion; K.dirty = true; }
    const A = K.anim;
    if(A){
      // the trace plays on the program as it ran; any rebuild waits until it has finished
      const i = Math.min(A.trace.length - 1, Math.floor((t - A.t0) / A.step));
      if(i !== A.i){
        if(A.el) A.el.classList.remove('active');
        A.i = i;
        A.el = K.lines[A.trace[i]] || null;
        if(A.el){ A.el.classList.add('active', 'ran'); K.ran.push(A.el); }
      }
      if(t - A.t0 > A.trace.length * A.step + .3){ if(A.el) A.el.classList.remove('active'); K.anim = null; }
    }
    if(K.dirty && !K.anim) rebuildKernel(p);
    if(!K.anim){
      // the primed OUT line (the intent) stays lit in isotope: using that limb is in SYNC with your code
      const id = p.intent && p.intent.cardId != null ? p.intent.cardId : null, pi = id === null ? -1 : K.ids.indexOf(id);
      if(K.primed !== pi){
        if(K.lines[K.primed]) K.lines[K.primed].classList.remove('zn-primed');
        if(K.lines[pi]) K.lines[pi].classList.add('zn-primed');
        K.primed = pi;
      }
    }
    const k = p.kernel && typeof p.kernel === 'object' ? p.kernel : null, cyc = k ? num(k.cycle) : 0, cost = k ? num(k.cost) : 0, eng = !!p.engaged;
    if(K.cycle !== cyc || K.cost !== cost || K.eng !== eng){
      K.cycle = cyc; K.cost = cost; K.eng = eng;
      E.kernT.innerHTML = eng && cyc ? `Kernel · cycle ${cyc} · <b class="${cost ? 'zn-cost' : ''}">−${cost} life</b>` : eng ? 'Kernel · running' : 'Kernel · idle';
      E.kern.classList.toggle('zn-idle', !eng);
    }
    const regs = p.prog && p.prog.regs, rA = regs ? num(regs.A) : 0, rB = regs ? num(regs.B) : 0, it = p.intent && typeof p.intent === 'object' ? p.intent : null;
    const fm = it ? (moveOk(it.move) ? it.move : 0) : -1, fraw = it ? it.raw : null, fwhy = it ? it.reason || null : null;
    if(K.regA !== rA || K.regB !== rB || K.fm !== fm || K.fraw !== fraw || K.fwhy !== fwhy){
      K.regA = rA; K.regB = rB; K.fm = fm; K.fraw = fraw; K.fwhy = fwhy;
      const out = fm > 0 ? `primed <b style="color:${MOVES[fm].color}">${MOVES[fm].name}</b> ×${esc(fraw)}`
        : fm === 0 ? `<span class="zn-bad">Stall${fwhy ? `: ${esc(fwhy)}` : ''}</span>` : '<span>no move yet</span>';
      E.kernFt.innerHTML = `<span>A <b>${rA}</b> · B <b>${rB}</b></span><span>${out}</span>`;
    }
  }
  function startTrace(e){
    const K = H.kern, tr = Array.isArray(e.trace) ? e.trace.filter(isNum) : EMPTY;
    for(const l of K.ran) l.classList.remove('ran', 'active');
    K.ran = [];
    if(!tr.length){ K.anim = null; return; }
    // about 70 ms per line, but a long trace is squeezed into 1.4 s so it ends well before the next cycle
    K.anim = {trace:tr, t0:clock(), step:Math.min(.07, 1.4 / tr.length), i:-1, el:null};
    if(K.lines[K.primed]) K.lines[K.primed].classList.remove('zn-primed');
    K.primed = -1;
  }

  /* ---------- floating names over foes ---------- */
  function frameLabels(p, fighters){
    const L = H.labels, proj = H.project, reader = !!(p && p.kit && p.kit.intentReader);
    let used = 0;
    if(p && p.pos && proj){
      for(let i = 0; i < fighters.length && used < LABELS; i++){
        const f = fighters[i];
        if(!f || f === p || f.alive === false || f.defeated || !f.pos || !hostile(p, f)) continue;
        const dx = f.pos[0] - p.pos[0], dz = f.pos[2] - p.pos[2];
        if(dx * dx + dz * dz > LABEL_RANGE * LABEL_RANGE) continue;
        const s = proj(f.pos[0], f.pos[1] + num(f.height, 2.4) + .35, f.pos[2]);
        if(!s || !s.vis || !isNum(s.x) || !isNum(s.y)) continue;
        const l = L[used++];
        if(l.f !== f){ l.f = f; l.t.textContent = f.name || '?'; l.q = -1; l.k = -1; l.m = -2; }
        if(!l.on){ l.on = true; l.el.classList.remove('zn-off'); }
        const x = Math.round(s.x), y = Math.round(s.y);
        if(x !== l.x || y !== l.y){ l.x = x; l.y = y; l.el.style.transform = `translate3d(${x}px,${y}px,0)`; }
        const q = Math.round(clamp(lifeOf(f) / maxLifeOf(f), 0, 1) * 50);
        if(q !== l.q){ l.q = q; l.bar.style.transform = `scaleX(${q / 50})`; }
        const k = (f === H.target ? 1 : 0) | (f.team === 'champion' ? 2 : 0) | (f.engaged && f.target === p ? 4 : 0);
        if(k !== l.k){
          l.k = k;
          l.el.classList.toggle('zn-tg', !!(k & 1)); l.el.classList.toggle('zn-ch', !!(k & 2)); l.el.classList.toggle('zn-aggro', !!(k & 4));
        }
        const m = reader && f.intent && moveOk(f.intent.move) ? f.intent.move : -1;
        if(m !== l.m){ l.m = m; l.int.innerHTML = m > 0 ? icon(MOVES[m].key) : ''; l.int.style.color = m > 0 ? MOVES[m].color : ''; }
      }
    }
    for(let i = used; i < L.length; i++) if(L[i].on){ L[i].on = false; L[i].f = null; L[i].el.classList.add('zn-off'); }
  }

  /* ---------- damage numbers and call-outs, anchored in the world ---------- */
  const riseOf = age => { const k = age / NUM_LIFE; return 52 * (1 - (1 - k) * (1 - k)); };   // px: fast at first, then floating
  const NEAR = [];
  function spawn(text, sub, cls, x, y, z){
    if(!H || !isNum(x) || !isNum(y) || !isNum(z)) return;
    const now = clock();
    let n = null;
    for(const c of H.nums) if(!c.active){ n = c; break; }
    if(!n){ n = H.nums[0]; for(const c of H.nums) if(c.t0 < n.t0) n = c; }   // all busy: recycle the oldest
    // A melee exchange prints several numbers within a moment, a metre apart (the hit and the thorns it costs,
    // a drone's heal, call-outs). On screen, where the camera put the last frame, a new number keeps a line
    // clear of the bright ones near it: one born in the same instant moves to the nearer side, and one born
    // later goes above, because a young number rises faster and would catch up with an older one below it.
    const s = H.project ? H.project(x, y, z) : null, at = !!(s && s.vis && isNum(s.x) && isNum(s.y));
    let dy = 0;
    if(at){
      const gap = 34 * H.u, wide = 44 * H.u;   // a number with its small label is about 32 HUD pixels tall
      NEAR.length = 0;                          // [screen y, born in the same instant] of the bright numbers around it
      for(const c of H.nums){
        const age = now - c.t0;
        if(c !== n && c.active && c.at && age <= .6 && Math.abs(c.sx - s.x) < wide) NEAR.push(c.sy + c.dy - riseOf(age), age < .03);
      }
      const fits = d => {
        const my = s.y + d;
        for(let i = 0; i < NEAR.length; i += 2){ const cy = NEAR[i]; if(NEAR[i + 1] ? Math.abs(cy - my) < gap : my > cy - gap && my < cy + gap + 12) return false; }
        return true;
      };
      if(!fits(0)){
        let best = NaN, top = Infinity;
        for(let i = 0; i < NEAR.length; i += 2){
          const up = NEAR[i] - gap - s.y, down = NEAR[i] + gap - s.y;
          top = Math.min(top, NEAR[i]);
          if(fits(up) && !(Math.abs(best) <= Math.abs(up))) best = up;
          if(NEAR[i + 1] && fits(down) && !(Math.abs(best) <= Math.abs(down))) best = down;
        }
        dy = isNum(best) ? best : top - gap - s.y;   // crowded: above them all
      }
    }
    n.at = at; n.sx = at ? s.x : 0; n.sy = at ? s.y : 0; n.dy = Math.round(dy);
    n.active = true; n.t0 = now; n.x = x; n.y = y; n.z = z; n.dx = (Math.random() - .5) * 34; n.tx = NaN; n.op = -1;
    n.b.textContent = text;
    n.s.textContent = sub || '';
    const c = `zn-num ${cls}`;
    if(n.cls !== c){ n.cls = c; n.el.className = c + (n.on ? '' : ' zn-off'); }
  }
  const above = (f, k) => f.pos[1] + num(f.height, 2.4) * k;
  function callout(f, text, cls){ if(f && f.pos) spawn(text, '', `zn-call ${cls}`, f.pos[0], above(f, 1) + .7, f.pos[2]); }
  function frameNums(t){
    const proj = H.project;
    for(const n of H.nums){
      if(!n.active) continue;
      const age = t - n.t0;
      const s = age >= 0 && age < NUM_LIFE && proj ? proj(n.x, n.y, n.z) : null;
      if(age >= NUM_LIFE || age < 0) n.active = false;
      const vis = !!(n.active && s && s.vis && isNum(s.x) && isNum(s.y));
      if(n.on !== vis){ n.on = vis; n.el.classList.toggle('zn-off', !vis); }
      if(!vis) continue;
      const k = age / NUM_LIFE, pop = age < .09 ? 1.45 - age * 5 : 1;
      const x = Math.round(s.x + n.dx * k), y = Math.round(s.y - riseOf(age) + n.dy);
      if(x !== n.tx || y !== n.ty){ n.tx = x; n.ty = y; n.el.style.transform = `translate3d(${x}px,${y}px,0) scale(${pop.toFixed(2)})`; }
      const op = Math.round((age < .06 ? age / .06 : k > .6 ? (1 - k) / .4 : 1) * 20) / 20;
      if(op !== n.op){ n.op = op; n.el.style.opacity = op; }
    }
  }

  /* ---------- the minimap (north up, about 300 m across) ---------- */
  function setMapWorld(world){
    H.mini.world = world; H.mapImg = null;
    clearTimeout(H.mapTimer);
    // The shaded map takes a moment to compute: build it just after this frame, not inside it.
    if(typeof world.mapImage === 'function') H.mapTimer = setTimeout(() => { if(H && H.mini.world === world && !H.mapImg) buildMap(world); }, 30);
  }
  function buildMap(world){
    let img = null;
    H.mapImg = {canvas:null, w:0, h:0};   // set first: a map that fails is not tried again every time M is pressed
    try{ img = world.mapImage(MAP_PX); }catch(err){ return; }   // the minimap keeps its grid; the game goes on
    if(!img || !isNum(img.w) || !isNum(img.h) || img.w < 1 || img.h < 1 || !img.data || img.data.length < img.w * img.h * 4) return;
    const cv = document.createElement('canvas');
    cv.width = img.w; cv.height = img.h;
    const c = cv.getContext('2d');
    if(!c) return;
    const id = c.createImageData(img.w, img.h), n = id.data.length;
    id.data.set(img.data.length === n ? img.data : typeof img.data.subarray === 'function' ? img.data.subarray(0, n) : Array.prototype.slice.call(img.data, 0, n));
    c.putImageData(id, 0, 0);
    H.mapImg = {canvas:cv, w:img.w, h:img.h};
    H.mini.t = -1;   // redraw the minimap with it right away
    if(H.modal === 'map') paintMap();
  }
  function conquered(a){
    if(!a) return false;
    if(a.conquered === true || H.conquered.has(a.id)) return true;
    const c = H.view && H.view.progress && H.view.progress.conquered;
    return Array.isArray(c) ? c.includes(a.id) : c instanceof Set ? c.has(a.id) : false;
  }
  function frameMini(p, view, t){
    const M = H.mini, world = view.world && typeof view.world === 'object' ? view.world : null;
    if(world && world !== M.world) setMapWorld(world);
    if(!p || !p.pos || !isNum(p.pos[0]) || !isNum(p.pos[2]) || !M.ctx || t - M.t < .05) return;   // 20 updates a second is plenty for a minimap
    M.t = t;
    const c = M.ctx, N = MINI_PX, h = N / 2, k = h / MINI_RANGE, px = p.pos[0], pz = p.pos[2];
    const X = x => h + (x - px) * k, Y = z => h + (z - pz) * k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = '#0b0d0b';
    c.fillRect(0, 0, N, N);
    const img = H.mapImg, size = worldSize(world);
    if(img && img.canvas){
      const s = img.w / size, sx = (px - MINI_RANGE + size / 2) * s, sy = (pz - MINI_RANGE + size / 2) * s, sw = 2 * MINI_RANGE * s, d = N / sw;
      const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(img.w, sx + sw), y1 = Math.min(img.h, sy + sw);
      if(x1 > x0 && y1 > y0) c.drawImage(img.canvas, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * d, (y0 - sy) * d, (x1 - x0) * d, (y1 - y0) * d);
    } else {
      c.strokeStyle = 'rgba(234,229,215,.06)'; c.lineWidth = 1;   // no map yet: a 50 m grid that still shows movement
      const g = 50 * k, ox = ((-px * k) % g + g) % g + h % g, oy = ((-pz * k) % g + g) % g + h % g;
      c.beginPath();
      for(let x = ox - g; x < N; x += g){ c.moveTo(x, 0); c.lineTo(x, N); }
      for(let y = oy - g; y < N; y += g){ c.moveTo(0, y); c.lineTo(N, y); }
      c.stroke();
    }
    // what you look at, and how far your eyes reach (+6 m per LOAD eye)
    const cy = num(view.camYaw, num(p.yaw)), sense = num(p.kit && p.kit.sensorRange, 24) * k;
    if(M.cone){
      const a = Math.PI / 2 - cy;   // screen angle of the forward vector (sin yaw, cos yaw) on a north-up map
      c.fillStyle = M.cone;
      c.beginPath(); c.moveTo(h, h); c.arc(h, h, 70, a - .62, a + .62); c.closePath(); c.fill();
    }
    c.strokeStyle = 'rgba(184,224,56,.4)'; c.lineWidth = 1.5; c.setLineDash(DASH);
    c.beginPath(); c.arc(h, h, sense, 0, Math.PI * 2); c.stroke();
    c.setLineDash(SOLID);
    if(world){
      const st = Array.isArray(world.stations) ? world.stations : EMPTY;
      for(let i = 0; i < st.length; i++){
        const s = st[i], x = X(num(s.x)), y = Y(num(s.z));
        if(x < -8 || y < -8 || x > N + 8 || y > N + 8) continue;
        c.fillStyle = s.kind === 'compiler' ? '#f2b44b' : '#5b9ec2';
        c.fillRect(x - 5, y - 5, 10, 10);
        c.strokeStyle = '#080a08'; c.lineWidth = 2; c.strokeRect(x - 5, y - 5, 10, 10);
      }
      const ar = Array.isArray(world.arenas) ? world.arenas : EMPTY;
      for(let i = 0; i < ar.length; i++){
        const a = ar[i], won = conquered(a);
        let x = X(num(a.x)), y = Y(num(a.z));
        const out = x < 12 || y < 12 || x > N - 12 || y > N - 12;
        if(out){                                   // off the map: pin it to the edge so you can still head for it
          const dx = x - h, dy = y - h, s = (h - 12) / Math.max(Math.abs(dx), Math.abs(dy));
          x = h + dx * s; y = h + dy * s;
        }
        c.lineWidth = 3;
        c.strokeStyle = won ? '#b8e038' : '#e59a24';
        c.fillStyle = won ? 'rgba(184,224,56,.55)' : 'rgba(8,10,8,.75)';
        c.beginPath(); c.arc(x, y, out ? 6 : Math.max(7, num(a.r, 16) * k), 0, Math.PI * 2); c.fill(); c.stroke();
      }
      if(world.spawn && isNum(world.spawn.x)){   // home: the Lab, pinned to the edge when far away
        let x = X(world.spawn.x), y = Y(num(world.spawn.z));
        if(x < 10 || y < 10 || x > N - 10 || y > N - 10){
          const dx = x - h, dy = y - h, s = (h - 10) / Math.max(Math.abs(dx), Math.abs(dy));
          x = h + dx * s; y = h + dy * s;
          c.fillStyle = '#f2b44b';
          c.beginPath(); c.arc(x, y, 5, 0, Math.PI * 2); c.fill();
        }
      }
    }
    // foes your sensors can see
    const fs = Array.isArray(view.fighters) ? view.fighters : EMPTY, r2 = Math.pow(num(p.kit && p.kit.sensorRange, 24), 2);
    for(let i = 0; i < fs.length; i++){
      const f = fs[i];
      if(!f || f === p || f.alive === false || f.defeated || !f.pos || !hostile(p, f)) continue;   // a specimen that yielded is no foe
      const dx = f.pos[0] - px, dz = f.pos[2] - pz;
      if(dx * dx + dz * dz > r2 && f !== H.target) continue;
      const x = h + dx * k, y = h + dz * k;
      c.fillStyle = f.team === 'champion' ? '#f2b44b' : '#e05a47';
      c.beginPath(); c.arc(x, y, f.team === 'champion' ? 7 : 5.5, 0, Math.PI * 2); c.fill();
      if(f === H.target){ c.strokeStyle = '#eae5d7'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 10, 0, Math.PI * 2); c.stroke(); }
    }
    // you: an arrow along your facing
    c.translate(h, h);
    c.rotate(Math.PI - num(p.yaw));
    c.fillStyle = '#f2b44b'; c.strokeStyle = '#080a08'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, -13); c.lineTo(9, 10); c.lineTo(0, 5); c.lineTo(-9, 10); c.closePath(); c.fill(); c.stroke();
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  /* ---------- the rest: prompt, autopilot, arena strip, cast bar, fps, vignette, timed messages ---------- */
  function frameMisc(p, view, t, dt){
    const S = H.misc, E = H.E;
    const pr = view.prompt && typeof view.prompt === 'object' ? view.prompt : null, ptext = pr ? String(pr.text ?? '') : null, pkey = pr ? String(pr.key ?? '') : null;
    if(S.prompt !== ptext || S.pkey !== pkey){
      S.prompt = ptext; S.pkey = pkey;
      E.prompt.classList.toggle('zn-off', !pr);
      E.prompt.innerHTML = pr ? `${pkey ? `<span class="zn-key">${esc(pkey)}</span>` : ''}<span>${esc(ptext)}</span>` : '';
    }
    const auto = !!(p && p.autopilot);
    if(S.auto !== auto){ S.auto = auto; E.autohint.classList.toggle('zn-off', !auto); }
    // the Yield channel (1.5 s) gets a cast bar: it is cancelled by any damage, so you want to see it
    const yielding = !!(p && p.state === 'yielding');
    if(S.cast !== yielding){ S.cast = yielding; E.cast.classList.toggle('zn-off', !yielding); trimToasts(); }
    const cq = yielding ? Math.round(clamp(num(p.stateT) / YIELD_TIME, 0, 1) * 100) : 0;
    if(S.castQ !== cq){ S.castQ = cq; E.castBar.style.transform = `scaleX(${cq / 100})`; }
    // zone.js hands over a fresh arena and progress object every frame: compare their fields, and build text only on a change
    const ar = view.arena && typeof view.arena === 'object' ? view.arena : null;
    const an = ar ? ar.name : null, ac = ar ? ar.champion : null, aT = ar ? ar.tier : null;
    if(S.arOn !== !!ar || S.arN !== an || S.arC !== ac || S.arT !== aT){
      S.arOn = !!ar; S.arN = an; S.arC = ac; S.arT = aT;
      E.arena.classList.toggle('zn-off', !ar);
      E.arena.innerHTML = ar ? `${icon('trophy')}<span>Arena · <b>${esc(an || 'Arena')}</b></span><span>Champion <b>${esc(champName(ac))}</b>${isNum(aT) ? ` · tier ${aT}` : ''}</span>` : '';
    }
    const pg = view.progress && typeof view.progress === 'object' ? view.progress : null;
    const won = pg ? (Array.isArray(pg.conquered) ? pg.conquered.length : pg.conquered instanceof Set ? pg.conquered.size : num(pg.conquered)) : 0;
    const tot = pg ? num(pg.total, 6) : -1, beat = pg && isNum(pg.defeated) ? pg.defeated : -1;
    if(S.pgW !== won || S.pgT !== tot || S.pgD !== beat){
      S.pgW = won; S.pgT = tot; S.pgD = beat;
      E.progress.textContent = pg ? `${won}/${tot} arenas${beat >= 0 ? ` · ${beat} beaten` : ''}` : '';
    }
    const world = view.world;
    if(p && p.pos && world && typeof world.biomeAt === 'function' && t - S.biomeT > .25){
      S.biomeT = t;
      // The Lab is no biome: biomeAt names whichever region its pad lies in (Ashwood for seed 74), so near world.lab say the Lab
      const lab = world.lab && typeof world.lab === 'object' ? world.lab : null;
      const atLab = !!lab && isNum(lab.x) && isNum(lab.z) && Math.hypot(p.pos[0] - lab.x, p.pos[2] - lab.z) < num(lab.r, 45) + 15;
      const b = atLab ? null : world.biomeAt(p.pos[0], p.pos[2]), bt = atLab ? 'The Lab' : b && b.name ? b.name : '';
      if(S.biome !== bt){ S.biome = bt; E.biome.textContent = bt; E.biome.style.color = b && colorOk(b.color) ? b.color : ''; }
    }
    const fps = isNum(view.fps) ? Math.round(view.fps) : -1;
    if(fps !== S.fps && t - S.fpsT > .5){ S.fps = fps; S.fpsT = t; E.fps.textContent = fps >= 0 ? `${fps} fps` : ''; }
    // red edges: a flash when you are hit, a slow pulse while your life is low
    S.hurt *= Math.exp(-dt * 3.2);
    const vq = Math.round(S.hurt * 40) / 40;
    if(S.vq !== vq){ S.vq = vq; E.vig.style.opacity = vq; }
    const low = !!(p && p.alive !== false && lifeOf(p) < maxLifeOf(p) * .25);
    if(S.low !== low){ S.low = low; H.el.classList.toggle('zn-danger', low); }
    const open = !!H.modal;
    if(S.modalOpen !== open){ S.modalOpen = open; H.el.classList.toggle('zn-modal-open', open); }
    while(H.feed.length && t - H.feed[0].t > FEED_LIFE) H.feed.shift().el.remove();
    while(H.toasts.length && t - H.toasts[0].t > TOAST_LIFE) H.toasts.shift().el.remove();
    pumpBanner(t);
  }

  /* ============================================================
     messages: feed, banners, toasts
     ============================================================ */
  function feed(type, html){
    // one live "thought" line: each kernel cycle replaces the previous one instead of flooding the feed
    if(type === 'think'){
      const i = H.feed.findIndex(l => l.type === 'think');
      if(i >= 0){ H.feed[i].el.remove(); H.feed.splice(i, 1); }
    }
    const el = elem('div', `zn-fl ${type}`, `${icon(FEED_ICON[type])}<span>${html}</span>`);
    H.E.feed.appendChild(el);
    H.feed.push({el, t:clock(), type});
    while(H.feed.length > FEED_MAX) H.feed.shift().el.remove();
  }
  function banner(title, sub, tone){
    if(!H) return;
    H.bq.push({title:String(title ?? ''), sub:String(sub ?? ''), tone:TONES.has(tone) ? tone : 'info'});
    if(H.bq.length > 3) H.bq.shift();   // never fall far behind the game
    pumpBanner(clock());
  }
  /* A banner shows for 3.4 s; a waiting one takes over once the current has had 1.4 s. */
  function pumpBanner(t){
    const b = H.ban;
    if(b && t < (H.bq.length ? b.min : b.end)) return;
    if(b){ b.el.remove(); H.ban = null; }
    const n = H.bq.shift();
    if(!n) return;
    const ico = n.tone === 'good' ? 'trophy' : n.tone === 'bad' ? 'skull' : n.tone === 'iso' ? 'spark' : 'rad';
    const el = elem('div', `zn-ban zn-t-${n.tone}`, `<span class="zn-ban-ico">${icon(ico)}</span><b>${esc(n.title)}</b>${n.sub ? `<span class="zn-ban-sub">${esc(n.sub)}</span>` : ''}`);
    H.E.banners.appendChild(el);
    H.ban = {el, min:t + 1.4, end:t + 3.4};
  }
  function toast(text){
    if(!H) return;
    const s = String(text ?? ''), last = H.toasts[H.toasts.length - 1];
    if(last && last.text === s){ last.el.remove(); H.toasts.pop(); }   // the same news twice in a row shows once, freshly
    const el = elem('div', 'zn-toast');
    el.textContent = s;
    H.E.toasts.appendChild(el);
    H.toasts.push({el, t:clock(), text:s});
    trimToasts();
  }
  function trimToasts(){ while(H.toasts.length > (H.misc.cast ? TOAST_MAX - 1 : TOAST_MAX)) H.toasts.shift().el.remove(); }

  /* ============================================================
     events (SPEC §3.3 and the zone events)
     ============================================================ */
  const fighter = f => f && typeof f === 'object' && Array.isArray(f.pos) ? f : null;
  const ON = {
    cast(e){
      if(!isMe(e.who)) return;
      if(moveOk(e.move) && e.move > 0) H.bar.slots[e.move].fireT = clock();
      if(e.sync) callout(e.who, 'Sync', 'zn-iso');
    },
    hit(e){
      const to = fighter(e.to), from = fighter(e.from), dmg = Math.max(0, Math.round(num(e.dmg))), ab = Math.max(0, Math.round(num(e.absorbed)));
      let x = e.x, y = e.y, z = e.z;
      if(!isNum(x) || !isNum(y) || !isNum(z)){ if(!to) return; x = to.pos[0]; y = above(to, .6); z = to.pos[2]; }
      const iso = !!(e.crit || e.sync), mine = isMe(to);
      if(e.blocked) spawn('Blocked', ab ? `${ab} absorbed` : '', 'zn-block', x, y, z);
      else if(dmg > 0){
        const sub = e.kind === 'reflect' ? 'reflected' : e.kind === 'thorns' ? 'thorns' : ab ? `${ab} blocked` : e.crit ? 'critical' : e.sync ? 'sync' : '';
        spawn(e.crit ? `${dmg}!` : String(dmg), sub, `${iso ? 'zn-iso' : ''}${mine ? ' zn-mine' : ''}`, x, y, z);
      }
      if(mine && dmg > 0) H.misc.hurt = Math.min(1, Math.max(H.misc.hurt, .3 + dmg / 24));
      if(!isMe(to) && !isMe(from)) return;
      if(e.blocked && to) feed('guard', `<b>${name(to)}</b>'s Guard absorbed ${ab} of ${ab + dmg}.`);
      else if(e.kind === 'reflect' && dmg > 0) feed('counter', `<b>${name(from)}</b> countered: ${dmg} damage reflected into <b>${name(to)}</b>.`);
      else if(e.kind === 'thorns' && dmg > 0) feed('note', `<b>${name(to)}</b> took ${dmg} from <b>${name(from)}</b>'s thorns.`);
    },
    counter(e){ callout(fighter(e.who), 'Reflect!', 'zn-amber'); },
    whiff(e){
      const who = fighter(e.who), m = e.move;
      if(!who) return;
      callout(who, m === 3 ? 'Read!' : m === 6 ? 'No focus' : 'Whiff', m === 3 ? 'zn-amber' : 'zn-grey');
      if(!isMe(who) && who !== H.target) return;
      if(m === 3) feed('note', `<b>${name(who)}</b>'s Feint was read.`);
      else if(m === 4) feed('note', `<b>${name(who)}</b>'s Counter had nothing to reflect.`);
      else if(m === 6) feed('note', `<b>${name(who)}</b> has no focus to heal with.`);
    },
    heal(e){
      const who = fighter(e.who), a = Math.round(num(e.amount));
      if(who && a > 0) spawn(`+${a}`, e.source === 'drone' ? 'drone' : e.source === 'drain' ? 'drain' : '', 'zn-heal', who.pos[0] + .3, above(who, .65), who.pos[2]);
    },
    focus(){ /* the focus pips follow the stored focus every frame */ },
    reflex(e){
      const who = fighter(e.who);
      if(!who) return;
      callout(who, 'Reflex', 'zn-steel');
      if(isMe(who)) feed('note', `<b>${name(who)}</b>'s feelers dodged on reflex.`);
    },
    stagger(e){
      const who = fighter(e.who);
      if(!who) return;
      callout(who, 'Stagger', 'zn-amber');
      if(isMe(who)) feed('note', `<b>${name(who)}</b> was staggered.`);
    },
    kernel(e){
      if(!isMe(e.who)) return;
      startTrace(e);
      const steps = Array.isArray(e.trace) ? e.trace.length : 0, o = e.out && typeof e.out === 'object' && moveOk(e.out.move) ? e.out : null;
      const what = o ? `<b style="color:${MOVES[o.move].color}">${MOVES[o.move].name}</b> ×${esc(o.raw)}` : `<span class="zn-bad">${esc(e.reason || 'Stall')}</span>`;
      feed('think', `<b>${name(e.who)}</b> thought ${plural(steps, 'step')} (−${num(e.cost)} life) → ${what}`);
    },
    decay(e){
      const me = isMe(e.who);
      if(!me && e.who !== H.target) return;
      (Array.isArray(e.list) ? e.list : EMPTY).forEach(d => {
        const type = d && own(FEED_ICON, d.type) ? d.type : 'dec';
        if(d && typeof d.html === 'string') feed(type, d.html);   // the engine's own log html: names and code already escaped
        else if(d && typeof d.text === 'string') feed(type, esc(d.text));
      });
      if(me) H.kern.dirty = true;
    },
    crumble(e){
      if(!isMe(e.who) || !Array.isArray(e.cardIds)) return;
      const K = H.kern;
      e.cardIds.forEach(id => { const l = K.lines[K.ids.indexOf(id)]; if(l) l.classList.add('f-crumble'); });
    },
    recompile(e){
      if(!isMe(e.who)) return;
      H.kern.dirty = true;
      // Decay recompiles the body every few seconds in a fight and the feed already tells each change;
      // the toast is for the abilities: a limb gained, lost or turned into another move.
      const was = H.bar.kit, now = e.who.kit;
      if(!was || !now || was === now || limbSig(was) === limbSig(now)) return;
      toast(`Your body recompiled: ${plural(Array.isArray(now.limbs) ? now.limbs.length : 0, 'limb')}`);
    },
    engage(e){ if(isMe(e.who)) feed('kern', e.foe ? `Kernel running: engaged <b>${name(e.foe)}</b>.` : 'Kernel running: a fight began.'); },
    disengage(e){ if(isMe(e.who)) feed('kern', 'Disengaged: the kernel rests. Life regenerates after 5 s out of combat.'); },
    death(e){
      const who = fighter(e.who);
      if(!who) return;
      if(!isMe(who)) callout(who, 'Terminated', 'zn-red');
      if(isMe(who) || isMe(e.by) || who === H.target) feed('death', `<b>${name(who)}</b> ${e.reason ? esc(e.reason) : 'was destroyed'}.`);
    },
    yield(e){
      const who = fighter(e.who);
      if(!who) return;
      const life = Math.ceil(Math.max(0, lifeOf(who)));
      // the player's Yield is an escape: by now they stand at the Lab, so no call-out where they were
      if(isMe(who) && e.escape){ feed('yield', `<b>${name(who)}</b> escaped to the Lab and keeps ${life} life.`); return; }
      callout(who, 'Yielded', 'zn-grey');
      feed('yield', `<b>${name(who)}</b> yielded and keeps ${life} life.`);
    },
    projectile(){ /* needles are drawn in the 3D view */ },
    'zone-enter'(e){
      const b = e.biome && typeof e.biome === 'object' ? e.biome : null;
      if(b) banner(b.name || 'Unknown ground', [isNum(b.tier) ? `Tier ${b.tier}` : '', b.blurb || ''].filter(Boolean).join(' · '), 'info');
    },
    'arena-start'(e){
      const a = e.arena || {}, champ = champName(e.champion || a.champion, a.fallback);
      banner(`Duel: ${champ}`, `${a.name || 'Arena'}${isNum(a.tier) ? ` · tier ${a.tier}` : ''} · the barrier holds until one of you falls or yields`, 'bad');
      feed('zone', `Arena duel against <b>${esc(champ)}</b> in ${esc(a.name || 'the arena')}.`);
    },
    'arena-won'(e){
      const a = e.arena || {};
      if(a.id != null) H.conquered.add(a.id);
      banner('Arena conquered', `${a.name || 'The arena'} is yours`, 'good');
      feed('win', `<b>${esc(a.name || 'The arena')}</b> conquered.`);
    },
    'arena-lost'(e){
      const a = e.arena || {};
      banner('Arena lost', `${champName(a.champion, a.fallback)} still holds ${a.name || 'the arena'}`, 'bad');
      feed('lose', `Defeated in <b>${esc(a.name || 'the arena')}</b>.`);
    },
    repaired(){
      toast('Program restored and life refilled');
      feed('repair', 'Repair bay: every card is back to its original form.');
    },
    respawn(){ feed('zone', 'Respawned at the Lab with a fresh compile.'); },
  };
  function event(e){
    if(H && e && typeof e === 'object' && own(ON, e.type)) ON[e.type](e);
  }

  /* ============================================================
     screens
     ============================================================ */
  function openModal(kind, html){
    H.modal = kind;
    H.hl = null;
    H.E.modal.innerHTML = html;
    H.E.modal.classList.add('zn-show');
  }
  function closeModal(){
    if(!H || !H.modal) return;
    H.modal = null; H.compileFor = null; H.mapMe = null; H.hl = null;
    H.E.modal.classList.remove('zn-show');
    H.E.modal.innerHTML = '';
  }
  function onClick(e){
    if(!H) return;
    const inModal = H.modal && e.target && e.target.closest && e.target.closest('.zn-modal');
    if(inModal) e.stopPropagation();   // the game never sees clicks meant for a screen
    const b = e.target && e.target.closest ? e.target.closest('[data-zn]') : null;
    if(!b) return;
    const a = b.getAttribute('data-zn'), api = H.api, f = H.compileFor;
    sfx('ui');
    if(a === 'close'){ closeModal(); return; }
    const fn = {resume:api.onResume, edit:api.onEditProgram, exit:api.onExit, respawn:api.onRespawn, deploy:api.onDeploy}[a];
    closeModal();
    if(a === 'deploy') call(fn, f); else call(fn);
  }
  /* Hovering a card row lights up the element it grew on the specimen, and the other way round. */
  function onHover(e){
    if(!H || H.modal !== 'compile') return;
    const t = e.target && e.target.closest ? e.target.closest('[data-l]') : null, l = t ? t.getAttribute('data-l') : null;
    if(l === H.hl) return;
    H.hl = l;
    H.E.modal.querySelectorAll('.hl-on').forEach(x => x.classList.remove('hl-on'));
    if(l !== null) H.E.modal.querySelectorAll(`[data-l="${l}"]`).forEach(x => x.classList.add('hl-on'));
  }

  /* ---------- compile: the "executable" your program became ---------- */
  const KIND = {limb:'Limb', eye:'Sensor eye', core:'Core plate', feeler:'Feeler', tail:'Tail segment', drone:'Drone'};
  /* One card → its element → its ability. Limbs show the key that fires them; everything else is a passive. */
  function rowHTML(r, i, zeroBased, cards){
    const idx = isNum(r.line) ? r.line - (zeroBased ? 0 : 1) : i, card = cards[idx], op = opOf(r.op || card && card.op);
    const color = colorOk(r.color) ? r.color : op ? opColor(op) : '#8c9184', limb = r.kind === 'limb';
    const text = r.text || (card ? cardText(card) : '');
    return `<div class="zn-row${limb ? ' zn-row-limb' : ''}" data-l="${idx}" style="--c:${color};--d:${Math.min(i, 16) * 45}ms">
      <span class="zn-row-ln">${pad(idx + 1)}</span>${badgeOf(r.op || card && card.op)}
      <code class="zn-row-src">${esc(text)}${card && card.orig && isMutated(card) ? ' <span class="mut">✱</span>' : ''}</code>
      <span class="zn-row-ar">${icon('next')}</span>
      <span class="zn-row-el">${esc(r.element || (own(KIND, r.kind) ? KIND[r.kind] : ''))}</span>
      <span class="zn-row-ar">${icon('next')}</span>
      <span class="zn-row-ab"><span class="zn-row-name">${limb && r.key ? `<span class="zn-key">${esc(r.key)}</span>` : ''}<b>${esc(r.ability || '—')}</b>${limb ? '' : '<i>passive</i>'}</span>${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</span>
    </div>`;
  }
  function perksHTML(kit){
    const out = [], P = (cat, text, tip) => out.push(`<span class="zn-perk" style="--c:${CATS[cat].color}" title="${esc(tip)}">${esc(text)}</span>`);
    if(kit.intentReader) P('sense', 'Intent reader', 'You see which move an enemy has primed.');
    const ch = frac(kit.crosshair); if(ch) P('sense', `Crosshair +${pct(ch)}%`, 'More damage against targets below half life.');
    if(kit.heartbeat) P('sense', 'Heartbeat', 'Faster regeneration out of combat, and +1 life per cycle while low.');
    const fm = isNum(kit.focusMul) ? (kit.focusMul >= 1 ? kit.focusMul - 1 : kit.focusMul) : 0; if(fm > 0) P('sense', `Focus lens +${pct(fm)}%`, 'More focus from every Focus channel.');
    const th = num(kit.threat); if(th > 0) P('sense', `Threat sense ×${th}`, 'A longer counter window and a stronger guard.');
    const cd = isNum(kit.cdMul) && kit.cdMul > 0 && kit.cdMul < 1 ? 1 - kit.cdMul : 0; if(cd > 0) P('sense', `Clockwork −${pct(cd)}% cooldowns`, 'Every ability recovers faster.');
    const cr = frac(kit.crit); if(cr) P('sense', `Dice ${pct(cr)}% crits`, 'A chance for a hit to deal ×1.5.');
    const rf = frac(kit.reflex); if(rf) P('flow', `Reflex ${pct(rf)}%`, 'A chance to dodge a Strike, Feint or Drain on instinct.');
    const aj = num(kit.airJumps); if(aj > 0) P('flow', `+${plural(aj, 'air jump')}`, 'Jump again in mid-air.');
    if(num(kit.thorns) > 0) P('math', `Thorns ${kit.thorns}`, 'A Strike that hits you costs the attacker life.');
    if(kit.stabilizer) P('math', 'Stabilizer', 'No knockback and no stagger.');
    const dr = Array.isArray(kit.drones) ? kit.drones.length : num(kit.drones); if(dr > 0) P('fix', plural(dr, 'repair drone'), 'Each restores its line when it runs, and heals 1 life per cycle in combat.');
    return out.join('') || '<span class="zn-perk zn-none">No passives</span>';
  }
  function specimenSVG(f, cards){
    if(typeof creatureSVG !== 'function' || !cards.length) return `<div class="zn-cmp-nospec">${icon('rad')}</div>`;
    try{
      // worn and mutated elements look the way the battle screen draws them (a program that already decayed comes back here)
      const cls = c => `i${clamp(Math.round(num(c.integ, MAX_INTEG)), 1, MAX_INTEG)}${c.orig && isMutated(c) ? ' mut' : ''}`;
      return (typeof crDefs === 'function' ? crDefs() : '') + creatureSVG(cards, {live:true, hover:true, cls, label:`${f.name || 'Specimen'}: ${plural(cards.length, 'element')}`});
    }catch(err){ return `<div class="zn-cmp-nospec">${icon('rad')}</div>`; }   // the picture is a bonus; the screen must still open
  }
  function previewSlots(f){
    let html = '';
    for(let m = 1; m <= 8; m++){
      const M = MOVES[m], ls = limbsOf(f, m), n = ls.length;
      const pw = ls.map(l => isNum(l.power) ? l.power : esc(l.power)).join('<i>·</i>'), over = ls.some(l => isNum(l.power) && l.power > CAP && OVER_CAP[m]);
      const tip = n ? `${keyOf(m)}: ${M.name}${n > 1 ? `, a ${n}-limb chain` : ''}. ${M.short}` : `No OUT ${M.name} card in your program`;
      html += `<div class="zn-slot${n ? '' : ' zn-none'}" style="--mc:${M.color}" title="${esc(tip)}"><div class="zn-slot-art">${moveArt(M.key, M.color, 'sm')}${over ? '<span class="zn-fc">◆</span>' : ''}</div>`
        + `<span class="zn-key">${keyOf(m)}</span><b class="zn-slot-nm">${M.name}</b><span class="zn-slot-pw">${n ? `${n > 1 ? `<em>×${n}</em>` : ''}${pw}` : 'no card'}</span></div>`;
    }
    return html;
  }
  function showCompile(f){
    if(!H || !f || typeof f !== 'object') return;
    const kit = f.kit && typeof f.kit === 'object' ? f.kit : {}, cards = f.prog && Array.isArray(f.prog.cards) ? f.prog.cards : EMPTY;
    const rows = Array.isArray(kit.report) ? kit.report.filter(r => r && typeof r === 'object') : EMPTY;
    const zeroBased = rows.some(r => r.line === 0);
    let abilities = 0;
    for(let m = 1; m <= 8; m++) if(limbsOf(f, m).length) abilities++;
    const speed = isNum(kit.walk) ? `${+kit.walk.toFixed(1)}${isNum(kit.sprint) ? ` / ${+kit.sprint.toFixed(1)}` : ''} m/s` : '—';
    const stat = (ico, label, value, tip) => `<div class="zn-stat" title="${esc(tip)}"><span>${icon(ico)} ${label}</span><b>${value}</b></div>`;
    H.compileFor = f;
    openModal('compile', `<div class="zn-dlg zn-compile" role="dialog" aria-label="Compiled fighter">
      <header class="zn-dlg-hd">
        <span class="eyebrow">${icon('cpu')} Compiled executable · ${plural(cards.length, 'card')} → ${plural(cards.length, 'element')} → ${abilities} ${abilities === 1 ? 'ability' : 'abilities'}</span>
        <h2>Compiled: <span class="zn-hl">${esc(f.name || 'Specimen')}</span></h2>
        <p>${f.cls ? `<span class="pill">${esc(f.cls)} class</span> ` : ''}Your program became this fighter. Every card grew one element. OUT cards became abilities, the rest are passives. Decay keeps rewriting all of them.</p>
      </header>
      <div class="zn-cmp-grid">
        <aside class="zn-cmp-side">
          <div class="zn-cmp-spec cr-mini"><span class="ch-c nw"></span><span class="ch-c ne"></span><span class="ch-c sw"></span><span class="ch-c se"></span>${specimenSVG(f, cards)}</div>
          <div class="zn-stats">
            ${stat('heart', 'Max life', isNum(kit.maxLife) ? kit.maxLife : maxLifeOf(f), `${START_LIFE}, plus 4 for every core plate`)}
            ${stat('feint', 'Speed', speed, 'Walk / sprint. Vents cut by SUB cards make you faster')}
            ${stat('load', 'Sensors', isNum(kit.sensorRange) ? `${kit.sensorRange} m` : '—', 'Sensor range: 24 m, plus 6 m for every sensor eye')}
            ${stat('jmp', 'Jumps', 1 + num(kit.airJumps), 'One jump, plus one air jump per tail segment')}
          </div>
          <div class="zn-perks">${perksHTML(kit)}</div>
        </aside>
        <section class="zn-cmp-main">
          <div class="zn-rows-hd"><span>Card</span><span></span><span>Element</span><span></span><span>Ability</span></div>
          <div class="zn-rows">${rows.length ? rows.map((r, i) => rowHTML(r, i, zeroBased, cards)).join('') : `<div class="zn-kern-empty">${icon('crack')} No cards: this program can only Stall.</div>`}</div>
        </section>
      </div>
      <div class="zn-cmp-bar">${previewSlots(f)}</div>
      <footer class="zn-dlg-ft">
        <span class="zn-hint">${icon('info')} Using the limb on the line your kernel primed is in <b class="zn-hl">SYNC</b>: ×1.5 power.</span>
        <button class="btn" data-zn="edit">${icon('edit')} Edit program</button>
        <button class="btn primary lg" data-zn="deploy">${icon('play')} Deploy</button>
      </footer>
    </div>`);
  }

  /* ---------- pause: resume, settings, controls ---------- */
  /* Settings: sens is a multiplier (1 = default), scale the render scale 0.5..1, volume 0..1. */
  function readSettings(s){
    s = s && typeof s === 'object' ? s : {};
    const scale = num(s.scale, 1), vol = num(s.volume, .8);
    return {sens:clamp(num(s.sens, 1), .1, 5), invertY:!!s.invertY, shadows:s.shadows !== false, bloom:s.bloom !== false,
            scale:clamp(scale > 1.5 ? scale / 100 : scale, .5, 1), volume:clamp(vol > 1.5 ? vol / 100 : vol, 0, 1)};
  }
  const sensText = v => `×${v.toFixed(2)}`, pctText = v => `${Math.round(v * 100)}%`;
  function showPause(settings){
    if(!H) return;
    const s = H.set = readSettings(settings);
    // zone.js passes why the compiler is closed (mid-fight, mid-duel); Edit program then waits, greyed out.
    const lock = settings && typeof settings.editLocked === 'string' ? settings.editLocked : '';
    const range = (k, label, min, max, step, val, out) => `<label class="zn-set"><span>${label}</span><input type="range" data-s="${k}" min="${min}" max="${max}" step="${step}" value="${val}"><output>${out}</output></label>`;
    const check = (k, label) => `<label class="zn-set zn-chk"><input type="checkbox" data-s="${k}"${s[k] ? ' checked' : ''}><i></i><span>${label}</span></label>`;
    const keys = ks => ks.map(k => `<span class="zn-key">${k}</span>`).join('');
    const rows = CONTROLS.map(([ks, text, m]) => `<tr${m ? ` style="--mc:${MOVES[m].color}"` : ''}><td>${keys(ks)}</td><td>${m ? `${icon(MOVES[m].key)} ` : ''}${text}</td></tr>`).join('');
    openModal('pause', `<div class="zn-dlg zn-pause" role="dialog" aria-label="Paused">
      <header class="zn-dlg-hd"><span class="eyebrow">${icon('pause')} Paused</span><h2>The Zone</h2></header>
      <div class="zn-pause-grid">
        <section>
          <div class="zn-pause-btns">
            <button class="btn primary lg" data-zn="resume">${icon('play')} Resume</button>
            <button class="btn" data-zn="edit"${lock ? ' disabled' : ''}>${icon('edit')} Edit program</button>
            ${lock ? `<p class="zn-pause-note">${esc(lock)}</p>` : ''}
            <button class="btn ghost" data-zn="exit">${icon('home')} Exit to menu</button>
          </div>
          <h3 class="zn-h3">Settings</h3>
          ${range('sens', 'Mouse sensitivity', .2, 3, .05, s.sens, sensText(s.sens))}
          ${check('invertY', 'Invert mouse Y')}
          ${check('shadows', 'Shadows')}
          ${check('bloom', 'Bloom')}
          ${range('scale', 'Render scale', 50, 100, 5, Math.round(s.scale * 100), pctText(s.scale))}
          ${range('volume', 'Volume', 0, 100, 1, Math.round(s.volume * 100), pctText(s.volume))}
        </section>
        <section><h3 class="zn-h3">Controls</h3><table class="zn-ctl">${rows}</table></section>
      </div>
    </div>`);
  }
  function hidePause(){ if(H && H.modal === 'pause') closeModal(); }
  /* Sliders apply live, except render scale (on release: it resizes the canvas); checkboxes on change. */
  function onSetting(e){
    const t = e.target, k = t && t.getAttribute ? t.getAttribute('data-s') : null;
    if(!H || !k || !H.set || H.modal !== 'pause') return;
    const box = t.type === 'checkbox', out = t.parentNode && t.parentNode.querySelector ? t.parentNode.querySelector('output') : null;
    if(box){ if(e.type !== 'change') return; H.set[k] = !!t.checked; }
    else {
      const v = parseFloat(t.value);
      if(!isNum(v)) return;
      if(k === 'sens'){ if(e.type !== 'input') return; H.set.sens = clamp(v, .1, 5); if(out) out.textContent = sensText(H.set.sens); }
      else if(k === 'volume'){ if(e.type !== 'input') return; H.set.volume = clamp(v / 100, 0, 1); if(out) out.textContent = pctText(H.set.volume); }
      else if(k === 'scale'){
        if(out) out.textContent = pctText(clamp(v / 100, .5, 1));
        if(e.type !== 'change') return;
        H.set.scale = clamp(v / 100, .5, 1);
      } else return;
    }
    call(H.api.onSettings, {...H.set});
  }

  /* ---------- death ---------- */
  const DEATH_STATS = [['dealt', 'strike', 'Damage dealt'], ['taken', 'heart', 'Damage taken'], ['kills', 'skull', 'Specimens destroyed'],
                       ['think', 'cpu', 'Life spent thinking'], ['mut', 'spark', 'Mutations'], ['crumble', 'crack', 'Cards lost']];
  /* Combat gives the cause as a fragment ("was reduced to 0 life"); the screen says it as a sentence. */
  function deathSentence(r){
    const s = typeof r === 'string' ? r.trim() : '';
    if(!s) return 'Your specimen stopped working.';
    const t = /^[a-z]/.test(s) ? `Your specimen ${/^(reduced|destroyed|killed)\b/.test(s) ? 'was ' : ''}${s}` : s;
    return /[.!?]$/.test(t) ? t : `${t}.`;
  }
  /* One way out, as SPEC §8 has it. zone.js clears a death only when it respawns you, so editing the
     program from here would deploy a dead specimen (or show a fresh one this screen again); the Lab
     you respawn at has the compiler terminal. */
  function showDeath(info){
    if(!H) return;
    const i = info && typeof info === 'object' ? info : {}, st = i.stats && typeof i.stats === 'object' ? i.stats : {}, by = i.by && typeof i.by === 'object' ? i.by : null;
    const stats = DEATH_STATS.filter(([k]) => isNum(st[k])).map(([k, ico, label]) => `<div class="statrow"><span class="muted">${icon(ico)} ${label}</span><b>${Math.round(st[k])}</b></div>`).join('');
    openModal('death', `<div class="zn-dlg zn-death" role="dialog" aria-label="Specimen terminated">
      <div class="zn-death-ico">${icon('skull')}</div>
      <span class="eyebrow">Signal lost</span>
      <h2>Specimen terminated</h2>
      <p class="zn-reason">${esc(deathSentence(i.reason))}</p>
      ${by ? `<div class="zn-killer"><span class="avatar sm">${avatar(by.presetKey || 'random')}</span><span><small>Destroyed by</small><b>${esc(by.name || 'a specimen')}</b>${by.progName ? `<em>${esc(by.progName)}</em>` : ''}</span></div>` : ''}
      ${stats ? `<div class="zn-dstats">${stats}</div>` : ''}
      <div class="zn-death-btns">
        <button class="btn primary lg" data-zn="respawn">${icon('rep')} Respawn at the Lab</button>
      </div>
    </div>`);
  }

  /* ---------- the big map ---------- */
  function toggleMap(world, player){
    if(!H) return;
    if(H.modal === 'map'){ closeModal(); return; }
    const w = world && typeof world === 'object' ? world : H.view && H.view.world;
    if(!w) return;
    const size = worldSize(w), at = (x, z) => `left:${(clamp((num(x) + size / 2) / size, 0, 1) * 100).toFixed(2)}%;top:${(clamp((num(z) + size / 2) / size, 0, 1) * 100).toFixed(2)}%`;
    const arenas = Array.isArray(w.arenas) ? w.arenas : EMPTY, stations = Array.isArray(w.stations) ? w.stations : EMPTY, biomes = Array.isArray(w.biomes) ? w.biomes : EMPTY;
    // arenas sit near biome centres: lift a biome's name north of a nearby arena so the two labels never overlap
    const lift = b => arenas.some(a => Math.hypot(num(a.x) - num(b.x), num(a.z) - num(b.z)) < size * .07) ? size * .09 : 0;
    const marks = [
      ...biomes.map(b => `<span class="zn-mk-biome" style="${at(b.x, num(b.z) - lift(b))};${colorOk(b.color) ? `color:${b.color}` : ''}">${esc(b.name || '')}</span>`),
      ...stations.map(s => `<span class="zn-mk-st zn-${s.kind === 'compiler' ? 'comp' : 'rep'}" style="${at(s.x, s.z)}" title="${esc(s.name || '')}">${icon(s.kind === 'compiler' ? 'code' : 'rep')}</span>`),
      ...arenas.map(a => `<span class="zn-mk-ar${conquered(a) ? ' zn-won' : ''}" style="${at(a.x, a.z)}"><i>${icon(conquered(a) ? 'check' : 'trophy')}</i><b>${esc(a.name || 'Arena')}</b><small>${esc(champName(a.champion, a.fallback))}${isNum(a.tier) ? ` · tier ${a.tier}` : ''}</small></span>`),
    ].join('');
    const list = arenas.map(a => `<div class="zn-map-ar${conquered(a) ? ' zn-won' : ''}">${icon(conquered(a) ? 'check' : 'trophy')}<span><b>${esc(a.name || 'Arena')}</b><small>${esc(champName(a.champion, a.fallback))}${isNum(a.tier) ? ` · tier ${a.tier}` : ''}</small></span></div>`).join('');
    const done = arenas.filter(conquered).length;
    openModal('map', `<div class="zn-dlg zn-map" role="dialog" aria-label="Map">
      <div class="zn-map-box"><canvas class="zn-map-cv" width="${MAP_PX}" height="${MAP_PX}"></canvas><div class="zn-map-mk">${marks}<span class="zn-mk-me"><i></i></span></div></div>
      <aside class="zn-map-side">
        <span class="eyebrow">${icon('rad')} Map</span>
        <h2>The Exclusion Zone</h2>
        <p class="zn-map-sum">${done} of ${arenas.length} arenas conquered</p>
        <div class="zn-map-list">${list}</div>
        <div class="zn-map-key"><span><i class="zn-sw zn-comp"></i>Compiler terminal</span><span><i class="zn-sw zn-rep"></i>Repair bay</span><span><i class="zn-sw zn-you"></i>You</span></div>
        <button class="btn" data-zn="close">Close <span class="zn-key">M</span></button>
      </aside>
    </div>`);
    H.mapMe = {el:H.E.modal.querySelector('.zn-mk-me'), x:NaN, y:NaN, r:NaN, size};
    if(H.mini.world !== w) setMapWorld(w);   // the map shows the world it was given; the minimap follows it
    // opened before the deferred build ran: build it now, the player asked to see it
    if(!H.mapImg && typeof w.mapImage === 'function'){ clearTimeout(H.mapTimer); buildMap(w); }
    paintMap();
    frameMap(player && typeof player === 'object' ? player : H.player);
  }
  function paintMap(){
    const cv = H.E.modal.querySelector('.zn-map-cv'), c = cv && cv.getContext ? cv.getContext('2d') : null;
    if(!c) return;
    c.fillStyle = '#0b0d0b';
    c.fillRect(0, 0, MAP_PX, MAP_PX);
    if(H.mapImg && H.mapImg.canvas) c.drawImage(H.mapImg.canvas, 0, 0, MAP_PX, MAP_PX);
  }
  function frameMap(p){
    const M = H.mapMe;
    if(!M || !M.el || !p || !p.pos || !isNum(p.pos[0]) || !isNum(p.pos[2])) return;
    const x = Math.round(clamp((p.pos[0] + M.size / 2) / M.size, 0, 1) * 1000) / 10, y = Math.round(clamp((p.pos[2] + M.size / 2) / M.size, 0, 1) * 1000) / 10;
    const r = Math.round((Math.PI - num(p.yaw)) * 100) / 100;
    if(x === M.x && y === M.y && r === M.r) return;
    M.x = x; M.y = y; M.r = r;
    M.el.style.left = `${x}%`; M.el.style.top = `${y}%`;
    M.el.style.transform = `translate(-50%,-50%) rotate(${r}rad)`;
  }

  function toggleKernel(){
    if(!H) return;
    H.kernHidden = !H.kernHidden;
    H.E.kern.classList.toggle('zn-off', H.kernHidden);
  }
  const modal = () => H ? H.modal : null;

  return {mount, update, event, showCompile, showPause, hidePause, showDeath, toggleMap, toggleKernel, banner, toast, modal, unmount};
})();

/* Lets Node load this file for tests. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports) module.exports = ZHud;
