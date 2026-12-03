/* ============================================================
   CREATURE — your program, grown into a living specimen.
   Every card is one element of the creature, and the card's
   parameters decide how that element looks:
     LOAD        a sensor eye     the fact it reads picks the iris; A is round, B narrow
     SET         a core segment   its number lit up in binary; bigger numbers grow wider
     ADD / SUB   a core segment   ADD grows a spike per point, SUB cuts a vent per point
     SWAP        a core segment   wrapped in a pulsing gyro ring
     IF          a feeler         the comparison bends it; the jump target sets its reach
     JUMP        a tail segment   jumping back curls the tail, jumping ahead straightens it
     OUT         a limb           the move is the weapon; the power its reach and size
     REPAIR      a drone          it hovers by the element on the line it repairs
   Editor: the chamber prints each new card as a hologram, and
   "Create creature" brings the assembled specimen to life.
   Battle: elements light up as their lines run, and keep an
   isotope rim when mutated, flicker when worn, fall off when
   their card crumbles.
   ============================================================ */
const CR = {genomes:[[], []], fresh:null, birth:null, hatchFor:null, hatchAt:0, hatchNames:[], hl:null};
const CR_KIND = {LOAD:'eye', SET:'core', ADD:'core', SUB:'core', SWAP:'core', JIF:'feeler', JMP:'tail', OUT:'limb', REP:'drone'};
const CR_EYE = {   // iris colour and pupil for each fact a LOAD can read
  MY_LIFE:['#e05a47', 'beat'], FOE_LIFE:['#e05a47', 'cross'], MY_FOCUS:['#5ab8a8', 'gem'], FOE_FOCUS:['#5ab8a8', 'ring'],
  ROUND:['#e5a336', 'clock'], FOE_LAST:['#5b9ec2', 'scan'], FOE_POW:['#d18352', 'slit'], MY_LAST:['#5b9ec2', 'twin'], RAND:['#b8e038', 'dice'],
};
const CR_GENES = [['eye', 'Sensors', 'LOAD', '#e5a336'], ['limb', 'Limbs', 'OUT', '#67c97a'], ['feeler', 'Feelers', 'IF', '#5b9ec2'],
                  ['core', 'Core', 'SET ADD SUB SWAP', '#5ab8a8'], ['tail', 'Tail', 'JUMP', '#5b9ec2'], ['drone', 'Drones', 'REPAIR', '#cc6677']];
const CR_CLASS = ['Drifter', 'Ripper', 'Bulwark', 'Trickster', 'Mirror', 'Channeler', 'Mender', 'Leech', 'Pacifist'];
const CR_SYL = ['kra', 'vo', 'zel', 'mox', 'tri', 'gal', 'nyx', 'ul', 'dro', 'phe', 'sil', 'tor', 'vex', 'qua', 'rin', 'oth',
                'bel', 'cyn', 'esk', 'fen', 'gor', 'hal', 'ish', 'jor', 'kel', 'lum', 'mor', 'nor', 'pyr', 'ryn', 'sar', 'tel'];
const crN = v => Math.round(v * 10) / 10;
const crClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const crIsReg = v => v === 'A' || v === 'B';
const crSig = c => c.op + ':' + c.f.join(',');

/* Which creatures have been created. Each editor slot keeps its last few created genomes (the cards'
   signatures), newest first; slot 0, your saved program, also survives a page reload. Cards are matched
   by content, not by object, because the editor rebuilds the card objects whenever it reloads a program. */
const CR_KEY = 'decay-protocol-creature';
try{
  const saved = JSON.parse(localStorage.getItem(CR_KEY) || 'null');
  if(Array.isArray(saved)) CR.genomes[0] = saved.filter(g => Array.isArray(g) && g.every(s => typeof s === 'string')).slice(0, 6);
}catch(e){}
const crBag = sigs => { const m = new Map(); sigs.forEach(s => m.set(s, (m.get(s) || 0) + 1)); return m; };
function crRemember(i, cards){
  const g = cards.map(crSig), key = [...g].sort().join('|');
  CR.genomes[i] = [g, ...(CR.genomes[i] || []).filter(x => [...x].sort().join('|') !== key)].slice(0, 6);
  if(i === 0) try{ localStorage.setItem(CR_KEY, JSON.stringify(CR.genomes[0])); }catch(e){}
}
/* For each card: is its element already alive? Compared with the created genome that shares the most cards
   with this program (at least half of the smaller of the two), so an edited creature keeps its unchanged
   elements alive, while a program that was never created stays a hologram. One shared card only counts if
   it is half that genome: a new program's first LOAD is not the remembered Mender. The count ranks them, not the
   share: a trimmed copy made later matches all of its cards, and must not hide the full creature or an edit of it. */
function crAliveMask(i, cards){
  let best = null, bestScore = 0, bestN = 0;
  for(const g of CR.genomes[i] || []){
    const left = crBag(g);
    let n = 0;
    cards.forEach(c => { const s = crSig(c), k = left.get(s) || 0; if(k){ n++; left.set(s, k - 1); } });
    const score = n / Math.max(1, Math.min(g.length, cards.length));
    if(n && (n > 1 || n / g.length >= .5) && score >= .5 && (n > bestN || n === bestN && score > bestScore)){ best = g; bestScore = score; bestN = n; }
  }
  const left = crBag(best || []);
  return cards.map(c => { const s = crSig(c), k = left.get(s) || 0; if(k) left.set(s, k - 1); return k > 0; });
}
/* Story cells hand you their own programs in editor slot 0. They get a creature memory of their own (slot 2,
   not saved), so story fights and creations never push your saved program's creature out of its six genomes. */
const crSlot = i => G.mode === 'story' ? 2 : i;
/* Seconds since the page loaded, negated: used as every idle animation's delay, so a re-render
   (the whole screen is rebuilt on each click) picks each loop up where it was instead of restarting it. */
const crT0 = () => -Math.round(performance.now() / 10) / 100;

