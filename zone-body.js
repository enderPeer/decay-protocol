/* ============================================================
   ZONE BODY — the specimen of creature.js grown into 3D.
   Same creature, same rules: every card is one element and the
   card's settings shape it exactly as creatureSVG() draws it in
   the editor's chamber. The chamber's layout is computed here with
   the same numbers, then lifted into 3D:
     LOAD        sensor eye on the visor     iris by the fact it reads; register B narrows it
     SET         core plate                  wider for bigger numbers; cells light the number in binary
     ADD / SUB   core plate                  a spike / a vent per point; a register: a glowing conduit
     SWAP        core plate                  wrapped in a spinning gyro ring
     IF          feeler over the skull       bent by the comparison, long for a far jump
     JUMP        tail segment                a jump back curls the tail up, a jump ahead straightens it
     OUT         limb                        the move is the weapon; the power its reach and size
     REPAIR      drone                       hovers by the element of the line it repairs
   Seen from the front, the head, plates and feelers are the chamber
   picture (chamber x = +X). The limbs follow SPEC §6: they alternate
   from the creature's own right (−X), so a camera behind it (the
   game's) sees the first OUT limb on the right, where the chamber
   draws it, and needles leave from the side combat fires them from.
   A drone stays by the element it tends, wherever that went.
   Units, axes and matrices follow zone-math.js. Local frame: origin
   on the ground under the hover disc, facing +Z, the creature's right
   side is −X; world = T(pos) · Ry(yaw) · local.
   build() turns a program into a rig of joints (groups) and parts
   once; draw() poses it from the fighter object every frame without
   allocating anything.
   ============================================================ */
