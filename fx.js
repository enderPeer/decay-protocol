/* ============================================================
   FX — sound and play effects. The sounds were generated on the
   GPU cluster with MOSS-SoundEffect v2.0 (cluster/gen-sfx.py);
   the battle backdrop and hero loops with Wan2.2 (gen-loop.py).
   Everything here is optional: if audio or canvas is missing,
   the game plays exactly the same, just quieter.
   ============================================================ */
const FX = (() => {
  const KEY = 'decay-protocol-sound';
  const SOUNDS = ['click', 'tick', 'round', 'strike', 'guard', 'feint', 'counter', 'focus', 'heal', 'drain',
                  'yield', 'stall', 'mutate', 'decay', 'crumble', 'repair', 'victory', 'defeat', 'ambient',
                  'print', 'create', 'hatch', 'detach', 'servo'];             // the last five belong to the creature
  const VOL = {tick:.22, click:.4, round:.45, decay:.5, mutate:.55, repair:.6, crumble:.7, ambient:.55, victory:.8, defeat:.8,
               print:.35, create:.75, hatch:.6, detach:.55, servo:.4};
  const GAP = {tick:28, click:60, print:140};          // ms between two plays of the same sound
  const MOVE_SOUND = ['stall', 'strike', 'guard', 'feint', 'counter', 'focus', 'heal', 'drain', 'yield'];
  let on = true;
  try{ on = localStorage.getItem(KEY) !== 'off'; }catch(e){}
  const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- sound ---------- */
  let ctx = null, master = null, sfxBus = null, ambBus = null, amb = null, wantAmbient = false;
  const buffers = {}, loading = {}, last = {};
  function unlock(){                     // browsers only allow audio after a click or key press
    if(ctx){ if(ctx.state === 'suspended') ctx.resume(); return; }
    if(!on) return;                      // muted: download nothing; toggle() unlocks again when sound is turned on
    const AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? 1 : 0; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    ambBus = ctx.createGain(); ambBus.gain.value = 0; ambBus.connect(master);
    SOUNDS.forEach(load);
  }
  function load(n){
    if(!loading[n]) loading[n] = fetch(asset(`sfx/${n}.mp3`)).then(r => r.ok ? r.arrayBuffer() : Promise.reject())
      .then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no)))
      .then(buf => { buffers[n] = {buf, ...edges(buf)}; if(n === 'ambient') ambient(wantAmbient); })
      .catch(() => {});
    return loading[n];
  }
  /* MP3s carry a little encoder padding: start at the first real sample, loop up to the last one. */
  function edges(buf){
    const d = buf.getChannelData(0); let a = 0, b = d.length - 1;
    while(a < d.length && Math.abs(d[a]) < 1e-3) a++;
    while(b > a && Math.abs(d[b]) < 1e-4) b--;
    return {start:Math.max(0, a / buf.sampleRate - .002), end:(b + 1) / buf.sampleRate};
  }
  function play(n, {vol = 1, rate = 1, delay = 0, key = n} = {}){
    if(!on || !ctx || ctx.state !== 'running' || !buffers[n]) return;
    const now = performance.now();
    if(now - (last[key] || 0) < (GAP[n] || 90)) return;   // auto-play at full speed must not turn into a buzz
    last[key] = now;
    const b = buffers[n], src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b.buf; src.playbackRate.value = rate;
    g.gain.value = vol * (VOL[n] ?? .75);
    src.connect(g); g.connect(sfxBus);
    src.start(ctx.currentTime + delay, b.start);
  }
  function ambient(want){
    wantAmbient = want;
    if(!ctx || !buffers.ambient) return;
    const t = ctx.currentTime;
    if(want && !amb){
      const b = buffers.ambient;
      amb = ctx.createBufferSource(); amb.buffer = b.buf; amb.loop = true;
      amb.loopStart = b.start; amb.loopEnd = b.end;
      amb.connect(ambBus); amb.start(t, b.start);
    }
    ambBus.gain.cancelScheduledValues(t);
    ambBus.gain.setTargetAtTime(want ? VOL.ambient : 0, t, want ? .8 : .3);
  }
  function toggle(){
    on = !on;
    try{ localStorage.setItem(KEY, on ? 'on' : 'off'); }catch(e){}
    unlock();
    if(master) master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, .05);
    if(on && ctx) setTimeout(() => load('click').then(() => play('click')), 30);   // after a muted start the sounds are still on their way
  }

  /* ---------- particles on a canvas above the page ---------- */
  let cv = null, cx = null, parts = [], raf = 0;
  function canvas(){
    if(cv) return true;
    cv = document.createElement('canvas'); cv.id = 'fx-canvas'; cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    cx = cv.getContext('2d');
    return !!cx;
  }
  function size(){
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if(cv.width !== Math.round(innerWidth * dpr) || cv.height !== Math.round(innerHeight * dpr)){
      cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
    }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const rand = (a, b) => a + Math.random() * (b - a);
  /* kinds: spark (fast streaks, gravity), ember (slow, rising), dust (falls), ring (one expanding outline) */
  function burst(el, color, kind = 'spark', n = 18){
    if(calm() || !el || !canvas()) return;
    const r = el.getBoundingClientRect();
    if(!r.width || r.bottom < 0 || r.top > innerHeight) return;
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
    if(kind === 'ring'){ parts.push({kind, x:x0, y:y0, r:Math.min(r.width, r.height) * .3, life:0, max:28, color}); }
    else for(let i = 0; i < n; i++){
      const a = kind === 'ember' ? rand(-Math.PI * .8, -Math.PI * .2) : kind === 'dust' ? rand(0, Math.PI) : rand(0, Math.PI * 2);
      const v = kind === 'spark' ? rand(2.5, 7) : kind === 'ember' ? rand(.4, 1.6) : rand(.3, 1.4);
      parts.push({kind, color, life:0, max:kind === 'spark' ? rand(16, 30) : rand(40, 75),
        x:kind === 'dust' ? rand(r.left, r.right) : x0 + rand(-r.width, r.width) * .18,
        y:kind === 'dust' ? rand(r.top, r.bottom) : y0 + rand(-r.height, r.height) * .18,
        vx:Math.cos(a) * v, vy:Math.sin(a) * v, s:kind === 'spark' ? rand(1, 2) : rand(1.5, 3)});
    }
    if(parts.length > 400) parts.splice(0, parts.length - 400);
    if(!raf) raf = requestAnimationFrame(step);
  }
  function step(){
    size();
    cx.clearRect(0, 0, innerWidth, innerHeight);
    cx.globalCompositeOperation = 'lighter';
    parts = parts.filter(p => ++p.life < p.max);
    for(const p of parts){
      const k = 1 - p.life / p.max;
      cx.globalAlpha = Math.max(0, k);
      cx.strokeStyle = cx.fillStyle = p.color;
      if(p.kind === 'ring'){
        cx.lineWidth = 2; cx.beginPath(); cx.arc(p.x, p.y, p.r + p.life * 2.4, 0, Math.PI * 2); cx.stroke(); continue;
      }
      if(p.kind === 'spark'){
        cx.lineWidth = p.s; cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); cx.stroke();
        p.vy += .18; p.vx *= .97;
      } else {
        cx.fillRect(p.x, p.y, p.s, p.s);
        if(p.kind === 'ember'){ p.vx += rand(-.05, .05); p.vy -= .01; } else p.vy += .05;
      }
      p.x += p.vx; p.y += p.vy;
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
    raf = parts.length ? requestAnimationFrame(step) : 0;
    if(!raf) cx.clearRect(0, 0, innerWidth, innerHeight);
  }
  function pulse(el, cls, ms = 650){
    if(!el || calm()) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  }

  /* ---------- the battle backdrop: an animated lab wall behind the fight ---------- */
  let backdrop = null;
  const sceneHooks = [];                   // other modules that need a look after each redraw (creature.js's chamber loop)
  function scene(screen){
    const want = screen === 'battle';
    ambient(want && on && !(typeof G !== 'undefined' && G.over));   // end() faded it out: redraws of a finished game must not bring it back
    sceneHooks.forEach(f => { try{ f(screen); }catch(e){} });
    if(!backdrop) backdrop = document.getElementById('backdrop');
    if(!backdrop) return;
    backdrop.classList.toggle('on', want);
    const v = backdrop.querySelector('video');
    if(!v) return;
    if(want && !v.poster && v.dataset.poster){            // fetched only once a battle starts
      v.poster = v.dataset.poster;
      backdrop.style.backgroundImage = `url("${v.dataset.poster}")`;   // the still, for reduced motion
    }
    if(want && !calm() && !(navigator.connection && navigator.connection.saveData)){
      if(v.preload !== 'auto'){ v.preload = 'auto'; v.load(); }
      const p = v.play(); if(p && p.catch) p.catch(() => {});
    } else v.pause();
  }

  /* ---------- hooks the battle calls ---------- */
  const el = id => document.getElementById(id);
  return {
    get on(){ return on; }, unlock, toggle, play, burst, scene, onScene(f){ sceneHooks.push(f); },
    click(){ play('click', {rate:rand(.95, 1.05)}); },
    round(){ play('round'); },
    tick(i){ play('tick', {rate:i ? 1.12 : .92, key:'tick' + i}); },
    /* both moves landed: one sound each, sparks where damage went in, light where life came back */
    clash(P, o, res){
      const big = Math.max(res.dmg[0], res.dmg[1]);
      [0, 1].forEach(i => {
        const m = o[i].move, M = MOVES[m], plate = el(`mv-${i}`);
        play(MOVE_SOUND[m], {delay:i * .06, key:MOVE_SOUND[m] + i, vol:m === 1 || m === 7 ? Math.min(1.1, .7 + big / 20) : 1});
        if(res.dmg[i]){
          const hitBy = MOVES[o[1 - i].move];
          burst(plate, hitBy.color, 'spark', Math.min(40, 10 + res.dmg[i] * 2));
          pulse(plate, 'hit'); pulse(el(`life-${i}`) && el(`life-${i}`).closest('.lifebar'), 'hurt');
        }
        if(res.heal[i]){ burst(el(`life-${i}`), '#67c97a', 'ember', 14); pulse(el(`life-${i}`) && el(`life-${i}`).closest('.lifebar'), 'healed'); }
        if(m === 2 && res.dmg[i] === 0 && [1, 7].includes(o[1 - i].move)) burst(plate, M.color, 'ring');
        if(m === 5) burst(plate, M.color, 'ember', 10);
      });
      // the page, not #app: a transform on #app would pin the position:fixed results overlay to the page box
      if(big >= 6 && !calm()) pulse(document.querySelector('#app > .page'), 'shake', 400);
    },
    /* decay after the round: one sound per kind, dust where cards crumble, light where REPAIR lands */
    decay(events){
      const kinds = new Set(events.map(e => e.type));
      if(kinds.has('crumble')){
        play('crumble');
        document.querySelectorAll('.cl.f-crumble').forEach(c => burst(c, '#9e9a8d', 'dust', 16));
        const parts = document.querySelectorAll('.cr .pt.f-crumble');       // the creature's element falls off too
        if(parts.length){ play('detach', {delay:.25}); parts.forEach(p => burst(p, '#d18352', 'dust', 12)); }
      }
      if(kinds.has('mut')) play('mutate', {delay:.05});
      else if(kinds.has('dec')) play('decay', {delay:.05});
      if(kinds.has('repair')){ play('repair', {delay:.12}); document.querySelectorAll('.cl.f-rep').forEach(c => burst(c, '#5b9ec2', 'ember', 8)); }
    },
    end(result){ play(result === 'lose' ? 'defeat' : result === 'draw' ? 'yield' : 'victory', {delay:.15}); ambient(false); },
  };
})();

/* The first click, tap or key press unlocks audio (a browser rule); every button clicks like a panel switch. */
for(const ev of ['pointerdown', 'pointerup', 'touchend', 'keydown']) document.addEventListener(ev, () => FX.unlock(), {capture:true, passive:true});
document.addEventListener('click', e => {
  const b = e.target.closest('button, a.btn');
  if(b && !b.disabled && b.dataset.a !== 'sound') FX.click();
}, {capture:true});