/* A name from the shape of the program (its opcodes), and a class from its strongest move. */
function crName(cards){
  if(!cards.length) return {name:'—', cls:''};
  const h = hashSeed(cards.map(c => c.op).join('.'));
  const a = h % 32, b = ((h >>> 5) % 31 + a + 1) % 32, c = (h >>> 12) % 32;   // b never repeats a
  const s = CR_SYL[a] + CR_SYL[b] + ((h >>> 10) % 3 || c === a || c === b ? '' : CR_SYL[c]);
  const pw = Array(CR_CLASS.length).fill(0);
  cards.forEach(c => { if(c.op === 'OUT' && pw[c.f[0]] !== undefined) pw[c.f[0]] += crIsReg(c.f[1]) ? 4 : (+c.f[1] || 0) + .5; });
  const best = pw.indexOf(Math.max(...pw));
  return {name:`${s[0].toUpperCase()}${s.slice(1)}-${(h >>> 17) % 90 + 10}`, cls:CR_CLASS[pw[best] > 0 ? best : 0]};
}

/* The tooltip of each element: its line, and how the card's settings shaped it. */
function crDescribe(c, ci){
  const f = c.f, head = `Line ${pad(ci + 1)} · ${fmt(c)}\n`, n = +f[1] || 0, m = crClamp(n, 0, 12);
  const per = (what, verb) => `${m} ${what}${m === 1 ? '' : 's'}, ${n > 12 ? `the most drawn for ${verb} ${n}` : `one per point ${verb === 'adding' ? 'added' : 'taken'}`}.`;
  switch(c.op){
    case 'LOAD': return head + `Sensor eye watching ${VAR_DESC[f[1]] || f[1]}. A ${f[0] === 'B' ? 'narrow' : 'round'} eye for register ${f[0]}.`;
    case 'SET':  return head + `Core segment holding ${f[1]}: its cells light up the number in binary.`;
    case 'ADD':  return head + (crIsReg(f[1]) ? `Core segment with a conduit: adds register ${f[1]}.` : `Core segment with ${per('spike', 'adding')}`);
    case 'SUB':  return head + (crIsReg(f[1]) ? `Core segment with a conduit: subtracts register ${f[1]}.` : `Core segment with ${per('vent', 'taking')}`);
    case 'SWAP': return head + 'Core segment with a gyro ring that swaps A and B.';
    case 'JIF':  return head + `Feeler bent by "A ${f[0]} B", reaching for line ${pad(f[1])}.`;
    case 'JMP':  return head + `Tail segment that ${f[0] <= ci + 1 ? 'curls back' : 'reaches ahead'} to line ${pad(f[0])}.`;
    case 'OUT':  return head + `${MOVES[f[0]] ? MOVES[f[0]].name : 'Stall'} limb, power ${f[1]}${crIsReg(f[1]) ? ': read from a register, so it pulses' : ''}.`;
    case 'REP':  return head + `Repair drone tending line ${pad(f[0])}.`;
  }
  return head;
}

/* The pupil of a sensor eye, by what the eye reads. Drawn around the eye's centre. */
function crPupil(kind, r, ry){
  const N = crN;
  switch(kind){
    case 'beat':  return `<circle class="pu beat" r="${N(r * .38)}"/>`;
    case 'cross': return `<circle class="pk" r="${N(Math.min(r, ry) * .55)}"/><path class="pk" d="M${N(-r * .85)} 0H${N(r * .85)}M0 ${N(-ry * .85)}V${N(ry * .85)}"/>`;
    case 'gem':   return `<path class="pu" d="M0 ${N(-ry * .62)}L${N(r * .42)} 0L0 ${N(ry * .62)}L${N(-r * .42)} 0Z"/>`;
    case 'ring':  return `<circle class="pk" r="${N(Math.min(r, ry) * .45)}" style="stroke-width:${N(Math.max(1, r * .2))}"/>`;
    case 'clock': return `<g class="hand"><path class="pk" d="M0 0V${N(-ry * .78)}" style="stroke-width:${N(Math.max(1, r * .2))}"/></g><circle class="pu" r="${N(r * .17)}"/>`;
    case 'scan':  return `<g class="scan" style="--amp:${N(r * .45)}px"><rect class="pu" x="${N(-r * .2)}" y="${N(-ry * .76)}" width="${N(r * .4)}" height="${N(ry * 1.52)}" rx="${N(r * .16)}"/></g>`;
    case 'slit':  return `<ellipse class="pu" rx="${N(r * .17)}" ry="${N(ry * .82)}"/>`;
    case 'twin':  return `<circle class="pu" cx="${N(-r * .34)}" r="${N(r * .24)}"/><circle class="pu" cx="${N(r * .34)}" r="${N(r * .24)}"/>`;
    case 'dice':  return [[-.32, -.28], [.32, -.28], [0, .32]].map(([a, b], k) => `<circle class="pu dot" style="--o:${k * .33}s" cx="${N(r * a)}" cy="${N(ry * b)}" r="${N(r * .18)}"/>`).join('');
  }
  return '';
}

/* ---------- the paint: made on the GPU cluster in the style pack's look ----------
   Seamless painted metals (Z-Image-Turbo, cluster/material-prompts.json + tileable.py), the pack's own move
   objects cut out as weapons (cluster/cutout.py) and a glowing crack web for mutated plates. A card's category
   picks its metal: data and action parts gunmetal, math copper, repair drones enamel, joints and bezels brass,
   feelers and tail blued steel; the card's colour stays in the outline and the lamps. The patterns live in one
   <svg> outside #app, so the redraw on every click never reloads a painting, and the images are decoded once. */
const CR_METAL = {data:'gunmetal', math:'copper'};   // torso plates: data cards gunmetal, math cards copper (drones are enamel)
/* Each weapon sits in the tool's frame (+x runs along the forearm) at [centre x, centre y, size, turn in degrees],
   turned so its business end points away from the hand. The vector tool underneath stays as the hologram. */
const CR_TOOL_ART = {strike:[15, 0, 34, 45], feint:[14, -1, 34, 40], guard:[11, 0, 28, 0], counter:[11, 0, 30, 90],
                     focus:[12, 0, 26, 0], heal:[12, 0, 26, 90], drain:[14, 0, 32, -90], yield:[11, 0, 26, 0]};
const CR_TILE = {gunmetal:64, copper:48, enamel:56};   // pattern size in creature units
const crKeep = [...Object.keys(CR_TILE), 'iso-cracks'].map(m => `creature/${m}.webp`).concat(Object.keys(CR_TOOL_ART).map(k => `creature/tool-${k}.webp`))
  .map(p => { const im = new Image(); im.src = asset(p); if(im.decode) im.decode().catch(() => {}); return im; });
