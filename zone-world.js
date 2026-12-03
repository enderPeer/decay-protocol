/* ============================================================
   ZONE WORLD — the Exclusion Zone: a procedural open world of
   six biomes around the Lab. The same seed builds the same world.
     ground     a 401 × 401 height grid, 4 m apart (1.6 km square).
                height() and normal() interpolate exactly the
                triangles the renderer draws (SPEC §4), so fighters
                stand on the very ground the player sees
     biomes     a noise-warped nearest-centre map; each biome shapes
                the ground (dunes, flats and mesas, hills, craters,
                terraces, ridges) and brings its own props and
                glowing accents; a mountain ring closes the border
     arenas     a flat plateau per biome with a ring floor, pillars,
                a beacon and a repair bay; darker roads with lamps in
                the biome's colour lead there from the Lab
     colliders  vertical cylinders under every big prop, found
                through a 16 m spatial hash; collide() also keeps
                fighters inside the mountain ring
   No DOM access in here; Node can load it for tests.
   ============================================================ */
const ZWorld = (() => {
  const {clamp, lerp, smooth, hex, rng, noise, strSeed, wrap, m4, TAU} = ZM;

  const SIZE = 1600, RES = 401, HALF = SIZE / 2, CELL = SIZE / (RES - 1), N = RES * RES, LAST = RES - 1;
  const WALK = .9;                  // fighters stop where edge() reaches this: the foot of the mountain ring, 720 m out on the axes
  const HC = 16, HN = SIZE / HC;    // collider hash: 16 m cells
  const LAB_R = 45;                 // the Lab's flat pad
  const ARENA_R = 16, ARENA_FLAT = 46, ARENA_SKIRT = 84, PILLAR_R = 24, CLEAR_R = 60;
  const BLEND = 14;                 // biome weights fall off as e^(−extra distance / BLEND): borders fade over ~40 m
  const ss = t => t * t * (3 - 2 * t);
  /* The border as a rounded square: 0 at the Lab, 1 on the edge midpoints, 1.12 in the corners. */
  const edge = (x, z) => { const a = x / HALF, b = z / HALF, a2 = a * a, b2 = b * b; return Math.pow(a2 * a2 * a2 + b2 * b2 * b2, 1 / 6); };
  const hasPreset = key => typeof PRESETS !== 'undefined' && !!PRESETS && Object.prototype.hasOwnProperty.call(PRESETS, key);

  /* The six biomes in order of difficulty. bearing: compass degrees from the Lab (0 = north = −Z, 90 = east = +X);
     bias shrinks (+) or grows (−) a region in the nearest-centre map; ground: the biome's ground colours (sRGB). */
  const BIOMES = [
    {id:'dunes', name:'Rust Dunes', color:'#d18352', bearing:180, dist:340, bias:-12, tier:1,
      ground:['#5b4232', '#77583e', '#3b2a1f'],
      blurb:'Rolling dunes of rust and the wrecks of old machines. A gentle place to start.'},
    {id:'flats', name:'Isotope Flats', color:'#b8e038', bearing:46, dist:370, bias:0, tier:2,
      ground:['#3a4131', '#5b5d48', '#4d5d2c'],
      blurb:'Salt flats and mesas where isotope pools glow between crystal shards.'},
    {id:'ashwood', name:'Ashwood', color:'#5ab8a8', bearing:312, dist:370, bias:0, tier:2,
      ground:['#4a4946', '#5d5b56', '#272624'],
      blurb:'A dead forest of ash-grey trunks. Cold lights drift between them.'},
    {id:'craters', name:'Glass Craters', color:'#5b9ec2', bearing:250, dist:400, bias:0, tier:3,
      ground:['#3a3f41', '#53524d', '#172430'],
      blurb:'Blast craters fused to glass. Blue crystals grow where the heat was worst.'},
    {id:'ruins', name:'Reactor Ruins', color:'#e05a47', bearing:114, dist:410, bias:0, tier:4,
      ground:['#45443e', '#56544c', '#2a2927', '#4b3526'],
      blurb:'Broken walls and cooling towers around a dead reactor.'},
    {id:'apex', name:'The Apex', color:'#cc6677', bearing:0, dist:600, bias:60, tier:5,
      ground:['#4a4a4d', '#6c6963', '#35363a'],
      blurb:'A high plateau of knife-edge ridges, held by the strongest evolved programs.'},
  ];
  /* One arena per biome. lift raises (or sinks) its plateau against the ground around it. */
  const ARENAS = {
    dunes:{id:'rust-pit', name:'Rust Pit', champion:'burn', fallback:'burn', dist:250, lift:-3},
    flats:{id:'glow-basin', name:'Glow Basin', champion:'ghost', fallback:'ghost', dist:285, lift:-1},
    ashwood:{id:'ash-ring', name:'Ash Ring', champion:'mender', fallback:'mender', dist:290, lift:0},
    craters:{id:'glass-bowl', name:'Glass Bowl', champion:'siphon', fallback:'siphon', dist:330, lift:0},
    ruins:{id:'core-yard', name:'Core Yard', champion:'champ3', fallback:'chameleon', dist:360, lift:0},
    apex:{id:'apex-ring', name:'Apex Ring', champion:'champ1', fallback:'leech', dist:545, lift:2},
  };
  /* Wild specimens per biome as [PRESETS key, weight]. Keys missing from PRESETS are dropped at create time;
     the Apex falls back to plain bots when no evolved champions are installed. */
  const WILD = {
    dunes:[['burn', 3], ['chameleon', 2]],
    flats:[['ghost', 3], ['siphon', 2], ['chameleon', 2]],
    ashwood:[['leech', 2], ['mender', 3]],
    craters:[['chameleon', 2], ['siphon', 3], ['ghost', 2]],
    ruins:[['mender', 2], ['siphon', 3], ['champ5', 2]],
    apex:[['champ2', 2], ['champ4', 2], ['champ6', 2]],
  };
  const WILD_FALLBACK = {apex:[['siphon', 3], ['ghost', 2]]};
  /* Prop colours (linear): dark olive metal, concrete, rust and ash; the glowing accents use the game's palette. */
  const C = Object.fromEntries(Object.entries({
    concrete:'#5c5a51', concreteDark:'#3b3a35', metal:'#2b3128', metalHi:'#4a5245', cable:'#1b1d1a', pillar:'#4b4a43',
    floor:'#2c2f29', rust:'#6a3a22', rustDark:'#3e2519', rustHi:'#87502f', ash:'#55524c', char:'#232220', bone:'#8c8776',
    stone:'#4c4a44', sand:'#6b5039', slate:'#45494b', drum:'#3d3a2c', screen:'#10140f',
    amber:'#e59a24', amberHot:'#f2b44b', iso:'#b8e038', phosphor:'#67c97a', crimson:'#e05a47', steel:'#5b9ec2',
    teal:'#5ab8a8', copper:'#d18352', rose:'#cc6677', ice:'#a6d4e4', lamp:'#ffd9a0',
  }).map(([k, v]) => [k, hex(v)]));
  /* Ground colours that belong to no biome (linear). */
  const GC = Object.fromEntries(Object.entries({
    rock:'#37352f', cliff:'#292825', peak:'#6b6861', lab:'#5a5a51', plateau:'#33342e', road:'#1c1c19',
  }).map(([k, v]) => [k, hex(v)]));

  function create(seed = 74){
    const s0 = typeof seed === 'string' ? strSeed(seed) : Math.floor(Number(seed) || 0) >>> 0;
    const sub = k => (s0 + Math.imul(k, 0x9e3779b9)) >>> 0;
    const nWarp = noise(sub(1)), nBase = noise(sub(2)), nShape = noise(sub(3)), nRidge = noise(sub(4)), nMount = noise(sub(5)), nTone = noise(sub(6));
    const rand = rng(sub(7));
    const NB = BIOMES.length;
    const biomes = BIOMES.map(b => {
      const a = b.bearing * Math.PI / 180;
      return {id:b.id, name:b.name, color:b.color, x:Math.round(Math.sin(a) * b.dist), z:Math.round(-Math.cos(a) * b.dist), tier:b.tier, blurb:b.blurb};
    });
    const bi = id => biomes.findIndex(b => b.id === id);

    const H = new Float32Array(N), COL = new Float32Array(N * 3);
    const BI = new Uint8Array(N), BW = new Float32Array(N * NB);           // nearest biome, and every biome's blend weight
    const DUNE = new Float32Array(N), GLASS = new Float32Array(N), RIM = new Float32Array(N), CRUST = new Float32Array(N);
    const PAD = new Uint8Array(N);      // 1 the Lab's pad, 2 an arena plateau (both exactly flat), 3 an arena's ring floor
    const PD = new Float32Array(N).fill(1e9), PS = new Int32Array(N).fill(-1), PT = new Float32Array(N);   // nearest road: distance, segment, position along it

    const sampleAt = (x, z) => clamp(Math.round((z + HALF) / CELL), 0, LAST) * RES + clamp(Math.round((x + HALF) / CELL), 0, LAST);
    /* Calls fn(k, d, x, z) for every grid sample within rad of (cx, cz). */
    function around(cx, cz, rad, fn){
      const i0 = Math.max(0, Math.ceil((cx - rad + HALF) / CELL)), i1 = Math.min(LAST, Math.floor((cx + rad + HALF) / CELL));
      const j0 = Math.max(0, Math.ceil((cz - rad + HALF) / CELL)), j1 = Math.min(LAST, Math.floor((cz + rad + HALF) / CELL));
      for(let j = j0; j <= j1; j++){
        const z = -HALF + j * CELL, dz = z - cz;
        for(let i = i0; i <= i1; i++){
          const x = -HALF + i * CELL, dx = x - cx, d = Math.sqrt(dx * dx + dz * dz);
          if(d <= rad) fn(j * RES + i, d, x, z);
        }
      }
    }

    /* ---------- queries on the height grid (generation uses them too) ---------- */
    // The cell under (x, z): its first sample and the fractions inside it. Outside the map the point is clamped to the edge.
    let qk = 0, qfx = 0, qfz = 0;
    function locate(x, z){
      let u = (x + HALF) / CELL, v = (z + HALF) / CELL;
      u = u < 0 ? 0 : u > LAST ? LAST : u;
      v = v < 0 ? 0 : v > LAST ? LAST : v;
      const i = u < LAST ? Math.floor(u) : LAST - 1, j = v < LAST ? Math.floor(v) : LAST - 1;
      qk = j * RES + i; qfx = u - i; qfz = v - j;
    }
    /* Terrain height: exactly the renderer's triangles (SPEC §4). */
    function height(x, z){
      locate(x, z);
      const k = qk, a = H[k];
      return qfz >= qfx ? a + qfx * (H[k + RES + 1] - H[k + RES]) + qfz * (H[k + RES] - a)
                        : a + qfx * (H[k + 1] - a) + qfz * (H[k + RES + 1] - H[k + 1]);
    }
    /* The unit normal of the triangle under (x, z): the up vector (−∂h/∂x, 1, −∂h/∂z), normalised. */
    function normal(x, z, out = [0, 1, 0]){
      locate(x, z);
      const k = qk, a = H[k];
      let dx, dz;                       // height change across one cell, along x and z
      if(qfz >= qfx){ dx = H[k + RES + 1] - H[k + RES]; dz = H[k + RES] - a; }
      else { dx = H[k + 1] - a; dz = H[k + RES + 1] - H[k + 1]; }
      const l = Math.sqrt(dx * dx + CELL * CELL + dz * dz);
      out[0] = -dx / l; out[1] = CELL / l; out[2] = -dz / l;
      return out;
    }
    const nrm = [0, 1, 0];
    const upness = (x, z) => normal(x, z, nrm)[1];

    /* ---------- the grid loops' helpers ---------- */
    // Smooth fields are sampled every 16 m (every 4th sample) and interpolated: 10 k noise calls instead of 160 k each.
    const WC = LAST / 4 + 1;
    const coarse = f => { const F = new Float32Array(WC * WC); for(let j = 0; j < WC; j++) for(let i = 0; i < WC; i++) F[j * WC + i] = f(-HALF + i * 16, -HALF + j * 16); return F; };
    let ca = 0, c00 = 0, c10 = 0, c01 = 0, c11 = 0;      // the current sample's coarse cell and bilinear weights
    function cellAt(i, j){
      const ci = Math.min(WC - 2, i >> 2), cj = Math.min(WC - 2, j >> 2), fx = (i - ci * 4) / 4, fz = (j - cj * 4) / 4;
      ca = cj * WC + ci; c00 = (1 - fx) * (1 - fz); c10 = fx * (1 - fz); c01 = (1 - fx) * fz; c11 = fx * fz;
    }
    const cf = F => c00 * F[ca] + c10 * F[ca + 1] + c01 * F[ca + WC] + c11 * F[ca + WC + 1];
    // edge(x, z)^6 of a grid sample is E6[i] + E6[j]: no power function in the loops
    const E6 = new Float64Array(RES).map((_, i) => ((-HALF + i * CELL) / HALF) ** 6), WALK6 = WALK ** 6;

    /* ---------- 1. the biome map ---------- */
    const WX = coarse((x, z) => 130 * nWarp.fbm(x / 480, z / 480, 3) + 36 * nWarp.fbm(x / 140 + 5.1, z / 140, 2));
    const WZ = coarse((x, z) => 130 * nWarp.fbm(x / 480 + 19.7, z / 480 - 7.3, 3) + 36 * nWarp.fbm(x / 140, z / 140 - 8.3, 2));
    const BORDER = new Float32Array(N);   // 1 on a border between two biomes, fading to 0 about 45 m inside either
    const BXs = biomes.map(b => b.x), BZs = biomes.map(b => b.z), BIAS = BIOMES.map(b => b.bias), sc = new Float64Array(NB);
    const BOX = biomes.map(() => [Infinity, Infinity, -Infinity, -Infinity]);   // where each biome lies inside the border
    // Every pass over the whole grid lives in a function of its own: V8 optimises those, while create() is too big for it.
    function mapBiomes(){
      for(let j = 0; j < RES; j++){
        const z = -HALF + j * CELL;
        for(let i = 0; i < RES; i++){
          const x = -HALF + i * CELL, k = j * RES + i;
          cellAt(i, j);
          const wx = x + cf(WX), wz = z + cf(WZ);
          let best = 0, min = Infinity, second = Infinity;
          for(let q = 0; q < NB; q++){
            const ex = wx - BXs[q], ez = wz - BZs[q], s = Math.sqrt(ex * ex + ez * ez) + BIAS[q];
            sc[q] = s;
            if(s < min){ second = min; min = s; best = q; } else if(s < second) second = s;
          }
          BORDER[k] = 1 - smooth(0, 90, second - min);
          let sum = 0;
          for(let q = 0; q < NB; q++){ const w = sc[q] - min < 6 * BLEND ? Math.exp((min - sc[q]) / BLEND) : 0; sc[q] = w; sum += w; }
          for(let q = 0; q < NB; q++) BW[k * NB + q] = sc[q] / sum;
          BI[k] = best;
          if(E6[i] + E6[j] < WALK6){ const B = BOX[best]; B[0] = Math.min(B[0], x); B[1] = Math.min(B[1], z); B[2] = Math.max(B[2], x); B[3] = Math.max(B[3], z); }
        }
      }
    }
    mapBiomes();
    const biomeIndex = (x, z) => BI[sampleAt(x, z)];
    /* A random spot well inside biome q (off its border ridges, no further out than maxEdge) that passes ok(x, z), or null. */
    function spotIn(q, tries, ok, maxEdge = WALK - .03){
      const [x0, z0, x1, z1] = BOX[q];
      for(let t = 0; t < tries; t++){
        const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0), k = sampleAt(x, z);
        if(BI[k] === q && BORDER[k] < .3 && edge(x, z) < maxEdge && ok(x, z)) return [x, z];
      }
      return null;
    }
    const dist = (a, x, z) => Math.hypot(a.x - x, a.z - z);
    const clearOf = (list, x, z, r, f = 1) => list.every(c => dist(c, x, z) > (c.r + r) * f);

    /* ---------- 2. the Lab, the arenas and the roads between them ---------- */
    const lab = {x:0, z:0, y:0, r:LAB_R};
    const arenas = biomes.map((b, q) => {
      const A = ARENAS[b.id], brg = (BIOMES[q].bearing + rand.range(-7, 7)) * Math.PI / 180, d = A.dist + rand.range(-10, 10);
      let x = Math.sin(brg) * d, z = -Math.cos(brg) * d;
      // the noise warp can bend a border across the spot: walk towards the biome's centre until it is home
      for(let t = 0; t < 20 && biomeIndex(x, z) !== q; t++){ x = lerp(x, b.x, .12); z = lerp(z, b.z, .12); }
      return {id:A.id, name:A.name, biome:b.id, x, z, y:0, r:ARENA_R, champion:A.champion, fallback:A.fallback, tier:b.tier};
    });
    // Each road wanders a little on its way out and runs straight into the Lab and into its arena.
    const paths = arenas.map((a, q) => {
      const dx = a.x - lab.x, dz = a.z - lab.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, n = Math.ceil(L / 6);
      const amp = Math.min(36, L * .08), ph = rand() * 40, pts = [];
      for(let s = 0; s <= n; s++){
        const t = s / n, off = amp * 1.9 * Math.sin(Math.PI * t) * nShape.fbm(ph + t * L / 160, q * 5.3 + .5, 2);
        pts.push([lab.x + dx * t - uz * off, lab.z + dz * t + ux * off]);
      }
      return {arena:a, pts, ux, uz, color:hex(biomes[q].color)};
    });
    /* Where road p crosses the circle of radius R around (cx, cz), walking from the Lab: [x, z, yaw of the road there]. */
    function roadCross(p, cx, cz, R, fromEnd){
      const pts = fromEnd ? [...p.pts].reverse() : p.pts;
      for(let s = 1; s < pts.length; s++){
        const [x, z] = pts[s], [xa, za] = pts[s - 1];
        if(Math.hypot(x - cx, z - cz) >= R) return [x, z, Math.atan2(x - xa, z - za)];
      }
      const [x, z] = pts[pts.length - 1];
      return [x, z, Math.atan2(x - cx, z - cz)];
    }
    // the distance from every sample to the nearest road, which segment that is and where along it
    const SEGP = [], SEGI = [];
    paths.forEach((p, q) => {
      for(let s = 0; s + 1 < p.pts.length; s++){
        const g = SEGP.length, [ax, az] = p.pts[s], [bx, bz] = p.pts[s + 1], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
        SEGP.push(q); SEGI.push(s);
        around((ax + bx) / 2, (az + bz) / 2, Math.sqrt(l2) / 2 + 40, (k, _, x, z) => {
          const t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1), px = ax + ex * t - x, pz = az + ez * t - z, d = Math.sqrt(px * px + pz * pz);
          if(d < PD[k]){ PD[k] = d; PS[k] = g; PT[k] = t; }
        });
      }
    });
    const roadDist = (x, z) => PD[sampleAt(x, z)];
    const pathGap = (p, x, z) => Math.min(...p.pts.map(([px, pz]) => Math.hypot(px - x, pz - z)));
    // Stations: the compiler terminal and a repair bay at the Lab, and a repair bay beside every arena, off its road.
    const stations = [
      {id:'lab-compiler', kind:'compiler', name:'Compiler terminal', x:lab.x - 6.5, z:lab.z + 14, r:4.5},
      {id:'lab-repair', kind:'repair', name:'Lab repair bay', x:lab.x + 7, z:lab.z + 14, r:4.5},
    ];
    arenas.forEach((a, q) => {
      const p = paths[q], side = s => [a.x - p.ux * 36 - p.uz * 9 * s, a.z - p.uz * 36 + p.ux * 9 * s];
      const L = side(1), R = side(-1), [x, z] = pathGap(p, ...L) > pathGap(p, ...R) ? L : R;
      stations.push({id:`${a.id}-repair`, kind:'repair', name:`${a.name} repair bay`, x, z, r:4.5});
    });

    /* ---------- 3. landforms that reshape the ground ---------- */
    const qD = bi('dunes'), qF = bi('flats'), qA = bi('ashwood'), qC = bi('craters'), qR = bi('ruins'), qX = bi('apex');
    const keep = [{x:lab.x, z:lab.z, r:LAB_R + 40}, ...arenas.map(a => ({x:a.x, z:a.z, r:ARENA_SKIRT}))];
    // craters: the Glass Bowl arena sits on the floor of one, the Great Crater is the biome's landmark
    const bowl = arenas[qC], craters = [{x:bowl.x, z:bowl.z, r:80, depth:13, rim:5}];
    // landmarks stay off the foothills of the mountain ring (edge .8), where they would be hard to reach and to see
    const great = spotIn(qC, 600, (x, z) => clearOf(keep, x, z, 100, .9) && clearOf(craters, x, z, 100, .8) && roadDist(x, z) > 70, .8);
    if(great) craters.push({x:great[0], z:great[1], r:100, depth:17, rim:7, poi:'Great Crater'});
    for(let n = 0; n < 12; n++){
      const r = 20 + rand() * 36, p = spotIn(qC, 80, (x, z) => clearOf(keep, x, z, r, .8) && clearOf(craters, x, z, r, .6) && roadDist(x, z) > r * .75);
      if(p) craters.push({x:p[0], z:p[1], r, depth:r * (.16 + rand() * .08), rim:2 + r * .07});
    }
    // mesas on the flats
    const buttes = [];
    for(let n = 0; n < 7; n++){
      const r = 22 + rand() * 24, h = 7 + rand() * 9;
      const p = spotIn(qF, 120, (x, z) => clearOf(keep, x, z, r) && clearOf(buttes, x, z, r, 1.3) && roadDist(x, z) > r + 18);
      if(p) buttes.push({x:p[0], z:p[1], r, h});
    }
    // the reactor and its cooling towers stand on levelled plinths
    const towers = [];
    for(let n = 0; n < 4; n++){
      const r = 12 + rand() * 4, broken = n === 3, h = broken ? 24 + rand() * 6 : 40 + rand() * 14;
      const p = spotIn(qR, 300, (x, z) => clearOf(keep, x, z, r + 14) && clearOf(towers, x, z, r + 16) && roadDist(x, z) > r + 22, .82);
      if(p) towers.push({x:p[0], z:p[1], r, h, broken, y:0});
    }
    const rs = spotIn(qR, 500, (x, z) => clearOf(keep, x, z, 32) && clearOf(towers, x, z, 34) && roadDist(x, z) > 42, .8);
    const reactor = rs && {x:rs[0], z:rs[1], r:19, yaw:rand() * TAU, y:0};

    /* ---------- 4. heights ---------- */
    // Each biome's own ground, added on top of a shared base and blended by the biome weights.
    // The broad shapes come from coarse fields; only sharp crests and fine detail are evaluated per sample.
    const BASE = coarse((x, z) => 2 + 8 * nBase.fbm(x / 520, z / 520, 2));
    const DSHIFT = coarse((x, z) => 30 * nShape.fbm(x / 190, z / 190, 2) / 54 + .6 * nShape.n2((z * .8 - x * .6) / 310, 3.7));
    const DAMP = coarse((x, z) => 5 + 4 * nShape.fbm((z * .8 - x * .6) / 170 + 11.3, (x * .8 + z * .6) / 430, 2));
    const FLATS = coarse((x, z) => -3.6 + 2.2 * nShape.fbm(x / 130, z / 130, 2));
    const HILLS = coarse((x, z) => 4 + 22 * nShape.fbm(x / 190, z / 190, 3));
    const BUMPS = coarse((x, z) => 2 + 7 * nShape.fbm(x / 210, z / 210, 3) + 3 * nRidge.ridge(x / 70, z / 70, 2));
    const TERRACE = coarse((x, z) => 2.4 * (nShape.fbm(x / 230, z / 230, 3) + .7));
    const GATE = coarse((x, z) => smooth(-.12, .18, nShape.fbm(x / 260 + 3.3, z / 260 - 5.1, 2)));
    const FOOT = coarse((x, z) => 4 + 9 * (.5 + nMount.fbm(x / 110, z / 110, 2)));
    const HF = [];
    HF[qD] = (x, z, k) => {             // dunes across a south-westerly wind: gentle windward slopes, steep lee faces
      const t = (x * .8 + z * .6) / 54 + cf(DSHIFT), f = t - Math.floor(t), p = f < .7 ? ss(f / .7) : 1 - ss((f - .7) / .3);
      DUNE[k] = p;
      return 1 + cf(DAMP) * p;
    };
    HF[qF] = () => cf(FLATS);
    HF[qA] = (x, z) => cf(HILLS) + 9 * nRidge.ridge(x / 110, z / 110, 3);
    HF[qC] = () => cf(BUMPS);
    HF[qR] = () => {                    // terraces 3.4 m apart with ramps between them: an excavated industrial site
      const v = cf(TERRACE), f = Math.floor(v);
      return 1 + 3.4 * (f + ss(clamp((v - f - .42) / .16, 0, 1)));
    };
    HF[qX] = (x, z) => {                // the plateau climbs away from the Lab and breaks into ridges
      const rise = smooth(330, 600, Math.sqrt(x * x + z * z));
      return 8 + rise * (50 + 40 * (nRidge.ridge(x / 160, z / 160, 4) - .45)) + 2.5 * nShape.fbm(x / 45, z / 45, 2);
    };
    function raiseGround(){
      const FOOT6 = .76 ** 6;
      for(let j = 0; j < RES; j++){
        const z = -HALF + j * CELL;
        for(let i = 0; i < RES; i++){
          const x = -HALF + i * CELL, k = j * RES + i;
          cellAt(i, j);
          let h = cf(BASE) + 2.2 * nBase.fbm(x / 64 + 40, z / 64, 3);
          for(let q = 0; q < NB; q++){ const w = BW[k * NB + q]; if(w > .002) h += w * HF[q](x, z, k); }
          // ridgelines along the borders, so each biome reads as its own valley: broken into stretches,
          // and kept away from the Lab and the roads so every biome stays a short walk from the hub
          const rb = BORDER[k];
          if(rb > .01){
            const keepOut = smooth(150, 300, Math.sqrt(x * x + z * z)) * smooth(14, 60, PD[k]) * cf(GATE);
            if(keepOut > 0) h += (14 + 22 * nRidge.ridge(x / 130, z / 130, 3)) * ss(rb) * keepOut;
          }
          // the mountain ring: foothills, then cliffs rising to ridged peaks at the border
          const e6 = E6[i] + E6[j];
          if(e6 > FOOT6){
            const e = Math.pow(e6, 1 / 6), cliff = smooth(.885, .995, e);
            h += smooth(.76, .9, e) * cf(FOOT);
            if(cliff > 0) h += Math.pow(cliff, 1.2) * (90 + 140 * nMount.ridge(x / 230, z / 230, 4)) + cliff * 16 * nMount.fbm(x / 40, z / 40, 2);
          }
          H[k] = h;
        }
      }
    }
    raiseGround();

    /* ---------- 5. stamps: craters, mesas, plinths, pads, roads, pools ---------- */
    for(const c of craters) around(c.x, c.z, c.r * 1.7, (k, d) => {
      const t = d / c.r, rim = Math.exp(-(((t - 1) / .24) ** 2));
      H[k] += c.rim * rim - (t < 1 ? c.depth * (1 - smooth(.3, 1, t)) : 0);
      RIM[k] = Math.max(RIM[k], rim);
      if(t < .65) GLASS[k] = Math.max(GLASS[k], 1 - smooth(.3, .65, t));
    });
    for(const b of buttes) around(b.x, b.z, b.r * 1.4, (k, d, x, z) => {
      const rr = b.r * (1 + .16 * nShape.fbm(x / 24, z / 24, 2));
      H[k] += b.h * (1 - smooth(.8, 1.05, d / rr));
    });
    const meanH = (cx, cz, r) => { let s = 0, n = 0; around(cx, cz, r, k => { s += H[k]; n++; }); return n ? s / n : height(cx, cz); };
    /* Levels a disc of radius r0 to y and blends it into the ground by r1 (a ragged skirt). pad marks the disc for colouring. */
    function flatten(cx, cz, y, r0, r1, pad = 0){
      around(cx, cz, r1 * 1.25, (k, d, x, z) => {
        const rr = r1 + (r1 - r0) * .22 * nShape.n2(x / 28, z / 28);
        if(d <= r0){ H[k] = y; if(pad) PAD[k] = pad; }
        else if(d < rr) H[k] = lerp(y, H[k], ss((d - r0) / (rr - r0)));
      });
    }
    for(const t of towers){ t.y = meanH(t.x, t.z, t.r); flatten(t.x, t.z, t.y, t.r + 3, t.r + 16); }
    if(reactor){ reactor.y = meanH(reactor.x, reactor.z, 20); flatten(reactor.x, reactor.z, reactor.y, 22, 38); }
    // levelled a little past the pad, so the whole pad (whose triangles reach 2.8 m further) is exactly flat
    lab.y = meanH(lab.x, lab.z, LAB_R);
    flatten(lab.x, lab.z, lab.y, LAB_R + 3, LAB_R + 40, 1);
    for(const a of arenas){
      a.y = meanH(a.x, a.z, ARENA_FLAT) + ARENAS[a.biome].lift;
      flatten(a.x, a.z, a.y, ARENA_FLAT, ARENA_SKIRT, 2);
      around(a.x, a.z, ARENA_R + .5, k => { PAD[k] = 3; });
    }
    // Roads: the ground eases towards a smoothed profile of itself along each road, so they climb steadily.
    const profiles = paths.map(p => {
      const raw = p.pts.map(([x, z]) => height(x, z));
      return raw.map((_, s) => {
        let sw = 0, sv = 0;
        for(let o = -6; o <= 6; o++){ const w = Math.exp(-o * o / 18); sw += w; sv += w * raw[clamp(s + o, 0, raw.length - 1)]; }
        return sv / sw;
      });
    });
    function easeRoads(){
      for(let k = 0; k < N; k++){
        const d = PD[k];
        if(d >= 12 || PAD[k]) continue;
        const g = PS[k], Y = profiles[SEGP[g]], s = SEGI[g];
        H[k] = lerp(H[k], lerp(Y[s], Y[s + 1], PT[k]), .88 * (1 - smooth(3.5, 12, d)));
      }
    }
    easeRoads();
    // Isotope pools: a lake, a ring around the Glow Basin, scattered pools on the flats and leaks in the ruins.
    // A pool carves a dish of samples (radius rc: at least the centre sample and its four neighbours) under its surface.
    // Only triangles touching the dish can dip below the surface, and they all lie within rc + 5.66 m: the glowing disc
    // reaches just past that, so its rim always hides under the bank, and the surface sits under every bank sample those
    // triangles can reach, so the disc never floats over a dip. Pools go where the ground is even enough for that.
    const pools = [], dishOf = r => Math.max(4.2, r - 1.5);
    const unevenness = (x, z, r) => { let lo = Infinity, hi = -Infinity; around(x, z, r, k => { lo = Math.min(lo, H[k]); hi = Math.max(hi, H[k]); }); return hi - lo; };
    const poolOk = (x, z, r, rough = 2.5) => clearOf(keep, x, z, r + 8) && clearOf(buttes, x, z, r + 14, 1.05) && clearOf(pools, x, z, r + 14) &&
      clearOf(towers, x, z, r + 12) && (!reactor || dist(reactor, x, z) > reactor.r + r + 12) && roadDist(x, z) > r + 18 && unevenness(x, z, dishOf(r) + 11.4) <= rough;
    const lake = spotIn(qF, 800, (x, z) => roadDist(x, z) > 50 && poolOk(x, z, 24, 3.5), .8);
    if(lake) pools.push({x:lake[0], z:lake[1], r:24, poi:'Glow Lake'});
    const basin = arenas[qF];
    for(let n = 0; n < 7; n++){
      const a = n / 7 * TAU + rand() * .6, d = ARENA_SKIRT + 10 + rand() * 16, r = 5.5 + rand() * 3, x = basin.x + Math.sin(a) * d, z = basin.z + Math.cos(a) * d;
      if(biomeIndex(x, z) === qF && edge(x, z) < WALK - .03 && poolOk(x, z, r)) pools.push({x, z, r});
    }
    for(let n = 0; n < 22; n++){
      const r = 5.5 + rand() * 6.5, p = spotIn(qF, 100, (x, z) => poolOk(x, z, r));
      if(p) pools.push({x:p[0], z:p[1], r});
    }
    for(let n = 0; n < 5; n++){
      const r = 5.5 + rand() * 2.5, p = spotIn(qR, 100, (x, z) => poolOk(x, z, r));
      if(p) pools.push({x:p[0], z:p[1], r});
    }
    for(const p of pools){
      const rc = dishOf(p.r);
      p.x = Math.round(p.x / CELL) * CELL; p.z = Math.round(p.z / CELL) * CELL;     // centred on a sample, which lies under water
      let lo = Infinity;
      around(p.x, p.z, rc + 11.4, k => { lo = Math.min(lo, H[k]); });
      p.y = lo - .25; p.disc = rc + 5.7;
      around(p.x, p.z, rc, (k, d) => { H[k] = Math.min(H[k], p.y - .3 - .6 * (1 - (d / rc) ** 2)); });
      around(p.x, p.z, p.r + 7, (k, d) => { CRUST[k] = Math.max(CRUST[k], 1 - smooth(p.r - 1, p.r + 7, d)); });
    }
    const lakePool = lake && pools.find(p => p.poi);

    /* ---------- 6. ground colours (linear rgb) ---------- */
    function paintGround(){
      const G = BIOMES.map(b => b.ground.map(hex)), c = [0, 0, 0], t = [0, 0, 0];
      const set = (o, a) => { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; };
      const mixIn = (o, a, w) => { if(w > 0){ o[0] += (a[0] - o[0]) * w; o[1] += (a[1] - o[1]) * w; o[2] += (a[2] - o[2]) * w; } };
      // patches of light and dark ground: wide ones from coarse fields, small ones per sample
      const tone = (x, z, s, a, b) => smooth(a, b, nTone.fbm(x / s, z / s, 2));
      const patches = (s, a, b, dx = 0) => coarse((x, z) => smooth(a, b, nTone.fbm((x + dx) / s, z / s, 2)));
      const MOTTLE = coarse((x, z) => 1 + .13 * nTone.fbm(x / 110, z / 110, 3));
      const ASH_LIGHT = patches(70, .15, .45, 90), RUIN_LIGHT = patches(60, .1, .4), APEX_ROCK = patches(50, -.2, .2);
      const ground = [];
      ground[qD] = k => { const g = G[qD], d = DUNE[k]; set(t, g[2]); mixIn(t, g[0], ss(Math.min(1, d * 1.7))); mixIn(t, g[1], smooth(.7, 1, d)); };
      ground[qF] = (k, x, z) => { const g = G[qF]; set(t, g[0]); mixIn(t, g[1], .75 * tone(x, z, 36, .05, .4)); mixIn(t, g[2], CRUST[k] * .85); };
      ground[qA] = (k, x, z) => { const g = G[qA]; set(t, g[0]); mixIn(t, g[2], .75 * tone(x, z, 28, 0, .3)); mixIn(t, g[1], .5 * cf(ASH_LIGHT)); };
      ground[qC] = k => { const g = G[qC]; set(t, g[0]); mixIn(t, g[1], RIM[k] * .8); mixIn(t, g[2], GLASS[k] * .9); };
      ground[qR] = (k, x, z) => { const g = G[qR]; set(t, g[0]); mixIn(t, g[1], .5 * cf(RUIN_LIGHT)); mixIn(t, g[2], .8 * tone(x - 70, z, 34, .05, .3)); mixIn(t, g[3], .7 * tone(x, z + 50, 22, .25, .5)); };
      ground[qX] = (k, x, z, h) => { const g = G[qX]; set(t, g[2]); mixIn(t, g[0], cf(APEX_ROCK)); mixIn(t, g[1], .8 * smooth(54, 80, h)); };
      const ROCK6 = .8 ** 6;
      for(let j = 0; j < RES; j++){
        const z = -HALF + j * CELL;
        for(let i = 0; i < RES; i++){
          const x = -HALF + i * CELL, k = j * RES + i, h = H[k];
          const hx = H[j * RES + Math.min(LAST, i + 1)] - H[j * RES + Math.max(0, i - 1)], hz = H[Math.min(LAST, j + 1) * RES + i] - H[Math.max(0, j - 1) * RES + i];
          const up = 2 * CELL / Math.sqrt(hx * hx + hz * hz + 4 * CELL * CELL);
          cellAt(i, j);
          c[0] = c[1] = c[2] = 0;
          for(let q = 0; q < NB; q++){
            const w = BW[k * NB + q];
            if(w < .003) continue;
            ground[q](k, x, z, h);
            c[0] += w * t[0]; c[1] += w * t[1]; c[2] += w * t[2];
          }
          // the mountain ring is bare rock, with pale dust on the high peaks; steep ground anywhere is broken rock
          const e6 = E6[i] + E6[j];
          if(e6 > ROCK6){ mixIn(c, GC.rock, .85 * smooth(.8, .93, Math.pow(e6, 1 / 6))); mixIn(c, GC.peak, .7 * smooth(95, 170, h)); }
          mixIn(c, GC.cliff, .6 * smooth(.86, .6, up));
          // large soft patches, so the ground never reads as one flat colour at distance
          const m = cf(MOTTLE);
          c[0] *= m; c[1] *= m; c[2] *= m;
          const pad = PAD[k];
          if(pad === 1) mixIn(c, GC.lab, .92);
          else if(pad) mixIn(c, GC.plateau, .55);
          // roads: a dark band between pale, dusty shoulders that frame it against dark ground too, painted up to the
          // arena rings but not across the Lab's pad
          if(pad !== 1 && pad !== 3 && PD[k] < 10){
            mixIn(c, GC.road, .9 * (1 - smooth(2.4, 4.6, PD[k])));
            const s = 1 + .22 * smooth(3.6, 5, PD[k]) * (1 - smooth(6.5, 10, PD[k]));
            c[0] *= s; c[1] *= s; c[2] *= s;
          }
          COL[k * 3] = c[0]; COL[k * 3 + 1] = c[1]; COL[k * 3 + 2] = c[2];
        }
      }
    }
    paintGround();

    /* ---------- 7. props and colliders ---------- */
    const props = [], colliders = [], glows = [];
    const P = (mesh, x, y, z, yaw, pitch, roll, sx, sy, sz, color, emissive = 0, pulse = 0, cast = true) => {
      const m = m4.compose(new Float32Array(16), x, y, z, yaw, pitch, roll, sx, sy, sz);
      props.push({mesh, m, color, emissive, rim:0, cast, pulse});
      return m;
    };
    const PM = (mesh, m, color, emissive = 0, pulse = 0, cast = true) => { props.push({mesh, m, color, emissive, rim:0, cast, pulse}); return m; };
    /* A cylinder (or box) from a to b, w across: stalks, branches, cables, lattice legs. */
    const link = (mesh, ax, ay, az, bx, by, bz, w, color, emissive = 0, cast = true) => PM(mesh, m4.between(new Float32Array(16), ax, ay, az, bx, by, bz, w), color, emissive, 0, cast);
    /* A local frame for props built from parts: every part shares the frame's rotation. */
    function frame(x, y, z, yaw = 0, pitch = 0, roll = 0){
      const R = m4.compose(new Float32Array(16), 0, 0, 0, yaw, pitch, roll);
      const at = (lx, ly, lz) => [x + R[0] * lx + R[4] * ly + R[8] * lz, y + R[1] * lx + R[5] * ly + R[9] * lz, z + R[2] * lx + R[6] * ly + R[10] * lz];
      const part = (mesh, lx, ly, lz, sx, sy, sz, color, emissive, pulse, cast) => { const p = at(lx, ly, lz); return P(mesh, p[0], p[1], p[2], yaw, pitch, roll, sx, sy, sz, color, emissive, pulse, cast); };
      return {at, part};
    }
    const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
    const jit = (c, a = .2) => shade(c, 1 + (rand() - .5) * a);
    const topOf = m => m[13] + (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) / 2;
    const glow = (x, y, z, size, color, pulse = 0) => glows.push({x, y, z, size, color:[color[0], color[1], color[2]], pulse});

    // Space already taken (colliders and prop footprints), for placing things: circles registered in every 16 m cell they touch.
    const OCC = new Array(HN * HN);
    const hcell = v => clamp(Math.floor((v + HALF) / HC), 0, HN - 1);
    function claim(x, z, r){
      for(let j = hcell(z - r); j <= hcell(z + r); j++) for(let i = hcell(x - r); i <= hcell(x + r); i++) (OCC[j * HN + i] || (OCC[j * HN + i] = [])).push(x, z, r);
    }
    function vacant(x, z, r){
      for(let j = hcell(z - r); j <= hcell(z + r); j++) for(let i = hcell(x - r); i <= hcell(x + r); i++){
        const L = OCC[j * HN + i];
        if(L) for(let q = 0; q < L.length; q += 3){ const dx = L[q] - x, dz = L[q + 1] - z, m = L[q + 2] + r; if(dx * dx + dz * dz < m * m) return false; }
      }
      return true;
    }
    /* A collider; one whose top is buried (a wreck sunk into a dune at that end) could never block anyone. */
    function solid(x, z, r, top){
      if(top > height(x, z) + .5) colliders.push({x, z, r, top});
      claim(x, z, r);
    }
    /* Covers a w × d rectangle (w along the local x axis, turned by yaw) with a row of circles along its length.
       Every circle sits on the long axis, so anything that lands inside (say after jumping over a wall) is always
       pushed sideways and out, never back and forth. Wide footprints add a circle in each corner. The circles stand
       close enough that the notch between two of them is at most a quarter metre deep, so a flat face stays flat: in a
       deeper notch a fighter sinks into the face, and walking into the face at a steep angle it gets caught there. */
    function solidRect(cx, cz, w, d, yaw, top){
      const co = Math.cos(yaw), si = Math.sin(yaw), long = Math.max(w, d), short = Math.min(w, d);
      const along = (s, o) => w >= d ? [cx + s * co + o * si, cz - s * si + o * co] : [cx + o * co + s * si, cz - o * si + s * co];
      const r = short <= 5 ? Math.max(.3, short * .56) : short / 2 + .2, step = Math.max(.45, Math.min(short * .7, 2 * Math.sqrt(.5 * r - .0625)));
      const n = Math.max(1, Math.ceil((long - short) / step) + 1);
      for(let q = 0; q < n; q++){ const [x, z] = along(n === 1 ? 0 : (q / (n - 1) - .5) * (long - short), 0); solid(x, z, r, top); }
      if(short > 5){
        const rc = short * .18;
        for(const s of [-1, 1]) for(const o of [-1, 1]){ const [x, z] = along(s * (long / 2 - rc), o * (short / 2 - rc)); solid(x, z, rc, top); }
      }
    }
    function groundMin(x, z, r){
      let m = height(x, z);
      for(let q = 0; q < 6; q++){ const a = q * TAU / 6; m = Math.min(m, height(x + Math.sin(a) * r, z + Math.cos(a) * r)); }
      return m;
    }
    /* Free ground for a prop of radius r: off the roads, the Lab, the arenas, the pools and other props, and far enough
       inside the border (about 10 m) that no fighter can get pinned between the prop and the edge of the world. */
    function open(x, z, r, road = 6){
      if(edge(x, z) > WALK - .012 - r / HALF || roadDist(x, z) < r + road || dist(lab, x, z) < LAB_R + 30 + r) return false;
      for(const a of arenas) if(dist(a, x, z) < CLEAR_R + r) return false;
      for(const p of pools) if(dist(p, x, z) < p.r + 5 + r) return false;
      return vacant(x, z, r);
    }
    /* Tries random spots in biome q until `want` props were placed (place returns true when it placed one). */
    function scatter(q, want, tries, place){
      const [x0, z0, x1, z1] = BOX[q];
      let made = 0;
      for(let t = 0; t < tries && made < want; t++){
        const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
        if(BI[sampleAt(x, z)] === q && place(x, z)) made++;
      }
    }

    /* ----- prop kits ----- */
    function rock(x, z, s, col){
      const g = groundMin(x, z, s * .35), sx = s * (.8 + rand() * .45), sz = s * (.75 + rand() * .4), sy = s * (.5 + rand() * .45);
      // the rock mesh's flattened bottom is at −0.31: sunk a little so it never floats on a slope
      P('rock', x, g + sy * .2, z, rand() * TAU, (rand() - .5) * .3, (rand() - .5) * .3, sx, sy, sz, jit(col, .3));
      if(s >= 1.6) solid(x, z, .23 * (sx + sz), g + sy * .72); else claim(x, z, .23 * (sx + sz));
    }
    /* A crystal cluster: a tall middle shard, up to two big ones pressed against it, and small ones leaning out around.
       The big shards share one collider, as there is no squeezing between giant crystals anyway; the small ones stay
       below 3 m and are walked through like grass. */
    function shards(x, z, n, size, col, em){
      const big = [];
      let top = -Infinity;
      for(let s = 0; s < n; s++){
        const inner = s > 0 && s < 3, a = rand() * TAU, d = !s ? 0 : inner ? (.35 + rand() * .4) * size : (.9 + rand() * 1.3) * size;
        const h = !s ? size * (2.8 + rand()) : inner ? size * (1.6 + rand()) : Math.min(3, size * (.6 + rand() * .9)), w = h * (.2 + rand() * .1);
        const cx = x + Math.sin(a) * d, cz = z + Math.cos(a) * d, g = groundMin(cx, cz, w * .4);
        P('gem', cx, g + h * .3, cz, a, d / size * .2 + rand() * .18, (rand() - .5) * .3, w, h, w * .8, col, em * (.7 + rand() * .6), .2 + rand() * .5, h > 2);
        if(h > 3.2){ big.push([cx, cz, w * .42]); top = Math.max(top, g + h * .8); }
      }
      if(big.length){
        // one circle around the big shards, centred between them so it does not bulge past the crystals
        const mx = big.reduce((s, b) => s + b[0], 0) / big.length, mz = big.reduce((s, b) => s + b[1], 0) / big.length;
        solid(mx, mz, Math.max(...big.map(([bx, bz, br]) => Math.hypot(bx - mx, bz - mz) + br)), top);
      }
      claim(x, z, size * 2);
    }
    function tree(x, z, s){
      const g = groundMin(x, z, .5), ht = (7 + rand() * 6) * s, rt = (.24 + rand() * .16) * s;
      const col = jit(rand() < .2 ? C.bone : rand() < .55 ? C.ash : C.char, .25);
      const yaw = rand() * TAU, lean = rand() * .1, broken = rand() < .22, L = (broken ? ht * (.45 + rand() * .25) : ht) + .5;
      // the trunk leans along (sin lean · sin yaw, cos lean, sin lean · cos yaw), its base a little underground
      const ax = Math.sin(lean) * Math.sin(yaw), ay = Math.cos(lean), az = Math.sin(lean) * Math.cos(yaw), by = g - .5;
      P('cyl', x + ax * L / 2, by + ay * L / 2, z + az * L / 2, yaw, lean, 0, rt * 2, L, rt * 2, col);
      const tx = x + ax * L, ty = by + ay * L, tz = z + az * L;
      if(broken) P('cone', tx, ty + .3, tz, rand() * TAU, .5 + rand() * .4, 0, rt * 1.9, 1.1 + rand(), rt * 1.9, col);   // a splintered top
      else { const ch = ht * .3; P('cone', tx + ax * ch / 2, ty + ay * ch / 2, tz + az * ch / 2, yaw, lean, 0, rt * 1.7, ch, rt * 1.7, col); }
      const nb = broken ? 1 : 1 + rand.int(2);
      for(let b = 0; b < nb; b++){
        const f = .4 + rand() * .45, px = x + ax * L * f, py = by + ay * L * f, pz = z + az * L * f;
        const ba = rand() * TAU, up = .35 + rand() * .7, bl = (1.6 + rand() * 2.8) * s;
        const ex = px + Math.sin(ba) * Math.cos(up) * bl, ey = py + Math.sin(up) * bl, ez = pz + Math.cos(ba) * Math.cos(up) * bl;
        link('cyl', px, py, pz, ex, ey, ez, rt * (.55 + rand() * .2), col);
        if(rand() < .3) link('cyl', ex, ey, ez, ex + Math.sin(ba + .7) * bl * .4, ey + bl * .35, ez + Math.cos(ba + .7) * bl * .4, rt * .35, col);
      }
      solid(x, z, rt + .08, g + L - .5);
    }
    function wreck(x, z, s){
      const yaw = rand() * TAU, roll = (rand() - .5) * .9, pitch = (rand() - .5) * .3;
      const L = (7 + rand() * 5) * s, Hh = (2.6 + rand()) * s, D = (3 + rand() * 1.2) * s, g = groundMin(x, z, D * .6);
      const f = frame(x, g + Hh * .22, z, yaw, pitch, roll);
      const hull = f.part('box', 0, 0, 0, L, Hh, D, jit(C.rust, .3));
      f.part('box', -L * .18, Hh * .5 + .6 * s, 0, L * .3, 1.2 * s, D * .8, jit(C.rustDark, .2));      // the cab
      f.part('box', L * .3, Hh * .52, 0, L * .26, .25, D * 1.06, C.rustHi);                                // a torn deck plate
      for(let q = 0; q < 3; q++) f.part('box', L * (.12 + q * .1), Hh * .62, 0, .3, .5, D * 1.1, C.rustDark);   // ribs
      if(rand() < .45){ const p = f.at(-L * .18, Hh * .5 + 1.4 * s, 0); P('gem', p[0], p[1], p[2], 0, 0, 0, .32, .4, .32, C.amber, 4, .9, false); }
      // the footprint as the tilts leave it, measured on the turned hull: compose() rolls before it pitches, so the roll
      // is what tips the hull's length (one end sunk into the sand) and the pitch tips it on its side
      const ext = (ux, uz) => Math.abs(hull[0] * ux + hull[2] * uz) + Math.abs(hull[4] * ux + hull[6] * uz) + Math.abs(hull[8] * ux + hull[10] * uz);
      solidRect(x, z, ext(Math.cos(yaw), -Math.sin(yaw)), ext(Math.sin(yaw), Math.cos(yaw)), yaw, topOf(hull));
    }
    /* A rusted plate standing on its buried lower edge and leaning over. */
    function plate(x, z, s){
      const w = (3 + rand() * 4) * s, ht = (2.2 + rand() * 3) * s, th = .22 * s + .05, yaw = rand() * TAU, lean = .25 + rand() * .75;
      const g = groundMin(x, z, w * .4), off = Math.sin(lean) * ht / 2, cx = x + Math.sin(yaw) * off, cz = z + Math.cos(yaw) * off;
      const m = P('box', cx, g - .6 + Math.cos(lean) * ht / 2, cz, yaw, lean, 0, w, ht, th, jit(rand() < .5 ? C.rust : C.rustDark, .3));
      if(Math.cos(lean) * ht > 1.6) solidRect(cx, cz, w, Math.sin(lean) * ht + th, yaw, topOf(m)); else claim(x, z, w / 2);
    }
    /* A broken wall: stretches of different heights, either butting onto each other or with a breach of 3 m or more that
       any fighter can walk through (a narrower slot would look passable and not be). */
    function ruinWall(x, z, len, yaw){
      const th = .8 + rand() * .4, col = jit(C.concrete, .2), ux = Math.cos(yaw), uz = -Math.sin(yaw);
      for(let s = -len / 2; s < len / 2 - 2;){
        const seg = Math.min(len / 2 - s, 3 + rand() * 4), mid = s + seg / 2, cx = x + ux * mid, cz = z + uz * mid;
        const g = groundMin(cx, cz, seg * .45), ht = 2.4 + rand() * 4.6;
        P('box', cx, g + ht / 2 - .4, cz, yaw, 0, (rand() - .5) * .05, seg, ht + .8, th, col);
        if(rand() < .4) P('box', cx + ux * (rand() - .5) * seg * .5, g + ht + .2, cz + uz * (rand() - .5) * seg * .5, yaw + (rand() - .5) * .4, (rand() - .5) * .5, (rand() - .5) * .6, seg * .3, .9, th, col);
        solidRect(cx, cz, seg, th, yaw, g + ht);
        s += seg + (rand() < .45 ? 0 : 3 + rand() * 2);
      }
    }
    function block(x, z, s){
      const g = groundMin(x, z, s * .5);
      const m = P('box', x, g + s * .35, z, rand() * TAU, (rand() - .5) * .5, (rand() - .5) * .5, s * (.9 + rand() * .3), s * (.8 + rand() * .3), s * (.9 + rand() * .3), jit(C.concrete, .3));
      if(s > 1.5) solid(x, z, s * .62, topOf(m)); else claim(x, z, s * .6);
    }
    function drums(x, z, n){
      for(let q = 0; q < n; q++){
        const a = rand() * TAU, d = q ? .8 + rand() * 1.2 : 0, cx = x + Math.sin(a) * d, cz = z + Math.cos(a) * d, g = height(cx, cz), col = jit(C.drum, .3);
        if(rand() < .3) P('cyl', cx, g + .3, cz, rand() * TAU, Math.PI / 2, 0, .64, .9, .64, col, 0, 0, false);
        else { P('cyl', cx, g + .43, cz, 0, 0, 0, .64, .9, .64, col, 0, 0, false); P('cyl', cx, g + .62, cz, 0, 0, 0, .66, .1, .66, C.iso, 1.6, .5, false); }
      }
      claim(x, z, 2.5);
    }
    /* A repair bay: a glowing ring to stand in under a square scanner gantry on four lit posts, and a coolant tank. */
    function repairBay(st, y, yaw){
      const f = frame(st.x, y, st.z, yaw);
      f.part('hex', 0, .05, 0, 5.6, .1, 5.6, C.metal, 0, 0, false);
      f.part('torus', 0, .1, 0, 6.6, 1.2, 6.6, C.phosphor, 2.2, .5, false);
      for(let q = 0; q < 4; q++){
        const a = (q + .5) * TAU / 4, px = Math.sin(a) * 3.3, pz = Math.cos(a) * 3.3, w = f.at(px, 0, pz);
        f.part('box', px, 1.8, pz, .34, 3.6, .34, C.metalHi);
        f.part('gem', px, 3.95, pz, .45, .6, .45, C.phosphor, 3.2, .6, false);
        solid(w[0], w[2], .3, y + 3.6);
      }
      // the posts stand on the diagonals, 2.33 m out along both axes: the gantry beams join their tops
      for(const s of [-1, 1]){
        f.part('box', 0, 3.62, s * 2.33, 4.9, .26, .26, C.metalHi);
        f.part('box', s * 2.33, 3.62, 0, .26, .26, 4.9, C.metalHi);
        f.part('box', 0, 3.46, s * 2.33, 4.4, .05, .12, C.phosphor, 2, .5, false);
      }
      f.part('cyl', 4.6, 1.3, -1.2, 1.4, 2.6, 1.4, C.metal);
      f.part('cyl', 4.6, 1.5, -1.2, 1.46, .9, 1.46, C.phosphor, 1.6, .4);
      const t = f.at(4.6, 0, -1.2);
      solid(t[0], t[2], .75, y + 2.6);
      glow(st.x, y + 3.6, st.z, 7, C.phosphor, .5);
    }

    /* ----- the Lab ----- */
    {
      const X = lab.x, Z = lab.z, y = lab.y;
      // the beacon mast, seen from everywhere in the Zone
      const mx = X, mz = Z - 17;
      P('hex', mx, y + .6, mz, 0, 0, 0, 5.2, 1.2, 5.2, C.concrete);
      solid(mx, mz, 2.6, y + 1.2);
      P('hex', mx, y + 19, mz, 0, 0, 0, 1.8, 36, 1.8, C.metal);
      solid(mx, mz, .9, y + 37);
      for(const hh of [9, 18, 27]) P('hex', mx, y + hh, mz, 0, 0, 0, 2.2, .45, 2.2, C.iso, 2.4, .3);
      P('cone', mx, y + 38.4, mz, 0, 0, 0, 1.5, 2.8, 1.5, C.metal);
      P('gem', mx, y + 41, mz, 0, 0, 0, 2.4, 3.4, 2.4, C.amberHot, 8, .4, false);
      glow(mx, y + 41, mz, 18, C.amber, .4);
      for(let q = 0; q < 3; q++){
        const a = q * TAU / 3 + .6, ax = mx + Math.sin(a) * 14, az = mz + Math.cos(a) * 14;
        link('cyl', mx, y + 31, mz, ax, y + .7, az, .09, C.cable, 0, false);
        P('box', ax, y + .35, az, a, 0, 0, 1.2, .7, 1.2, C.concreteDark);
        solid(ax, az, .7, y + .7);
      }
      // the compiler terminal: a console facing the spawn (its local +z points north), its screen full of code
      const T = stations[0], cz = T.z + 2.9, f = frame(T.x, y, cz, Math.PI);
      f.part('box', 0, .55, 0, 3.6, 1.1, 1.5, C.metal);
      f.part('box', 0, 1.16, .35, 3.8, .12, .9, C.metalHi);
      for(const s of [-1, 1]){ f.part('box', s * 2.1, 1.7, -.2, .3, 3.4, .3, C.metalHi); f.part('gem', s * 2.1, 3.55, -.2, .4, .5, .4, C.amber, 3.5, .6, false); }
      const sp = f.at(0, 2.15, -.35), fs = frame(sp[0], sp[1], sp[2], Math.PI, -.32);   // tilted back, away from the reader
      fs.part('box', 0, 0, 0, 3.2, 1.8, .14, C.screen);
      fs.part('box', 0, 0, .08, 3, 1.6, .02, shade(C.amber, .3), 1, .2, false);   // dark glass that glows: a bright base would also catch the sun
      for(let q = 0; q < 6; q++){ const w = .3 + rand() * 1.4; fs.part('box', -1.35 + w / 2, .6 - q * .23, .1, w, .07, .02, q === 2 ? C.iso : C.amberHot, 1.5, 0, false); }
      solidRect(T.x, cz, 4.6, 1.5, Math.PI, y + 3.4);
      glow(T.x, y + 2.4, cz, 6, C.amber, .2);
      repairBay(stations[1], y, 0);
      // containment tanks banded with isotope glass
      for(const [tx, tz] of [[-25, -9], [-29, 2], [-20, -21]]){
        const x = X + tx, z = Z + tz;
        P('cyl', x, y + .25, z, 0, 0, 0, 5.2, .5, 5.2, C.concreteDark);
        P('cyl', x, y + 2.8, z, 0, 0, 0, 4.4, 5.6, 4.4, C.metalHi);
        P('sphere', x, y + 5.6, z, 0, 0, 0, 4.4, 1.8, 4.4, C.metalHi);
        P('cyl', x, y + 3.6, z, 0, 0, 0, 4.56, .35, 4.56, C.iso, 2.2, .4);
        solid(x, z, 2.6, y + 6.5);
      }
      // the lab block, its window strip facing the pad
      const b = frame(X + 26, y, Z - 6);
      b.part('box', 0, 2.6, 0, 9, 5.2, 15, C.concrete);
      b.part('box', 0, 5.4, 0, 9.6, .4, 15.6, C.concreteDark);
      b.part('box', -4.52, 2.9, 0, .06, .7, 12, C.amber, 2, .15, false);
      b.part('box', -4.53, 1.3, 4.6, .06, 2.4, 1.8, C.metalHi);
      b.part('cyl', 2, 6.2, -4, .3, 1.2, .3, C.metal);
      const dish = b.at(2, 6.9, -4);
      P('cyl', dish[0], dish[1], dish[2], .8, .6, 0, 2.6, .14, 2.6, C.metalHi);
      b.part('box', -1, 7.3, 4, .12, 3.4, .12, C.metal);
      const tip = b.at(-1, 9.1, 4);
      P('gem', tip[0], tip[1], tip[2], 0, 0, 0, .35, .45, .35, C.crimson, 4, .8, false);
      solidRect(X + 26, Z - 6, 9, 15, 0, y + 5.6);
      // a generator and crates
      const gn = frame(X + 13, y, Z - 27, .3);
      gn.part('box', 0, 1.2, 0, 4, 2.4, 2.6, C.metal);
      for(const s of [-1, 1]) gn.part('cyl', s * 1.1, 3, .6, .5, 1.6, .5, C.metalHi);
      gn.part('box', 0, 1.6, -1.31, 2.6, .5, .04, C.amber, 1.6, .5, false);
      solidRect(X + 13, Z - 27, 4, 2.6, .3, y + 2.4);
      for(const [cx, cz0, s] of [[19, -18, 1.4], [20.5, -16.2, 1.1], [17.6, -16.6, .9], [-14, 24, 1.3], [-12.4, 25.6, 1]]){
        const m = P('box', X + cx, y + s / 2, Z + cz0, rand() * .5, 0, 0, s, s, s, jit(C.drum, .3));
        if(s > 1.2) solid(X + cx, Z + cz0, s * .62, topOf(m));
      }
      // floodlights on the corners of the pad
      for(const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]){
        const x = X + sx * 31, z = Z + sz * 31, yaw = Math.atan2(-sx, -sz);
        P('box', x, y + 5, z, 0, 0, 0, .4, 10, .4, C.metal);
        P('box', x - sx * .35, y + 10, z - sz * .35, yaw, .5, 0, 1.8, .5, .9, C.metalHi);
        P('box', x - sx * .6, y + 9.85, z - sz * .6, yaw, .5, 0, 1.6, .08, .7, C.lamp, 3, 0, false);
        solid(x, z, .35, y + 10.3);
      }
      // a low perimeter wall with an amber stripe, open where the roads leave
      const exits = paths.map(p => { const [x, z] = roadCross(p, X, Z, 43); return Math.atan2(x - X, z - Z); });
      for(let a = 0; a < TAU - .05; a += 4.8 / 43){
        if(exits.some(e => Math.abs(wrap(a - e)) < .17) || rand() < .08) continue;
        const x = X + Math.sin(a) * 43, z = Z + Math.cos(a) * 43;
        P('box', x, y + .55, z, a, 0, 0, 4.2, 1.1, .9, C.concrete);
        P('box', x, y + 1.11, z, a, 0, 0, 4.2, .04, .5, C.amber, .9, 0, false);
        solidRect(x, z, 4.2, .9, a, y + 1.1);
      }
      // guide posts on both sides of each exit, lit in the colour of the biome the road leads to
      for(const p of paths){
        const [rx, rz, ryaw] = roadCross(p, X, Z, 50), ox = Math.cos(ryaw) * 5.5, oz = -Math.sin(ryaw) * 5.5;
        for(const s of [-1, 1]){
          const x = rx + ox * s, z = rz + oz * s, g = height(x, z);
          P('box', x, g + 1.6, z, 0, 0, 0, .35, 3.2, .35, C.metal);
          P('gem', x, g + 3.5, z, 0, 0, 0, .5, .7, .5, p.color, 3.4, .5, false);
          solid(x, z, .3, g + 3.2);
        }
      }
      // a ring of light where you arrive
      for(let q = 0; q < 16; q++){ const a = q / 16 * TAU; P('box', X + Math.sin(a) * 4.4, y + .03, Z + 5 + Math.cos(a) * 4.4, a, 0, 0, 1.2, .06, .22, shade(C.amber, .4), 1, .3, false); }
      // shipping containers (only where no road crosses the pad) and a comms mast
      for(const [cx0, cz0, yaw, stack] of [[30, 16, .1, 2], [-31, 18, 1.5, 1], [-24, 29, .7, 1], [24, -30, 2.3, 2]]){
        const x = X + cx0, z = Z + cz0;
        if(roadDist(x, z) < 9) continue;
        for(let s = 0; s < stack; s++) P('box', x, y + 1.3 + s * 2.6, z, yaw + s * .06, 0, 0, 6, 2.6, 2.4, jit(s ? C.rustDark : C.metal, .2));
        solidRect(x, z, 6, 2.4, yaw, y + 2.6 * stack);
      }
      const ax = X - 33, az = Z - 14;
      P('cyl', ax, y + 10, az, 0, 0, 0, .35, 20, .35, C.metal);
      P('cyl', ax + .9, y + 16.5, az, 1.1, .7, 0, 3, .15, 3, C.metalHi);
      P('gem', ax, y + 20.3, az, 0, 0, 0, .4, .5, .4, C.crimson, 4, .8, false);
      solid(ax, az, .25, y + 20);
    }

    /* ----- arenas: floor, ring line, pillars, beacon, repair bay ----- */
    // entries: the direction from each arena's centre to where its road comes in through the pillars
    const entries = arenas.map((a, q) => { const [ex, ez] = roadCross(paths[q], a.x, a.z, PILLAR_R, true); return Math.atan2(ex - a.x, ez - a.z); });
    arenas.forEach((a, q) => {
      const p = paths[q], y = a.y, col = p.color, entry = entries[q];
      P('cyl', a.x, y - .21, a.z, 0, 0, 0, 33, .5, 33, C.floor, 0, 0, false);
      for(let s = 0; s < 24; s++){ const t = s / 24 * TAU; P('box', a.x + Math.sin(t) * ARENA_R, y + .08, a.z + Math.cos(t) * ARENA_R, t, 0, 0, 3.6, .14, .4, col, 1.6, .35, false); }
      P('hex', a.x, y + .06, a.z, entry, 0, 0, 4.4, .08, 4.4, C.metalHi, 0, 0, false);
      for(let s = 0; s < 6; s++){ const t = entry + s / 6 * TAU; P('box', a.x + Math.sin(t) * 4.6, y + .05, a.z + Math.cos(t) * 4.6, t + Math.PI / 2, 0, 0, 3.6, .06, .2, col, .9, .3, false); }
      // ten pillars around the floor, with gaps facing the road
      for(let s = 0; s < 10; s++){
        const t = entry + (s + .5) / 10 * TAU, x = a.x + Math.sin(t) * PILLAR_R, z = a.z + Math.cos(t) * PILLAR_R;
        const hgt = 6 + rand() * 3.5 - (rand() < .25 ? 2.5 : 0);
        P('hex', x, y + .3, z, t, 0, 0, 2.8, .6, 2.8, C.concreteDark);
        P('hex', x, y + hgt / 2 - .3, z, t, 0, 0, 2.1, hgt + .6, 2.1, jit(C.pillar, .15));
        P('hex', x, y + hgt - .55, z, t, 0, 0, 2.3, .3, 2.3, col, 1.8, .4);
        solid(x, z, 1.4, y + hgt);
      }
      // the beacon on the far side
      const bx = a.x - Math.sin(entry) * 31, bz = a.z - Math.cos(entry) * 31;
      P('box', bx, y + .6, bz, entry, 0, 0, 2.4, 1.2, 2.4, C.concreteDark);
      P('box', bx, y + 14, bz, entry, 0, 0, .8, 28, .8, C.metal);
      for(const hh of [8, 16, 24]) P('box', bx, y + hh, bz, entry, 0, 0, 1.1, .4, 1.1, col, 2, .3);
      P('cyl', bx, y + 28.6, bz, 0, 0, 0, 1.6, 1.2, 1.6, C.metalHi);
      P('gem', bx, y + 30.4, bz, 0, 0, 0, 2.2, 3, 2.2, col, 7, .5, false);
      solid(bx, bz, 1.7, y + 28);
      glow(bx, y + 30.4, bz, 16, col, .5);
      const st = stations.find(s => s.id === `${a.id}-repair`);
      repairBay(st, y, Math.atan2(a.x - st.x, a.z - st.z));
    });

    /* ----- road lamps in the colour of the arena they lead to ----- */
    for(const p of paths){
      let run = 0, side = 1;
      for(let s = 1; s < p.pts.length; s++){
        run += 6;
        const [x0, z0] = p.pts[s], [xa, za] = p.pts[s - 1];
        if(run < 42 || dist(lab, x0, z0) < LAB_R + 8 || dist(p.arena, x0, z0) < ARENA_FLAT + 4) continue;
        run = 0; side = -side;
        const dx = x0 - xa, dz = z0 - za, l = Math.hypot(dx, dz) || 1, x = x0 - dz / l * 5.2 * side, z = z0 + dx / l * 5.2 * side, g = height(x, z);
        P('cyl', x, g + 1.6, z, 0, 0, 0, .22, 3.2, .22, C.metal);
        P('gem', x, g + 3.35, z, 0, 0, 0, .34, .4, .34, p.color, 4.5, 0, false);
        solid(x, z, .18, g + 3.3);
      }
    }

    /* ----- pools ----- */
    for(const p of pools){
      const R = p.disc;
      P('cyl', p.x, p.y - .12, p.z, 0, 0, 0, R * 2, .24, R * 2, C.iso, p.r > 15 ? 1.25 : 1.7, .55, false);
    }
    if(lakePool) glow(lakePool.x, lakePool.y + 2, lakePool.z, 40, C.iso, .55);

    /* ----- Isotope Flats: shards around the pools and on the salt, drums, pale boulders ----- */
    for(const p of pools) if(biomeIndex(p.x, p.z) === qF){
      const n = p.r > 15 ? 6 : rand() < .65 ? 1 : 0;
      for(let s = 0; s < n; s++){
        const a = rand() * TAU, d = p.r + 6 + rand() * 3, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
        if(edge(x, z) < WALK && roadDist(x, z) > 9 && vacant(x, z, 2.5)) shards(x, z, 3 + rand.int(3), 1 + rand() * .7, C.iso, 2);
      }
    }
    scatter(qF, 22, 3000, (x, z) => { if(!open(x, z, 3)) return false; shards(x, z, 3 + rand.int(3), .9 + rand() * .8, C.iso, 1.8); return true; });
    scatter(qF, 10, 2000, (x, z) => { if(!open(x, z, 3)) return false; drums(x, z, 2 + rand.int(3)); return true; });
    scatter(qF, 30, 2000, (x, z) => { if(!open(x, z, 2)) return false; rock(x, z, .8 + rand() * 1.8, C.bone); return true; });
    for(const b of buttes) for(let q = 0; q < 6; q++){
      const a = rand() * TAU, d = b.r * (1.05 + rand() * .2), x = b.x + Math.sin(a) * d, z = b.z + Math.cos(a) * d;
      if(open(x, z, 2)) rock(x, z, 1.2 + rand() * 2.2, C.stone);
    }

    /* ----- Rust Dunes: the Hulk, wrecks, leaning plates, signal posts ----- */
    const hulkAt = spotIn(qD, 600, (x, z) => open(x, z, 40, 12), .8);
    if(hulkAt){
      const [hx, hz] = hulkAt, yaw = rand() * TAU, g = groundMin(hx, hz, 14);
      // three hull sections of a crashed hauler, broken but still butting onto each other, the bow ploughed into the sand;
      // one row of colliders runs the whole hull, as overlapping rows per section would leave pockets between them
      const secs = [[-20, 0, 20, 10, 13, .04, .3], [-2, 1.2, 17, 11.5, 13.5, -.03, .22], [14, -1.5, 16, 9, 11, .22, .35]];
      let top = -Infinity;
      for(const [lx, ly, len, hh, dd, pitch, roll] of secs){
        const f = frame(hx + Math.cos(yaw) * lx, g + ly + hh * .2, hz - Math.sin(yaw) * lx, yaw, pitch, roll);
        top = Math.max(top, topOf(f.part('box', 0, 0, 0, len, hh, dd, jit(C.rust, .2))));
        f.part('box', 0, hh * .5 + .2, 0, len * .9, .4, dd * 1.05, C.rustDark);
        for(let r = 0; r < 3; r++) f.part('box', (r - 1) * len * .3, hh * .55, 0, .6, 1.4, dd * 1.1, C.rustHi);
      }
      solidRect(hx - Math.cos(yaw) * 4, hz + Math.sin(yaw) * 4, 52, 14, yaw, top);
      const tw = frame(hx - Math.cos(yaw) * 5, g + 8, hz + Math.sin(yaw) * 5, yaw, 0, .22);
      tw.part('box', 0, 3, 0, 6.5, 6, 6.5, C.rustDark);
      tw.part('cyl', 0, 11, 0, .5, 10, .5, C.metal);
      const lt = tw.at(0, 16.3, 0);
      P('gem', lt[0], lt[1], lt[2], 0, 0, 0, .7, .9, .7, C.amber, 6, .8, false);
      glow(lt[0], lt[1], lt[2], 10, C.amber, .8);
    }
    scatter(qD, 9, 3000, (x, z) => { if(!open(x, z, 9)) return false; wreck(x, z, .8 + rand() * .5); return true; });
    scatter(qD, 30, 3000, (x, z) => { if(!open(x, z, 4)) return false; plate(x, z, .8 + rand() * .5); return true; });
    scatter(qD, 7, 2000, (x, z) => {
      if(!open(x, z, 2)) return false;
      const g = height(x, z);
      P('cyl', x, g + 2.5, z, 0, (rand() - .5) * .15, (rand() - .5) * .15, .24, 5.4, .24, C.metal);
      P('gem', x, g + 5.3, z, 0, 0, 0, .45, .6, .45, C.amber, 4, .8, false);
      solid(x, z, .2, g + 5);
      return true;
    });
    scatter(qD, 16, 2000, (x, z) => { if(!open(x, z, 2.5)) return false; rock(x, z, 1 + rand() * 2, C.sand); return true; });

    /* ----- Glass Craters: crystal clusters on the floors, glass sheets, boulders on the rims ----- */
    for(const c of craters){
      const inBowl = c === craters[0], big = !!c.poi;
      if(!inBowl && open(c.x, c.z, 3, 4)) shards(c.x, c.z, big ? 10 : 5 + rand.int(4), big ? 5 : c.r / 16 + .6, rand() < .5 ? C.steel : C.teal, big ? 2.6 : 2.2);
      if(big){
        // the Great Crater's spire is ringed by smaller clusters across the glass floor
        glow(c.x, height(c.x, c.z) + 12, c.z, 34, C.steel, .4);
        for(let s = 0; s < 6; s++){
          const a = (s + rand() * .5) / 6 * TAU, d = c.r * (.22 + rand() * .2), x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
          if(open(x, z, 3, 4)) shards(x, z, 3 + rand.int(3), 1.2 + rand() * .6, rand() < .5 ? C.steel : C.ice, 2.2);
        }
      }
      for(let s = 0; s < (inBowl ? 0 : 2 + rand.int(3)); s++){
        const a = rand() * TAU, d = c.r * (.12 + rand() * .22), x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
        if(roadDist(x, z) > 8) P('hex', x, height(x, z) + .04, z, rand() * TAU, 0, 0, 3 + rand() * 4, .08, 3 + rand() * 4, shade(C.steel, .3), 1.4, .3, false);   // fused glass with a faint blue sheen
      }
      for(let s = 0; s < 3 + rand.int(5); s++){
        const a = rand() * TAU, d = c.r * (1 + rand() * .15), x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
        if(open(x, z, 2)) rock(x, z, 1 + rand() * 2.6, C.slate);
      }
      // crystals on the walls of the bowl arena, looking down on the floor
      if(inBowl) for(let s = 0; s < 8; s++){
        const a = rand() * TAU, d = CLEAR_R + 4 + rand() * 12, x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
        if(open(x, z, 2.5, 8) || (dist(c, x, z) >= CLEAR_R + 3 && roadDist(x, z) > 10 && vacant(x, z, 2.5))) shards(x, z, 3 + rand.int(3), 1 + rand() * .6, rand() < .5 ? C.steel : C.ice, 2);
      }
    }
    scatter(qC, 24, 3000, (x, z) => { if(!open(x, z, 2.5)) return false; shards(x, z, 2 + rand.int(4), .7 + rand() * .7, rand() < .6 ? C.steel : C.teal, 1.8); return true; });
    scatter(qC, 30, 3000, (x, z) => { if(!open(x, z, 2.5)) return false; rock(x, z, 1 + rand() * 2.4, C.slate); return true; });

    /* ----- Reactor Ruins: cooling towers, the reactor, broken walls, rubble, a power line ----- */
    for(const t of towers){
      const g = t.y - .6, SL = 7, prof = u => t.r * (.64 + .36 * ((u - .7) / .7) ** 2);   // a hyperboloid's waist at 70 % of its height
      for(let s = 0; s < SL; s++){ const u = (s + .5) / SL, r = prof(u); P('cyl', t.x, g + u * t.h, t.z, 0, 0, 0, r * 2, t.h / SL + .05, r * 2, jit(C.concrete, .12)); }
      const rt = prof(1);
      if(t.broken) for(let s = 0; s < 9; s++){
        const a = (s + rand() * .4) / 9 * TAU, tx = t.x + Math.sin(a) * rt, tz = t.z + Math.cos(a) * rt;
        P('box', tx, g + t.h + .8, tz, a, (rand() - .5) * .3, (rand() - .5) * .3, rt * .62, 1.6 + rand() * 2.4, .9, C.concrete);
      }
      else P('cyl', t.x, g + t.h - .3, t.z, 0, 0, 0, rt * 2 + .6, .8, rt * 2 + .6, C.concreteDark);
      for(let s = 0; s < 4; s++){ const a = s * TAU / 4 + .4; P('gem', t.x + Math.sin(a) * (rt + .4), g + t.h + .4, t.z + Math.cos(a) * (rt + .4), 0, 0, 0, .7, .9, .7, C.crimson, 4.5, .7, false); }
      solid(t.x, t.z, prof(.5 / SL), g + t.h);
      glow(t.x, g + t.h + 2, t.z, t.r * 1.6, C.crimson, .6);
    }
    if(reactor){
      const R = reactor, f = frame(R.x, R.y, R.z, R.yaw);
      f.part('box', 0, 7, 0, 30, 14, 20, C.concrete);
      f.part('box', 0, 14.3, 0, 31, .6, 21, C.concreteDark);
      f.part('sphere', 4, 14, 0, 17, 13, 17, C.concrete);
      f.part('cyl', -10, 22, 5, 3.2, 44, 3.2, C.concreteDark);
      for(let s = 0; s < 4; s++){ const a = s * TAU / 4; f.part('gem', -10 + Math.sin(a) * 1.9, 43.6, 5 + Math.cos(a) * 1.9, .6, .8, .6, C.crimson, 5, .7, false); }
      // cracks in the walls glow from the core inside
      for(let s = 0; s < 5; s++) f.part('box', -12 + s * 6, 3 + rand() * 7, -10.02, .25, 3 + rand() * 4, .06, C.crimson, 3, .6, false);
      f.part('box', 0, 2.5, 10.02, 6, 5, .06, C.metalHi);
      solidRect(R.x, R.z, 30, 20, R.yaw, R.y + 14);
      const st = f.at(-10, 0, 5);
      solid(st[0], st[2], 1.7, R.y + 44);
      glow(...f.at(-10, 44.5, 5), 14, C.crimson, .7);
      glow(...f.at(4, 12, -10.5), 18, C.crimson, .6);
    }
    scatter(qR, 24, 4000, (x, z) => { if(!open(x, z, 9)) return false; ruinWall(x, z, 8 + rand() * 10, rand() * TAU); return true; });
    scatter(qR, 46, 4000, (x, z) => { if(!open(x, z, 2)) return false; block(x, z, .9 + rand() * 2.2); return true; });
    scatter(qR, 8, 2000, (x, z) => { if(!open(x, z, 3)) return false; drums(x, z, 3 + rand.int(3)); return true; });
    {
      // a power line across the ruins; where a pylon could not stand, the line is down
      const rb = biomes[qR], a = (BIOMES[qR].bearing + 90 + rand.range(-25, 25)) * Math.PI / 180, ux = Math.sin(a), uz = -Math.cos(a);
      let prev = null;
      for(let s = -5; s <= 5; s++){
        const x = rb.x + ux * s * 64, z = rb.z + uz * s * 64;
        if(biomeIndex(x, z) !== qR || !open(x, z, 4.5)){ prev = null; continue; }
        // yaw π − a turns the pylon's local +z along the line, so its arms (local x) cross it
        const g = groundMin(x, z, 3), Ht = 21 + rand() * 4, f = frame(x, g, z, Math.PI - a);
        for(const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]){
          const b0 = f.at(sx * 2.6, -.3, sz * 2.6), b1 = f.at(sx * .55, Ht, sz * .55);
          link('box', b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], .32, C.metal);
          solid(b0[0], b0[2], .3, g + Ht * .4);
        }
        for(const hh of [.33, .62]){ const k = 2.6 - 2.05 * hh; f.part('box', 0, Ht * hh, k, k * 2, .2, .2, C.metal); f.part('box', 0, Ht * hh, -k, k * 2, .2, .2, C.metal); }
        f.part('box', 0, Ht * .82, 0, 10, .45, .45, C.metal);
        f.part('box', 0, Ht * .66, 0, 7.5, .4, .4, C.metal);
        f.part('gem', 0, Ht + .5, 0, .6, .8, .6, C.crimson, 5, .7, false);
        claim(x, z, 4);
        const hooks = [f.at(-4.8, Ht * .82 - .3, 0), f.at(4.8, Ht * .82 - .3, 0), f.at(-3.6, Ht * .66 - .3, 0), f.at(3.6, Ht * .66 - .3, 0)];
        if(prev) hooks.forEach((h, k) => link('cyl', prev[k][0], prev[k][1], prev[k][2], h[0], h[1], h[2], .07, C.cable, 0, false));
        prev = hooks;
      }
    }

    /* ----- Ashwood: dead trees in groves and clearings, fallen logs, stumps, cold wisps, the Hollow Tree ----- */
    const hollowAt = spotIn(qA, 600, (x, z) => open(x, z, 10, 10), .8);
    if(hollowAt){
      const [x, z] = hollowAt, g = groundMin(x, z, 3);
      P('cyl', x, g + 15, z, 0, 0, .03, 5.2, 31, 5.2, C.char);
      P('cone', x, g + 33, z, .3, .2, 0, 4, 6, 4, C.char);
      P('box', x + 2.4, g + 1.6, z, 0, 0, 0, .2, 2.6, 1.8, C.copper, 2.4, .6, false);   // embers glowing in the hollow
      for(let s = 0; s < 7; s++){
        const a = s / 7 * TAU + rand() * .4, f = 10 + rand() * 16, up = .25 + rand() * .6, bl = 7 + rand() * 7;
        const ex = x + Math.sin(a) * Math.cos(up) * bl, ey = g + f + Math.sin(up) * bl, ez = z + Math.cos(a) * Math.cos(up) * bl;
        link('cyl', x, g + f, z, ex, ey, ez, 1 + rand() * .5, C.char);
        link('cyl', ex, ey, ez, ex + Math.sin(a + .6) * 3, ey + 3, ez + Math.cos(a + .6) * 3, .45, C.char);
      }
      solid(x, z, 2.7, g + 31);
      glow(x + 2.6, g + 1.6, z, 5, C.copper, .6);
    }
    scatter(qA, 210, 12000, (x, z) => {
      // the noise decides where the groves stand and where the clearings are
      if(nTone.fbm(x / 120, z / 120, 2) < rand() * .14 - .04 || upness(x, z) < .75 || !open(x, z, 1.6, 4)) return false;
      tree(x, z, .85 + rand() * .6);
      return true;
    });
    {
      // the Ash Ring stands in a clearing walled in by the thickest grove of the wood
      const a = arenas[qA];
      for(let t = 0, made = 0; t < 500 && made < 34; t++){
        const ang = rand() * TAU, d = CLEAR_R + 2 + rand() * 28, x = a.x + Math.sin(ang) * d, z = a.z + Math.cos(ang) * d;
        if(edge(x, z) > WALK - .01 || roadDist(x, z) < 6 || !vacant(x, z, 1.6) || upness(x, z) < .75) continue;
        tree(x, z, .9 + rand() * .6);
        made++;
      }
    }
    scatter(qA, 18, 3000, (x, z) => {
      if(!open(x, z, 4)) return false;
      // a fallen log lies along the ground, each end resting where it touches
      const len = 5 + rand() * 5, r = .3 + rand() * .2, yaw = rand() * TAU, dx = Math.cos(yaw) * len / 2, dz = -Math.sin(yaw) * len / 2;
      const ga = height(x - dx, z - dz), gb = height(x + dx, z + dz);
      link('cyl', x - dx, ga + r * .7, z - dz, x + dx, gb + r * .7, z + dz, r * 2, jit(C.char, .3));
      solidRect(x, z, len, r * 2, yaw, Math.max(ga, gb) + r * 1.7);
      return true;
    });
    scatter(qA, 24, 3000, (x, z) => {
      if(!open(x, z, 1)) return false;
      const r = .35 + rand() * .25, h = .5 + rand() * .7, g = groundMin(x, z, r);
      P('cyl', x, g + h / 2 - .1, z, 0, 0, 0, r * 2, h + .2, r * 2, jit(C.char, .3));
      claim(x, z, r);
      return true;
    });
    scatter(qA, 46, 3000, (x, z) => {
      if(!open(x, z, .5, 3)) return false;
      const y = height(x, z) + 1.3 + rand() * 1.9;
      P('gem', x, y, z, rand() * TAU, 0, 0, .22, .3, .22, C.teal, 5, .9, false);
      if(rand() < .4) glow(x, y, z, 2.6, C.teal, .9);
      return true;
    });
    scatter(qA, 12, 2000, (x, z) => { if(!open(x, z, 2)) return false; P('hex', x, height(x, z) + .03, z, rand() * TAU, 0, 0, 2 + rand() * 2.5, .06, 2 + rand() * 2.5, C.copper, 1, .7, false); return true; });
    scatter(qA, 22, 2000, (x, z) => { if(!open(x, z, 2)) return false; rock(x, z, 1 + rand() * 1.8, C.ash); return true; });

    /* ----- The Apex: rock spires, rose crystals, ridge beacons, the Signal Spire ----- */
    let signalAt = null;
    {
      // the highest open spots carry the landmarks
      const tops = [];
      scatter(qX, 220, 4000, (x, z) => { if(edge(x, z) > .8 || !open(x, z, 6)) return false; tops.push([x, z, height(x, z)]); return true; });
      tops.sort((p, q) => q[2] - p[2]);
      signalAt = tops[0] || null;
      const beacons = [];
      for(const t of tops.slice(1)) if(beacons.length < 6 && [signalAt, ...beacons].every(b => Math.hypot(b[0] - t[0], b[1] - t[1]) > 90)) beacons.push(t);
      if(signalAt){
        const [x, z] = signalAt, g = groundMin(x, z, 3), f = frame(x, g, z, rand() * TAU);
        for(const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]){
          const b0 = f.at(sx * 3, -.3, sz * 3), b1 = f.at(sx * .5, 56, sz * .5);
          link('box', b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], .4, C.metal);
          solid(b0[0], b0[2], .35, g + 22);
        }
        for(const [hh, r, tilt] of [[24, 3.2, .5], [36, 2.6, -.6], [46, 2, .3]]){
          f.part('box', 0, hh, 0, 3, .3, .3, C.metal);
          const d = f.at(1.8, hh + .6, 0);
          P('cyl', d[0], d[1], d[2], rand() * TAU, tilt, .4, r * 2, .2, r * 2, C.metalHi);
        }
        f.part('gem', 0, 58, 0, 1.6, 2.4, 1.6, C.rose, 7, .45, false);
        glow(x, g + 58, z, 20, C.rose, .45);
        claim(x, z, 6);
      }
      for(const [x, z] of beacons){
        const g = height(x, z);
        P('box', x, g + 2.2, z, 0, 0, 0, .5, 4.4, .5, C.metal);
        P('gem', x, g + 4.8, z, 0, 0, 0, .7, 1, .7, C.rose, 5, .6, false);
        solid(x, z, .35, g + 4.4);
        glow(x, g + 4.8, z, 6, C.rose, .6);
      }
    }
    scatter(qX, 34, 4000, (x, z) => {
      if(!open(x, z, 4)) return false;
      const w = 2.4 + rand() * 4, h = 10 + rand() * 20, g = groundMin(x, z, w * .4);
      P('cone', x, g + h / 2 - 1, z, rand() * TAU, (rand() - .5) * .2, (rand() - .5) * .2, w, h, w * (.8 + rand() * .3), jit(rand() < .5 ? C.stone : C.slate, .25));
      solid(x, z, w * .45, g + h - 1);
      return true;
    });
    scatter(qX, 18, 3000, (x, z) => { if(!open(x, z, 3)) return false; shards(x, z, 3 + rand.int(4), .9 + rand() * .7, C.rose, 2); return true; });
    scatter(qX, 50, 3000, (x, z) => { if(!open(x, z, 2.5)) return false; rock(x, z, 1 + rand() * 2.6, C.slate); return true; });

    /* ----- boulders at the foot of the mountain ring ----- */
    for(let t = 0, made = 0; t < 4000 && made < 60; t++){
      const x = (rand() * 2 - 1) * HALF, z = (rand() * 2 - 1) * HALF, e = edge(x, z);
      if(e < .85 || !open(x, z, 3)) continue;
      rock(x, z, 2 + rand() * 3.5, C.stone);
      made++;
    }

    /* ---------- 8. wild zones ---------- */
    const zones = [];
    biomes.forEach((b, q) => {
      let table = WILD[b.id].filter(([key]) => hasPreset(key));
      if(!table.length && WILD_FALLBACK[b.id]) table = WILD_FALLBACK[b.id].filter(([key]) => hasPreset(key));
      if(!table.length) return;
      const want = b.id === 'dunes' || b.id === 'apex' ? 2 : 3;
      for(let n = 0; n < want; n++){
        // a smaller zone is tried where a big one does not fit; the hub stays calm: no specimens within ~200 m of the Lab
        let spot = null, r = 75 + rand() * 35;
        for(let attempt = 0; attempt < 4; attempt++){
          const rr = r;
          spot = spotIn(q, 600, (x, z) => edge(x, z) < WALK - 50 / HALF && dist(lab, x, z) > 200 + rr * .3 &&
            arenas.every(a => dist(a, x, z) > ARENA_SKIRT + rr * .6) && zones.every(o => dist(o, x, z) > (rr + o.r) * .8) && vacant(x, z, 8));
          if(spot) break;
          r = Math.max(60, r - 12);
        }
        if(!spot) continue;
        const lead = table[n % table.length][0];
        zones.push({id:`${b.id}-${n + 1}`, biome:b.id, x:spot[0], z:spot[1], r:Math.round(r), max:r > 95 ? 4 : r > 78 ? 3 : 2, tier:b.tier,
          table:table.map(([key, w]) => ({key, weight:key === lead ? w + 2 : w}))});
      }
    });

    /* ---------- 9. landmarks ---------- */
    // biome names go where most of the biome is, kept clear of its arena's label
    const landmarks = [{name:'The Lab', x:lab.x, z:lab.z, kind:'lab'}, ...arenas.map(a => ({name:a.name, x:a.x, z:a.z, kind:'arena'}))];
    biomes.forEach((b, q) => {
      let sx = 0, sz = 0, n = 0;
      for(let k = 0; k < N; k += 7){ if(BI[k] !== q) continue; const x = -HALF + k % RES * CELL, z = -HALF + Math.floor(k / RES) * CELL; if(edge(x, z) < WALK - .05){ sx += x; sz += z; n++; } }
      let x = n ? sx / n : b.x, z = n ? sz / n : b.z;
      const a = arenas[q], d = dist(a, x, z);
      if(d < 110){ const ux = d > 1 ? (x - a.x) / d : 0, uz = d > 1 ? (z - a.z) / d : 1; x = a.x + ux * 110; z = a.z + uz * 110; }
      landmarks.push({name:b.name, x, z, kind:'biome'});
    });
    if(lakePool) landmarks.push({name:'Glow Lake', x:lakePool.x, z:lakePool.z, kind:'poi'});
    if(great) landmarks.push({name:'Great Crater', x:great[0], z:great[1], kind:'poi'});
    if(hulkAt) landmarks.push({name:'The Hulk', x:hulkAt[0], z:hulkAt[1], kind:'poi'});
    if(reactor) landmarks.push({name:'Reactor 4', x:reactor.x, z:reactor.z, kind:'poi'});
    if(hollowAt) landmarks.push({name:'Hollow Tree', x:hollowAt[0], z:hollowAt[1], kind:'poi'});
    if(signalAt) landmarks.push({name:'Signal Spire', x:signalAt[0], z:signalAt[1], kind:'poi'});

    /* ---------- 10. queries ---------- */
    /* A 16 m grid over the map listing the circles that touch each cell (compressed rows: start[c]..start[c + 1]). */
    function hashOf(list){
      const start = new Int32Array(HN * HN + 1), cells = list.map(c => [hcell(c.x - c.r), hcell(c.x + c.r), hcell(c.z - c.r), hcell(c.z + c.r)]);
      for(const [i0, i1, j0, j1] of cells) for(let j = j0; j <= j1; j++) for(let i = i0; i <= i1; i++) start[j * HN + i + 1]++;
      for(let c = 0; c < HN * HN; c++) start[c + 1] += start[c];
      const fill = start.slice(0, HN * HN), items = new Int32Array(start[HN * HN]);
      cells.forEach(([i0, i1, j0, j1], q) => { for(let j = j0; j <= j1; j++) for(let i = i0; i <= i1; i++) items[fill[j * HN + i]++] = q; });
      return {start, items};
    }
    const NC = colliders.length, CX = new Float64Array(NC), CZ = new Float64Array(NC), CR = new Float64Array(NC), CT = new Float64Array(NC);
    colliders.forEach((c, q) => { CX[q] = c.x; CZ[q] = c.z; CR[q] = c.r; CT[q] = c.top; });
    const chash = hashOf(colliders), phash = hashOf(pools);
    // the circle collide() is settling: centre, radius, and the height a collider must top to block it
    let sx = 0, sz = 0, sr = 0, stop = 0;
    /* Puts the circle back inside the border: scaling a point towards the Lab scales edge() by the same factor. */
    function border(){
      const a = sx / HALF, b = sz / HALF, a2 = a * a, b2 = b * b, e6 = a2 * a2 * a2 + b2 * b2 * b2;
      if(e6 <= WALK6) return false;
      const k = WALK / Math.pow(e6, 1 / 6);
      sx *= k; sz *= k;
      return true;
    }
    /* One pass over the colliders around the circle. Settling, it is pushed out of each in turn and kept inside the border;
       otherwise it is only tested. Returns whether anything overlapped (or the border moved it). */
    function sweep(settle){
      let hit = false;
      const i0 = hcell(sx - sr), i1 = hcell(sx + sr), j0 = hcell(sz - sr), j1 = hcell(sz + sr);
      for(let j = j0; j <= j1; j++) for(let i = i0; i <= i1; i++){
        const c = j * HN + i;
        for(let s = chash.start[c], e = chash.start[c + 1]; s < e; s++){
          const q = chash.items[s];
          if(CT[q] <= stop) continue;
          const dx = sx - CX[q], dz = sz - CZ[q], min = sr + CR[q], d2 = dx * dx + dz * dz;
          if(d2 >= min * min) continue;
          if(!settle) return true;
          const d = Math.sqrt(d2), nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;   // dead centre: any way out will do
          hit = true;
          sx = CX[q] + nx * min; sz = CZ[q] + nz * min;
        }
      }
      return settle ? border() || hit : hit;
    }
    /* The free spot nearest to (rx, rz). Free ground is bounded by the colliders' circles grown by the circle's radius,
       so that spot lies straight out of one of them or where two of them cross. Candidates come from the colliders
       within `reach`; a best one no further than reach is the nearest of all, else reach grows. */
    const NEAR = new Int32Array(128);
    let nNear = 0, wx = 0, wz = 0, wd = 0;
    function gather(x, z, reach){
      nNear = 0;
      const ext = sr + reach;
      for(let j = hcell(z - ext); j <= hcell(z + ext); j++) for(let i = hcell(x - ext); i <= hcell(x + ext); i++){
        const c = j * HN + i;
        for(let s = chash.start[c], e = chash.start[c + 1]; s < e && nNear < NEAR.length; s++){
          const q = chash.items[s];
          if(CT[q] <= stop) continue;
          const dx = x - CX[q], dz = z - CZ[q], m = sr + CR[q] + reach;
          if(dx * dx + dz * dz >= m * m) continue;
          let k = 0;
          while(k < nNear && NEAR[k] !== q) k++;      // a collider is listed in every cell it touches
          if(k === nNear) NEAR[nNear++] = q;
        }
      }
    }
    function freeAt(x, z){
      const a = x / HALF, b = z / HALF, a2 = a * a, b2 = b * b;
      if(a2 * a2 * a2 + b2 * b2 * b2 > WALK6) return false;
      for(let j = hcell(z - sr); j <= hcell(z + sr); j++) for(let i = hcell(x - sr); i <= hcell(x + sr); i++){
        const c = j * HN + i;
        for(let s = chash.start[c], e = chash.start[c + 1]; s < e; s++){
          const q = chash.items[s];
          if(CT[q] <= stop) continue;
          const dx = x - CX[q], dz = z - CZ[q], m = sr + CR[q];
          if(dx * dx + dz * dz < m * m) return false;
        }
      }
      return true;
    }
    const offer = (x, z, rx, rz) => { const d = (x - rx) * (x - rx) + (z - rz) * (z - rz); if(d < wd && freeAt(x, z)){ wd = d; wx = x; wz = z; } };
    function nearestFree(rx, rz){
      wd = Infinity;
      for(let reach = 3; reach <= 24; reach *= 2){
        gather(rx, rz, reach);
        for(let a = 0; a < nNear; a++){
          // grown a micrometre more, so the spot found lies just outside both circles, not on them
          const p = NEAR[a], R1 = sr + CR[p] + 1e-6;
          let dx = rx - CX[p], dz = rz - CZ[p], d = Math.sqrt(dx * dx + dz * dz);
          if(d < 1e-9){ dx = 1; dz = 0; d = 1; }
          offer(CX[p] + dx / d * R1, CZ[p] + dz / d * R1, rx, rz);
          for(let b = a + 1; b < nNear; b++){
            const q = NEAR[b], R2 = sr + CR[q] + 1e-6, ex = CX[q] - CX[p], ez = CZ[q] - CZ[p], L = Math.sqrt(ex * ex + ez * ez);
            if(L >= R1 + R2 || L <= Math.abs(R1 - R2)) continue;
            const u = (R1 * R1 - R2 * R2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, R1 * R1 - u * u));
            const mx = CX[p] + ex / L * u, mz = CZ[p] + ez / L * u, hx = -ez / L * h, hz = ex / L * h;
            offer(mx + hx, mz + hz, rx, rz);
            offer(mx - hx, mz - hz, rx, rz);
          }
        }
        if(wd <= reach * reach) break;
      }
      if(wd === Infinity) return false;
      sx = wx; sz = wz;
      return true;
    }
    /* Pushes a circle of radius r (feet at height y) out of every collider taller than a step (top > y + 0.5) and back
       inside the border, to the free spot nearest to where it wanted to be. Pushing it out of one collider at a time
       would do on open ground, but pressed into a gap narrower than itself (between two trees, into the notch between
       two stretches of wall) each push drives it into the other side, and it would shake in and out of the gap every
       frame; the nearest free spot is its mouth, where it stops still. Allocates only without out. */
    function collide(x, z, r, y, out = [0, 0]){
      sx = clamp(x, -SIZE, SIZE); sz = clamp(z, -SIZE, SIZE); sr = r; stop = y + .5;   // (an infinite x would turn NaN)
      border();
      if(sweep(false) && !nearestFree(sx, sz)){ let pass = 0; while(pass < 4 && sweep(true)) pass++; }
      out[0] = sx; out[1] = sz;
      return out;
    }
    /* The first point where the segment a→b meets the ground, as t in 0..1 (1: it never does).
       Along the segment the ground is linear between the lines where it crosses a cell edge or a cell's diagonal,
       so the gap above the ground is checked at exactly those breaks and the crossing solved inside its piece. */
    // where a coordinate s moving at d per unit of t next crosses a whole number
    const nextLine = (s, d) => d > 0 ? (Math.floor(s) + 1 - s) / d : d < 0 ? (Math.ceil(s) - 1 - s) / d : Infinity;
    function groundRay(ax, ay, az, bx, by, bz){
      let f = ay - height(ax, az);
      if(f <= 0) return 0;
      // in cell units: u along x, v along z, and w = u − v, whose whole numbers are the cells' diagonals
      const du = (bx - ax) / CELL, dv = (bz - az) / CELL, dw = du - dv;
      const u0 = (ax + HALF) / CELL, v0 = (az + HALF) / CELL, w0 = u0 - v0;
      const su = du ? 1 / Math.abs(du) : Infinity, sv = dv ? 1 / Math.abs(dv) : Infinity, sw = dw ? 1 / Math.abs(dw) : Infinity;
      let tu = nextLine(u0, du), tv = nextLine(v0, dv), tw = nextLine(w0, dw), t = 0;
      for(let guard = 0; guard < 4096; guard++){
        const tn = Math.min(tu, tv, tw, 1);
        const fn = ay + (by - ay) * tn - height(ax + (bx - ax) * tn, az + (bz - az) * tn);
        if(fn <= 0) return t + (tn - t) * f / (f - fn);
        if(tn >= 1) return 1;
        if(tu === tn) tu += su;
        if(tv === tn) tv += sv;
        if(tw === tn) tw += sw;
        t = tn; f = fn;
      }
      return 1;
    }
    function isPool(x, z){
      const c = hcell(z) * HN + hcell(x);
      for(let s = phash.start[c], e = phash.start[c + 1]; s < e; s++){
        const p = pools[phash.items[s]], dx = x - p.x, dz = z - p.z;
        if(dx * dx + dz * dz < p.r * p.r) return true;
      }
      return false;
    }
    const biomeAt = (x, z) => biomes[BI[sampleAt(x, z)]];

    /* ---------- 11. the map ---------- */
    const l2s = c => c <= .0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - .055;
    const srgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
    let mapBase = null;
    const mapCache = new Map();
    /* Per sample: the ground colour brightened for a dark panel, tinted by its biome and shaded by the relief
       (light from the north-west, as maps are drawn), darker beyond the border. sRGB 0..1. */
    function buildMapBase(){
      const M = new Float32Array(N * 3), tint = biomes.map(b => srgb(b.color)), lx = -.5, ly = .7, lz = -.5, ll = Math.hypot(lx, ly, lz), tn = [0, 0, 0];
      for(let j = 0; j < RES; j++) for(let i = 0; i < RES; i++){
        const k = j * RES + i, x = -HALF + i * CELL, z = -HALF + j * CELL;
        const hx = (H[j * RES + Math.min(LAST, i + 1)] - H[j * RES + Math.max(0, i - 1)]) / (2 * CELL) * 1.6;
        const hz = (H[Math.min(LAST, j + 1) * RES + i] - H[Math.max(0, j - 1) * RES + i]) / (2 * CELL) * 1.6;
        const lit = (-hx * lx + ly - hz * lz) / (ll * Math.sqrt(hx * hx + 1 + hz * hz));
        const shadeK = (.42 + .78 * Math.max(0, lit)) * (E6[i] + E6[j] > WALK6 ? .55 : 1);
        tn[0] = tn[1] = tn[2] = 0;
        for(let q = 0; q < NB; q++){ const w = BW[k * NB + q]; tn[0] += w * tint[q][0]; tn[1] += w * tint[q][1]; tn[2] += w * tint[q][2]; }
        for(let ch = 0; ch < 3; ch++) M[k * 3 + ch] = lerp(l2s(Math.min(1, COL[k * 3 + ch] * 2.1)), tn[ch] * .5, .14) * shadeK;
        // muted, like the HUD's dark olive panels: the markers drawn on top carry the colour
        const l = .3 * M[k * 3] + .59 * M[k * 3 + 1] + .11 * M[k * 3 + 2];
        for(let ch = 0; ch < 3; ch++) M[k * 3 + ch] = lerp(M[k * 3 + ch], l, .4) * .85;
      }
      return M;
    }
    /* A shaded top-down map, px × px, north (−Z) at the top: relief, biome tints, roads, pools, the Lab, the arenas
       and the stations. Cached per size; treat the result as read-only. */
    function mapImage(px){
      px = clamp(Math.round(Number(px)) || 256, 8, 2048);
      if(mapCache.has(px)) return mapCache.get(px);
      if(!mapBase) mapBase = buildMapBase();
      // each pixel averages ns × ns bilinear samples, so a small map does not skip over pools and roads
      const img = new Float32Array(px * px * 3), hp = new Float32Array(px * px), S = px / SIZE, ns = Math.max(1, Math.ceil(LAST / px)), step = LAST / px;
      for(let py = 0; py < px; py++) for(let qx = 0; qx < px; qx++){
        let r = 0, g = 0, b = 0, hh = 0;
        for(let sj = 0; sj < ns; sj++) for(let si = 0; si < ns; si++){
          const u = (qx + (si + .5) / ns) * step, v = (py + (sj + .5) / ns) * step;
          const i = Math.min(LAST - 1, Math.floor(u)), j = Math.min(LAST - 1, Math.floor(v)), fx = u - i, fz = v - j, k = j * RES + i;
          const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
          r += w00 * mapBase[k * 3] + w10 * mapBase[k * 3 + 3] + w01 * mapBase[(k + RES) * 3] + w11 * mapBase[(k + RES) * 3 + 3];
          g += w00 * mapBase[k * 3 + 1] + w10 * mapBase[k * 3 + 4] + w01 * mapBase[(k + RES) * 3 + 1] + w11 * mapBase[(k + RES) * 3 + 4];
          b += w00 * mapBase[k * 3 + 2] + w10 * mapBase[k * 3 + 5] + w01 * mapBase[(k + RES) * 3 + 2] + w11 * mapBase[(k + RES) * 3 + 5];
          hh += w00 * H[k] + w10 * H[k + 1] + w01 * H[k + RES] + w11 * H[k + RES + 1];
        }
        const n = ns * ns, p = py * px + qx;
        img[p * 3] = r / n; img[p * 3 + 1] = g / n; img[p * 3 + 2] = b / n; hp[p] = hh / n;
      }
      // survey contours every 10 m, left out where the slope is so steep they would merge
      for(let py = 0; py + 1 < px; py++) for(let qx = 0; qx + 1 < px; qx++){
        const p = py * px + qx, h0 = hp[p], hr = hp[p + 1], hd = hp[p + px];
        if(Math.floor(h0 / 10) === Math.floor(hr / 10) && Math.floor(h0 / 10) === Math.floor(hd / 10)) continue;
        const k = 1 - .16 * (1 - smooth(4, 10, Math.max(Math.abs(hr - h0), Math.abs(hd - h0))));
        img[p * 3] *= k; img[p * 3 + 1] *= k; img[p * 3 + 2] *= k;
      }
      // overlays, anti-aliased by coverage
      const blend = (p, c, a) => { img[p * 3] += (c[0] - img[p * 3]) * a; img[p * 3 + 1] += (c[1] - img[p * 3 + 1]) * a; img[p * 3 + 2] += (c[2] - img[p * 3 + 2]) * a; };
      const px0 = v => (v + HALF) * S;
      function paint(cx, cz, reach, cover, c, a){        // cover(pixel distance from the centre, pixel x, pixel y) → 0..1
        const X = px0(cx), Y = px0(cz), R = reach * S + 2;
        for(let y = Math.max(0, Math.floor(Y - R)); y <= Math.min(px - 1, Math.ceil(Y + R)); y++)
          for(let x = Math.max(0, Math.floor(X - R)); x <= Math.min(px - 1, Math.ceil(X + R)); x++){
            const v = cover(Math.hypot(x + .5 - X, y + .5 - Y), x, y);
            if(v > 0) blend(y * px + x, c, a * Math.min(1, v));
          }
      }
      const disc = (x, z, r, c, a) => paint(x, z, r, d => Math.max(r * S, .8) - d + .5, c, a);
      const ring = (x, z, r, w, c, a) => paint(x, z, r + w, d => Math.max(w * S, 1.2) / 2 - Math.abs(d - r * S) + .5, c, a);
      // roads: the strongest coverage of any segment, so joints do not paint twice
      const cov = new Float32Array(px * px), half = Math.max(3 * S, .6);
      for(const p of paths) for(let s = 0; s + 1 < p.pts.length; s++){
        const ax = px0(p.pts[s][0]), ay = px0(p.pts[s][1]), bx = px0(p.pts[s + 1][0]), by = px0(p.pts[s + 1][1]);
        const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1;
        for(let y = Math.max(0, Math.floor(Math.min(ay, by) - half - 1)); y <= Math.min(px - 1, Math.ceil(Math.max(ay, by) + half + 1)); y++)
          for(let x = Math.max(0, Math.floor(Math.min(ax, bx) - half - 1)); x <= Math.min(px - 1, Math.ceil(Math.max(ax, bx) + half + 1)); x++){
            const cx = x + .5, cy = y + .5, t = clamp(((cx - ax) * ex + (cy - ay) * ey) / l2, 0, 1);
            const d = Math.hypot(ax + ex * t - cx, ay + ey * t - cy), v = clamp(half - d + .5, 0, 1), q = y * px + x;
            if(v > cov[q] && dist(lab, (cx / S) - HALF, (cy / S) - HALF) > LAB_R) cov[q] = v;
          }
      }
      const roadC = srgb('#c9a865'), shadow = srgb('#0c0e0b');
      for(let q = 0; q < px * px; q++) if(cov[q]) blend(q, roadC, .6 * cov[q]);
      // everything solid as a faint dark mark: groves, rubble, wrecks and towers show through
      for(const c of colliders) disc(c.x, c.z, c.r, shadow, .4);
      const iso = srgb('#b8e038'), amber = srgb('#e59a24'), amberHot = srgb('#f2b44b'), pale = srgb('#9a978a'), dark = srgb('#1a1d18'), red = srgb('#e05a47');
      for(const p of pools){ disc(p.x, p.z, p.r + 3, iso, .25); disc(p.x, p.z, p.r, iso, .95); }
      disc(lab.x, lab.z, LAB_R, pale, .35);
      ring(lab.x, lab.z, LAB_R, 2.5, amber, .85);
      arenas.forEach((a, q) => {
        const c = srgb(biomes[q].color);
        disc(a.x, a.z, ARENA_FLAT, dark, .3);
        disc(a.x, a.z, ARENA_R, c, .22);
        ring(a.x, a.z, ARENA_R, 3, c, .95);
        if(px >= 512) for(let s = 0; s < 10; s++){ const t = entries[q] + (s + .5) / 10 * TAU; disc(a.x + Math.sin(t) * PILLAR_R, a.z + Math.cos(t) * PILLAR_R, 1.6, pale, .9); }
      });
      for(const s of stations) disc(s.x, s.z, 3.5, s.kind === 'compiler' ? amberHot : srgb('#67c97a'), 1);
      // the border, dashed
      for(let py = 0; py < px; py++) for(let qx = 0; qx < px; qx++){
        const x = (qx + .5) / S - HALF, z = (py + .5) / S - HALF, d = Math.abs(edge(x, z) - WALK) * HALF * S;
        if(d < 1.2 && Math.sin(Math.atan2(x, z) * 90) > 0) blend(py * px + qx, red, .55 * (1.2 - d));
      }
      const data = new Uint8ClampedArray(px * px * 4);
      for(let q = 0; q < px * px; q++){
        data[q * 4] = Math.round(img[q * 3] * 255); data[q * 4 + 1] = Math.round(img[q * 3 + 1] * 255); data[q * 4 + 2] = Math.round(img[q * 3 + 2] * 255); data[q * 4 + 3] = 255;
      }
      const image = {w:px, h:px, data};
      mapCache.set(px, image);
      return image;
    }

    return {
      seed, size:SIZE, res:RES,
      height, normal, biomeAt, biomes,
      terrain:{size:SIZE, res:RES, heights:H, colors:COL},
      props, colliders, collide, groundRay, isPool,
      spawn:{x:lab.x, z:lab.z + 5, yaw:0},
      stations, arenas, zones, landmarks, mapImage,
      // beyond SPEC §5: the Lab's pad, the isotope pools (surface y), and the lights worth a halo sprite each frame
      // (beacons, tower lights, wisps): {x, y, z, size, color, pulse}
      lab:{x:lab.x, z:lab.z, y:lab.y, r:LAB_R},
      pools:pools.map(p => ({x:p.x, z:p.z, r:p.r, y:p.y})),
      glows,
    };
  }

  return {create};
})();

/* Lets Node load this file for tests. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports) module.exports = ZWorld;
