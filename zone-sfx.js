/* ============================================================
   ZONE SFX — the sound of the Zone, synthesised on the fly (no
   audio files). One palette for every sound, so the set sounds
   like one piece of lab hardware: Geiger ticks and relay clicks,
   short sine and square blips, filtered noise for air and impact.
   Each sound is a small recipe built from four parts (tone, hiss,
   tick, steps) that all play through the same speaker chain: a
   small metal room, a compressor and the master volume.
     ZSfx.unlock()            create or resume the AudioContext (call it on a user gesture)
     ZSfx.play(name, opts)    opts {vol = 1, pan = 0 (−1..1), pitch = 1}
     ZSfx.setVolume(v)        master volume 0..1
     ZSfx.ambient(on)         the Zone's low wind and Geiger crackle, looped
   Sound is decoration: before unlock() every call is a silent
   no-op, unknown names are ignored, and no call ever throws.
   ============================================================ */
const ZSfx = (() => {
  const MAX_VOICES = 24;  // sounds playing at once; a new one cuts the oldest
  const GAP = .03;        // the same sound never starts twice within 30 ms, so a hail of hits stays readable
  /* Random pitch spread per play, so repeated sounds do not machine-gun. Musical cues stay exact. */
  const VARY = {ui:0, lock:0, sync:0, victory:0, defeat:0, arena:0, yield:0, heal:.02, repair:.02, kernel:.02};
  let ctx = null, bus = null, master = null, noiseBuf = null, ticks = [], volume = .8, wantAmbient = false, amb = null;
  const voices = [], dying = [], last = Object.create(null);

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const fin = (v, d) => typeof v === 'number' && isFinite(v) ? v : d;
  const rand = (a, b) => a + Math.random() * (b - a);
  const hz = (v, f) => clamp(f * v.k, 20, 20000);

  /* ---------- the speaker chain ---------- */
  function build(AC){
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume * volume;      // squared: the slider then feels even (perceived loudness)
    master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); // many hits at once must not clip
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = .002; comp.release.value = .18;
    comp.connect(master);
    const hp = ctx.createBiquadFilter();       // keeps sub-bass rumble out of small speakers
    hp.type = 'highpass'; hp.frequency.value = 32;
    hp.connect(comp);
    bus = ctx.createGain();
    bus.connect(hp);
    const send = ctx.createGain(), room = ctx.createConvolver();
    send.gain.value = .14;                     // a little of every sound rings in the same metal room: cohesion
    room.buffer = roomIR(.36);
    bus.connect(send); send.connect(room); room.connect(hp);
    noiseBuf = whiteNoise(1);
    ticks = [3100, 3900, 2600].map(f => clickBuffer(f));
  }

  /* ---------- generated buffers ---------- */
  function whiteNoise(sec){
    const n = Math.ceil(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for(let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  /* A Geiger tick: one sharp edge, then a few milliseconds of tube ring and grit. */
  function clickShape(d, at, sr, freq, amp, ch){
    const len = Math.min(d.length - at, Math.ceil(sr * .012));
    for(let i = 0; i < len; i++){
      const t = i / sr, e = Math.exp(-t * 850);
      d[at + i] += amp * (i === 0 ? 1 : e * (Math.sin(6.2832 * freq * t + ch) * .7 + (Math.random() * 2 - 1) * .5));
    }
  }
  function clickBuffer(freq){
    const sr = ctx.sampleRate, b = ctx.createBuffer(1, Math.ceil(sr * .014), sr);
    clickShape(b.getChannelData(0), 0, sr, freq, 1, 0);
    return b;
  }
  /* The impulse of a small metal lab: a short noisy tail with three ringing panel modes. */
  function roomIR(sec){
    const sr = ctx.sampleRate, n = Math.ceil(sr * sec), b = ctx.createBuffer(2, n, sr);
    for(let c = 0; c < 2; c++){
      const d = b.getChannelData(c), ph = c * 1.7;
      for(let i = 0; i < n; i++){
        const t = i / sr, e = Math.exp(-t * 11);
        d[i] = e * ((Math.random() * 2 - 1) * .6 + .25 * Math.sin(6.2832 * 1130 * t + ph) * Math.exp(-t * 9)
             + .18 * Math.sin(6.2832 * 2710 * t + ph) * Math.exp(-t * 14) + .12 * Math.sin(6.2832 * 4290 * t) * Math.exp(-t * 20));
      }
    }
    return b;
  }
  /* Brown noise for wind; the loop seam is cross-faded so it never clicks. */
  function brownNoise(sec){
    const sr = ctx.sampleRate, n = Math.ceil(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    let y = 0;
    for(let i = 0; i < n; i++){ y = (y + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = y * 3.5; }
    const x = Math.ceil(sr * .2);
    for(let i = 0; i < x; i++){ const k = i / x; d[i] = d[i] * k + d[n - x + i] * (1 - k); }
    return b;
  }
  /* Background radiation: a long stereo loop of Geiger ticks at random times (Poisson-like,
     with the odd burst), long enough that the repeat is not noticeable. */
  function crackleLoop(sec){
    const sr = ctx.sampleRate, n = Math.ceil(sr * sec), b = ctx.createBuffer(2, n, sr), L = b.getChannelData(0), R = b.getChannelData(1);
    let t = .05;
    while(t < sec - .05){
      const burst = Math.random() < .12 ? 2 + Math.floor(Math.random() * 4) : 1;
      for(let k = 0; k < burst; k++){
        const at = Math.floor((t + k * rand(.012, .045)) * sr), pan = Math.random(), amp = rand(.25, 1), f = rand(2400, 4200);
        if(at >= n) break;
        clickShape(L, at, sr, f, amp * (1 - pan * .8), 0);
        clickShape(R, at, sr, f, amp * (.2 + pan * .8), 1);
      }
      t += -Math.log(1 - Math.random()) / 2.4;   // about 2.4 ticks per second on average
    }
    return b;
  }

  /* ---------- the four parts every recipe is made of ---------- */
  /* Attack to peak, then an exponential fall to silence at t + dur. */
  function env(param, t, att, peak, dur){
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(Math.max(peak, 1e-4), t + att);
    param.exponentialRampToValueAtTime(1e-4, t + Math.max(dur, att + .005));
  }
  /* An oscillator gliding from f0 to f1, optionally through a low-pass. */
  function tone(v, type, f0, f1, t, dur, peak, att = .003, lp = 0){
    const o = ctx.createOscillator(), e = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz(v, f0), t);
    if(f1 !== f0) o.frequency.exponentialRampToValueAtTime(hz(v, f1), t + dur);
    env(e.gain, t, att, peak, dur);
    if(lp){
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = hz(v, lp);
      o.connect(f); f.connect(e);
    } else o.connect(e);
    e.connect(v.g);
    o.start(t); o.stop(t + dur + .03);
    v.srcs.push(o);
  }
  /* Filtered noise whose filter sweeps from f0 to f1: air, scrape, impact. */
  function hiss(v, t, dur, peak, type, f0, f1, q = 1, att = .002){
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), e = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(hz(v, f0), t);
    if(f1 !== f0) f.frequency.exponentialRampToValueAtTime(hz(v, f1), t + dur);
    env(e.gain, t, att, peak, dur);
    s.connect(f); f.connect(e); e.connect(v.g);
    s.start(t, Math.random() * .5); s.stop(t + dur + .03);
    v.srcs.push(s);
  }
  /* One Geiger tick; the pitch shifts its ring. */
  function tick(v, t, peak){
    const s = ctx.createBufferSource(), e = ctx.createGain();
    s.buffer = ticks[Math.floor(Math.random() * ticks.length)];
    s.playbackRate.value = clamp(v.k, .25, 4);
    e.gain.value = peak;
    s.connect(e); e.connect(v.g);
    s.start(t);
    v.srcs.push(s);
  }
  const crackle = (v, t, span, n, peak) => { for(let k = 0; k < n; k++) tick(v, t + Math.random() * span, peak * rand(.5, 1)); };
  /* A square wave hopping between frequencies: relay logic, glitching data. */
  function steps(v, freqs, t, step, peak){
    const o = ctx.createOscillator(), e = ctx.createGain(), dur = freqs.length * step;
    o.type = 'square';
    freqs.forEach((f, k) => o.frequency.setValueAtTime(hz(v, f), t + k * step));
    env(e.gain, t, .003, peak, dur);
    o.connect(e); e.connect(v.g);
    o.start(t); o.stop(t + dur + .03);
    v.srcs.push(o);
  }

  /* ---------- the sound set: each recipe schedules its parts and returns its length ---------- */
  const RECIPES = {
    swing(v, t){ hiss(v, t, .17, .5, 'bandpass', 500, 2600, 1.3, .035); tone(v, 'sine', 190, 95, t, .12, .1); return .2; },
    hit(v, t){ tone(v, 'sine', 170, 55, t, .16, .85); hiss(v, t, .06, .5, 'highpass', 1900, 900, .7); tone(v, 'square', 330, 120, t, .05, .09); tick(v, t + .004, .5); return .2; },
    hitHeavy(v, t){
      tone(v, 'sine', 125, 36, t, .36, 1); tone(v, 'sawtooth', 92, 40, t, .24, .2, .003, 900);
      hiss(v, t, .24, .65, 'lowpass', 2600, 260, .8); tick(v, t, .6); tick(v, t + .045, .4); return .4;
    },
    guard(v, t){ tone(v, 'square', 520, 505, t, .15, .12, .002, 2400); tone(v, 'triangle', 787, 770, t, .22, .18); tone(v, 'sine', 1310, 1300, t, .13, .08); hiss(v, t, .04, .45, 'bandpass', 3000, 2000, 2); return .25; },
    counter(v, t){ tone(v, 'sine', 600, 1900, t, .16, .26, .005); tone(v, 'triangle', 2400, 2360, t + .06, .34, .14); tick(v, t, .45); return .42; },
    feint(v, t){ hiss(v, t, .14, .42, 'highpass', 1500, 5200, .8, .015); tone(v, 'sine', 900, 380, t, .1, .09); return .17; },
    drain(v, t){ tone(v, 'sine', 1500, 260, t, .17, .3); tone(v, 'square', 3000, 520, t, .08, .04); hiss(v, t, .08, .2, 'bandpass', 4000, 1500, 3); return .2; },
    drainHit(v, t){ tone(v, 'sine', 320, 110, t, .22, .42, .004); hiss(v, t, .2, .3, 'bandpass', 900, 300, 4, .02); tick(v, t + .01, .35); return .25; },
    heal(v, t){ [523, 659, 784, 1046].forEach((f, k) => tone(v, 'sine', f, f, t + k * .06, .3, .17, .01)); tone(v, 'triangle', 1568, 1568, t + .2, .36, .04, .02); return .6; },
    focus(v, t){ tone(v, 'sine', 1568, 1568, t, .16, .1, .004); tone(v, 'sine', 2093, 2093, t + .02, .2, .06, .004); return .24; },
    whiff(v, t){ hiss(v, t, .12, .22, 'lowpass', 1400, 400, .7, .01); tone(v, 'square', 260, 150, t, .08, .04); return .14; },
    read(v, t){ tone(v, 'square', 988, 988, t, .06, .09, .002, 3000); tone(v, 'square', 740, 740, t + .07, .1, .09, .002, 3000); tick(v, t, .4); return .2; },
    reflex(v, t){ hiss(v, t, .09, .32, 'bandpass', 2500, 6000, 1.5, .008); tone(v, 'sine', 1200, 1800, t, .06, .08); tick(v, t + .02, .35); return .12; },
    kernel(v, t){ for(let k = 0; k < 3; k++) tick(v, t + k * .028, .3 - k * .06); tone(v, 'square', 440, 440, t + .09, .045, .04, .002, 2000); return .16; },
    decay(v, t){ crackle(v, t, .32, 8, .5); tone(v, 'sine', 220, 180, t, .3, .05, .02); return .36; },
    mutate(v, t){
      steps(v, Array.from({length:8}, () => rand(180, 1500)), t, .03, .06);
      tone(v, 'sine', 880, 1760, t + .05, .18, .08); crackle(v, t, .26, 5, .4); return .3;
    },
    crumble(v, t){ hiss(v, t, .46, .48, 'lowpass', 3000, 200, 1, .005); tone(v, 'sine', 140, 48, t, .3, .26); crackle(v, t, .4, 6, .4); return .5; },
    death(v, t){
      tone(v, 'sawtooth', 420, 32, t, 1.1, .2, .01, 1400); tone(v, 'sine', 92, 30, t, .9, .5, .005);
      hiss(v, t, .9, .32, 'lowpass', 1800, 120, .8, .02); crackle(v, t + .2, .7, 7, .35); return 1.15;
    },
    yield(v, t){ tone(v, 'triangle', 784, 784, t, .28, .15, .01); tone(v, 'triangle', 523, 523, t + .22, .5, .15, .01); return .75; },
    jump(v, t){ tone(v, 'sine', 210, 420, t, .12, .18, .004); hiss(v, t, .08, .14, 'lowpass', 900, 400, .6); return .14; },
    land(v, t){ tone(v, 'sine', 95, 48, t, .12, .42); hiss(v, t, .07, .24, 'lowpass', 700, 200, .7); return .14; },
    step(v, t){ hiss(v, t, .035, .13, 'lowpass', 600, 300, .6); return .05; },
    ui(v, t){ tick(v, t, .4); tone(v, 'square', 1250, 1250, t, .03, .04, .001, 4000); return .05; },
    sync(v, t){ tone(v, 'sine', 1318, 1318, t, .28, .14, .004); tone(v, 'sine', 1976, 1976, t + .03, .3, .1, .004); tone(v, 'triangle', 2637, 2637, t + .06, .25, .04); tick(v, t, .35); return .4; },
    victory(v, t){
      [523, 659, 784, 1046].forEach((f, k) => tone(v, 'square', f, f, t + k * .11, .16, .07, .004, 3200));
      [523, 659, 784].forEach(f => tone(v, 'triangle', f, f, t + .44, .8, .09, .02));
      return 1.3;
    },
    defeat(v, t){ [523, 415, 349, 262].forEach((f, k) => tone(v, 'sawtooth', f, f * .98, t + k * .16, k === 3 ? .8 : .3, .06, .006, 1600)); return 1.35; },
    arena(v, t){ for(let k = 0; k < 4; k++) tone(v, 'square', k % 2 ? 660 : 440, k % 2 ? 660 : 440, t + k * .14, .13, .07, .003, 2600); tone(v, 'sawtooth', 55, 55, t, .7, .16, .05, 400); return .8; },
    repair(v, t){ for(let k = 0; k < 4; k++) tick(v, t + k * .045, .35); tone(v, 'sine', 660, 990, t + .2, .2, .16); return .45; },
    lock(v, t){ tone(v, 'square', 1760, 1760, t, .04, .06, .001, 4500); tone(v, 'square', 1760, 1760, t + .07, .04, .06, .001, 4500); return .12; },
  };

  /* ---------- voices ---------- */
  function voice(vol, pan, k){
    const g = ctx.createGain();
    g.gain.value = vol;
    let p = null;
    if(pan && typeof ctx.createStereoPanner === 'function'){ p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(bus); }
    else g.connect(bus);
    return {g, p, k, srcs:[], end:0};
  }
  function release(v){ v.g.disconnect(); if(v.p) v.p.disconnect(); }
  /* Fade a voice out fast (a hard stop clicks); prune() disconnects it once silent. */
  function cut(v, now){
    const g = v.g.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + .012);
    for(const s of v.srcs) s.stop(now + .015);
    v.end = now + .03;
    dying.push(v);
  }
  function prune(now){
    for(let i = voices.length - 1; i >= 0; i--) if(voices[i].end <= now){ release(voices[i]); voices.splice(i, 1); }
    for(let i = dying.length - 1; i >= 0; i--) if(dying[i].end <= now){ release(dying[i]); dying.splice(i, 1); }
    while(voices.length >= MAX_VOICES) cut(voices.shift(), now);
  }

  /* ---------- ambience ---------- */
  function startAmbient(){
    const t = ctx.currentTime, out = ctx.createGain(), srcs = [];
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(.5, t + 2.5);
    out.connect(master);   // past the compressor: hits must not make the wind pump
    const filter = (type, f, q) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    const gain = g => { const n = ctx.createGain(); n.gain.value = g; return n; };
    const lfo = (rate, depth, param) => { const o = ctx.createOscillator(), d = gain(depth); o.frequency.value = rate; o.connect(d); d.connect(param); srcs.push(o); };
    // low wind: brown noise through a low-pass whose cutoff and level drift slowly
    const wind = ctx.createBufferSource(), lp = filter('lowpass', 320, .5), wg = gain(.5);
    wind.buffer = brownNoise(4); wind.loop = true;
    wind.connect(lp); lp.connect(wg); wg.connect(out);
    lfo(.047, 170, lp.frequency); lfo(.083, .2, wg.gain);
    // a thin whistle over the ruins
    const bp = filter('bandpass', 760, 7), bg = gain(.05);
    wind.connect(bp); bp.connect(bg); bg.connect(out);
    lfo(.13, 240, bp.frequency);
    // background radiation: the Geiger counter never quite stops
    const cr = ctx.createBufferSource(), cg = gain(.3);
    cr.buffer = crackleLoop(11.3); cr.loop = true;
    cr.connect(cg); cg.connect(out);
    srcs.push(wind, cr);
    srcs.forEach(s => s.start(t));
    amb = {out, srcs};
  }
  function stopAmbient(){
    const t = ctx.currentTime, a = amb, g = a.out.gain;
    amb = null;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + .9);
    a.srcs.forEach(s => s.stop(t + 1));
    a.srcs[0].onended = () => a.out.disconnect();
  }

  /* ---------- public ---------- */
  function unlock(){
    try{
      if(!ctx){
        const AC = typeof AudioContext !== 'undefined' ? AudioContext : typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null;
        if(!AC) return;
        build(AC);
      }
      if(ctx.state === 'suspended'){ const p = ctx.resume(); if(p && p.catch) p.catch(() => {}); }
      if(wantAmbient && !amb) startAmbient();
    }catch(e){ /* no audio on this device: the game plays silently */ }
  }
  function play(name, opts){
    try{
      if(!ctx || ctx.state !== 'running' || typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(RECIPES, name)) return;
      const o = opts || {}, now = ctx.currentTime, vol = clamp(fin(o.vol, 1), 0, 1.5);
      if(vol <= 0 || now - (last[name] ?? -1) < GAP) return;
      last[name] = now;
      prune(now);
      const k = clamp(fin(o.pitch, 1), .25, 4) * (1 + (Math.random() - .5) * (VARY[name] ?? .06));
      const v = voice(vol, clamp(fin(o.pan, 0), -1, 1), k), t = now + .005;
      v.end = t + 2;            // tracked before the recipe runs, so one that fails halfway is still released by prune()
      voices.push(v);
      v.end = t + RECIPES[name](v, t) + .05;
    }catch(e){ /* a sound that fails to schedule is simply not heard */ }
  }
  function setVolume(v){
    try{
      volume = clamp(fin(v, volume), 0, 1);
      if(master) master.gain.setTargetAtTime(volume * volume, ctx.currentTime, .02);
    }catch(e){ /* keep the stored volume for the next context */ }
  }
  function ambient(on){
    try{
      wantAmbient = !!on;                       // remembered, so ambient(true) before unlock() starts it on unlock
      if(!ctx || ctx.state === 'closed') return;
      if(wantAmbient && !amb) startAmbient();
      else if(!wantAmbient && amb) stopAmbient();
    }catch(e){ /* the Zone is simply quiet */ }
  }

  return {unlock, play, setVolume, ambient};
})();

/* Lets Node load this file for tests. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports) module.exports = ZSfx;