document.body.insertAdjacentHTML('beforeend', `<svg class="cr-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
  ${Object.entries(CR_TILE).map(([m, s]) => `<pattern id="crd-${m}" patternUnits="userSpaceOnUse" width="${s}" height="${s}"><image href="${asset(`creature/${m}.webp`)}" width="${s}" height="${s}"/></pattern>`).join('')}
  <pattern id="crd-iso" patternContentUnits="objectBoundingBox" width="1" height="1"><image href="${asset('creature/iso-cracks.webp')}" width="1" height="1" preserveAspectRatio="none"/></pattern>
  <linearGradient id="crd-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eae5d7" stop-opacity=".22"/><stop offset=".22" stop-color="#eae5d7" stop-opacity=".04"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
  <linearGradient id="crd-brass-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b8924f"/><stop offset=".5" stop-color="#8a6a36"/><stop offset="1" stop-color="#4e3a1c"/></linearGradient>
</defs></svg>`);
/* Textures go on the big surfaces only (plates, skull, drone hulls). WebKit repaints image patterns on every
   animation frame, so small parts such as joints, bezels and the neck use a plain brass gradient instead. */
const crSound = (name, o) => { if(typeof FX !== 'undefined' && FX.play) FX.play(name, o); };

/* The weapon at the end of a limb, by the move its OUT commits. Local frame: +x runs along the forearm. */
function crTool(key, pw, reg){
  const vec = crToolVector(key, pw, reg), art = CR_TOOL_ART[key];
  if(!art) return vec;
  const [cx, cy, s, rot] = art;
  return `<g class="tv">${vec}</g><image class="ti" href="${asset(`creature/tool-${key}.webp`)}" x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" transform="rotate(${rot} ${cx} ${cy})"/>`;
}
function crToolVector(key, pw, reg){
  const PL = 'fill="url(#crd-brass-g)"', GL = 'filter="url(#crd-glow)"';
  switch(key){
    case 'strike': {                       // a claw: one talon, plus one more for every 4 power
      const n = reg ? 2 : 1 + Math.floor(pw / 4);
      let s = `<circle class="b" r="3.6" ${PL}/>`;
      for(let k = 0; k < n; k++) s += `<path class="w" transform="rotate(${(k - (n - 1) / 2) * 24})" d="M1.5 -2.4Q10 -6.5 17 -.6Q10 -2.2 1.5 2.4Z"/>`;
      return s;
    }
    case 'guard':   return `<path class="w" d="M3 -13Q14 -11 14.5 0Q14 11 3 13Q7.5 0 3 -13Z"/><path class="k" d="M6.5 -8.5Q10.5 0 6.5 8.5"/><circle class="d" cx="10" r="1.8"/>`;
    case 'feint':   return `<path class="w" d="M0 -1.6C8 -15 25 -15 31 -2.5C23 -8.5 11 -7.5 2 2Z"/>`;
    case 'counter': return `<path class="w" d="M4 -12.5Q13 0 4 12.5L7.5 12.5Q16.5 0 7.5 -12.5Z"/><path class="s" d="M13.5 -8L20 -12.5M16 0H23.5M13.5 8L20 12.5"/>`;
    case 'focus':   return `<circle class="aura" cx="11" r="10"/><path class="g" d="M2 0L10.5 -6.5L21 0L10.5 6.5Z" ${GL}/><path class="k" d="M2 0H21M10.5 -6.5V6.5"/>`;
    case 'heal':    return `<circle class="aura" cx="9" r="11"/><circle class="g" cx="9" r="7" ${GL}/><path class="k" d="M9 -3.6V3.6M5.4 0H12.6" style="stroke-width:1.8"/>`;
    case 'drain':   return `<ellipse class="b" cx="4" rx="5.4" ry="4.2" ${PL}/><path class="w" d="M8.5 -1.7L27 0L8.5 1.7Z"/><path class="g" d="M29.5 -2.2Q32.5 1.5 29.5 3.2Q26.5 1.5 29.5 -2.2Z" ${GL}/>`;
    case 'yield':   return `<path class="s" d="M0 0H18"/><path class="w" d="M18 0L18 -13L31 -9L18 -5Z"/>`;
  }
  return `<circle class="b" r="4" ${PL}/>`;
}

/* Gradients and filters shared by every creature on the screen (referenced as #crd-…). */
const crDefs = () => `<svg class="cr-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
  <linearGradient id="crd-plate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#343d2f"/><stop offset=".5" stop-color="#1c211a"/><stop offset="1" stop-color="#0e110d"/></linearGradient>
  <filter id="crd-glow" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  ${[['hot', '#67c97a'], ['sel', '#f2b44b']].map(([k, c]) => `<filter id="crd-${k}" x="-40%" y="-40%" width="180%" height="180%"><feMorphology in="SourceAlpha" operator="dilate" radius="1.1" result="d"/><feGaussianBlur in="d" stdDeviation="2.2" result="b"/><feFlood flood-color="${c}"/><feComposite in2="b" operator="in" result="h"/><feMerge><feMergeNode in="h"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`).join('')}
</defs></svg>`;

/* Draws a program as a creature. Options:
   cls(card, i)  extra classes for that card's element     ids    id prefix for the elements (battle)
   hover         tag elements with data-l for the editor    live   it has been created: idle animations
   frame         classes for the parts no card owns         mirror face left (the right-hand fighter)
   print         id of a card the chamber just printed      label  accessible name */