const ZBody = (() => {
  const m4 = ZM.m4, hex = ZM.hex, mix = ZM.mix3, clamp = ZM.clamp;
  const DEG = Math.PI / 180, TAU = Math.PI * 2;

  /* How a part answers the kernel's line highlight: plates light up in their card's colour,
     accents flare, dark parts (pupils, visor, vents) stay dark. */
  const K_PLATE = 0, K_ACCENT = 1, K_DARK = 2;
  /* Joint types. Every group is posed each frame; its parts hang off it. */
  const G_ROOT = 0, G_BODY = 1, G_HEAD = 2, G_FEELER = 3, G_TAIL = 4, G_UPPER = 5, G_FORE = 6, G_DRONE = 7, G_GYRO = 8, G_EYE = 9;
  /* Motion of a single part inside its group (the chamber's small loops). */
  const A_NONE = 0, A_BEAT = 1, A_SCAN = 2, A_CLOCK = 3, A_DICE = 4, A_ROTOR = 5, A_FLAP = 6;
  /* Emissive rhythm: a register's energy flows, auras breathe. */
  const P_NONE = 0, P_FLOW = 1, P_BREATHE = 2;
  /* Part flags of the draw list. */
  const F_NOSHADOW = 1, F_UNLIT = 2, F_FLICKER = 4;

  /* The chamber's metals (creature.js paints them: data and action parts gunmetal, math plates copper,
     drones enamel, joints, bezels and hubs brass), as the average colour of each painted texture.
     A card's own colour stays in the outlines and the lamps, as in the chamber. */
  const C = {
    gunmetal:hex('#555a4b'), copper:hex('#7a4426'), enamel:hex('#b3a883'), brass:hex('#8a6a36'),
    dark:hex('#0a0c09'), pupil:hex('#050605'), bone:hex('#1b2019'),
    slate:hex('#8c9184'), amber:hex('#e5a336'), steel:hex('#5b9ec2'), rose:hex('#cc6677'),
    crimson:hex('#e05a47'), iso:hex('#b8e038'), flash:hex('#ffe2d6'),
  };
  const METAL = {data:C.gunmetal, math:C.copper};              // creature.js's CR_METAL, by card category
  const TEAM = {player:hex('#e59a24'), wild:hex('#e05a47'), champion:hex('#b8e038')};

  /* Rest pose of a limb: the chamber spreads the arms sideways; in 3D they also reach a
     little forward, so the weapons stay in view of a camera behind the creature. */
  const PSI0 = 28 * DEG, FOLD = 62 * DEG;
  const SWEEP = -22 * DEG;                       // feelers lean back over the skull like antennae
  const TAIL_DOWN = 55, TAIL_CURL = .85;         // tail: degrees from hanging straight down toward the back
  /* Limb poses: [plane yaw toward the front (0 = sideways), elevation, extra elbow bend, response rate (1/s),
     glow, absolute]. The elevation is added to the limb's own angle on the torso, or with `absolute` it is the
     arm's angle itself, so a limb low on the torso still strikes, guards and points at body height. */
  const POSE = {
    rest:[PSI0, 0, 0, 9, 0, 0],
    windup:[-.25, .35, .85, 26, 0, 1],           // Strike: cocked back and up
    active:[1.45, .05, -.95, 45, 1.2, 1],        // Strike: whipped forward, the arm straight
    guard:[1.62, -.1, -.72, 18, .8, 1],          // the shield held in front
    feint:[1.2, -.3, -.5, 20, 1, 1],             // the sickle swept ahead of the dash
    trail:[-.1, .15, 0, 12, 0, 0],               // the other limbs, blown back by the dash
    counter:[1.5, 0, -.4, 22, .6, 1],            // the mirror held up in front
    focus:[.9, .55, .2, 6, 1.5, 1],              // crystals raised high
    heal:[1.75, -.25, .9, 10, 1.2, 1],           // pods drawn in to the chest
    yield:[.7, .9, -.4, 7, .6, 1],               // the flag raised
    stagger:[.1, .5, -.4, 20, 0, 0],
    dead:[PSI0 * .4, -.9, -.6, 3, 0, 0],
  };
  const ZERO3 = Object.freeze([0, 0, 0]);
  const cardColor = op => (OPS[op] && CATS[OPS[op].cat] ? CATS[OPS[op].cat].color : '#8c9184');
  const phaseOf = ci => (ci * .37) % 2.2;       // the chamber's per-card animation offset (--o)

  /* ---------- the chamber's layout ----------
     creatureSVG() ported number for number (chamber units: y down, torso top at y = 0),
     plus the scale that turns it into metres. measure() and build() both use it, so the
     size combat plays with is the size that is drawn. */
  function layout(cards){
    const list = Array.isArray(cards) ? cards : [];
    const parts = list.map((c, ci) => ({c, ci, op:c && c.op, f:c && Array.isArray(c.f) ? c.f : [], k:(c && CR_KIND[c.op]) || 'core'}));
    const of = k => parts.filter(p => p.k === k);
    const L = {anchor:[]};

    /* torso: one plate per data or math card, stacked down from the neck (a bare nucleus if none) */
    const cores = of('core'), segs = cores.length ? cores : [null], n = segs.length;
    const TH = clamp(n * 19, 52, 116), sh = TH / n;
    L.TH = TH; L.sh = sh;
    L.segs = segs.map((p, k) => {
      const v = p ? +p.f[1] || 0 : 0;
      const w = !p ? 46 : p.op === 'SET' ? 38 + clamp(v, -9, 20) * 1.5 : p.op === 'ADD' ? 50 : p.op === 'SUB' ? 40 + clamp(v, 0, 12) * 1.4 : 48;
      if(p) L.anchor[p.ci] = [0, k * sh + sh / 2];
      return {p, w:w * (.86 + .24 * Math.sin(Math.PI * (k + .5) / n)), y:k * sh, cy:k * sh + sh / 2};
    });
    const halfW = y => L.segs[clamp(Math.floor(y / sh), 0, n - 1)].w / 2;

    /* head: one eye per LOAD card; more eyes, bigger head */
    const eyes = of('eye'), E = eyes.length;
    const HW = clamp(50 + E * 8, 50, 100), HH = clamp(38 + E * 2.2, 38, 58), hcy = -8 - HH / 2, top = hcy - HH / 2, bot = hcy + HH / 2;
    const perRow = E <= 4 ? E : E <= 10 ? Math.ceil(E / 2) : Math.ceil(E / 3), rows = E ? Math.ceil(E / perRow) : 1;
    const fw = HW - 14, er = E ? clamp(Math.min(fw / (perRow * 2.55), HH * .5 / (rows * 2.35)), 3.2, 8.6) : 4;
    const fh = Math.min(HH - 10, Math.max(HH * .46, rows * er * 2.35 + 5)), fy = hcy - fh * .55;
    /* The skull: the chamber's dome (a cubic from rim to rim, crowning at .375·HH + 3.75 above hcy) over a
       jaw curving to bot + 2.5. In 3D it is the ellipsoid with that crown and that chin. */
    const dome = t => [HW / 2 * (2 * t - 1) * (1 + 2 * t * (1 - t)), hcy - 3 * t * (1 - t) * (HH / 2 + 5)];
    const crown = .375 * HH + 3.75, chin = HH / 2 + 2.5;
    Object.assign(L, {E, HW, hcy, bot, fw, fh, fy, grille:fy + fh + 8 < bot + 3, skullY:hcy + (chin - crown) / 2, skullH:crown + chin});
    L.eyes = eyes.map((p, k) => {
      const row = Math.floor(k / perRow), cnt = Math.min(perRow, E - row * perRow), j = k - row * perRow;
      const sx = Math.min(er * 2.55, fw / cnt), x = (j - (cnt - 1) / 2) * sx;
      const y = fy + fh / 2 + (row - (rows - 1) / 2) * er * 2.35 - Math.pow(x / (HW / 2), 2) * 3;
      const look = CR_EYE[p.f[1]] || ['#e5a336', 'beat'];
      L.anchor[p.ci] = [x, y];
      return {p, x, y, r:er, ry:p.f[0] === 'B' ? er * .62 : er, col:look[0], kind:look[1]};
    });

    /* feelers: one per IF, fanned over the skull; the comparison bends it, the jump target sets its length */
    L.feelers = of('feeler').map((p, j, all) => {
      const th = (all.length === 1 ? 0 : -50 + 100 * j / (all.length - 1)) * DEG;
      const [bx, rim] = dome(all.length === 1 ? .5 : .24 + .52 * j / (all.length - 1)), by = rim + 1.5;   // rooted just inside the skull
      const cond = String(p.f[0]), tgt = clamp(+p.f[1] || 1, 1, MAX_CARDS), len = 18 + tgt * 2.5;
      const bend = cond[0] === '<' ? -1 : cond[0] === '>' ? 1 : 0;
      const dx = Math.sin(th), dy = -Math.cos(th), px = -dy, py = dx;
      const tx = dx * len + px * bend * len * .3, ty = dy * len + py * bend * len * .3;
      const qx = dx * len * .55 + px * bend * len * .34, qy = dy * len * .55 + py * bend * len * .34;
      L.anchor[p.ci] = [bx + tx, by + ty];
      return {p, bx, by, cond, tx, ty, qx, qy, ang:Math.atan2(ty - qy, tx - qx)};
    });

    /* tail: one segment per JUMP. The chamber curls it sideways; in 3D the same angles curl it
       in the creature's own plane, hanging down and back, rolling up for every jump back. */
    const tails = of('tail');
    let ang = 0, ax = 0, ay = TH + 1, jy = 0, jz = 0, low = 0;
    L.tails = tails.map((p, j) => {
      const tgt = +p.f[0] || 1, loop = tgt <= p.ci + 1, len = Math.max(8, 14 - j * .7), r = Math.max(2.4, 6.4 - j * .6);
      ang += loop ? 30 : -12;
      ax += Math.sin(ang * DEG) * len; ay += Math.cos(ang * DEG) * len;
      L.anchor[p.ci] = [ax, ay];                 // the chamber's joint: drones place themselves by it
      const beta = Math.max(10, TAIL_DOWN + ang * TAIL_CURL) * DEG, seg = {p, len, r, loop, beta, y0:jy, z0:jz};
      jy -= Math.cos(beta) * len; jz -= Math.sin(beta) * len;
      seg.y1 = jy; seg.z1 = jz;
      low = Math.min(low, jy - r);
      return seg;
    });
    if(tails.length){                            // the hook or ring at the tip hangs a little lower
      const t = L.tails[tails.length - 1], down = Math.max(0, Math.cos(t.beta));
      low = Math.min(low, t.y1 - (t.loop ? 5 * down + 4.2 : (t.r + 9) * down));
    }

    /* limbs: one per OUT, alternating sides down the torso; the move picks the weapon, the power its reach and size.
       The first goes on the creature's right, −X (SPEC §6): the chamber's layout mirrored, so from behind the
       creature shows its limbs where the chamber draws them, and combat fires needles from the same side. */
    const limbs = of('limb');
    L.limbs = [];
    for(const s of [-1, 1]){
      const arr = limbs.filter((p, k) => (k % 2 ? 1 : -1) === s), m = arr.length;
      arr.forEach((p, j) => {
        const move = MOVES[p.f[0]] ? p.f[0] : 0, reg = crIsReg(p.f[1]), pw = reg ? 6 : clamp(+p.f[1] || 0, 0, 12);
        const sy = TH * (m === 1 ? .34 : .14 + .68 * j / (m - 1)), sx = halfW(sy) - 4;
        const len = 30 + pw * 3.4, phi = (m === 1 ? 22 : -4 + 52 * j / (m - 1)) * DEG, phi2 = phi - FOLD;
        const hx = Math.cos(phi) * len * .52 + Math.cos(phi2) * len * .48, hy = Math.sin(phi) * len * .52 + Math.sin(phi2) * len * .48;
        L.anchor[p.ci] = [s * (sx + hx), sy + hy];
        L.limbs.push({p, s, sx, sy, len, t:4.2 + pw * .4, sc:.85 + pw * .055, phi, move, key:MOVES[move].key, reg, pw, hx});
      });
    }

    /* drones: one per REPAIR, just outside the element on the line it repairs, or below the drone it
       repairs; never on top of another drone. One with nothing to tend parks beside the head.
       Each keeps the chamber's offsets (dx, dy) so build() can place it by the element's 3D position. */
    const outer = y => y < 0 ? HW / 2 : halfW(y) + 4, spots = [];
    const settle = (x, y, sg) => {                      // the nearest spot at least 18 units from every drone
      for(let r = 0; r < 24; r++){
        const dx = sg * Math.floor(r / 6) * 16, dy = (r % 2 ? -1 : 1) * Math.ceil(r % 6 / 2) * 18;
        if(spots.every(([u, v]) => Math.hypot(u - x - dx, v - y - dy) >= 18)) return [dx, dy];
      }
      return [0, 0];
    };
    L.drones = [];
    const place = (p, t, a, onDrone) => {
      const sg = a && a[0] > 2 ? 1 : -1;
      const [x, y] = !a ? [-HW / 2 - 30, top + 6] : onDrone ? [a[0], a[1] + 18] : [sg * (Math.max(Math.abs(a[0]), outer(a[1])) + 22), a[1]];
      const [dx, dy] = settle(x, y, sg);
      spots.push([x + dx, y + dy]);
      L.anchor[p.ci] = [x + dx, y + dy];
      L.drones.push({p, target:a ? t : -1, onDrone:!!a && onDrone, side:sg, out:a ? outer(a[1]) : 0, dx, dy, x:x + dx, y:y + dy});
    };
    let waiting = of('drone');
    const droneLines = new Set(waiting.map(p => p.ci)), tgtOf = p => (+p.f[0] || 1) - 1;
    while(waiting.length){
      // a drone that repairs another drone waits until that one has its place; drones repairing each other in a loop park
      const ready = waiting.filter(p => { const t = tgtOf(p); return t === p.ci || !droneLines.has(t) || L.anchor[t]; });
      if(!ready.length){ waiting.forEach(p => place(p, -1, null, false)); break; }
      ready.forEach(p => { const t = tgtOf(p); place(p, t, t === p.ci ? null : L.anchor[t], droneLines.has(t)); });
      waiting = waiting.filter(p => !ready.includes(p));
    }

    /* metres: bigger programs grow bigger bodies (1.8 to 3.4 m tall), and the hover gap
       keeps a hanging tail off the ground */
    const N = Math.min(list.length, MAX_CARDS), H2 = TH + 8 + HH / 2 + crown, drop = 1 - low;
    let S = .0152 * (1 + .18 * N / MAX_CARDS), hover = .34 + .12 * N / MAX_CARDS;
    const clear = () => Math.min(.9, Math.max(hover, drop * S + .12));
    hover = clear();
    for(let pass = 0; pass < 2; pass++){
      const h = hover + H2 * S;
      if(h > 3.4) S = (3.4 - hover) / H2; else if(h < 1.8) S = (1.8 - hover) / H2;
      hover = clear();
    }
    S = clamp(S, (1.8 - hover) / H2, (3.4 - hover) / H2);
    /* A tail too long to hang under the highest hover (several jumps ahead) is drawn smaller, so it never
       digs into the ground: its root is 1 unit under the torso and its lowest point stays .12 m up. */
    const room = (hover - .12) / S - 1;
    L.tk = low < -room ? Math.max(.2, room / -low) : 1;
    if(L.tk < 1) for(const t of L.tails){ t.y0 *= L.tk; t.z0 *= L.tk; t.y1 *= L.tk; t.z1 *= L.tk; t.r *= L.tk; }
    let bulk = HW / 2, span = 0;
    for(const s of L.segs){
      const op = s.p && s.p.op, num = s.p && !crIsReg(s.p.f[1]);
      bulk = Math.max(bulk, s.w / 2 + (op === 'SWAP' ? 7 : op === 'ADD' && num ? (4.5 + Math.min(clamp(+s.p.f[1] || 0, 0, 12), 8) * .7) * .5 : 0));
    }
    for(const l of L.limbs) span = Math.max(span, l.sx + l.hx * .8 + 14 * l.sc);
    Object.assign(L, {S, hover, height:hover + H2 * S, radius:clamp(S * Math.max(bulk * 1.15, span * .6), .6, 1.4)});
    return L;
  }

  /* ---------- building the rig ---------- */
  const NOOPT = Object.freeze({}), FX = Object.freeze({flags:F_NOSHADOW});
  const GL_FOCUS = 0, GL_HEAL = 1, GL_DRONE = 2;
  const mat = (tx, ty, tz, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1) => m4.compose(m4.create(), tx, ty, tz, yaw, pitch, roll, sx, sy, sz);
  /* A unit 'cyl', 'cone', 'box' or 'hex' whose axis runs from a to b (a cone's apex at b), r across and rz deep. */
  const rod = (ax, ay, az, bx, by, bz, r, rz = r) => m4.between(m4.create(), ax, ay, az, bx, by, bz, 2 * r, 2 * rz);

  function build(cards, opts){
    const o = opts || NOOPT, list = Array.isArray(cards) ? cards : [];
    const L = layout(list), S = L.S, TH = L.TH, hov = L.hover, sh = L.sh;
    const X = v => v * S, Y = y => hov + (TH - y) * S;         // chamber units → metres (chamber y runs down)
    const rig = {
      radius:L.radius, height:L.height, hover:hov, eye:null, team:o.team || 'wild',
      version:Number.isFinite(o.version) ? o.version : hashSeed(list.map(c => c ? `${c.op}:${(c.f || []).join(',')}` : '').join('|')),
      cards:list, ids:list.map(c => c && c.id), color:list.map(() => C.slate),
      groups:[], parts:[], limbs:[], drones:[], glows:[], anchors:[], byCard:new Map(), body:0, chest:null, fresh:true,
      lit:new Float32Array(list.length), mut:new Uint8Array(list.length), worn:new Uint8Array(list.length),
      anim:{t:0, yaw:NaN, turn:0, lean:0, roll:0, rise:0, stretch:0, sink:0, fall:0, dim:0, droop:0, trail:0, bob:1, jolt:0, shove:0, flash:0, counter:0, dead:0},
    };
    /* A joint: its pivot (x, y, z) and pose = [tx, ty, tz, yaw, pitch, roll, sx, sy, sz], which posture() updates. */
    const group = (type, parent, x, y, z, ci = -1, ph = 0, li = -1, v0 = 0, v1 = 0) => {
      rig.groups.push({type, parent, x, y, z, ci, ph, li, v0, v1, pose:Float64Array.of(x, y, z, 0, 0, 0, 1, 1, 1), local:m4.create(), world:m4.create()});
      return rig.groups.length - 1;
    };
    /* q: {cc: the colour it lights up in, li: its limb, gw: how much of the limb's action glow reaches it,
       pulse, ph, anim, a0, a1, flags} */
    const part = (mesh, g, ci, kind, col, em, local, q = NOOPT) => {
      const cc = q.cc || col;
      rig.parts.push({mesh, g, ci, kind, r:col[0], gr:col[1], b:col[2], lr:cc[0], lg:cc[1], lb:cc[2], em, local, world:m4.create(),
        li:q.li === undefined ? -1 : q.li, gw:q.gw || 0, pulse:q.pulse || P_NONE, ph:q.ph || 0, anim:q.anim || A_NONE, a0:q.a0 || 0, a1:q.a1 || 0, flags:q.flags || 0});
    };
    const ROOT = group(G_ROOT, -1, 0, 0, 0), BODY = group(G_BODY, ROOT, 0, hov + X(TH) / 2, 0);
    rig.body = BODY;

    /* torso: elliptic plates with a glowing seam in their card's colour */
    const segAt = y => L.segs[clamp(Math.floor(y / sh), 0, L.segs.length - 1)];
    L.segs.forEach((s, k) => {
      const p = s.p, ci = p ? p.ci : -1, w = s.w, D = s.D = w * .64, cy = Y(s.cy), cc = hex(p ? cardColor(p.op) : '#8c9184');
      const zf = x => X(D / 2) * Math.sqrt(Math.max(0, 1 - Math.pow(2 * x / w, 2)));   // the plate's front at chamber x
      if(p){ rig.color[ci] = cc; rig.anchors[ci] = {g:BODY, x:0, y:cy, z:X(D / 2), size:X(w) * .9}; }
      part('cyl', BODY, ci, K_PLATE, p && OPS[p.op] && METAL[OPS[p.op].cat] || C.gunmetal, 0, mat(0, cy, 0, 0, 0, 0, X(w), X(sh - 1.2), X(D)), {cc});
      part('cyl', BODY, ci, K_ACCENT, cc, .55, mat(0, Y(s.y), 0, 0, 0, 0, X(w + 2), X(1.4), X(D + 2)));
      if(k === L.segs.length - 1) part('cyl', BODY, ci, K_ACCENT, cc, .55, mat(0, Y(s.y + sh), 0, 0, 0, 0, X(w + 1), X(1.2), X(D + 1)));
      if(!p){                                                   // no core cards: a bare nucleus
        const r = Math.min(6, sh * .2);
        part('sphere', BODY, -1, K_ACCENT, C.slate, 1.2, mat(0, cy, zf(0) - X(r * .3), 0, 0, 0, X(2 * r), X(2 * r), X(2 * r)));
        return;
      }
      const f = p.f;
      const node = () => {                                      // the register it writes: a light on that side
        const x = (f[0] === 'B' ? 1 : -1) * (w / 2 - 5), r = Math.min(2.6, sh * .15);
        part('sphere', BODY, ci, K_ACCENT, cc, 1.6, mat(X(x), cy, zf(x), 0, 0, 0, X(2 * r), X(2 * r), X(2 * r)), FX);
      };
      const mark = (mw, mh) => part('box', BODY, ci, K_ACCENT, cc, 1, mat(0, cy, zf(0) + X(.4), 0, 0, 0, X(mw), X(mh), X(1)), FX);
      if(p.op === 'SET'){                                       // the stored number in five binary cells
        const v = clamp(+f[1] || 0, -9, 20), q = clamp(Math.min(sh * .28, (w - 18) / 7.2), 1.2, 4.4), gap = q * .55, tot = 5 * q + 4 * gap;
        const front = zf(0) + X(q * .5), back = zf(tot / 2 + q * .5) - X(1);
        part('box', BODY, ci, K_DARK, C.dark, 0, mat(0, cy, (front + back) / 2, 0, 0, 0, X(tot + q * .9), X(q * 1.7), front - back), FX);
        for(let b = 0; b < 5; b++) if(Math.abs(v) >> (4 - b) & 1)
          part('box', BODY, ci, K_ACCENT, v < 0 ? C.crimson : cc, 1.8, mat(X(-tot / 2 + b * (q + gap) + q / 2), cy, front + X(q * .15), 0, 0, 0, X(q), X(q), X(q * .5)), FX);
        node();
      } else if(p.op === 'SWAP'){                               // a gyro ring that swaps A and B
        const G = group(G_GYRO, BODY, 0, cy, 0, ci, phaseOf(ci)), R = w / 2 + 5;
        part('torus', G, ci, K_ACCENT, cc, .9, mat(0, 0, 0, 0, 0, 0, X(2 * R), X(10), X(2 * (D / 2 + 5))));
        for(const sx of [-1, 1]) part('sphere', G, ci, K_ACCENT, cc, 2, mat(X(sx * R * .9), 0, 0, 0, 0, 0, X(5.2), X(5.2), X(5.2)), FX);
      } else if(crIsReg(f[1])){                                 // adding or subtracting a register: an energy conduit
        const xa = -w / 2 + 9, xb = w / 2 - 9, z0 = zf(0) + X(.3);
        part('cyl', BODY, ci, K_ACCENT, cc, 1.3, rod(X(xa), cy, zf(xa), 0, cy, z0, X(1.1)), {pulse:P_FLOW, flags:F_NOSHADOW});
        part('cyl', BODY, ci, K_ACCENT, cc, 1.3, rod(0, cy, z0, X(xb), cy, zf(xb), X(1.1)), {pulse:P_FLOW, ph:1, flags:F_NOSHADOW});
        node();
      } else if(p.op === 'ADD'){                                // a spike per point added (12 at most), fanned around the plate
        const m = clamp(+f[1] || 0, 0, 12), slots = Math.ceil(m / 2), len = 4.5 + Math.min(m, 8) * .7;
        for(let j = 0; j < m; j++){
          const sd = j % 2 ? -1 : 1, slot = Math.floor(j / 2), yy = Y(s.y + sh * (slot + 1) / (slots + 1)), hh = Math.min(2.8, sh / (slots + 1) * .5);
          const az = (slot - (slots - 1) / 2) * 30 * DEG, ca = Math.cos(az), sa = Math.sin(az);
          const bx = X(sd * (w / 2 - 2) * ca), bz = X((D / 2 - 2) * sa);
          part('cone', BODY, ci, K_ACCENT, cc, .35, rod(bx, yy, bz, bx + X(sd * (len + 2) * ca), yy, bz + X((len + 2) * sa), X(hh * 1.15)));
        }
        mark(6, 1.5); mark(1.5, 6);
        node();
      } else {                                                  // SUB: a vent per point taken away (12 at most), alternating sides
        const m = clamp(+f[1] || 0, 0, 12), vc = mix(C.dark, cc, .35);
        for(let j = 0; j < m; j++){
          const x = (j % 2 ? -1 : 1) * Math.max(4, w / 2 - 9 - Math.floor(j / 2) * 2.1);
          part('box', BODY, ci, K_ACCENT, vc, 1.2, mat(X(x), cy, zf(x), 0, 0, 0, X(1.1), X(sh * .44), X(2.4)), FX);
        }
        mark(6, 1.5);
        node();
      }
    });
    rig.chest = {x:0, y:Y(TH * .3), z:X(L.segs[0].D * .5)};
    rig.base = {x:0, y:hov * .45, z:0};                    // the hover field glows in the gap under the torso

    /* head: a rounded skull with a visor; one eye per LOAD on it */
    const HW = L.HW, HD = HW * .8, zH = X(HW * .06), fc = L.E ? C.amber : C.slate;
    const skullZ = y => zH + X(HD / 2) * Math.sqrt(Math.max(0, 1 - Math.pow((y - L.skullY) / (L.skullH / 2), 2)));   // its front at chamber height y
    const HEAD = group(G_HEAD, BODY, 0, Y(L.bot), zH * .5);
    part('cyl', BODY, -1, K_PLATE, C.brass, 0, rod(0, Y(7), 0, 0, Y(L.bot - 4), zH, X(9)), {cc:fc});
    part('sphere', HEAD, -1, K_PLATE, C.gunmetal, 0, mat(0, Y(L.skullY), zH, 0, 0, 0, X(HW), X(L.skullH), X(HD)), {cc:fc});
    const yv = L.fy + L.fh / 2, zV = skullZ(yv) + X(1.4), zB = zH + X(HD * .1);
    part('box', HEAD, -1, K_ACCENT, fc, .7, mat(0, Y(yv), (zV + zB) / 2 - X(.4), 0, 0, 0, X(L.fw + 2.6), X(L.fh + 2.6), zV - zB));
    part('box', HEAD, -1, K_DARK, C.dark, 0, mat(0, Y(yv), (zV + zB) / 2, 0, 0, 0, X(L.fw), X(L.fh), zV - zB));
    if(!L.E) part('box', HEAD, -1, K_ACCENT, C.crimson, .8, mat(0, Y(yv), zV + X(.3), 0, 0, 0, X(L.fw - 14), X(1.4), X(.8)), FX);
    if(L.grille){
      const gy = L.fy + L.fh + 5.25;
      for(const gx of [-4, 0, 4]) part('box', HEAD, -1, K_DARK, C.dark, 0, mat(X(gx), Y(gy), skullZ(gy), 0, 0, 0, X(1.3), X(4.5), X(1.6)), FX);
    }
    rig.eye = [0, Y(L.hcy), zH];

    /* The pupil of a sensor eye, by what the eye reads (crPupil): flat black shapes on the glowing iris. */
    const pupil = (g, ci, kind, r, ry, ph) => {
      const z = X(r * .55 + .3), m = Math.min(r, ry);
      const P = (mesh, local, q) => part(mesh, g, ci, K_DARK, C.pupil, 0, local, Object.assign({flags:F_NOSHADOW | F_UNLIT}, q));
      switch(kind){
        case 'beat':  P('sphere', mat(0, 0, z, 0, 0, 0, X(r * .76), X(r * .76), X(r * .3)), {anim:A_BEAT}); break;
        case 'cross': P('torus', mat(0, 0, z, 0, Math.PI / 2, 0, X(m * .55 / .4), X(3), X(m * .55 / .4)));
                      P('box', mat(0, 0, z, 0, 0, 0, X(r * 1.7), X(1), X(.6))); P('box', mat(0, 0, z, 0, 0, 0, X(1), X(ry * 1.7), X(.6))); break;
        case 'gem':   P('gem', mat(0, 0, z, 0, 0, 0, X(r * .84), X(ry * 1.24), X(r * .3))); break;
        case 'ring':  P('torus', mat(0, 0, z, 0, Math.PI / 2, 0, X(m * .45 / .4), X(3), X(m * .45 / .4))); break;
        case 'clock': P('box', mat(0, X(ry * .39), z, 0, 0, 0, X(Math.max(1, r * .2)), X(ry * .78), X(.6)), {anim:A_CLOCK});
                      P('sphere', mat(0, 0, z, 0, 0, 0, X(r * .34), X(r * .34), X(r * .2))); break;
        case 'scan':  P('box', mat(0, 0, z, 0, 0, 0, X(r * .4), X(ry * 1.52), X(.6)), {anim:A_SCAN, a0:X(r * .45), a1:ph}); break;
        case 'slit':  P('sphere', mat(0, 0, z, 0, 0, 0, X(r * .34), X(ry * 1.64), X(r * .25))); break;
        case 'twin':  for(const sx of [-1, 1]) P('sphere', mat(X(sx * r * .34), 0, z, 0, 0, 0, X(r * .48), X(r * .48), X(r * .25))); break;
        case 'dice':  [[-.32, .28], [.32, .28], [0, -.32]].forEach(([dx, dy], k) =>
                        P('sphere', mat(X(r * dx), X(ry * dy), z, 0, 0, 0, X(r * .36), X(r * .36), X(r * .22)), {anim:A_DICE, a0:ph + k * .33})); break;
      }
    };
    L.eyes.forEach(e => {
      const ci = e.p.ci, col = hex(e.col), ph = phaseOf(ci), EY = group(G_EYE, HEAD, X(e.x), Y(e.y), zV, ci, ph);
      rig.color[ci] = col; rig.anchors[ci] = {g:EY, x:0, y:0, z:X(e.r * .4), size:X(e.r * 4.5)};
      part('sphere', EY, ci, K_ACCENT, col, 1.8, mat(0, 0, 0, 0, 0, 0, X(2 * e.r), X(2 * e.ry), X(e.r * 1.1)), FX);
      part('torus', EY, ci, K_PLATE, C.brass, 0, mat(0, 0, X(.2), 0, Math.PI / 2, 0, X((e.r + 2.2) / .4), X(7), X((e.ry + 2.2) / .4)), {cc:col, flags:F_NOSHADOW});   // brass bezel
      pupil(EY, ci, e.kind, e.r, e.ry, ph);
    });

    /* feelers: a curved stalk from the skull with the comparison's tip; they lean back like antennae */
    L.feelers.forEach(fl => {
      const ci = fl.p.ci, FG = group(G_FEELER, HEAD, X(fl.bx), Y(fl.by), zH, ci, phaseOf(ci));
      const ca = Math.cos(fl.ang), sa = Math.sin(fl.ang), at = (x, y) => [X(x), -X(y)];
      const tipAt = (lx, ly) => at(fl.tx + lx * ca - ly * sa, fl.ty + lx * sa + ly * ca);
      const m = at(fl.qx * .5 + fl.tx * .25, fl.qy * .5 + fl.ty * .25), e = at(fl.tx, fl.ty);
      part('cyl', FG, ci, K_ACCENT, C.steel, .3, rod(0, 0, 0, m[0], m[1], 0, X(1.8)));
      part('sphere', FG, ci, K_ACCENT, C.steel, .3, mat(m[0], m[1], 0, 0, 0, 0, X(3.5), X(3.5), X(3.5)), FX);
      part('cyl', FG, ci, K_ACCENT, C.steel, .3, rod(m[0], m[1], 0, e[0], e[1], 0, X(1.6)));
      const dot = (lx, ly, r) => { const q = tipAt(lx, ly); part('sphere', FG, ci, K_ACCENT, C.steel, 2.2, mat(q[0], q[1], 0, 0, 0, 0, X(2 * r), X(2 * r), X(2 * r)), FX); };
      const bar = (ax, ay, bx, by) => { const a = tipAt(ax, ay), b = tipAt(bx, by); part('cyl', FG, ci, K_ACCENT, C.steel, .6, rod(a[0], a[1], 0, b[0], b[1], 0, X(.9)), FX); };
      if(fl.cond === '=='){ dot(1, -2.4, 2.1); dot(1, 2.4, 2.1); }                       // equal: twin tips
      else if(fl.cond === '!='){ bar(-1, 0, 5, -4); bar(-1, 0, 5, 4); dot(5.5, -4, 1.8); dot(5.5, 4, 1.8); }   // not equal: forked
      else { if(fl.cond.length > 1) bar(-1.5, -3.6, -1.5, 3.6); dot(2, 0, 3); }          // or-equal comparisons get a crossbar
      rig.color[ci] = C.steel; rig.anchors[ci] = {g:FG, x:e[0], y:e[1], z:0, size:X(16)};
    });

    /* tail: a chain of segments under the torso, each one a joint that sways */
    if(L.tails.length){
      const ry = Y(TH + 1), rz = -X(L.segs[L.segs.length - 1].D * .22), tube = mix(C.bone, C.steel, .3);
      let parent = BODY;
      L.tails.forEach((t, j) => {
        const ci = t.p.ci, ay = ry + X(t.y0), az = rz + X(t.z0), by = ry + X(t.y1), bz = rz + X(t.z1);
        const TG = group(G_TAIL, parent, 0, ay, az, ci, 0, -1, j);
        part('cyl', TG, ci, K_ACCENT, tube, .12, rod(0, ay, az, 0, by, bz, X(t.r)), {cc:C.steel});
        part('sphere', TG, ci, K_PLATE, C.brass, 0, mat(0, by, bz, 0, 0, 0, X(t.r * 1.9), X(t.r * 1.9), X(t.r * 1.9)), {cc:C.steel});
        if(j === L.tails.length - 1){                         // the tip: a ring for a loop back, a barb for a jump ahead
          const dy = -Math.cos(t.beta), dz = -Math.sin(t.beta), tk = L.tk;
          if(t.loop) part('torus', TG, ci, K_ACCENT, C.steel, .9, mat(0, by + X(5 * tk * dy), bz + X(5 * tk * dz), 0, 0, Math.PI / 2, X(10.5 * tk), X(10.5 * tk), X(10.5 * tk)));
          else part('cone', TG, ci, K_ACCENT, C.steel, .5, rod(0, by, bz, 0, by + X((t.r + 9 * tk) * dy), bz + X((t.r + 9 * tk) * dz), X(t.r)));
        }
        rig.color[ci] = C.steel; rig.anchors[ci] = {g:TG, x:0, y:by, z:bz, size:X(t.r * 5)};
        parent = TG;
      });
    }

    /* The weapon at the end of a limb (crTool): chamber units from the hand, +x along the forearm,
       scaled by k like the chamber scales it with the power. Returns its tip and middle in the forearm frame. */
    const weapon = (key, FO, ci, li, col, x0, k, pw, reg) => {
      const at = (x, y) => [x0 + x * k, -y * k];
      const W = {li, gw:1}, Wn = {li, gw:1, flags:F_NOSHADOW}, Bq = {cc:col, li, gw:.3};
      const ball = (x, y, r, kind, c, em, q) => { const p = at(x, y); part('sphere', FO, ci, kind, c, em, mat(p[0], p[1], 0, 0, 0, 0, 2 * r * k, 2 * r * k, 2 * r * k), q); };
      const stick = (mesh, ax, ay, bx, by, r, rz, kind, c, em, q) => { const a = at(ax, ay), b = at(bx, by); part(mesh, FO, ci, kind, c, em, rod(a[0], a[1], 0, b[0], b[1], 0, r * k, rz * k), q); };
      const aura = (p, size, kind) => rig.glows.push({grp:FO, x:p[0], y:p[1], z:0, size, col, kind, li, ph:0});
      switch(key){
        case 'strike': {                                      // a claw: one talon, plus one more for every 4 power
          const n = reg ? 2 : 1 + Math.floor(pw / 4);
          ball(0, 0, 3.6, K_PLATE, C.brass, 0, Bq);
          for(let i = 0; i < n; i++){
            const a = (i - (n - 1) / 2) * 24 * DEG, p = at(Math.cos(a) * 1.5, Math.sin(a) * 1.5);
            part('blade', FO, ci, K_ACCENT, col, .6, mat(p[0], p[1], 0, 0, (i - (n - 1) / 2) * .35, -a, 15.5 * k, 21.8 * k, 40 * k), W);
          }
          return {tip:at(17, -.6), mid:at(9, 0)};
        }
        case 'guard': {                                       // a curved shield with a boss
          stick('cyl', 0, 0, 6, 0, 1.6, 1.6, K_PLATE, C.brass, 0, Bq);
          const p = at(6, 0);
          part('shield', FO, ci, K_ACCENT, col, .35, mat(p[0], p[1], 0, 0, 0, 0, 46 * k, 26 * k, 24 * k), W);
          ball(13.4, 0, 2.2, K_PLATE, C.brass, 0, Bq);
          return {tip:at(14.5, 0), mid:at(10, 0)};
        }
        case 'feint': {                                       // a sickle: the chamber's crescent in three pieces
          stick('box', 1, .2, 10.5, -7.7, 2.3, .8, K_ACCENT, col, .55, W);
          stick('box', 10.5, -7.7, 22, -8.4, 2.6, .8, K_ACCENT, col, .55, W);
          const a = at(22, -8.4), b = at(31, -2.5), dx = b[0] - a[0], dy = b[1] - a[1];
          part('blade', FO, ci, K_ACCENT, col, .55, mat(a[0], a[1], 0, 0, Math.PI, -Math.atan2(dy, dx), Math.hypot(dx, dy), 4.7 / .22 * k, 1.6 / .06 * k), W);
          return {tip:at(31, -2.5), mid:at(16, -7)};
        }
        case 'counter': {                                     // a mirror dish with three rays
          stick('cyl', 0, 0, 5, 0, 1.4, 1.4, K_PLATE, C.brass, 0, Bq);
          const p = at(5, 0);
          part('shield', FO, ci, K_ACCENT, col, .7, mat(p[0], p[1], 0, 0, 0, 0, 26.7 * k, 25 * k, 20 * k), W);
          stick('cyl', 13.5, -8, 20, -12.5, .75, .75, K_ACCENT, col, 1.4, Wn);
          stick('cyl', 16, 0, 23.5, 0, .75, .75, K_ACCENT, col, 1.4, Wn);
          stick('cyl', 13.5, 8, 20, 12.5, .75, .75, K_ACCENT, col, 1.4, Wn);
          return {tip:at(12, 0), mid:at(9, 0)};
        }
        case 'focus': {                                       // a crystal in an aura
          stick('cyl', 0, 0, 2.5, 0, 1.3, 1.3, K_PLATE, C.brass, 0, Bq);
          const p = at(11.5, 0);
          part('gem', FO, ci, K_ACCENT, col, 1.8, mat(p[0], p[1], 0, 0, 0, 0, 19 * k, 13 * k, 13 * k), {li, gw:1, pulse:P_BREATHE});
          aura(at(11, 0), 32 * k, GL_FOCUS);
          return {tip:at(21, 0), mid:p};
        }
        case 'heal': {                                        // a glowing pod marked with a cross
          const p = at(9, 0);
          part('sphere', FO, ci, K_ACCENT, col, 1.5, mat(p[0], p[1], 0, 0, 0, 0, 14 * k, 14 * k, 14 * k), {li, gw:1, pulse:P_BREATHE});
          part('box', FO, ci, K_DARK, C.dark, 0, mat(p[0], p[1], 0, 0, 0, 0, 7.2 * k, 1.8 * k, 14.8 * k), FX);
          part('box', FO, ci, K_DARK, C.dark, 0, mat(p[0], p[1], 0, 0, 0, 0, 1.8 * k, 7.2 * k, 14.8 * k), FX);
          aura(p, 35 * k, GL_HEAL);
          return {tip:at(16, 0), mid:p};
        }
        case 'drain': {                                       // a needle with a drop of life at its tip
          const p = at(4, 0);
          part('sphere', FO, ci, K_PLATE, C.brass, 0, mat(p[0], p[1], 0, 0, 0, 0, 10.8 * k, 8.4 * k, 8.4 * k), Bq);
          stick('cone', 8.5, 0, 27, 0, 1.7, 1.7, K_ACCENT, col, .7, W);
          ball(29.5, 1.4, 1.8, K_ACCENT, col, 2.2, Wn);
          stick('cone', 29.5, .6, 29.5, -2.2, 1.5, 1.5, K_ACCENT, col, 2.2, Wn);
          return {tip:at(27, 0), mid:at(15, 0)};
        }
        case 'yield': {                                       // a pennant on a pole; it flaps
          stick('cyl', 0, 0, 18, 0, .9, .9, K_ACCENT, col, .2, W);
          stick('cyl', 18, 0, 18, -13, .8, .8, K_ACCENT, col, .2, W);
          const a = at(18, -9), b = at(31, -9);
          part('cone', FO, ci, K_ACCENT, col, .35, rod(a[0], a[1], 0, b[0], b[1], 0, 4 * k, .45 * k), {li, gw:1, anim:A_FLAP, a0:a[0], a1:.3, ph:phaseOf(ci)});
          return {tip:b, mid:at(24, -9)};
        }
      }
      ball(4, 0, 4, K_PLATE, C.brass, 0, Bq);                 // Stall: a bare knob
      return {tip:at(8, 0), mid:at(4, 0)};
    };

    /* limbs: a two-bone arm from the torso side with the weapon at the hand */
    L.limbs.forEach(l => {
      const ci = l.p.ci, li = rig.limbs.length, col = hex(MOVES[l.move].color), id = rig.ids[ci];
      const x = X(l.s * l.sx), y = Y(l.sy), z = X(segAt(l.sy).D * .12), Lu = X(l.len * .52), Lf = X(l.len * .48);
      const UP = group(G_UPPER, BODY, x, y, z, ci, phaseOf(ci), li), FO = group(G_FORE, UP, Lu, 0, 0, ci, 0, li);
      const bone = mix(C.bone, col, .4), ru = X(l.t / 2 + .6), rf = X(l.t * .41 + .6), q = {cc:col, li, gw:.2};
      part('sphere', UP, ci, K_PLATE, C.brass, 0, mat(0, 0, 0, 0, 0, 0, X(l.t * 1.4), X(l.t * 1.4), X(l.t * 1.4)), q);
      part('cyl', UP, ci, K_PLATE, bone, .1, rod(0, 0, 0, Lu, 0, 0, ru), q);
      part('sphere', FO, ci, K_PLATE, C.brass, 0, mat(0, 0, 0, 0, 0, 0, X(l.t * 1.1), X(l.t * 1.1), X(l.t * 1.1)), q);
      part('cyl', FO, ci, K_PLATE, bone, .1, rod(0, 0, 0, Lf, 0, 0, rf), q);
      if(l.reg){                                              // power from a register: energy pulses along the limb
        part('cyl', UP, ci, K_ACCENT, col, 1.4, rod(0, ru * .8, 0, Lu, rf * .8, 0, X(.9)), {li, gw:.5, pulse:P_FLOW, flags:F_NOSHADOW});
        part('cyl', FO, ci, K_ACCENT, col, 1.4, rod(0, rf * .8, 0, Lf, rf * .8, 0, X(.9)), {li, gw:.5, pulse:P_FLOW, ph:1.5, flags:F_NOSHADOW});
      }
      const w = weapon(l.key, FO, ci, li, col, Lf, l.sc * S, l.pw, l.reg);
      rig.limbs.push({ci, cardId:id, move:l.move, s:l.s, phi:l.phi, x, y, z, up:UP, fore:FO,
        tip:{x:w.tip[0], y:w.tip[1], z:0}, mid:{x:w.mid[0], y:w.mid[1], z:0}, psi:PSI0, raise:0, bend:0, glow:0});
      if(id !== undefined && id !== null) rig.byCard.set(id, li);
      rig.color[ci] = col; rig.anchors[ci] = {g:FO, x:w.mid[0], y:w.mid[1], z:0, size:X(26 * l.sc)};
    });

    /* drones: placed the chamber's way by the 3D rest pose of the element they tend (just outside it, or
       below the drone they tend), nudged by the chamber's offsets so that no two overlap */
    posture(rig, null, true);
    const ds = S * 1.15;
    L.drones.forEach(d => {
      const ci = d.p.ci, ph = phaseOf(ci), a = d.target >= 0 ? rig.anchors[d.target] : null;
      let hx = X(d.x), hy = Y(d.y), hz = zH;                  // nothing to tend: parked beside the head
      if(a){
        const w = apply([0, 0, 0], rig.groups[a.g].world, a);
        hx = d.onDrone ? w[0] : d.side * (Math.max(Math.abs(w[0]), X(d.out)) + X(22));
        hy = w[1] - X(d.onDrone ? 18 : 0); hz = w[2];
        hx += X(d.dx); hy -= X(d.dy);
      }
      const DG = group(G_DRONE, BODY, hx, hy, hz, ci, ph, -1, 2 * ds, .05);
      part('hex', DG, ci, K_PLATE, C.enamel, 0, rod(0, 0, -3.2 * ds, 0, 0, 3.2 * ds, 6.5 * ds), {cc:C.rose});
      part('sphere', DG, ci, K_ACCENT, C.rose, 2.2, mat(0, 0, 0, 0, 0, 0, 7.4 * ds, 7.4 * ds, 7.4 * ds), FX);
      part('cyl', DG, ci, K_DARK, C.dark, 0, rod(0, 5.6 * ds, 0, 0, 9.6 * ds, 0, .7 * ds), FX);
      part('box', DG, ci, K_ACCENT, C.rose, .8, mat(0, 9.8 * ds, 0, 0, 0, 0, 14 * ds, .8 * ds, 2.4 * ds), {anim:A_ROTOR, a0:ph, flags:F_NOSHADOW});
      rig.glows.push({grp:DG, x:0, y:0, z:0, size:16 * ds, col:C.rose, kind:GL_DRONE, li:-1, ph});
      rig.drones.push({ci, g:DG, target:d.target});
      rig.color[ci] = C.rose; rig.anchors[ci] = {g:DG, x:0, y:0, z:0, size:16 * ds};
      posture(rig, null, true);                               // a later drone may tend this one
    });

    /* a rebuilt program keeps its motion: no snap back to rest when decay rewrites a card. Without opts.prev
       (zone.js rebuilds with just the team) the rig stays fresh until its first draw, which takes the motion
       from the rig that fighter was drawn with last, unless that was a while ago or before a respawn. */
    if(inherit(rig, o.prev)) rig.fresh = false;
    return rig;
  }
  /* The motion of prev (body and limbs, matched by card id) carried over to rig. */
  function inherit(rig, prev){
    if(!prev || prev === rig || !prev.anim || !prev.byCard || !prev.limbs) return false;
    Object.assign(rig.anim, prev.anim);
    for(const l of rig.limbs){
      const j = prev.byCard.get(l.cardId), q = j === undefined ? null : prev.limbs[j];
      if(q){ l.psi = q.psi; l.raise = q.raise; l.bend = q.bend; l.glow = q.glow; }
    }
    return true;
  }

  /* ---------- posing ----------
     The per-frame helpers take no number arguments and return none: V8 boxes every floating-point
     argument or result of a call it does not inline, and with many creatures in many states sharing
     this code it inlines less. Numbers travel in the joints' pose arrays and in {x, y, z} objects. */

  /* o = T · Ry · Rx · Rz · S from p = [tx, ty, tz, yaw, pitch, roll, sx, sy, sz] (as ZM.m4.compose). */
  function composeP(o, p){
    const cy = Math.cos(p[3]), sy = Math.sin(p[3]), cp = Math.cos(p[4]), sp = Math.sin(p[4]), cr = Math.cos(p[5]), sr = Math.sin(p[5]);
    o[0] = (cy * cr + sy * sp * sr) * p[6]; o[1] = cp * sr * p[6]; o[2] = (cy * sp * sr - sy * cr) * p[6]; o[3] = 0;
    o[4] = (sy * sp * cr - cy * sr) * p[7]; o[5] = cp * cr * p[7]; o[6] = (sy * sr + cy * sp * cr) * p[7]; o[7] = 0;
    o[8] = sy * cp * p[8]; o[9] = -sp * p[8]; o[10] = cy * cp * p[8]; o[11] = 0;
    o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; o[15] = 1;
    return o;
  }
  /* o = o · T(−pivot): makes a transform built around the origin turn about the joint's pivot instead. */
  function pivotG(o, g){
    const x = g.x, y = g.y, z = g.z;
    o[12] -= o[0] * x + o[4] * y + o[8] * z;
    o[13] -= o[1] * x + o[5] * y + o[9] * z;
    o[14] -= o[2] * x + o[6] * y + o[10] * z;
  }
  /* out = M · (s.x, s.y, s.z, 1) */
  function apply(out, m, s){
    const x = s.x, y = s.y, z = s.z;
    out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    return out;
  }

  /* Every joint's world matrix for the fighter, from the rig's animation state. Without a fighter the
     creature stands at the origin; `still` drops the idle loops (the rest pose build() measures). */
  function posture(rig, f, still){
    const a = rig.anim, G = rig.groups, t = a.t, idle = still ? 0 : 1;
    for(let i = 0; i < G.length; i++){
      const g = G[i], o = g.local, p = g.pose;
      switch(g.type){
        case G_ROOT:
          if(f && f.pos){ p[0] = +f.pos[0] || 0; p[1] = +f.pos[1] || 0; p[2] = +f.pos[2] || 0; p[3] = Number.isFinite(+f.yaw) ? +f.yaw : 0; composeP(g.world, p); }
          else m4.identity(g.world);
          continue;
        case G_BODY:                                          // hover bob, lean, dash stretch, stagger jolt, collapse
          p[1] = g.y + idle * .05 * a.bob * Math.sin(TAU * t / 4.2) + a.rise - a.sink; p[2] = a.shove;
          p[4] = a.lean + a.fall + a.jolt; p[5] = a.roll;
          p[6] = 1 - .08 * a.stretch; p[7] = 1 - .1 * a.stretch; p[8] = 1 + .3 * a.stretch;
          pivotG(composeP(o, p), g);
          break;
        case G_HEAD:                                          // the chamber's head tilt; it stays level as the body leans
          p[4] = a.droop - .35 * a.lean; p[5] = idle * 1.6 * DEG * Math.sin(TAU * t / 6.4);
          pivotG(composeP(o, p), g);
          break;
        case G_FEELER:
          p[4] = SWEEP - .8 * a.droop; p[5] = idle * 6 * DEG * Math.sin(TAU * (t + g.ph) / 2.6);
          composeP(o, p);
          break;
        case G_TAIL: {                                        // a sway that travels down the chain; it trails when moving
          const j = g.v0;
          p[3] = idle * (j ? 2.5 : 4) * DEG * Math.sin(TAU * t / 3.8 - j * .5);
          p[4] = idle * 2 * DEG * Math.sin(TAU * t / 2.9 - j * .7) + (j ? 0 : a.trail - .6 * a.droop);
          pivotG(composeP(o, p), g);
          break;
        }
        case G_UPPER: {                                       // the arm's plane turns about the shoulder; raise tilts it up
          const l = rig.limbs[g.li];
          p[3] = l.s > 0 ? -l.psi : Math.PI + l.psi;
          p[5] = l.raise - l.phi + idle * 3.5 * DEG * Math.sin(TAU * (t + g.ph) / 3.2);
          composeP(o, p);
          break;
        }
        case G_FORE: p[5] = FOLD + rig.limbs[g.li].bend; composeP(o, p); break;
        case G_DRONE: {                                       // bob and a slow orbit about its post
          const q = TAU * (t + g.ph) / 2.6;
          p[0] = g.x + idle * g.v1 * Math.cos(q * .5); p[1] = g.y + idle * g.v0 * Math.sin(q); p[2] = g.z + idle * g.v1 * Math.sin(q * .5);
          composeP(o, p);
          break;
        }
        case G_GYRO: p[3] = idle * (t * 3.9 + g.ph); p[4] = .21; composeP(o, p); break;   // spinning, its tilt precessing
        case G_EYE: {                                         // the chamber's blink: a quick close at 96 % of a 6.5 s loop
          const u = (((t + g.ph * 2.1) / 6.5) % 1 + 1) % 1, open = u < .93 ? 1 : u < .96 ? 1 - (u - .93) / .03 * .92 : .08 + (u - .96) / .04 * .92;
          p[7] = still ? 1 : Math.max(.06, open * (1 - .85 * a.dim));
          composeP(o, p);
          break;
        }
      }
      m4.mul(g.world, G[g.parent].world, o);
    }
  }

  /* A part's own small loop (pupils, rotors, the flag) on top of its rest transform. */
  const TMP = m4.create(), ROT = m4.create();
  function animated(p, a){
    const t = a.t;
    switch(p.anim){
      case A_BEAT: {                                          // the chamber's heartbeat: 1 → 1.35 → 1.1 → 1
        const u = ((t / 1.15) % 1 + 1) % 1, k = u < .15 ? 1 + u / .15 * .35 : u < .28 ? 1.35 - (u - .15) / .13 * .25 : u < .4 ? 1.1 - (u - .28) / .12 * .1 : 1;
        TMP.set(p.local);
        for(let c = 0; c < 12; c += 4){ TMP[c] *= k; TMP[c + 1] *= k; TMP[c + 2] *= k; }
        return TMP;
      }
      case A_SCAN: TMP.set(p.local); TMP[12] += p.a0 * Math.sin(TAU * (t + p.a1) / 2.2); return TMP;
      case A_CLOCK: {                                         // the hand turns once in 7 s, clockwise seen from the front
        const q = -TAU * t / 7, c = Math.cos(q), s = Math.sin(q);
        m4.identity(ROT); ROT[0] = c; ROT[1] = s; ROT[4] = -s; ROT[5] = c;
        return m4.mul(TMP, ROT, p.local);
      }
      case A_ROTOR: case A_FLAP: {                            // about the vertical axis; the flag about its post at x = a0
        const q = p.anim === A_ROTOR ? t * 26 + p.a0 : p.a1 * Math.sin(t * 7 + p.ph), c = Math.cos(q), s = Math.sin(q);
        m4.identity(ROT); ROT[0] = c; ROT[2] = -s; ROT[8] = s; ROT[10] = c;
        if(p.anim === A_FLAP){ ROT[12] = p.a0 * (1 - c); ROT[14] = p.a0 * s; }
        return m4.mul(TMP, ROT, p.local);
      }
    }
    return p.local;
  }

  /* ---------- animation, driven by the fighter ----------
     Every value eases toward its target with exponential smoothing (ZM.damp, written out):
     k = 1 − e^(−rate·dt) is the share of the gap closed this frame, the same at any frame rate. */
  function update(rig, f, vw){
    const a = rig.anim, t = Number.isFinite(vw.t) ? vw.t : a.t, dt = vw.dt > 0 ? Math.min(vw.dt, .1) : 0;
    const st = f.state || 'idle', ph = f.phase, act = f.action, actId = act ? act.cardId : null;
    const dead = f.alive === false || st === 'dead', yielded = st === 'yielded', dash = st === 'feint' && ph !== 'recover';
    /* Bad numbers from outside must not reach the eased state, where a NaN would stay for good. */
    const vel = f.vel || ZERO3, vx = Math.max(-50, Math.min(50, +vel[0] || 0)), vy = Math.max(-50, Math.min(50, +vel[1] || 0)), vz = Math.max(-50, Math.min(50, +vel[2] || 0));
    const yaw = Number.isFinite(+f.yaw) ? +f.yaw : 0, sy = Math.sin(yaw), cy = Math.cos(yaw);
    const fwd = Math.max(-1, Math.min(1, (vx * sy + vz * cy) / 9.5)), side = Math.max(-1, Math.min(1, (vx * cy - vz * sy) / 9.5));
    const run = Math.min(1, Math.sqrt(vx * vx + vz * vz) / 9.5), air = f.onGround === false ? 1 : 0, sT = +f.stateT || 0;
    const k2 = 1 - Math.exp(-2 * dt), k3 = 1 - Math.exp(-3 * dt), k4 = 1 - Math.exp(-4 * dt), k6 = 1 - Math.exp(-6 * dt);
    if(dt > 0 && Number.isFinite(a.yaw)){                     // turning rate, for leaning into turns
      let d = (yaw - a.yaw) % TAU;
      d = d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
      a.turn += (Math.max(-6, Math.min(6, d / dt)) - a.turn) * (1 - Math.exp(-8 * dt));
    }
    a.yaw = yaw; a.t = t; a.dead = dead ? 1 : 0;
    a.lean +=((dead ? 0 : fwd * .2 + (dash ? .3 : 0) - air * Math.max(-.12, Math.min(.12, vy * .015))) - a.lean) * k6;
    a.roll += ((dead ? 0 : -side * .14 - Math.max(-.12, Math.min(.12, a.turn * .035))) - a.roll) * k6;
    a.rise += ((st === 'focus' ? .1 : 0) - a.rise) * k4;
    a.stretch += ((dash ? 1 : 0) - a.stretch) * (1 - Math.exp(-18 * dt));
    a.sink += ((dead ? rig.hover * .92 : yielded || st === 'yielding' ? .12 : 0) - a.sink) * (dead ? 1 - Math.exp(-2.2 * dt) : k4);
    a.fall += ((dead ? .55 : 0) - a.fall) * (1 - Math.exp(-2.5 * dt));
    a.dim += ((dead ? 1 : yielded ? .45 : 0) - a.dim) * k2;
    a.droop += ((dead ? .6 : yielded ? .25 : 0) - a.droop) * k3;
    a.trail += (run * .45 + air * .2 - a.trail) * k4;
    a.bob = 1 - .6 * run;
    const ring = st === 'stagger' ? Math.exp(-sT * 6) : 0;    // a jolt that rings out
    a.jolt = ring ? -.3 * ring * Math.cos(sT * 34) : 0; a.shove = -.12 * ring;
    const hurt = +f.hurtT;
    a.flash = hurt >= 0 && hurt < .15 ? 1 - hurt / .15 : 0;
    a.counter += ((st === 'counter' && ph !== 'recover' ? 1 : 0) - a.counter) * (1 - Math.exp(-16 * dt));

    const kg = 1 - Math.exp(-10 * dt);
    for(let i = 0; i < rig.limbs.length; i++){
      const l = rig.limbs[i], mine = actId !== null && actId !== undefined && l.cardId === actId;
      let P = POSE.rest;
      if(dead) P = POSE.dead;
      else switch(st){
        case 'strike': if(mine) P = ph === 'windup' ? POSE.windup : ph === 'active' ? POSE.active : POSE.rest; break;
        case 'guard': if(l.move === 2) P = POSE.guard; break;
        case 'feint': P = mine ? POSE.feint : POSE.trail; break;
        case 'counter': if(mine) P = POSE.counter; break;
        case 'focus': if(l.move === 5) P = POSE.focus; break;
        case 'heal': if(l.move === 6) P = POSE.heal; break;
        case 'drain': if(mine) P = null; break;
        case 'yielding': case 'yielded': if(l.move === 8) P = POSE.yield; break;
        case 'stagger': P = POSE.stagger; break;
      }
      let psi, raise, bend, rate, glow;
      if(P){ psi = P[0]; raise = P[1] + P[5] * l.phi; bend = P[2]; rate = P[3]; glow = P[4]; }
      else {                                                  // Drain: the needle arm points straight at the target
        const tg = f.target, tp = tg && tg.pos, pos = f.pos || ZERO3;
        let dx = 0, dy = 0, dz = 1;                           // no usable target: straight ahead
        if(tp){
          const wx = tp[0] - pos[0], wy = tp[1] + (+tg.height || 2) * .55 - pos[1], wz = tp[2] - pos[2];
          if(Number.isFinite(wx + wy + wz)){ dx = wx * cy - wz * sy - l.x; dy = wy - l.y; dz = wx * sy + wz * cy - l.z; }
        }
        psi = Math.atan2(dz, l.s * dx); raise = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)) + l.phi; bend = -FOLD; rate = 24; glow = 1;
      }
      if(P === POSE.rest){ psi -= run * .3; raise += air * .18; }
      else if(P === POSE.heal) glow += .8 * Math.sin(t * 14);
      if(mine && st === 'counter') glow += 2.4 * a.counter;    // the mirror flashes while the window is open
      const k = 1 - Math.exp(-rate * dt);
      let d = (psi - l.psi) % TAU;
      d = d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
      l.psi += d * k;
      if(l.psi > Math.PI) l.psi -= TAU; else if(l.psi < -Math.PI) l.psi += TAU;
      l.raise += (raise - l.raise) * k;
      l.bend += (bend - l.bend) * k;
      l.glow += (glow - l.glow) * kg;
    }
  }

  /* ---------- drawing ---------- */
  const V = [0, 0, 0], W = [0, 0, 0], ORIGIN = Object.freeze({x:0, y:0, z:0});
  const LAST = new WeakMap();                                 // fighter → the rig it was last drawn with
  /* A new rig carries on the motion of the one before only when it continues it: drawn moments ago (decay rewrote a
     card mid-fight), and not a respawn, where combat brings the same fighter object back to life at the Lab. */
  const continues = (prev, f, vw) => !(prev.anim.dead && f.alive !== false && f.state !== 'dead') &&
    !(Number.isFinite(vw.t) && Math.abs(vw.t - prev.anim.t) > .5);
  function draw(rig, f, view, dl){
    if(!rig || !f || !dl) return;
    const vw = view || NOOPT, a = rig.anim;
    if(typeof f === 'object' && LAST.get(f) !== rig){          // a rebuilt rig (decay, crumble, repair): carry the motion on
      const prev = LAST.get(f);
      if(rig.fresh && prev && continues(prev, f, vw)) inherit(rig, prev);
      LAST.set(f, rig);
    }
    rig.fresh = false;
    update(rig, f, vw);
    posture(rig, f, false);
    const t = a.t, cards = rig.cards, lit = rig.lit, mut = rig.mut, worn = rig.worn;
    const map = vw.lit && typeof vw.lit.get === 'function' ? vw.lit : null;
    for(let i = 0; i < cards.length; i++){                    // the cards' live state: kernel light, mutation, wear
      const c = cards[i];
      lit[i] = map && c ? Math.min(1, Math.max(0, +map.get(c.id) || 0)) : 0;
      mut[i] = c && c.orig && isMutated(c) ? 1 : 0;
      worn[i] = c && c.integ <= 1 ? 1 : 0;
    }
    const pl = vw.primedId !== null && vw.primedId !== undefined && rig.byCard.has(vw.primedId) ? rig.byCard.get(vw.primedId) : -1;
    const flash = a.flash * .6, dim = a.dim, G = rig.groups, P = rig.parts;
    for(let i = 0; i < P.length; i++){
      const p = P[i], ci = p.ci;
      if(p.anim === A_DICE && ((t + p.a0) % 1 + 1) % 1 >= .5) continue;   // the dice dots blink in turn
      m4.mul(p.world, G[p.g].world, p.anim ? animated(p, a) : p.local);
      let r = p.r, g = p.gr, b = p.b, e = p.em, rim = 0, fl = p.flags;
      if(p.pulse === P_FLOW) e *= .55 + .45 * Math.sin(t * 7 - p.ph * 2);
      else if(p.pulse === P_BREATHE) e *= .8 + .2 * Math.sin(TAU * t / 1.8);
      if(p.li >= 0){ e += rig.limbs[p.li].glow * p.gw; if(p.li === pl) rim = 1; }
      if(ci >= 0){
        const l = lit[ci];
        if(l > 0 && p.kind !== K_DARK){ r += (p.lr - r) * l * .5; g += (p.lg - g) * l * .5; b += (p.lb - b) * l * .5; e = e * (1 + 1.5 * l) + .9 * l; }
        if(mut[ci] && rim < .8) rim = .8;
        if(worn[ci]) fl |= F_FLICKER;
      }
      if(flash > 0){ r += (C.flash[0] - r) * flash; g += (C.flash[1] - g) * flash; b += (C.flash[2] - b) * flash; e += flash * 1.4; }
      if(dim > 0){ const q = 1 - .45 * dim; r *= q; g *= q; b *= q; e *= 1 - .85 * dim; }
      dl.mesh(p.mesh, p.world, r, g, b, Math.max(0, e), rim, fl);
    }
    sprites(rig, f, vw, dl, pl);
  }

  /* Every glow and beam leaves through one call site each, with its numbers waiting in V, W and SP
     (size or width, alpha): a draw-list method called from one small place stays inlinable, so its
     float arguments are never boxed however many kinds of glow a creature shows. */
  const SP = new Float64Array(2), COUNTER_FLASH = Object.freeze([1, .62, .42]);
  function glowAt(dl, col){ dl.glow(V[0], V[1], V[2], SP[0], col[0], col[1], col[2], SP[1]); }
  function beamVW(dl, col){ dl.beam(V[0], V[1], V[2], W[0], W[1], W[2], SP[0], col[0], col[1], col[2], SP[1]); }

  /* Glows, beams and the hover field around the posed creature. */
  function sprites(rig, f, vw, dl, pl){
    const a = rig.anim, t = a.t, G = rig.groups, pos = f.pos || ZERO3, live = 1 - a.dim, air = f.onGround === false ? .5 : 1;
    const tc = TEAM[vw.team || rig.team] || TEAM.wild, px = +pos[0] || 0, py = +pos[1] || 0, pz = +pos[2] || 0;
    /* the hover field: a disc in the team's colour on the ground, like the chamber's hover glow */
    dl.disc(px, py + .03, pz, rig.radius * 1.15, tc[0], tc[1], tc[2], .3 * air * live);
    dl.ring(px, py + .04, pz, rig.radius * .92, .05, tc[0], tc[1], tc[2], .26 * air * live);
    apply(V, G[rig.body].world, rig.base);
    SP[0] = rig.radius * 1.3; SP[1] = .22 * live; glowAt(dl, tc);
    for(let i = 0; i < rig.glows.length; i++){               // focus and heal auras, drone cores
      const gl = rig.glows[i];
      apply(V, G[gl.grp].world, gl);
      SP[0] = gl.size; SP[1] = .45 + .15 * Math.sin(t * 5 + gl.ph * 3);
      if(gl.kind !== GL_DRONE){
        const lg = Math.max(0, rig.limbs[gl.li].glow);
        SP[0] *= 1 + .35 * lg; SP[1] = (.1 + .12 * (.5 + .5 * Math.sin(TAU * t / 1.8))) * (1 + 1.6 * lg);
      }
      SP[1] = Math.min(1, SP[1]) * live;
      glowAt(dl, gl.col);
    }
    for(let i = 0; i < rig.drones.length; i++){              // each drone's beam to the element it tends
      const d = rig.drones[i], an = d.target >= 0 ? rig.anchors[d.target] : null;
      if(!an) continue;
      apply(V, G[d.g].world, ORIGIN); apply(W, G[an.g].world, an);
      SP[0] = .02; SP[1] = (.3 + .2 * Math.sin(t * 6 + i)) * live;
      beamVW(dl, C.rose);
    }
    for(let ci = 0; ci < rig.cards.length; ci++){             // the kernel's running line flares up
      const l = rig.lit[ci], an = rig.anchors[ci];
      if(l < .02 || !an) continue;
      apply(V, G[an.g].world, an);
      SP[0] = an.size * (1 + .4 * l); SP[1] = .55 * l * live;
      glowAt(dl, rig.color[ci]);
    }
    if(pl >= 0){                                              // the primed limb: the kernel's chosen move, in sync
      const l = rig.limbs[pl];
      apply(V, G[l.fore].world, l.mid);
      SP[0] = .45 + .12 * Math.sin(t * 6); SP[1] = .4 * live;
      glowAt(dl, C.iso);
    }
    if(a.counter > .03 && f.action && f.action.move === 4){   // the open counter window (not the next move's limb)
      const li = rig.byCard.get(f.action.cardId);
      if(li !== undefined){
        apply(V, G[rig.limbs[li].fore].world, rig.limbs[li].mid);
        SP[0] = .9; SP[1] = .6 * a.counter;
        glowAt(dl, COUNTER_FLASH);
      }
    }
  }

  /* ---------- queries ---------- */
  /* The pieces of those cards' elements at the current pose, for debris. */
  function detach(rig, f, cardIds){
    const out = [];
    if(!rig || cardIds === null || cardIds === undefined) return out;
    const want = new Set(typeof cardIds === 'object' && Symbol.iterator in cardIds ? cardIds : [cardIds]);
    posture(rig, f, false);
    for(const p of rig.parts){
      if(p.ci < 0 || !want.has(rig.ids[p.ci])) continue;
      out.push({mesh:p.mesh, m:m4.mul(new Float32Array(16), rig.groups[p.g].world, p.local), color:[p.r, p.gr, p.b], emissive:p.em});
    }
    return out;
  }
  /* World position of a limb's weapon tip (the chest when the card is not a limb). */
  function tip(rig, f, cardId, out){
    const o = out || [0, 0, 0];
    if(!rig){
      const p = (f && f.pos) || ZERO3;
      o[0] = +p[0] || 0; o[1] = (+p[1] || 0) + ((f && +f.height) || 2) * .55; o[2] = +p[2] || 0;
      return o;
    }
    posture(rig, f, false);
    const li = rig.byCard.get(cardId);
    if(li !== undefined){ const l = rig.limbs[li]; return apply(o, rig.groups[l.fore].world, l.tip); }
    return apply(o, rig.groups[rig.body].world, rig.chest);
  }
  /* The body's size without building it (combat's collision and reach). */
  function measure(cards){
    const L = layout(cards);
    return {radius:L.radius, height:L.height, hover:L.hover};
  }

  return {measure, build, draw, detach, tip};
})();

/* Lets Node load this file for tests. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports) module.exports = ZBody;
