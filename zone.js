/* ============================================================
   THE ZONE — the open world. Ties the renderer (zone-gpu.js),
   the world (zone-world.js), the creatures (zone-body.js), the
   live kernels and combat (zone-combat.js), the HUD and sound
   (zone-hud.js, zone-sfx.js) into one game, and wires it into
   the card game's screens: the editor compiles your program,
   the Zone turns it into a fighter.
   The Zone lives in its own full-screen layer outside #app, so
   the card game's render() never touches the canvas.
   ============================================================ */
const Zone = (() => {
  const {v3, m4} = ZM;
  const SAVE = 'decay-protocol-zone';
  const DEFAULTS = {sens:1, invertY:false, shadows:true, bloom:true, scale:1, volume:.7};
  const SUN = [.58, .44, -.46];          // low afternoon sun in the north-east, about 31° up
  const LAB_SAFE = 110;                  // no wild specimens spawn this close to the Lab
  // The card rules as they stand before any fight has run. Other modes may change the shared RULES
  // for their own fights (story mode switches decay off for its first cells); the Zone plays by these.
  const ZONE_RULES = {...RULES};
  const S = {
    open:false, playing:false, booting:null, root:null, canvas:null, hint:null, R:null, world:null, sim:null, player:null,
    rigs:new Map(), lit:new Map(), litMaps:new Map(), zones:new Map(), champs:new Map(), removals:[], dying:new Map(),
    debris:[], fx:[], cam:{yaw:0, pitch:.26, dist:7.5, eye:[0, 0, 0], target:[0, 0, 0], shake:0, fov:1},
    keys:new Set(), rmb:false, time:0, last:0, raf:0, fps:60, spawnT:0, biome:null, biomeT:0,
    duel:null, deadT:-1, prompt:null, interact:null, stepT:0, wasGround:true, sourceKey:'', unlockAt:0,
    settings:{...DEFAULTS}, progress:{conquered:[], defeated:0},
  };

  /* ---------- saved progress and settings ---------- */
  function loadSave(){
    try{
      const s = JSON.parse(localStorage.getItem(SAVE) || 'null');
      if(s && typeof s === 'object'){
        if(Array.isArray(s.conquered)) S.progress.conquered = s.conquered.filter(x => typeof x === 'string');
        if(Number.isFinite(s.defeated)) S.progress.defeated = s.defeated;
        if(s.settings) S.settings = {...DEFAULTS, ...s.settings};
      }
    }catch(e){}
  }
  function save(){
    try{ localStorage.setItem(SAVE, JSON.stringify({conquered:S.progress.conquered, defeated:S.progress.defeated, settings:S.settings})); }catch(e){}
  }

  /* ---------- the program the player deploys ----------
     The Zone fields the player's own saved program, the one Choose an opponent, the Arena and Online
     1v1 use. It never takes whatever another mode left in G.builds[0] (a story cell, the other seat of
     an online room, player 1's hidden program, a watched champion): its compiler terminal would then
     save that program over the player's own. Only a deploy from that terminal hands it a program. */
  const toSource = cards => cards.map(c => [c.op, ...c.f]);
  function playerProgram(){
    const saved = loadProgram();
    if(saved && saved.length) return toSource(saved);
    return S.player ? S.player.source : toSource(PRESETS.mender.make());
  }
  // Why the compiler cannot open right now (as at the terminal: not while you fight), or null.
  const editLock = () => !(S.player && S.player.alive) ? null
    : S.duel ? 'The compiler opens again after the duel.' : S.player.engaged ? 'The compiler is locked while you fight.' : null;

  /* ---------- DOM layer ---------- */
  function buildRoot(){
    const root = document.createElement('div');
    root.className = 'zn-root';
    root.id = 'zone-root';
    root.innerHTML = `<canvas class="zn-canvas" aria-label="The Zone: 3D view"></canvas>
      <div class="zn-boot"><div class="zn-boot-card"><span class="zn-boot-logo">${icon('rad')}</span><b>Compiling the Zone</b><span class="zn-boot-msg">Growing terrain…</span></div></div>
      <div class="zn-clickhint" hidden>${icon('target')} Click to take control · Esc for the menu</div>`;
    document.body.appendChild(root);
    root.addEventListener('contextmenu', e => e.preventDefault());
    return root;
  }
  const bootMsg = (text, error) => {
    const b = S.root && S.root.querySelector('.zn-boot');
    if(!b) return;
    b.hidden = false;
    b.classList.toggle('error', !!error);
    b.querySelector('.zn-boot-msg').textContent = text;
    S.bootError = !!error;
    if(error && !b.querySelector('.zn-boot-back')){
      const btn = document.createElement('button');
      btn.className = 'btn primary zn-boot-back';
      btn.innerHTML = `${icon('back')} Back to the menu`;
      btn.addEventListener('click', () => exit());
      b.querySelector('.zn-boot-card').appendChild(btn);
    }
    if(error) b.querySelector('.zn-boot-back').focus();   // reachable from the keyboard too (Enter, or Esc anywhere)
  };
  const frameNow = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

  /* ---------- start up ---------- */
  async function boot(){
    S.root = S.root || buildRoot();
    S.canvas = S.root.querySelector('.zn-canvas');
    S.hint = S.root.querySelector('.zn-clickhint');
    if(!ZoneGPU.supported()){
      bootMsg('The Zone needs WebGPU, which this browser does not offer. Try a current Chrome or Edge (version 113 or later) with hardware acceleration turned on.', true);
      throw new Error('no webgpu');
    }
    // It is played with a mouse and keyboard: on a touch-only screen there would be no way to move, aim or leave.
    if(window.matchMedia && !matchMedia('(any-pointer: fine)').matches){
      bootMsg('The Zone is played with a mouse and keyboard. Open it on a computer; the card game works here as it is.', true);
      throw new Error('no mouse');
    }
    try{
      bootMsg('Starting the graphics card…');
      await frameNow();
      S.R = await ZoneGPU.create(S.canvas);
      // A lost device (driver reset, sleep) is dropped; the next entry boots a fresh one and keeps the world, the specimens and the HUD.
      S.R.onLost = () => {
        S.R = null; S.booting = null; stopLoop();
        if(S.open) bootMsg('The graphics device was lost. Leave the Zone and enter it again.', true);
      };
      if(!S.world){
        bootMsg('Growing terrain…');
        await frameNow();
        S.world = ZWorld.create(74);
      }
      S.R.setTerrain(S.world.terrain);
      S.R.setStatic(S.world.props);
      if(!S.sim){
        bootMsg('Waking the specimens…');
        await frameNow();
        S.sim = ZCombat.createSim(S.world);
      }
      if(!S.hud){
        ZHud.mount(S.root, {
          onResume:resume, onEditProgram:openEditor, onExit:exit, onRespawn:respawn,
          onDeploy:deploy, onSettings:applySettings,
        });
        S.hud = true;
      }
      applySettings(S.settings, true);
      S.root.querySelector('.zn-boot').hidden = true;
      S.bootError = false;
    }catch(e){
      console.error(e);
      bootMsg(e && e.message && !/no webgpu/.test(e.message) ? e.message : 'The Zone could not start on this device.', true);
      throw e;
    }
  }

  /* ---------- open / close ---------- */
  // `program` comes only from the Zone's own compiler terminal (Deploy to the Zone).
  async function enter(program){
    if(S.open) return;
    // A card battle left running behind the Zone stops here, before its last round can run under the Zone's rules.
    G.players = null;
    setRules(ZONE_RULES);
    loadSave();
    S.open = true;
    G.auto = false;
    G.screen = 'zone';
    render();
    document.documentElement.classList.add('zn-open');
    if(S.root) S.root.hidden = false;
    try{
      if(!S.booting) S.booting = boot();
      await S.booting;
    }catch(e){ S.booting = null; return; }
    if(!S.open) return;
    const src = Array.isArray(program) && program.length ? program : playerProgram(), key = JSON.stringify(src);
    if(!S.player) spawnPlayer(src);
    else if(key !== S.sourceKey) recompilePlayer(src);
    S.sourceKey = key;
    S.root.hidden = false;
    startLoop();
    ZHud.showCompile(S.player);
    ZSfx.ambient(false);
  }
  function exit(){
    S.open = false;
    S.playing = false;
    stopLoop();
    if(document.pointerLockElement) document.exitPointerLock();
    if(S.root) S.root.hidden = true;
    document.documentElement.classList.remove('zn-open');
    S.keys.clear(); S.rmb = false;
    try{ ZSfx.ambient(false); }catch(e){}
    if(G.screen === 'zone'){ G.screen = 'home'; render(); }
  }

  /* ---------- the player ---------- */
  function spawnPlayer(src){
    const w = S.world, sp = w.spawn;
    S.player = ZCombat.createFighter({progName:'Your program', source:src, team:'player', isPlayer:true, tier:3,
      pos:[sp.x, w.height(sp.x, sp.z), sp.z], yaw:sp.yaw || 0, home:[sp.x, w.height(sp.x, sp.z), sp.z]});
    ZCombat.add(S.sim, S.player);
    S.cam.yaw = sp.yaw || 0;
    S.cam.target = [sp.x, w.height(sp.x, sp.z) + 2, sp.z];
    S.deadT = -1; S.death = null;                          // a fresh fighter is never the one that died
  }
  // A new program at the compiler terminal: a fresh fighter where the old one stood.
  function recompilePlayer(src){
    const old = S.player;
    const pos = old ? old.pos.slice() : null, yaw = old ? old.yaw : 0;
    if(old) removeFighter(old, true);
    spawnPlayer(src);
    if(pos){ S.player.pos = pos; S.player.yaw = yaw; S.player.home = pos.slice(); }
  }

  /* ---------- HUD callbacks ---------- */
  function deploy(){
    ZSfx.unlock();
    applySettings(S.settings, true);                       // the top-bar Sound switch may have changed since the last visit
    ZSfx.ambient(true);
    ZSfx.play('ui');
    S.playing = true;
    lockPointer();
  }
  function resume(){
    ZHud.hidePause();
    ZSfx.play('ui');
    lockPointer();
  }
  function respawn(){
    const w = S.world, sp = w.spawn;
    if(S.duel) endDuel(false);
    ZCombat.reset(S.sim, S.player, [sp.x, w.height(sp.x, sp.z), sp.z], sp.yaw || 0);
    S.player.lockTarget = null;
    S.dying.delete(S.player.id);
    S.deadT = -1;
    S.cam.yaw = sp.yaw || 0;
    hudEvent({type:'respawn'});
    ZSfx.play('repair');
    lockPointer();
  }
  function applySettings(s, quiet){
    const vol = ZM.clamp(+(s && s.volume !== undefined ? s.volume : S.settings.volume), 0, 1);
    // The game's sound switch (fx.js, top bar) mutes the Zone too; moving the Zone's volume up turns it back on.
    // The HUD always sends every setting, so only a real change of volume counts.
    if(!quiet && s && vol > 0 && vol !== +S.settings.volume && typeof FX !== 'undefined' && !FX.on) FX.toggle();
    S.settings = {...DEFAULTS, ...S.settings, ...(s || {})};
    if(S.R){ S.R.settings.shadows = !!S.settings.shadows; S.R.settings.bloom = !!S.settings.bloom; S.R.settings.scale = ZM.clamp(+S.settings.scale || 1, .5, 1); }
    try{ ZSfx.setVolume(typeof FX !== 'undefined' && !FX.on ? 0 : vol); }catch(e){}
    if(!quiet) save();
  }
  // The compiler terminal: the card editor, with a button that deploys back into the Zone.
  function openEditor(){
    // The pause menu shows Edit program greyed out mid-fight; this guards every other way in.
    const lock = editLock();
    if(lock){
      ZHud.toast(lock);
      if(!S.playing) ZHud.showCompile(S.player); else if(!modal()) ZHud.showPause({...S.settings, editLocked:lock});
      return;
    }
    if(document.pointerLockElement) document.exitPointerLock();
    ZHud.hidePause();
    try{ ZSfx.ambient(false); }catch(e){}                   // the Zone's wind must not follow you into the editor
    stopLoop();
    S.playing = false;
    S.root.hidden = true;
    document.documentElement.classList.remove('zn-open');
    G.mode = 'ai'; G.buildIdx = 0; G.returnTo = 'zone';
    G.builds[0] = (S.player ? S.player.source : playerProgram()).map(a => mk(...a));
    G.screen = 'build';
    S.open = false;
    render();
  }

  /* ---------- pointer lock and input ---------- */
  // Raw mouse input where the platform offers it; a refusal is not an error (the click hint asks again).
  function lockPointer(){
    if(!S.canvas || document.pointerLockElement === S.canvas) return;
    const plain = () => { try{ const q = S.canvas.requestPointerLock(); if(q && q.catch) q.catch(() => {}); }catch(e){} };
    try{
      const p = S.canvas.requestPointerLock({unadjustedMovement:true});
      if(p && p.catch) p.catch(e => { if(e && e.name === 'NotSupportedError') plain(); });
    }catch(e){ plain(); }
  }
  const locked = () => document.pointerLockElement === S.canvas;
  const modal = () => (S.R && typeof ZHud !== 'undefined' && ZHud.modal) ? ZHud.modal() : null;
  const active = () => S.open && S.playing && !modal();

  const MOVE_BY_KEY = {KeyQ:3, KeyE:4, KeyC:6, KeyR:7, KeyX:8};
  // The Zone's handlers follow S.open, not G.screen: a late async screen change (an Arena fight that
  // finishes loading) must not leave the open Zone deaf to its own keys.
  function onKeyDown(e){
    if(!S.open) return;
    // Typing into a text field is not play; a focused slider or checkbox in the pause menu still lets Esc and M through.
    if(e.target && e.target.closest && e.target.closest('input:not([type=range]):not([type=checkbox]),select,textarea')) return;
    const k = e.code;
    // Only play claims Tab, Space and the arrows; on screens and cards they keep moving the keyboard focus.
    if(active() && (k === 'Tab' || k === 'Space' || k.startsWith('Arrow'))) e.preventDefault();
    if(k === 'Escape'){
      // An Esc that just freed the mouse already opened the menu (onLockChange); it must not close it again.
      if(locked() || performance.now() - S.unlockAt < 350) return;
      const m = modal();
      if(S.bootError || m === 'compile'){ exit(); return; }   // the error card and the compile screen: Esc leaves the Zone
      if(m === 'pause'){ ZHud.hidePause(); return; }
      if(m === 'map'){ ZHud.toggleMap(S.world, S.player); return; }
      if(!m && S.playing) pause();
      return;
    }
    if(k === 'KeyM' && S.playing && (!modal() || modal() === 'map')){ ZHud.toggleMap(S.world, S.player); ZSfx.play('ui'); return; }
    if(!active()) return;
    S.keys.add(k);
    if(e.repeat) return;                                   // a held key moves you; it does not re-cast
    const p = S.player;
    if(!p || !p.alive) return;
    if(MOVE_BY_KEY[k]) ZCombat.press(S.sim, p, MOVE_BY_KEY[k]);
    else if(k === 'Space') p.ctrl.jump = true;
    else if(k === 'Tab'){ p.autopilot = !p.autopilot; ZHud.toast(p.autopilot ? 'Autopilot on: your program fights by itself. Tab to take over.' : 'Autopilot off: you are in control.'); ZSfx.play('ui'); }
    else if(k === 'KeyT') cycleLock();
    else if(k === 'KeyG') interact();
    else if(k === 'KeyK'){ ZHud.toggleKernel(); ZSfx.play('ui'); }
  }
  function onKeyUp(e){ S.keys.delete(e.code); }
  // The game takes clicks anywhere on its layer except on the HUD's own controls.
  const onGame = e => S.root && S.root.contains(e.target) && !(e.target.closest && e.target.closest('button,input,select,textarea,a,label,[role="dialog"]'));
  function onMouseDown(e){
    if(!S.open || !onGame(e)) return;
    if(!S.playing || modal()) return;
    if(!locked()){ lockPointer(); return; }
    e.preventDefault();
    const p = S.player;
    if(!p || !p.alive) return;
    if(e.button === 0) ZCombat.press(S.sim, p, 1);
    else if(e.button === 2) S.rmb = true;
    else if(e.button === 1) cycleLock();
  }
  function onMouseUp(e){ if(e.button === 2) S.rmb = false; }
  function onMouseMove(e){
    if(!locked() || !active()) return;
    const k = .0021 * (S.settings.sens || 1), c = S.cam;
    if(!(S.player && S.player.lockTarget)) c.yaw = ZM.wrap(c.yaw - e.movementX * k);
    c.pitch = ZM.clamp(c.pitch + e.movementY * k * (S.settings.invertY ? -1 : 1), -.45, 1.15);
  }
  function onWheel(e){
    if(!S.open || !S.playing || modal() || !onGame(e)) return;
    e.preventDefault();
    S.cam.dist = ZM.clamp(S.cam.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 3.5, 18);
  }
  function onLockChange(){
    if(!S.open) return;
    if(!locked()){ S.unlockAt = performance.now(); S.keys.clear(); S.rmb = false; if(S.playing && !modal()) pause(); }
  }
  function pause(){
    if(modal()) return;
    if(document.pointerLockElement) document.exitPointerLock();
    ZHud.showPause({...S.settings, editLocked:editLock()});
    ZSfx.play('ui');
  }

  /* ---------- lock-on ---------- */
  const living = f => f && f.alive && !f.defeated && S.sim.fighters.includes(f);
  function cycleLock(){
    const p = S.player, c = S.cam, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const range = Math.max(30, (p.kit && p.kit.sensorRange) || 30) + 10;
    const list = S.sim.fighters.filter(f => f !== p && living(f) && ZCombat.hostile(p, f) && v3.distXZ(f.pos, p.pos) < range)
      .map(f => { const dx = f.pos[0] - p.pos[0], dz = f.pos[2] - p.pos[2], d = Math.hypot(dx, dz) || 1; return {f, d, dot:(dx * fx + dz * fz) / d}; })
      .filter(o => o.dot > -.2)
      .sort((a, b) => (b.dot - b.d / 60) - (a.dot - a.d / 60));
    if(!list.length){ if(p.lockTarget){ p.lockTarget = null; ZSfx.play('ui'); } else ZHud.toast('No enemy in sensor range to lock on to.'); return; }
    const i = list.findIndex(o => o.f === p.lockTarget);
    if(i >= 0 && list.length === 1){ p.lockTarget = null; ZSfx.play('ui'); return; }
    p.lockTarget = list[(i + 1) % list.length].f;
    ZSfx.play('lock');
  }

  /* ---------- stations and arenas ---------- */
  function champName(a){
    const k = PRESETS[a.champion] ? a.champion : a.fallback;
    return PRESETS[k] ? PRESETS[k].name : 'the champion';
  }
  function findInteraction(){
    const p = S.player;
    if(!p || !p.alive) return null;
    for(const st of S.world.stations){
      if(Math.hypot(p.pos[0] - st.x, p.pos[2] - st.z) > st.r) continue;
      if(p.engaged) return {kind:'busy', text:st.kind === 'compiler' ? 'The terminal is locked while you fight' : 'The repair bay is locked while you fight'};
      return st.kind === 'compiler' ? {kind:'compiler', st, key:'G', text:'Open the compiler: edit your program'} : {kind:'repair', st, key:'G', text:'Repair bay: restore your program and life'};
    }
    if(!S.duel) for(const a of S.world.arenas){
      if(Math.hypot(p.pos[0] - a.x, p.pos[2] - a.z) > a.r) continue;
      const ch = S.champs.get(a.id);
      if(!ch || !ch.fighter) return {kind:'busy', text:'The champion is recompiling. Come back soon.'};
      if(p.engaged) return {kind:'busy', text:'Shake off your attackers before you challenge the champion'};
      return {kind:'arena', a, key:'G', text:`${S.progress.conquered.includes(a.id) ? 'Rematch' : 'Challenge'} ${champName(a)}`};
    }
    return null;
  }
  function interact(){
    const it = S.interact;
    if(!it || !it.key) return;
    if(it.kind === 'compiler'){ ZSfx.play('ui'); openEditor(); }
    else if(it.kind === 'repair'){
      ZCombat.repair(S.sim, S.player);
      hudEvent({type:'repaired'});
      ZSfx.play('repair');
      burst(S.player.pos[0], S.player.pos[1] + 1.2, S.player.pos[2], ZM.hex('#cc6677'), 26, 4);
    }
    else if(it.kind === 'arena') challenge(it.a);
  }
  function manageChampions(){
    const p = S.player.pos;
    for(const a of S.world.arenas){
      let ch = S.champs.get(a.id);
      if(!ch){ ch = {fighter:null, respawnAt:0}; S.champs.set(a.id, ch); }
      const near = Math.hypot(p[0] - a.x, p[2] - a.z) < 260;
      if(near && !ch.fighter && S.time >= ch.respawnAt){
        const key = PRESETS[a.champion] ? a.champion : a.fallback;
        if(!PRESETS[key]) continue;
        const y = S.world.height(a.x, a.z);
        ch.fighter = ZCombat.createFighter({progName:PRESETS[key].name, source:toSource(PRESETS[key].make()), team:'champion', isPlayer:false,
          presetKey:key, tier:a.tier || 3, pos:[a.x, y, a.z], yaw:Math.atan2(S.world.spawn.x - a.x, S.world.spawn.z - a.z), home:[a.x, y, a.z]});
        ch.live = false;
      } else if(!near && ch.fighter && !ch.live){ S.rigs.delete(ch.fighter.id); ch.fighter = null; }
    }
  }
  function challenge(a){
    const ch = S.champs.get(a.id);
    if(!ch || !ch.fighter || S.duel) return;
    const f = ch.fighter;
    ch.live = true;
    ZCombat.add(S.sim, f);
    ZCombat.startDuel(S.sim, S.player, f, a);
    S.duel = {arena:a, champ:f, t0:S.time, warned:false};
    S.player.lockTarget = f;
    hudEvent({type:'arena-start', arena:a, champion:f});
    ZSfx.play('arena');
  }
  function endDuel(won){
    const d = S.duel;
    if(!d) return;
    S.duel = null;
    try{ ZCombat.endDuel(S.sim, d.arena.id); }catch(e){}
    const ch = S.champs.get(d.arena.id);
    if(won){
      if(!S.progress.conquered.includes(d.arena.id)) S.progress.conquered.push(d.arena.id);
      save();
      hudEvent({type:'arena-won', arena:d.arena});
      ZSfx.play('victory');
    } else {
      hudEvent({type:'arena-lost', arena:d.arena});
    }
    if(ch){
      // the champion leaves the ring and compiles again after a while
      if(ch.fighter) scheduleRemoval(ch.fighter, won ? 2.5 : 1.2);
      ch.fighter = null; ch.live = false; ch.respawnAt = S.time + (won ? 40 : 6);
    }
  }
  /* A duel keeps the card game's round limit, one round per kernel cycle: when time runs out, or when
     neither program has a move left that can hurt the other, more life wins (as at MAX_ROUNDS). Without
     it two programs that cannot finish each other decay to nothing inside the barrier and never get out. */
  const DUEL_TIME = MAX_ROUNDS * ZCombat.C.CYCLE;
  const canHurt = f => !!(f && f.kit && f.kit.limbs && f.kit.limbs.some(l => l.move === 1 || l.move === 3 || l.move === 4 || l.move === 7));
  function checkDuel(){
    const d = S.duel, P = S.player;
    if(!d || !P || !P.alive || !d.champ.alive || d.champ.defeated) return;   // deaths and yields end it through their events
    const left = DUEL_TIME - (S.time - d.t0), stuck = !canHurt(P) && !canHurt(d.champ);
    if(!d.warned && left <= 10 && !stuck){ d.warned = true; ZHud.toast('Ten seconds left in the duel: then more life wins.'); }
    if(left > 0 && !stuck) return;
    const a = Math.ceil(P.prog.life), b = Math.ceil(d.champ.prog.life);
    ZHud.toast(`${stuck ? 'Neither program can hurt the other any more' : 'Time is up'}: decided on life, ${a} to ${b}.`);
    endDuel(a > b);
  }

  /* ---------- wild specimens ---------- */
  function zoneState(z){
    let st = S.zones.get(z.id);
    if(!st){ st = {active:[], next:0}; S.zones.set(z.id, st); }
    return st;
  }
  function pickKey(table){
    const list = table.filter(t => PRESETS[t.key]);
    const tot = list.reduce((s, t) => s + (t.weight || 1), 0);
    let r = Math.random() * tot;
    for(const t of list){ r -= t.weight || 1; if(r <= 0) return t.key; }
    return list.length ? list[list.length - 1].key : null;
  }
  function manageSpawns(dt){
    if((S.spawnT -= dt) > 0) return;
    S.spawnT = .8;
    const w = S.world, p = S.player.pos, out = [0, 0];
    for(const z of w.zones){
      const st = zoneState(z);
      st.active = st.active.filter(f => S.sim.fighters.includes(f) && !f.defeated);
      const d = Math.hypot(z.x - p[0], z.z - p[2]);
      if(d > 430){
        for(const f of st.active) if(!f.engaged) removeFighter(f);
        st.active = st.active.filter(f => S.sim.fighters.includes(f));
        continue;
      }
      if(d > 330 || st.active.length >= (z.max || 2) || S.time < st.next) continue;
      for(let tries = 0; tries < 10; tries++){
        const a = Math.random() * ZM.TAU, r = Math.sqrt(Math.random()) * z.r, x = z.x + Math.cos(a) * r, zz = z.z + Math.sin(a) * r;
        if(Math.hypot(x - p[0], zz - p[2]) < 50) continue;
        if(Math.hypot(x - w.spawn.x, zz - w.spawn.z) < LAB_SAFE) continue;
        if(w.arenas.some(ar => Math.hypot(x - ar.x, zz - ar.z) < ar.r + 25)) continue;
        if(Math.abs(x) > w.size / 2 - 40 || Math.abs(zz) > w.size / 2 - 40) continue;
        w.collide(x, zz, 1.5, w.height(x, zz), out);
        if(Math.hypot(out[0] - x, out[1] - zz) > .01) continue;
        const key = pickKey(z.table || []);
        if(!key) break;
        const y = w.height(x, zz);
        const f = ZCombat.createFighter({progName:PRESETS[key].name, source:toSource(PRESETS[key].make()), team:'wild', isPlayer:false,
          presetKey:key, tier:z.tier || 1, pos:[x, y, zz], yaw:Math.random() * ZM.TAU, home:[x, y, zz]});
        ZCombat.add(S.sim, f);
        st.active.push(f);
        st.next = S.time + 5 + Math.random() * 7;
        break;
      }
    }
  }
  function removeFighter(f, now){
    if(!f) return;
    ZCombat.remove(S.sim, f);
    S.rigs.delete(f.id); S.lit.delete(f.id); S.litMaps.delete(f.id);
    for(const o of S.sim.fighters){ if(o.target === f) o.target = null; if(o.lockTarget === f) o.lockTarget = null; }
  }
  function scheduleRemoval(f, delay){ if(f && !S.removals.some(r => r.f === f)) S.removals.push({f, at:S.time + delay}); }

  /* ---------- events: HUD, sound, effects, game flow ---------- */
  function hudEvent(e){ try{ ZHud.event(e); }catch(err){ console.error(err); } }
  function sfxAt(name, pos, vol = 1){
    if(!pos){ ZSfx.play(name, {vol}); return; }
    const c = S.cam, dx = pos[0] - c.eye[0], dz = pos[2] - c.eye[2], d = Math.hypot(dx, pos[1] - c.eye[1], dz);
    if(d > 70) return;
    const rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw);
    ZSfx.play(name, {vol:vol * ZM.clamp(1.4 - d / 50, .08, 1), pan:ZM.clamp((dx * rx + dz * rz) / Math.max(d, 1), -1, 1) * .8});
  }
  // height runs from the feet to the top of the skull, hover gap included (ZBody.measure)
  const chest = f => [f.pos[0], f.pos[1] + (f.height || 2) * .55, f.pos[2]];
  function handle(e){
    const P = S.player, who = e.who;
    hudEvent(e);
    switch(e.type){
      case 'cast':
        if(e.move === 1) sfxAt('swing', who && who.pos, .7);
        else if(e.move === 3) sfxAt('feint', who && who.pos);
        else if(e.move === 7) sfxAt('drain', who && who.pos, .8);
        if(e.sync && who === P) ZSfx.play('sync', {vol:.5});
        break;
      case 'hit': {
        const pos = [e.x, e.y, e.z], col = ZM.hex((MOVES[e.move] || MOVES[1]).color);
        const heavy = e.dmg >= 10;
        if(e.blocked){ sfxAt('guard', pos); burst(e.x, e.y, e.z, ZM.hex('#5b9ec2'), 10, 3); }
        else { sfxAt(e.kind === 'drain' ? 'drainHit' : heavy ? 'hitHeavy' : 'hit', pos); burst(e.x, e.y, e.z, col, heavy ? 22 : 12, heavy ? 6 : 4); }
        S.fx.push({kind:'ring', x:e.x, y:e.y, z:e.z, r0:.2, r1:heavy ? 2.6 : 1.6, t:0, life:.35, col});
        if(e.to === P || e.from === P) S.cam.shake = Math.min(1, S.cam.shake + (e.to === P ? .35 : .15) + (heavy ? .3 : 0));
        break;
      }
      case 'counter': {
        sfxAt('counter', who && who.pos);
        if(who){ const c = chest(who); S.fx.push({kind:'ring', x:c[0], y:c[1], z:c[2], r0:.5, r1:3.2, t:0, life:.4, col:ZM.hex('#d18352')}); }
        break;
      }
      case 'whiff': sfxAt(e.move === 3 ? 'read' : 'whiff', who && who.pos, .7); break;
      case 'heal':
        // drone and heartbeat trickles come every cycle; only real heals get the chime and motes
        if(who && e.source !== 'drone' && e.source !== 'heartbeat'){ sfxAt('heal', who.pos, .7); rise(who, ZM.hex('#67c97a'), 10); }
        break;
      case 'focus': if(who === P) ZSfx.play('focus', {vol:.35}); if(who) rise(who, ZM.hex('#5ab8a8'), 3); break;
      case 'reflex': sfxAt('reflex', who && who.pos); break;
      case 'stagger': if(who === P) S.cam.shake = Math.min(1, S.cam.shake + .4); break;
      case 'kernel':
        if(who){
          const ids = e.traceIds || (e.trace || []).map(i => who.prog.cards[i] && who.prog.cards[i].id).filter(x => x != null);
          S.lit.set(who.id, {t0:S.time, ids});
          if(who === P) ZSfx.play('kernel', {vol:.25});
        }
        break;
      case 'decay':
        if(who && (who === P || v3.distXZ(who.pos, P.pos) < 40)){
          const mut = (e.list || []).some(x => x.type === 'mut');
          sfxAt(mut ? 'mutate' : 'decay', who.pos, who === P ? .7 : .4);
          const c = chest(who);
          burst(c[0], c[1], c[2], ZM.hex('#b8e038'), 6, 2);
        }
        break;
      case 'crumble': {
        const rig = who && S.rigs.get(who.id);
        if(rig && rig.rig){
          let pieces = [];
          try{ pieces = ZBody.detach(rig.rig, who, e.cardIds || []) || []; }catch(err){ console.error(err); }
          pieces.forEach(p => addDebris(p, who, 2.5));
        }
        sfxAt('crumble', who && who.pos);
        break;
      }
      case 'death': {
        if(who){
          // The body collapses first (ZBody draws a dead fighter sinking and dimming), then bursts apart.
          S.dying.set(who.id, {f:who, t:S.time});
          S.fx.push({kind:'ring', x:who.pos[0], y:who.pos[1] + .2, z:who.pos[2], r0:.5, r1:4, t:0, life:.6, col:ZM.hex('#e05a47')});
          sfxAt('death', who.pos);
        }
        if(who === P){
          S.deadT = 0;
          S.death = {reason:e.reason || 'reduced to 0 life', by:e.by || null};
          ZSfx.play('defeat');
          if(S.duel) endDuel(false);
        } else if(who){
          if(e.by === P || (who.target === P) || who.duel) S.progress.defeated++;
          if(S.duel && S.duel.champ === who) endDuel(true);
          scheduleRemoval(who, 1.5);
          save();
        }
        break;
      }
      case 'yield':
        if(who === P){
          // An escape: combat has already pulled you back to the Lab with half your life (the yield rule).
          if(S.duel) endDuel(false);
          P.lockTarget = null;
          S.cam.target = [P.pos[0], P.pos[1] + (P.height || 2) * .92 + .3, P.pos[2]];
          burst(P.pos[0], P.pos[1] + 1, P.pos[2], ZM.hex('#93968a'), 24, 5);
          ZSfx.play('yield');
        } else if(who){
          sfxAt('yield', who.pos);
          if(S.duel && S.duel.champ === who) endDuel(true);
          else S.progress.defeated++;
          scheduleRemoval(who, 3);
          save();
        }
        break;
      case 'despawn': if(who && who !== P) removeFighter(who); break;   // a surrendered specimen walked off
    }
  }
  // Collapsed bodies burst into their parts.
  function stepDying(){
    for(const [id, d] of S.dying){
      if(S.time - d.t < .9) continue;
      S.dying.delete(id);
      const f = d.f, rig = S.rigs.get(id);
      if(rig && rig.rig){
        let pieces = [];
        try{ pieces = ZBody.detach(rig.rig, f, f.prog.cards.map(c => c.id)) || []; }catch(err){ console.error(err); }
        pieces.forEach(p => addDebris(p, f, 5));
      }
      const c = chest(f);
      burst(c[0], c[1], c[2], ZM.hex('#e59a24'), 40, 8);
      S.fx.push({kind:'ring', x:f.pos[0], y:f.pos[1] + .2, z:f.pos[2], r0:.5, r1:7, t:0, life:.7, col:ZM.hex('#e59a24')});
      sfxAt('crumble', f.pos, 1);
      if(f === S.player || v3.distXZ(f.pos, S.player.pos) < 12) S.cam.shake = Math.min(1, S.cam.shake + .35);
    }
  }

  /* ---------- effects: sparks, rising motes, rings, debris ---------- */
  function burst(x, y, z, col, n, speed){
    for(let i = 0; i < n; i++){
      const a = Math.random() * ZM.TAU, b = Math.random() * 2 - 1, s = speed * (.4 + Math.random() * .8);
      const h = Math.sqrt(1 - b * b);
      S.fx.push({kind:'spark', x, y, z, vx:Math.cos(a) * h * s, vy:b * s + speed * .3, vz:Math.sin(a) * h * s, t:0, life:.35 + Math.random() * .4, size:.12 + Math.random() * .16, col});
    }
  }
  function rise(f, col, n){
    const c = chest(f);
    for(let i = 0; i < n; i++){
      const a = Math.random() * ZM.TAU, r = (f.radius || 1) * (.6 + Math.random() * .6);
      S.fx.push({kind:'mote', x:c[0] + Math.cos(a) * r, y:c[1] - .6 + Math.random(), z:c[2] + Math.sin(a) * r, vx:0, vy:1.2 + Math.random(), vz:0, t:0, life:.8 + Math.random() * .5, size:.18, col});
    }
  }
  function addDebris(p, f, kick){
    if(!p || !p.m) return;
    const m = Float32Array.from(p.m), c = chest(f);
    const pos = [m[12], m[13], m[14]];
    m[12] = m[13] = m[14] = 0;                               // keep only the piece's own rotation and scale
    let dx = pos[0] - c[0], dz = pos[2] - c[2];
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const ax = [Math.random() - .5, Math.random() - .5, Math.random() - .5], al = Math.hypot(...ax) || 1;
    S.debris.push({mesh:p.mesh, base:m, pos, vel:[dx * kick * (.4 + Math.random() * .8), kick * (.5 + Math.random() * .7), dz * kick * (.4 + Math.random() * .8)],
      axis:ax.map(v => v / al), ang:0, spin:(Math.random() * 2 - 1) * 9, color:p.color || [.3, .3, .3], emissive:p.emissive || 0, t:0, life:5 + Math.random() * 2});
    if(S.debris.length > 420) S.debris.splice(0, S.debris.length - 420);
  }
  const RM = m4.create(), DM = m4.create();
  function axisAngle(o, ax, a){
    const [x, y, z] = ax, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    o[0] = t * x * x + c; o[1] = t * x * y + s * z; o[2] = t * x * z - s * y; o[3] = 0;
    o[4] = t * x * y - s * z; o[5] = t * y * y + c; o[6] = t * y * z + s * x; o[7] = 0;
    o[8] = t * x * z + s * y; o[9] = t * y * z - s * x; o[10] = t * z * z + c; o[11] = 0;
    o[12] = 0; o[13] = 0; o[14] = 0; o[15] = 1;
    return o;
  }
  function stepEffects(dt, dl){
    const w = S.world;
    for(let i = S.debris.length - 1; i >= 0; i--){
      const d = S.debris[i];
      d.t += dt;
      if(d.t > d.life){ S.debris.splice(i, 1); continue; }
      d.vel[1] -= 18 * dt;
      d.pos[0] += d.vel[0] * dt; d.pos[1] += d.vel[1] * dt; d.pos[2] += d.vel[2] * dt;
      const gy = w.height(d.pos[0], d.pos[2]) + .08;
      if(d.pos[1] < gy){ d.pos[1] = gy; d.vel[1] = Math.abs(d.vel[1]) * .32; d.vel[0] *= .6; d.vel[2] *= .6; d.spin *= .55; }
      d.ang += d.spin * dt;
      const sink = d.t > d.life - 1.2 ? (d.t - (d.life - 1.2)) / 1.2 : 0;   // the last second: sink into the ground
      axisAngle(RM, d.axis, d.ang);
      m4.mul(DM, RM, d.base);
      DM[12] = d.pos[0]; DM[13] = d.pos[1] - sink * .6; DM[14] = d.pos[2];
      const glow = d.emissive * Math.max(0, 1 - d.t / 1.5);
      dl.mesh(d.mesh, DM, d.color[0] * .7, d.color[1] * .7, d.color[2] * .7, glow, 0, 0);
    }
    for(let i = S.fx.length - 1; i >= 0; i--){
      const f = S.fx[i];
      f.t += dt;
      if(f.t > f.life){ S.fx.splice(i, 1); continue; }
      const k = f.t / f.life, c = f.col;
      if(f.kind === 'spark' || f.kind === 'mote'){
        if(f.kind === 'spark') f.vy -= 9 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
        const a = 1 - k;
        dl.glow(f.x, f.y, f.z, f.size * (f.kind === 'mote' ? 1 : 1.4 - k), c[0] * 4, c[1] * 4, c[2] * 4, a);
      } else if(f.kind === 'ring'){
        const r = ZM.lerp(f.r0, f.r1, 1 - (1 - k) * (1 - k));
        dl.ring(f.x, f.y, f.z, r, .25 + r * .08, c[0] * 3, c[1] * 3, c[2] * 3, 1 - k);
      }
    }
    if(S.fx.length > 900) S.fx.splice(0, S.fx.length - 900);
  }

  /* ---------- per-frame simulation glue ---------- */
  function playerControl(dt){
    const p = S.player, c = S.cam;
    if(!p) return;
    const k = S.keys, act = active() && p.alive;
    const fw = (act && k.has('KeyW') ? 1 : 0) - (act && k.has('KeyS') ? 1 : 0);
    const st = (act && k.has('KeyD') ? 1 : 0) - (act && k.has('KeyA') ? 1 : 0);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw);
    let mx = fx * fw + rx * st, mz = fz * fw + rz * st;
    const l = Math.hypot(mx, mz);
    if(l > 1){ mx /= l; mz /= l; }
    const ctrl = p.ctrl;
    ctrl.mx = mx; ctrl.mz = mz;
    ctrl.sprint = act && (k.has('ShiftLeft') || k.has('ShiftRight'));
    ctrl.aimYaw = c.yaw;
    ctrl.aimPitch = -c.pitch + .18;
    ctrl.guard = act && S.rmb;
    ctrl.focus = act && k.has('KeyF');
    if(!act) ctrl.jump = false;
    if(p.lockTarget && (!living(p.lockTarget) || v3.distXZ(p.lockTarget.pos, p.pos) > Math.max(40, (p.kit && p.kit.sensorRange) || 30) + 20)) p.lockTarget = null;
    // footsteps and landings
    const speed = Math.hypot(p.vel[0], p.vel[2]);
    if(p.onGround && speed > 1.5){ S.stepT -= dt * speed; if(S.stepT <= 0){ S.stepT = 2.6; ZSfx.play('step', {vol:.18}); } }
    if(p.onGround && !S.wasGround && p.vel[1] <= 0) ZSfx.play('land', {vol:.4});
    if(!p.onGround && S.wasGround && p.vel[1] > 2) ZSfx.play('jump', {vol:.4});
    S.wasGround = p.onGround;
  }

  function updateCamera(dt){
    const p = S.player, c = S.cam, w = S.world;
    if(!p) return;
    // Locked on: swing a little off the line to the foe (more when it is close) so it shows past your
    // shoulder instead of behind your own body, and frame the two of you together.
    const lock = p.lockTarget && living(p.lockTarget) ? p.lockTarget : null;
    let sep = 0;
    if(lock){
      sep = v3.distXZ(lock.pos, p.pos);
      // (a larger yaw turns the view left, which moves the foe right of your creature)
      const want = ZM.yawOf(lock.pos[0] - p.pos[0], lock.pos[2] - p.pos[2]) + .34 * (1 - ZM.smooth(4, 22, sep));
      c.yaw = ZM.dampAngle(c.yaw, want, 6, dt);
      const dy = (lock.pos[1] + (lock.height || 2) * .5) - (p.pos[1] + (p.height || 2) * .7), dd = Math.max(3, sep);
      c.pitch = ZM.damp(c.pitch, ZM.clamp(.34 - Math.atan2(dy, dd) * .5, -.15, .75), 3, dt);
    }
    const sprint = p.ctrl && p.ctrl.sprint && Math.hypot(p.vel[0], p.vel[2]) > 7;
    c.fov = ZM.damp(c.fov, sprint ? 1.1 : 1, 4, dt);
    // Over the right shoulder, a little above the head: the creature sits left of centre and lower,
    // so whatever it faces stays in view behind the crosshair.
    const rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw), h = p.height || 2, side = 1.05 + h * .2;
    let tx = p.pos[0] + rx * side, ty = p.pos[1] + h * 1.02 + .45, tz = p.pos[2] + rz * side;
    if(lock){                                              // aim a third of the way toward the foe
      const k = .33 * ZM.smooth(1, 6, sep);
      tx = ZM.lerp(tx, lock.pos[0], k); tz = ZM.lerp(tz, lock.pos[2], k);
      ty = ZM.lerp(ty, lock.pos[1] + (lock.height || 2) * .7, k);
    }
    c.target[0] = ZM.damp(c.target[0], tx, 16, dt);
    c.target[1] = ZM.damp(c.target[1], ty, 9, dt);
    c.target[2] = ZM.damp(c.target[2], tz, 16, dt);
    const dist = c.dist + h * .55 + Math.min(sep, 14) * .3, cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    let ex = c.target[0] - Math.sin(c.yaw) * cp * dist, ey = c.target[1] + sp * dist, ez = c.target[2] - Math.cos(c.yaw) * cp * dist;
    const hit = w.groundRay(c.target[0], c.target[1], c.target[2], ex, ey, ez);
    if(hit < 1){ const k = Math.max(.12, hit - .06); ex = ZM.lerp(c.target[0], ex, k); ey = ZM.lerp(c.target[1], ey, k); ez = ZM.lerp(c.target[2], ez, k); }
    ey = Math.max(ey, w.height(ex, ez) + .6);
    if(c.shake > 0){
      const s = c.shake * c.shake * .22;
      ex += (Math.random() - .5) * s; ey += (Math.random() - .5) * s; ez += (Math.random() - .5) * s;
      c.shake = Math.max(0, c.shake - dt * 2.8);
    }
    c.eye[0] = ex; c.eye[1] = ey; c.eye[2] = ez;
  }

  // Kernel highlights: each line of the last trace flares in turn, then fades.
  function litFor(f){
    let m = S.litMaps.get(f.id);
    if(!m){ m = new Map(); S.litMaps.set(f.id, m); }
    m.clear();
    const q = S.lit.get(f.id);
    if(q){
      const k = (S.time - q.t0) / .07;
      for(let i = 0; i < q.ids.length; i++){ const age = k - i; if(age >= 0 && age < 5) m.set(q.ids[i], Math.max(m.get(q.ids[i]) || 0, 1 - age / 5)); }
      if(k > q.ids.length + 6) S.lit.delete(f.id);
    }
    return m;
  }
  function rigFor(f){
    let r = S.rigs.get(f.id);
    if(!r || r.version !== f.cardsVersion){
      try{ r = {rig:ZBody.build(f.prog.cards, {team:f.team}), version:f.cardsVersion}; }
      catch(e){ console.error(e); r = {rig:null, version:f.cardsVersion}; }
      S.rigs.set(f.id, r);
    }
    return r.rig;
  }
  const VIEW = {t:0, dt:0, lit:null, primedId:null, team:'wild'};
  function drawFighter(f, dl, dt){
    if(!f.alive && !S.dying.has(f.id)) return;            // once a body has burst, its debris is all that is left
    const c = S.cam;
    const dx = f.pos[0] - c.eye[0], dz = f.pos[2] - c.eye[2], d2 = dx * dx + dz * dz;
    if(d2 > 260 * 260) return;
    if(d2 > 400 && (dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) < -12) return;   // well behind the camera
    const rig = rigFor(f);
    if(!rig) return;
    VIEW.t = S.time; VIEW.dt = dt; VIEW.lit = litFor(f); VIEW.primedId = f.intent ? f.intent.cardId : null; VIEW.team = f.team;
    try{ ZBody.draw(rig, f, VIEW, dl); }catch(e){ console.error(e); }
  }

  const AMBER = ZM.hex('#e59a24'), ISO = ZM.hex('#b8e038'), STEEL = ZM.hex('#5b9ec2'), ROSE = ZM.hex('#cc6677');
  function drawWorldMarkers(dl){
    const t = S.time, P = S.player;
    // halos on beacons and tower lights, so landmarks read from across the map
    const glows = S.world.glows || [];
    for(let i = 0; i < glows.length; i++){
      const g = glows[i], p = g.pulse || 0;
      dl.glow(g.x, g.y, g.z, g.size, g.color[0], g.color[1], g.color[2], 1 - p * .5 + p * .5 * Math.sin(t * 2.2 + i));
    }
    // lock-on marker
    if(P && P.lockTarget && living(P.lockTarget)){
      const f = P.lockTarget;
      dl.ring(f.pos[0], f.pos[1] + .06, f.pos[2], (f.radius || 1) + .55, .16, AMBER[0] * 3, AMBER[1] * 3, AMBER[2] * 3, .9);
      const top = f.pos[1] + (f.height || 2) + .6 + Math.sin(t * 4) * .08;
      dl.glow(f.pos[0], top, f.pos[2], .35, AMBER[0] * 5, AMBER[1] * 5, AMBER[2] * 5, 1);
    }
    // arena barrier while a duel runs
    if(S.duel){
      const a = S.duel.arena, y = S.world.height(a.x, a.z);
      for(let k = 0; k < 3; k++) dl.ring(a.x, y + .15 + k * 1.6, a.z, a.r, .35 - k * .08, ISO[0] * 2.2, ISO[1] * 2.2, ISO[2] * 2.2, .85 - k * .25 + Math.sin(t * 3 + k) * .1);
      for(let k = 0; k < 24; k++){
        const ang = k / 24 * ZM.TAU + t * .15, x = a.x + Math.cos(ang) * a.r, z = a.z + Math.sin(ang) * a.r;
        dl.beam(x, y, z, x, y + 4.5, z, .18, ISO[0] * 1.5, ISO[1] * 1.5, ISO[2] * 1.5, .5);
      }
    }
    // the station you can use, and arena rings in reach
    if(S.interact && S.interact.st){
      const st = S.interact.st, y = S.world.height(st.x, st.z), col = st.kind === 'repair' ? ROSE : STEEL;
      dl.ring(st.x, y + .1, st.z, st.r * .5 + Math.sin(t * 3) * .15, .2, col[0] * 3, col[1] * 3, col[2] * 3, .8);
    }
    if(P && !S.duel) for(const a of S.world.arenas){
      const d = Math.hypot(P.pos[0] - a.x, P.pos[2] - a.z);
      if(d > 90) continue;
      const won = S.progress.conquered.includes(a.id), col = won ? ISO : AMBER, y = S.world.height(a.x, a.z);
      dl.ring(a.x, y + .12, a.z, a.r, .3, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, (d < a.r ? .9 : .45) + Math.sin(t * 2) * .1);
    }
    // drain needles in flight
    for(const p of S.sim.projectiles){
      if(p.dead) continue;
      const c = p.color || ROSE;
      dl.glow(p.pos[0], p.pos[1], p.pos[2], .55, c[0] * 6, c[1] * 6, c[2] * 6, 1);
      dl.beam(p.pos[0], p.pos[1], p.pos[2], p.pos[0] - p.vel[0] * .07, p.pos[1] - p.vel[1] * .07, p.pos[2] - p.vel[2] * .07, .22, c[0] * 3, c[1] * 3, c[2] * 3, .8);
    }
  }

  // The Lab sits where the biomes meet, so biomeAt() names one of them there; it gets its own banner.
  const LAB_BIOME = {id:'lab', name:'The Lab', blurb:'Compiler terminal and repair bay. Wild specimens never come this close.'};
  function trackBiome(dt){
    const p = S.player, lab = S.world.lab;
    if(!p) return;
    const atLab = lab && Math.hypot(p.pos[0] - lab.x, p.pos[2] - lab.z) < lab.r + 15;
    const b = atLab ? LAB_BIOME : S.world.biomeAt(p.pos[0], p.pos[2]);
    if(!b) return;
    if(b.id === S.biome){ S.biomeT = 0; return; }
    S.biomeT += dt;
    if(S.biome === null || S.biomeT > 1.2){ S.biome = b.id; S.biomeT = 0; hudEvent({type:'zone-enter', biome:b}); }
  }

  /* ---------- the frame ---------- */
  function frame(now){
    S.raf = requestAnimationFrame(frame);
    tick(now, true);
  }
  // One step of the game; `draw` false skips the 3D and HUD work (advance() uses it for its inner steps).
  function tick(now, draw){
    if(!S.R) return;                                       // the graphics device was lost; the next entry boots a new one
    const raw = Math.min(.1, Math.max(0, (now - (S.last || now)) / 1000));
    S.last = now;
    if(raw > 0) S.fps = ZM.lerp(S.fps, 1 / raw, .05);
    const running = S.playing && !modal();
    const dt = running ? Math.min(raw, .05) : 0;
    const dl = S.R.dl;
    try{
      if(running){
        S.time += dt;
        playerControl(dt);
        ZCombat.update(S.sim, dt);
        const evs = S.sim.events.splice(0, S.sim.events.length);
        for(const e of evs) handle(e);
        for(let i = S.removals.length - 1; i >= 0; i--) if(S.time >= S.removals[i].at){ removeFighter(S.removals[i].f); S.removals.splice(i, 1); }
        stepDying();
        checkDuel();
        manageSpawns(dt);
        manageChampions();
        trackBiome(dt);
        S.interact = findInteraction();
        if(S.deadT >= 0){
          S.deadT += dt;
          if(S.deadT > 1.6 && modal() !== 'death'){
            if(document.pointerLockElement) document.exitPointerLock();
            const P = S.player, d = S.death || {};
            ZHud.showDeath({reason:d.reason || 'reduced to 0 life', by:d.by || null, stats:{...P.stats, ...P.prog.st}});
          }
        }
      } else if(S.player && S.player.ctrl){
        S.player.ctrl.jump = false;
      }
      updateCamera(running ? dt : 0);
      if(!draw){ stepEffects(dt, dl); dl.reset(); return; }
      // draw
      for(const f of S.sim.fighters) drawFighter(f, dl, dt);
      for(const ch of S.champs.values()) if(ch.fighter && !ch.live) drawFighter(ch.fighter, dl, dt);
      drawWorldMarkers(dl);
      stepEffects(dt, dl);
      const c = S.cam;
      S.R.render({eye:c.eye, target:[c.target[0] + Math.sin(c.yaw) * .01, c.target[1], c.target[2] + Math.cos(c.yaw) * .01], fov:c.fov, near:.1, far:1300},
                 {time:S.time, sunDir:SUN, shadowCenter:S.player ? S.player.pos : c.target});
      S.hint.hidden = !(S.playing && !modal() && !locked());
      const P = S.player;
      ZHud.update({
        player:P, target:P ? (P.lockTarget && living(P.lockTarget) ? P.lockTarget : (P.target && living(P.target) ? P.target : null)) : null,
        fighters:S.sim.fighters, world:S.world, project:S.R.project, camYaw:c.yaw, time:S.time, fps:S.fps,
        prompt:S.interact ? {key:S.interact.key || '', text:S.interact.text} : null,
        arena:S.duel ? {name:S.duel.arena.name, champion:S.duel.champ.progName, tier:S.duel.arena.tier} : null,
        progress:{conquered:S.progress.conquered, total:S.world.arenas.length, defeated:S.progress.defeated},
        locked:!!(P && P.lockTarget),
      });
    }catch(e){
      console.error(e);
      if(S.R) S.R.dl.reset();
    }
  }
  function startLoop(){ if(!S.raf){ S.last = 0; S.raf = requestAnimationFrame(frame); } }
  function stopLoop(){ if(S.raf) cancelAnimationFrame(S.raf); S.raf = 0; }
  // Plays `seconds` of the game at once, drawing only the last frame: for test pages, and for
  // browsers that hold back animation frames in a background tab.
  function advance(seconds, fps = 60){
    if(!S.R || !S.sim || !S.open) return;
    let t = S.last || performance.now();
    const n = Math.max(1, Math.round(seconds * fps));
    for(let i = 0; i < n; i++){ t += 1000 / fps; tick(t, i === n - 1); }
  }

  /* ---------- wiring ---------- */
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('wheel', onWheel, {passive:false});
  window.addEventListener('blur', () => { S.keys.clear(); S.rmb = false; });
  document.addEventListener('pointerlockchange', onLockChange);
  document.addEventListener('visibilitychange', () => { if(document.hidden && S.open && S.playing && !modal()) pause(); });

  SCREENS.zone = () => `${topbar()}<main class="page"><div class="card empty-state">${icon('globe')}<h3>The Zone is open</h3><p>Your fighter is out in the Zone.</p></div></main>`;
  Object.assign(ACT, {
    zone: () => { enter(); return true; },
  });
  // The compiler terminal opens the editor with "Deploy to the Zone"; deploying or going back returns here.
  // Deploying hands the Zone the program in the terminal's editor; Back returns to the fighter as it was
  // (its edits are saved like any editor's, so the next entry still picks them up).
  wrapAct('start', (b, base) => { if(G.returnTo === 'zone'){ G.returnTo = null; enter(toSource(G.builds[0] || [])); return true; } return base(b); });
  wrapAct('build-back', (b, base) => { if(G.returnTo === 'zone'){ G.returnTo = null; enter(S.player ? S.player.source : null); return true; } return base(b); });
  // Leaving the terminal for another mode drops the way back. How to play is not leaving: its Back returns to the terminal.
  for(const k of ['home', 'arena', 'bots', 'quick', 'pvp', 'online', 'lab']) if(ACT[k]) wrapAct(k, (b, base) => { if(G.returnTo === 'zone') G.returnTo = null; return base(b); });
  if(location.hash === '#zone') setTimeout(() => enter(), 0);

  return {enter, exit, advance, get state(){ return S; }};
})();