function creatureSVG(cards, o = {}){
  const W = 300, H = 300, N = crN, GL = 'filter="url(#crd-glow)"';
  const MT = m => `fill="url(#crd-${m})"`, PL = MT('gunmetal'), PB = 'fill="url(#crd-brass-g)"', SH = 'fill="url(#crd-shade)"';
  const L = {tail:[], limb:[], body:[], feeler:[], head:[], eye:[], drone:[], link:[]}, anchor = [], links = [];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const ext = (x, y, r = 0) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
  const parts = cards.map((c, ci) => ({c, ci, k:CR_KIND[c.op] || 'core'})), of = k => parts.filter(p => p.k === k);
  const open = (p, color) => `<g class="pt pt-${p.k} ${o.cls ? o.cls(p.c, p.ci) : ''}"${o.ids ? ` id="${o.ids}-${p.ci}"` : ''}${o.hover ? ` data-l="${p.ci}"` : ''} style="--cc:${color};--o:${N(p.ci * .37 % 2.2)}s;--st:${N(p.ci * .07)}s"><title>${esc(crDescribe(p.c, p.ci))}</title>`;
  const frame = `pt frame ${o.frame || ''}`;

  /* torso: one plate per data or math card, stacked down from the neck (a bare nucleus if there are none) */
  const cores = of('core'), segs = cores.length ? cores : [null], n = segs.length;
  const TH = crClamp(n * 19, 52, 116), sh = TH / n;
  const segW = segs.map((p, k) => {
    const c = p && p.c, v = c ? +c.f[1] || 0 : 0;
    const w = !c ? 46 : c.op === 'SET' ? 38 + crClamp(v, -9, 20) * 1.5 : c.op === 'ADD' ? 50 : c.op === 'SUB' ? 40 + crClamp(v, 0, 12) * 1.4 : 48;
    return w * (.86 + .24 * Math.sin(Math.PI * (k + .5) / n));
  });
  const halfW = y => segW[crClamp(Math.floor(y / sh), 0, n - 1)] / 2;
  for(let k = n - 1; k >= 0; k--){                       // bottom first, so each plate overlaps the one below
    const p = segs[k], w = segW[k], y = k * sh, cy = y + sh / 2, rx = Math.min(sh / 2 + 1, 11);
    ext(-w / 2, y - 1); ext(w / 2, y + sh + 1);
    const box = `x="${N(-w / 2)}" y="${N(y - 1)}" width="${N(w)}" height="${N(sh + 2)}" rx="${N(rx)}"`;
    const plate = `<rect class="b" ${box} ${MT(p ? CR_METAL[OPS[p.c.op].cat] : 'gunmetal')}/><rect class="sh" ${box} ${SH}/><rect class="iso" ${box} fill="url(#crd-iso)"/>`
      + `<path class="hi" d="M${N(-w / 2 + rx)} ${N(y + 1.2)}H${N(w / 2 - rx)}"/>`;
    if(!p){ L.body.push(`<g class="${frame}" style="--cc:#8c9184">${plate}<circle class="g" cy="${N(cy)}" r="${N(Math.min(6, sh * .2))}" ${GL}/></g>`); continue; }
    const c = p.c, f = c.f, node = `<circle class="g" cx="${N((f[0] === 'B' ? 1 : -1) * (w / 2 - 5))}" cy="${N(cy)}" r="${N(Math.min(2.6, sh * .15))}" ${GL}/>`;
    let back = '', det = '';
    if(c.op === 'SET'){                                  // the stored number, as five binary cells
      const v = crClamp(+f[1] || 0, -9, 20), q = crClamp(Math.min(sh * .28, (w - 18) / 7.2), 1.2, 4.4), gap = q * .55, tot = 5 * q + 4 * gap;
      for(let b = 0; b < 5; b++){
        const on = Math.abs(v) >> (4 - b) & 1;
        det += `<rect class="${on ? 'g' + (v < 0 ? ' neg' : '') : 'd'}" x="${N(-tot / 2 + b * (q + gap))}" y="${N(cy - q / 2)}" width="${N(q)}" height="${N(q)}"${on ? ' ' + GL : ''}/>`;
      }
      det += node;
    } else if(c.op === 'SWAP'){
      det += `<ellipse class="gyro" cy="${N(cy)}" rx="${N(w / 2 + 5)}" ry="${N(sh * .4)}"/><circle class="g" cx="${N(-w / 2 - 5)}" cy="${N(cy)}" r="2" ${GL}/><circle class="g" cx="${N(w / 2 + 5)}" cy="${N(cy)}" r="2" ${GL}/>`;
      ext(-w / 2 - 7, cy); ext(w / 2 + 7, cy);
    } else if(crIsReg(f[1])){                            // adding or subtracting a register: an energy conduit
      det += `<path class="flow" d="M${N(-w / 2 + 9)} ${N(cy)}H${N(w / 2 - 9)}"/>${node}`;
    } else if(c.op === 'ADD'){                           // a spike per point added, alternating sides (12 at most)
      const m = crClamp(+f[1] || 0, 0, 12), slots = Math.ceil(m / 2), len = 4.5 + Math.min(m, 8) * .7;
      for(let j = 0; j < m; j++){
        const s = j % 2 ? -1 : 1, yy = y + sh * (Math.floor(j / 2) + 1) / (slots + 1), hh = Math.min(2.8, sh / (slots + 1) * .5);
        back += `<path class="w" d="M${N(s * (w / 2 - 2))} ${N(yy - hh)}L${N(s * (w / 2 + len))} ${N(yy)}L${N(s * (w / 2 - 2))} ${N(yy + hh)}Z"/>`;
      }
      if(m) ext(-w / 2 - len, cy), ext(w / 2 + len, cy);
      det += `<path class="s" d="M-3 ${N(cy)}H3M0 ${N(cy - 3)}V${N(cy + 3)}"/>${node}`;
    } else {                                             // SUB: a vent per point taken away, alternating sides (12 at most)
      const m = crClamp(+f[1] || 0, 0, 12);
      for(let j = 0; j < m; j++){
        const x = (j % 2 ? -1 : 1) * Math.max(4, w / 2 - 9 - Math.floor(j / 2) * 2.1);
        det += `<path class="k" d="M${N(x)} ${N(cy - sh * .22)}V${N(cy + sh * .22)}"/>`;
      }
      det += `<path class="s" d="M-3 ${N(cy)}H3"/>${node}`;
    }
    L.body.push(`${open(p, CATS[OPS[c.op].cat].color)}${back}${plate}${det}</g>`);
    anchor[p.ci] = [0, cy];
  }

  /* head: one eye per LOAD card; more eyes, bigger head */
  const eyes = of('eye'), E = eyes.length;
  const HW = crClamp(50 + E * 8, 50, 100), HH = crClamp(38 + E * 2.2, 38, 58), hcy = -8 - HH / 2, top = hcy - HH / 2, bot = hcy + HH / 2;
  const perRow = E <= 4 ? E : E <= 10 ? Math.ceil(E / 2) : Math.ceil(E / 3), rows = E ? Math.ceil(E / perRow) : 1;
  const fw = HW - 14, er = E ? crClamp(Math.min(fw / (perRow * 2.55), HH * .5 / (rows * 2.35)), 3.2, 8.6) : 4;
  const fh = Math.min(HH - 10, Math.max(HH * .46, rows * er * 2.35 + 5)), fy = hcy - fh * .55;
  const skull = `M${N(-HW / 2)} ${N(hcy)}C${N(-HW / 2)} ${N(top - 5)} ${N(HW / 2)} ${N(top - 5)} ${N(HW / 2)} ${N(hcy)}L${N(HW * .34)} ${N(bot)}Q0 ${N(bot + 5)} ${N(-HW * .34)} ${N(bot)}Z`;
  // a point on the skull's dome (the cubic above), from t=0 at the left rim through the crown (.5) to the right rim (1)
  const dome = t => [HW / 2 * (2 * t - 1) * (1 + 2 * t * (1 - t)), hcy - 3 * t * (1 - t) * (HH / 2 + 5)];
  const [hsx, hsy] = dome(.3), [, hmy] = dome(.5), shine = `M${N(hsx)} ${N(hsy + 2.6)}Q0 ${N(2 * hmy - hsy + 2.6)} ${N(-hsx)} ${N(hsy + 2.6)}`;
  const grille = fy + fh + 8 < bot + 3 ? `<path class="k" d="M-4 ${N(fy + fh + 3)}v4.5M0 ${N(fy + fh + 3)}v4.5M4 ${N(fy + fh + 3)}v4.5"/>` : '';
  L.head.push(`<g class="${frame}" style="--cc:${E ? '#e5a336' : '#8c9184'}"><rect class="b" x="-9" y="${N(bot - 4)}" width="18" height="${N(7 - bot)}" rx="3" ${PB}/><path class="b" d="${skull}" ${PL}/><path class="sh" d="${skull}" ${SH}/><path class="hi" d="${shine}"/><rect class="d" x="${N(-fw / 2)}" y="${N(fy)}" width="${N(fw)}" height="${N(fh)}" rx="5"/>${E ? '' : `<path class="blind" d="M${N(-fw / 2 + 7)} ${N(fy + fh / 2)}H${N(fw / 2 - 7)}"/>`}${grille}</g>`);
  ext(-HW / 2, top - 5); ext(HW / 2, bot + 5);
  eyes.forEach((p, k) => {
    const row = Math.floor(k / perRow), cnt = Math.min(perRow, E - row * perRow), j = k - row * perRow;
    const sx = Math.min(er * 2.55, fw / cnt), x = (j - (cnt - 1) / 2) * sx;
    const y = fy + fh / 2 + (row - (rows - 1) / 2) * er * 2.35 - Math.pow(x / (HW / 2), 2) * 3;
    const [col, kind] = CR_EYE[p.c.f[1]] || ['#e5a336', 'beat'], ry = p.c.f[0] === 'B' ? er * .62 : er;
    L.eye.push(`${open(p, col)}<g transform="translate(${N(x)} ${N(y)})"><ellipse class="bz" rx="${N(er + 2.8)}" ry="${N(ry + 2.8)}" ${PB}/><ellipse class="d" rx="${N(er + 1.6)}" ry="${N(ry + 1.6)}"/><g class="lid"><g class="opn"><ellipse class="g" rx="${N(er)}" ry="${N(ry)}" ${GL}/>${crPupil(kind, er, ry)}</g></g></g></g>`);
    anchor[p.ci] = [x, y];
  });

  /* feelers: one per IF, fanned over the skull; the comparison bends it, the jump target sets its length */
  of('feeler').forEach((p, j, all) => {
    const th = (all.length === 1 ? 0 : -50 + 100 * j / (all.length - 1)) * Math.PI / 180;
    const [bx, crown] = dome(all.length === 1 ? .5 : .24 + .52 * j / (all.length - 1)), by = crown + 1.5;   // rooted just inside the skull
    const cond = String(p.c.f[0]), tgt = crClamp(+p.c.f[1] || 1, 1, MAX_CARDS), len = 18 + tgt * 2.5;
    const bend = cond[0] === '<' ? -1 : cond[0] === '>' ? 1 : 0;
    const dx = Math.sin(th), dy = -Math.cos(th), px = -dy, py = dx;
    const tx = dx * len + px * bend * len * .3, ty = dy * len + py * bend * len * .3;
    const qx = dx * len * .55 + px * bend * len * .34, qy = dy * len * .55 + py * bend * len * .34;
    const tip = cond === '==' ? `<circle class="g" cx="1" cy="-2.4" r="2.1" ${GL}/><circle class="g" cx="1" cy="2.4" r="2.1" ${GL}/>`
      : cond === '!=' ? `<path class="fs" d="M-1 0L5 -4M-1 0L5 4"/><circle class="g" cx="5.5" cy="-4" r="1.8" ${GL}/><circle class="g" cx="5.5" cy="4" r="1.8" ${GL}/>`
      : `${cond.length > 1 ? '<path class="fs" d="M-1.5 -3.6V3.6"/>' : ''}<circle class="g" cx="2" r="3" ${GL}/>`;
    const stalk = `M0 0Q${N(qx)} ${N(qy)} ${N(tx)} ${N(ty)}`;
    L.feeler.push(`${open(p, '#5b9ec2')}<g transform="translate(${N(bx)} ${N(by)})"><g class="wob"><path class="fk" d="${stalk}"/><path class="fs" d="${stalk}"/><g transform="translate(${N(tx)} ${N(ty)}) rotate(${N(Math.atan2(ty - qy, tx - qx) * 180 / Math.PI)})">${tip}</g></g></g></g>`);
    anchor[p.ci] = [bx + tx, by + ty]; ext(bx + tx, by + ty, 6);
    links.push([p.ci, anchor[p.ci], tgt - 1]);
  });

  /* tail: one segment per JUMP; a jump back curls it, a jump ahead straightens it */
  const tails = of('tail');
  let ax = 0, ay = TH + 1, ang = 0;
  tails.forEach((p, j) => {
    const tgt = +p.c.f[0] || 1, loop = tgt <= p.ci + 1, len = Math.max(8, 14 - j * .7), r = Math.max(2.4, 6.4 - j * .6);
    ang += loop ? 30 : -12;
    const a = ang * Math.PI / 180, sa = Math.sin(a), ca = Math.cos(a), bx = ax + sa * len, by = ay + ca * len;
    const end = j < tails.length - 1 ? '' : loop ? `<circle class="s" cx="${N(bx + sa * 5)}" cy="${N(by + ca * 5)}" r="4.2"/>`
      : `<path class="w" d="M${N(bx + ca * r)} ${N(by - sa * r)}L${N(bx + sa * (r + 9))} ${N(by + ca * (r + 9))}L${N(bx - ca * r)} ${N(by + sa * r)}Z"/>`;
    const seg = `M${N(ax)} ${N(ay)}L${N(bx)} ${N(by)}`;
    L.tail.push(`${open(p, '#5b9ec2')}<path class="rl" d="${seg}" stroke-width="${N(2 * r + 2.4)}"/><path class="bl" d="${seg}" stroke-width="${N(2 * r)}"/><circle class="b" cx="${N(bx)}" cy="${N(by)}" r="${N(r * .75)}" ${PB}/>${end}</g>`);
    anchor[p.ci] = [bx, by]; ext(bx, by, r + 12);
    links.push([p.ci, anchor[p.ci], tgt - 1]);
    ax = bx; ay = by;
  });

  /* limbs: one per OUT, alternating right and left; the move picks the weapon, the power its reach and size */
  const limbs = of('limb');
  for(const s of [1, -1]){
    const arr = limbs.filter((p, k) => (k % 2 ? -1 : 1) === s), m = arr.length;
    arr.forEach((p, j) => {
      const mv = MOVES[p.c.f[0]] || MOVES[0], reg = crIsReg(p.c.f[1]), pw = reg ? 6 : crClamp(+p.c.f[1] || 0, 0, 12);
      const sy = TH * (m === 1 ? .34 : .14 + .68 * j / (m - 1)), sx = halfW(sy) - 4;
      const len = 30 + pw * 3.4, t = 4.2 + pw * .4, sc = .85 + pw * .055;
      const phi = (m === 1 ? 22 : -4 + 52 * j / (m - 1)) * Math.PI / 180, phi2 = phi - 62 * Math.PI / 180;
      const ex = Math.cos(phi) * len * .52, ey = Math.sin(phi) * len * .52;
      const hx = ex + Math.cos(phi2) * len * .48, hy = ey + Math.sin(phi2) * len * .48;
      const bone = (cls, w) => `<path class="${cls}" d="M0 0L${N(ex)} ${N(ey)}" stroke-width="${N(w(t))}"/><path class="${cls}" d="M${N(ex)} ${N(ey)}L${N(hx)} ${N(hy)}" stroke-width="${N(w(t * .82))}"/>`;
      const arm = `<g transform="translate(${N(sx)} ${N(sy)})"><g class="sway">${bone('rl', v => v + 2.4)}${bone('bl', v => v)}`
        + (reg ? `<path class="flow" d="M0 0L${N(ex)} ${N(ey)}L${N(hx)} ${N(hy)}"/>` : '')
        + `<circle class="b" r="${N(t * .7)}" ${PB}/><circle class="b" cx="${N(ex)}" cy="${N(ey)}" r="${N(t * .52)}" ${PB}/>`
        + `<g transform="translate(${N(hx)} ${N(hy)}) rotate(${N(phi2 * 180 / Math.PI)}) scale(${Math.round(sc * 100) / 100})">${crTool(mv.key, pw, reg)}</g></g></g>`;
      L.limb.push(`${open(p, mv.color)}${s < 0 ? `<g transform="scale(-1 1)">${arm}</g>` : arm}</g>`);
      anchor[p.ci] = [s * (sx + hx), sy + hy];
      ext(s * (sx + hx + Math.cos(phi2) * 26 * sc), sy + hy + Math.sin(phi2) * 26 * sc, 12 * sc);
      ext(s * (sx + ex), sy + ey, t);
    });
  }

  /* drones: one per REPAIR, hovering just outside the element on the line it repairs, or below the drone
     it repairs; never on top of another drone. A drone with nothing to tend parks beside the head. */
  const outer = y => y < 0 ? HW / 2 : halfW(y) + 4, spots = [];
  const settle = (x, y, sg) => {                         // the nearest spot at least 18 units from every drone
    for(let r = 0; r < 24; r++){                         // 4 columns of 6, all 18 apart: room for 14 drones on one spot
      const dx = sg * Math.floor(r / 6) * 18, dy = (r % 2 ? -1 : 1) * Math.ceil(r % 6 / 2) * 18;
      if(spots.every(([u, v]) => Math.hypot(u - x - dx, v - y - dy) >= 18)) return [x + dx, y + dy];
    }
    return [x, y];
  };
  const placeDrone = (p, a, onDrone) => {
    const sg = a && a[0] > 2 ? 1 : -1;
    let [x, y] = !a ? [-HW / 2 - 30, top + 6] : onDrone ? [a[0], a[1] + 18] : [sg * (Math.max(Math.abs(a[0]), outer(a[1])) + 22), a[1]];
    [x, y] = settle(x, y, sg);
    spots.push([x, y]);
    L.drone.push(`${open(p, '#cc6677')}${a ? `<path class="beam" d="M${N(x)} ${N(y)}L${N(a[0])} ${N(a[1])}"/>` : ''}<g transform="translate(${N(x)} ${N(y)})"><g class="bob"><path class="s rotor" d="M-7 -9H7"/><path class="k" d="M0 -9V-5"/><path class="b" d="M0 -6.5L5.6 -3.2V3.2L0 6.5L-5.6 3.2V-3.2Z" ${MT('enamel')}/><circle class="g" r="2.3" ${GL}/></g></g></g>`);
    anchor[p.ci] = [x, y]; ext(x, y, 11);
  };
  let waiting = of('drone');
  const droneLines = new Set(waiting.map(p => p.ci)), tgtOf = p => (+p.c.f[0] || 1) - 1;
  while(waiting.length){
    // a drone that repairs another drone waits until that one has its place; drones repairing each other in a loop park
    const ready = waiting.filter(p => { const t = tgtOf(p); return t === p.ci || !droneLines.has(t) || anchor[t]; });
    if(!ready.length){ waiting.forEach(p => placeDrone(p, null)); break; }
    ready.forEach(p => { const t = tgtOf(p); placeDrone(p, t === p.ci ? null : anchor[t], droneLines.has(t)); });
    waiting = waiting.filter(p => !ready.includes(p));
  }

  /* nerves from feelers and tail to the line they jump to, shown while you hover that card */
  if(o.hover) links.forEach(([ci, a, t]) => {
    const b = anchor[t];
    if(!b || t === ci) return;
    const mx = (a[0] + b[0]) / 2 + (a[1] - b[1]) * .22, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * .22;
    L.link.push(`<path class="lk" data-l="${ci}" d="M${N(a[0])} ${N(a[1])}Q${N(mx)} ${N(my)} ${N(b[0])} ${N(b[1])}"/>`);
  });

  /* fit the whole specimen into the chamber */
  const gy = y1 + 9; ext(0, gy + 5);
  const k = Math.min(1.3, (W - 40) / (x1 - x0), (H - 46) / (y1 - y0));
  const tx = W / 2 - k * (x0 + x1) / 2, ty = H / 2 - k * (y0 + y1) / 2 + 3;
  const head = `<g transform="translate(0 ${N(bot)})"><g class="tilt"><g transform="translate(0 ${N(-bot)})">${L.feeler.join('')}${L.head.join('')}${L.eye.join('')}</g></g></g>`;
  const tail = L.tail.length ? `<g transform="translate(0 ${N(TH + 1)})"><g class="sway-t"><g transform="translate(0 ${N(-TH - 1)})">${L.tail.join('')}</g></g></g>` : '';
  let over = o.emitter ? '<path class="emit" d="M134 0H166L160 7H140Z"/>' : '';
  const pi = o.print ? cards.findIndex(c => c.id === o.print) : -1;
  if(pi >= 0 && anchor[pi]){                             // the emitter's beam to the element it just printed
    const px = N(tx + k * anchor[pi][0]), py = N(ty + k * anchor[pi][1]);
    over += `<path class="print" d="M150 7L${px} ${py}"/><circle class="print-dot" cx="${px}" cy="${py}" r="7"/>`;
  }
  return `<svg class="cr" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" style="--t0:${crT0()}s" role="img" aria-label="${esc(o.label || 'Creature')}">`
    + `<g transform="${o.mirror ? `translate(${W} 0) scale(-1 1) ` : ''}translate(${N(tx)} ${N(ty)}) scale(${Math.round(k * 1000) / 1000})">`
    + `<ellipse class="hover-glow" cy="${N(gy)}" rx="${N(Math.min(70, (x1 - x0) * .32))}" ry="5.5"/>`
    + `<g class="cr-body${o.live ? ' alive' : ''}">${tail}${L.limb.join('')}${L.body.join('')}${head}${L.drone.join('')}${L.link.join('')}</g></g>${over}</svg>`;
}

/* ---------- the editor's specimen chamber ---------- */
function specimenPanel(){
  const i = G.buildIdx, slot = crSlot(i), cards = G.builds[i], mask = crAliveMask(slot, cards), now = performance.now();
  const pend = cards.filter((c, k) => !mask[k]), alive = cards.length - pend.length;
  const state = !cards.length ? 'empty' : !alive ? 'assembling' : pend.length ? 'modified' : 'alive';
  const b = CR.birth && CR.birth.idx === slot && now - CR.birth.at < 3000 ? CR.birth : null;
  const fresh = CR.fresh || G.justAdded;
  CR.fresh = null; CR.hl = null;
  if(fresh && !b && cards.some(c => c.id === fresh)) crSound('print', {rate:.95 + (fresh % 7) * .015});
  const nm = crName(cards), count = k => cards.filter(c => CR_KIND[c.op] === k).length;
  const svg = cards.length ? creatureSVG(cards, {hover:true, emitter:true, live:alive > 0, print:b ? null : fresh,
      label:`${state === 'alive' ? nm.name : 'Unfinished specimen'}: ${cards.length} element${cards.length === 1 ? '' : 's'}`,
      frame:!alive ? 'wire' : b && b.full ? 'newborn' : '',
      cls:(c, ci) => (mask[ci] ? '' : 'wire') + (c.id === fresh && !b ? ' fresh' : '') + (b && b.ids.has(c.id) ? ' newborn' : '')})
    : `<svg class="cr" viewBox="0 0 300 300" aria-hidden="true"><path class="emit" d="M134 0H166L160 7H140Z"/></svg>
       <div class="ch-empty">${icon('rad')}<span>Empty chamber.<br>Every card you add grows one element.</span></div>`;
  const label = {empty:'Empty', assembling:'Assembling', modified:`${pend.length} pending`, alive:'Alive'}[state];
  const act = state === 'empty' ? `<button class="btn primary" disabled>${icon('bolt')} Create creature</button>`
    : state === 'alive' ? `<span class="sp-alive"><i></i>Alive</span><button class="btn ghost sm" data-a="creature-replay" title="Play the creation again">${icon('counter')} Replay</button>`
    : `<button class="btn primary sp-go" data-a="creature-create">${icon('bolt')} ${state === 'modified' ? `Re-create · ${pend.length} changed` : 'Create creature'}</button>`;
  return `<div class="card specimen ${b ? 'birthing' : ''}" style="--age:${crN(b ? -(now - b.at) / 1000 : 0)}s">
    ${crDefs()}
    <div class="sp-top"><h3>${icon('rad')} Specimen</h3><span class="sp-state ${state}">${label}</span></div>
    <div class="chamber ${state} ${b ? 'birthing' : ''}">
      <span class="ch-c nw"></span><span class="ch-c ne"></span><span class="ch-c sw"></span><span class="ch-c se"></span>
      <span class="ch-tag nw">Chamber 74-${'AB'[i] || 'A'}</span><span class="ch-tag ne">Genome ${pad(cards.length)}/${MAX_CARDS}</span>
      ${svg}
      <span class="ch-scan"></span><span class="ch-ring"></span><span class="ch-ring r2"></span><span class="ch-flash"></span>
      <span class="ch-tag sw ${state === 'alive' ? 'ok' : ''}">${{empty:'Awaiting genome', assembling:'Hologram · not alive', alive:'Vital signs stable',
        modified:`${pend.length} element${pend.length === 1 ? '' : 's'} still a hologram`}[state]}</span>
    </div>
    <div class="sp-name ${alive ? '' : 'pending'}"><b>${alive ? esc(nm.name) : 'Unnamed'}</b><span>${alive ? esc(nm.cls) + ' class' : 'not created yet'}</span></div>
    <div class="sp-genes">${CR_GENES.map(([k, t, ops, c]) => { const v = count(k); return `<div class="sp-gene ${v ? '' : 'zero'}" style="--c:${c}" title="${t}: one per ${ops} card"><b>${v}</b><span>${t}</span><small>${ops}</small></div>`; }).join('')}</div>
    <div class="sp-act">${act}</div>
    <p class="sp-hint">Every card grows one element, and its settings shape it. Hover a line to find its element.</p>
  </div>`;
}

/* ---------- the creatures in battle ---------- */
function fighterCreature(i){
  const now = performance.now();
  if(CR.hatchFor !== G.players){                         // a new battle: both creatures are created now
    CR.hatchFor = G.players; CR.hatchAt = now;
    CR.hatchNames = G.players.map(p => crName(p.cards).name);
    // remembered as created: only the programs written on this screen, each in its editor slot (slot 0 is yours and
    // survives a reload); never a bot's, an AI Lab champion's or an online opponent's
    const own = G.mode === 'watch' ? [] : G.mode === 'online' ? [[0, G.builds[G.online.room.you]]]
      : G.mode === 'pvp' ? [[0, G.builds[0]], [1, G.builds[1]]] : [[0, G.builds[0]]];
    own.forEach(([k, b]) => { if(b && b.length) crRemember(crSlot(k), b); });
    crSound('hatch', {delay:.1}); crSound('servo', {delay:1.55, key:'servo-hatch'});   // steam as the tanks open, then the eyes
  }
  const p = G.players[i], age = now - CR.hatchAt, hatching = age < 2600;
  const svg = p.cards.length ? creatureSVG(p.cards, {ids:'cp-' + i, mirror:i === 1, live:true, frame:hatching ? 'newborn' : '',
      label:`${CR.hatchNames[i]}: ${p.cards.length} element${p.cards.length === 1 ? '' : 's'} left`,
      cls:c => `i${crClamp(c.integ, 1, MAX_INTEG)}${isMutated(c) ? ' mut' : ''}${c.flash ? ' ' + c.flash : ''}${hatching ? ' newborn' : ''}`})
    : `<div class="ch-empty">${icon('crack')}<span>${p.st.crumble ? 'Every element has decayed' : 'An empty program: no elements'}</span></div>`;
  return `${i === 0 ? crDefs() : ''}<div class="cr-mini ${hatching ? 'birthing' : ''}" id="crm-${i}" style="--age:${crN(-age / 1000)}s">
    <span class="ch-tag nw">${esc(CR.hatchNames[i] || '')}</span><span class="ch-tag ne">${p.cards.length} element${p.cards.length === 1 ? '' : 's'}</span>
    ${svg}<span class="ch-ring"></span><span class="ch-flash"></span></div>`;
}
/* Called for every line a program runs, so the element of that line lights up with the code. */
function creatureStep(i, idx){
  const box = document.getElementById(`crm-${i}`);
  if(!box) return;
  box.querySelectorAll('.pt.on').forEach(e => e.classList.remove('on'));
  const el = document.getElementById(`cp-${i}-${idx}`);
  if(el) el.classList.add('on');
}

/* ---------- wiring into the game ---------- */
Object.assign(ACT, {
  'creature-create': () => {
    const i = G.buildIdx, slot = crSlot(i), cards = G.builds[i], mask = crAliveMask(slot, cards);
    const ids = new Set(cards.filter((c, k) => !mask[k]).map(c => c.id));
    crRemember(slot, cards);
    CR.birth = {idx:slot, at:performance.now(), ids, full:ids.size === cards.length};
    crSound('create'); crSound('servo', {delay:1.5});    // the surge, then the eyes open (crOpen at 1.5 s)
  },
  'creature-replay': () => {
    const i = G.buildIdx;
    CR.birth = {idx:crSlot(i), at:performance.now(), ids:new Set(G.builds[i].map(c => c.id)), full:true};
    crSound('create'); crSound('servo', {delay:1.5});
  },
});
/* The editor chamber's moving backdrop (cluster/gen-loop.py): one video element, moved into each rebuilt
   chamber, because a fresh element on every click would restart the loop. Reduced motion and Save-Data keep
   the painted still that styles.css puts behind every chamber. */
const crStill = () => !!((window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || (navigator.connection && navigator.connection.saveData));
const crLoop = (() => {
  const v = document.createElement('video');
  v.className = 'ch-loop'; v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'none';
  v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
  v.innerHTML = `<source src="${asset('bg/chamber-anim.webm')}" type="video/webm"><source src="${asset('bg/chamber-anim.mp4')}" type="video/mp4">`;
  return v;
})();
function crKeepLoop(){                                  // checked on every redraw, so changing the setting mid-session counts
  const ch = document.querySelector('.chamber');
  if(!ch || crStill()){ crLoop.pause(); if(crLoop.parentNode) crLoop.remove(); return; }
  if(crLoop.parentNode !== ch) ch.prepend(crLoop);
  if(crLoop.preload !== 'auto') crLoop.preload = 'auto';
  if(crLoop.paused){ const pr = crLoop.play(); if(pr && pr.catch) pr.catch(() => {}); }
}
if(typeof FX !== 'undefined' && FX.onScene) FX.onScene(crKeepLoop);
// A changed setting reprints that element (this runs before ui.js redraws the editor).
document.addEventListener('change', e => {
  const t = e.target;
  if(G.screen !== 'build' || !t.dataset || t.dataset.t === undefined || t.dataset.ci === undefined) return;
  const c = G.builds[G.buildIdx][+t.dataset.ci];
  if(c) CR.fresh = c.id;
}, true);
// Hovering a program line lights up its element, and the other way round.
document.addEventListener('mouseover', e => {
  if(G.screen !== 'build') return;
  const t = e.target.closest && e.target.closest('[data-l]'), l = t ? t.dataset.l : null;
  if(l === CR.hl) return;
  CR.hl = l;
  document.querySelectorAll('.hl-on').forEach(x => x.classList.remove('hl-on'));
  if(l !== null) document.querySelectorAll(`[data-l="${l}"]`).forEach(x => x.classList.add('hl-on'));
});
