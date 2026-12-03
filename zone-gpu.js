/* ============================================================
   ZONE GPU — the WebGPU renderer of the open world.
   One HDR pass (4× MSAA) draws the terrain, the static props,
   the creatures and the additive effects; the sun casts shadows
   from two cascades (a static one baked once over the whole map,
   a sharp one that follows the camera); bloom and a filmic tone
   map finish the frame. Reversed-Z depth keeps a 1.6 km view
   free of z-fighting.
   Callers fill the draw list `dl` each frame (meshes, glows,
   beams, rings, discs) and call render(camera, env).
   ============================================================ */
const ZoneGPU = (() => {
  const {m4} = ZM;
  const MESHES = ['box', 'sphere', 'cyl', 'cone', 'torus', 'gem', 'hex', 'blade', 'shield', 'rock'];
  const MESH_ID = Object.fromEntries(MESHES.map((m, i) => [m, i]));
  const STRIDE = 24;                 // floats per instance: mat4, rgb+emissive, rim/flags/pulse/seed
  const FX_FLOATS = 12;              // floats per effect record in the draw list
  const FX_VERT = 11;                // floats per effect vertex: pos3 uv2 rgba kind param
  const HDR = 'rgba16float', DEPTH = 'depth32float', MSAA = 4;
  const NEAR_HALF = 42, NEAR_SIZE = 2048, FAR_SIZE = 4096, CHUNK = 128, VIEW_FAR = 1300;

  /* ---------- unit meshes (pos + normal, outward CCW winding) ---------- */
  function buildMeshes(){
    const P = [], N = [], I = [], ranges = [];
    let base = 0;
    const begin = () => { base = P.length / 3; return I.length; };
    const v = (x, y, z, nx, ny, nz) => { P.push(x, y, z); N.push(nx, ny, nz); return P.length / 3 - 1 - base; };
    // A triangle whose winding is fixed to agree with its vertices' normals.
    const t = (a, b, c) => {
      const A = (a + base) * 3, B = (b + base) * 3, C = (c + base) * 3;
      const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2];
      const wx = P[C] - P[A], wy = P[C + 1] - P[A + 1], wz = P[C + 2] - P[A + 2];
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      const nx = N[A] + N[B] + N[C], ny = N[A + 1] + N[B + 1] + N[C + 1], nz = N[A + 2] + N[B + 2] + N[C + 2];
      if(cx * nx + cy * ny + cz * nz < 0) I.push(a, c, b); else I.push(a, b, c);
    };
    // A flat-shaded triangle; `hint` is any vector pointing out of the solid there.
    const flat = (p0, p1, p2, hint) => {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], wx = p2[0] - p0[0], wy = p2[1] - p0[1], wz = p2[2] - p0[2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz);
      if(l < 1e-9) return;                                // a zero-area triangle would carry a NaN normal
      nx /= l; ny /= l; nz /= l;
      if(hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0){ nx = -nx; ny = -ny; nz = -nz; }
      const a = v(...p0, nx, ny, nz), b = v(...p1, nx, ny, nz), c = v(...p2, nx, ny, nz);
      t(a, b, c);
    };
    const quadFlat = (a, b, c, d, hint) => { flat(a, b, c, hint); flat(a, c, d, hint); };
    const end = name => { ranges[MESH_ID[name]] = {first:ranges.first, count:I.length - ranges.first, base}; };
    const open = () => { ranges.first = begin(); };

    // box
    open();
    for(const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]){
      const u = (ax + 1) % 3, w = (ax + 2) % 3, pts = [];
      for(const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]){ const p = [0, 0, 0]; p[ax] = s * .5; p[u] = a * .5; p[w] = b * .5; pts.push(p); }
      const h = [0, 0, 0]; h[ax] = s;
      quadFlat(pts[0], pts[1], pts[2], pts[3], h);
    }
    end('box');

    // sphere (radius 0.5)
    open();
    { const SEG = 20, RING = 12;
      for(let r = 0; r <= RING; r++) for(let s = 0; s <= SEG; s++){
        const th = r / RING * Math.PI, ph = s / SEG * Math.PI * 2, x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
        v(x * .5, y * .5, z * .5, x, y, z);
      }
      for(let r = 0; r < RING; r++) for(let s = 0; s < SEG; s++){
        const a = r * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
        if(r > 0) t(a, c, b);
        if(r < RING - 1) t(b, c, d);
      }
    }
    end('sphere');

    // cylinder along +Y
    open();
    { const SEG = 20;
      for(let s = 0; s <= SEG; s++){ const a = s / SEG * Math.PI * 2, x = Math.cos(a), z = Math.sin(a); v(x * .5, -.5, z * .5, x, 0, z); v(x * .5, .5, z * .5, x, 0, z); }
      for(let s = 0; s < SEG; s++){ const a = s * 2; t(a, a + 1, a + 3); t(a, a + 3, a + 2); }
      for(const y of [-.5, .5]){
        const c = v(0, y, 0, 0, Math.sign(y), 0), first = c + 1;
        for(let s = 0; s <= SEG; s++){ const a = s / SEG * Math.PI * 2; v(Math.cos(a) * .5, y, Math.sin(a) * .5, 0, Math.sign(y), 0); }
        for(let s = 0; s < SEG; s++) t(c, first + s, first + s + 1);
      }
    }
    end('cyl');

    // cone along +Y
    open();
    { const SEG = 20, ny = .5 / Math.hypot(1, .5);
      for(let s = 0; s < SEG; s++){
        const a0 = s / SEG * Math.PI * 2, a1 = (s + 1) / SEG * Math.PI * 2, am = (a0 + a1) / 2, k = 1 / Math.hypot(1, .5);
        const p0 = v(Math.cos(a0) * .5, -.5, Math.sin(a0) * .5, Math.cos(a0) * k, ny, Math.sin(a0) * k);
        const p1 = v(Math.cos(a1) * .5, -.5, Math.sin(a1) * .5, Math.cos(a1) * k, ny, Math.sin(a1) * k);
        const tip = v(0, .5, 0, Math.cos(am) * k, ny, Math.sin(am) * k);
        t(p0, p1, tip);
      }
      const c = v(0, -.5, 0, 0, -1, 0), first = c + 1;
      for(let s = 0; s <= SEG; s++){ const a = s / SEG * Math.PI * 2; v(Math.cos(a) * .5, -.5, Math.sin(a) * .5, 0, -1, 0); }
      for(let s = 0; s < SEG; s++) t(c, first + s, first + s + 1);
    }
    end('cone');

    // torus in the XZ plane
    open();
    { const MA = 28, MI = 10, R = .4, r = .1;
      for(let i = 0; i <= MA; i++) for(let j = 0; j <= MI; j++){
        const u = i / MA * Math.PI * 2, w = j / MI * Math.PI * 2, cx = Math.cos(u), cz = Math.sin(u);
        const nx = Math.cos(w) * cx, ny = Math.sin(w), nz = Math.cos(w) * cz;
        v((R + r * Math.cos(w)) * cx, r * ny, (R + r * Math.cos(w)) * cz, nx, ny, nz);
      }
      for(let i = 0; i < MA; i++) for(let j = 0; j < MI; j++){
        const a = i * (MI + 1) + j, b = a + MI + 1;
        t(a, b, a + 1); t(a + 1, b, b + 1);
      }
    }
    end('torus');

    // gem: octahedron
    open();
    { const X = [.5, 0, 0], X_ = [-.5, 0, 0], Y = [0, .5, 0], Y_ = [0, -.5, 0], Z = [0, 0, .5], Z_ = [0, 0, -.5];
      for(const a of [X, X_]) for(const b of [Y, Y_]) for(const c of [Z, Z_]) flat(a, b, c, [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]);
    }
    end('gem');

    // hex prism
    open();
    { const pt = (k, y) => { const a = k * Math.PI / 3; return [Math.cos(a) * .5, y, Math.sin(a) * .5]; };
      for(let k = 0; k < 6; k++){
        const a = pt(k, -.5), b = pt(k + 1, -.5), c = pt(k + 1, .5), d = pt(k, .5), m = (k + .5) * Math.PI / 3;
        quadFlat(a, b, c, d, [Math.cos(m), 0, Math.sin(m)]);
        flat([0, .5, 0], pt(k, .5), pt(k + 1, .5), [0, 1, 0]);
        flat([0, -.5, 0], pt(k, -.5), pt(k + 1, -.5), [0, -1, 0]);
      }
    }
    end('hex');

    // blade: a thin curved talon from the origin to a tip near (1, 0.25, 0)
    open();
    { const S = 12, st = [];
      for(let s = 0; s <= S; s++){
        const u = s / S, cx = u, cy = .25 * u * u, tx = 1, ty = .5 * u, tl = Math.hypot(tx, ty);
        const nx = -ty / tl, ny = tx / tl, h = .11 * Math.pow(1 - u, .85) + .004, th = .03 * (1 - .75 * u) + .002;
        st.push({c:[cx, cy, 0], top:[cx + nx * h, cy + ny * h, 0], bot:[cx - nx * h * .6, cy - ny * h * .6, 0],
                 fr:[cx, cy, th], bk:[cx, cy, -th], n:[nx, ny]});
      }
      for(let s = 0; s < S; s++){
        const A = st[s], B = st[s + 1];
        const out = (p, q) => [(p[0] + q[0]) / 2 - (A.c[0] + B.c[0]) / 2, (p[1] + q[1]) / 2 - (A.c[1] + B.c[1]) / 2, (p[2] + q[2]) / 2];
        quadFlat(A.top, B.top, B.fr, A.fr, out(A.top, A.fr));
        quadFlat(A.fr, B.fr, B.bot, A.bot, out(A.fr, A.bot));
        quadFlat(A.bot, B.bot, B.bk, A.bk, out(A.bot, A.bk));
        quadFlat(A.bk, B.bk, B.top, A.top, out(A.bk, A.top));
      }
      const a = st[0], z = st[S];
      quadFlat(a.top, a.fr, a.bot, a.bk, [-1, 0, 0]);
      quadFlat(z.top, z.fr, z.bot, z.bk, [1, .5, 0]);
    }
    end('blade');

    // shield: a round plate facing +X, bulging to x = 0.15
    open();
    { const RG = 6, SG = 24, TH = .06, R = .5;
      const surf = (rho, front) => .15 * (1 - (rho / R) * (rho / R)) - (front ? 0 : TH);
      for(const front of [true, false]){
        const s = front ? 1 : -1, idx = [];
        for(let r = 0; r <= RG; r++){
          const rho = r / RG * R, row = [];
          for(let g = 0; g <= SG; g++){
            const a = g / SG * Math.PI * 2, y = Math.cos(a) * rho, z = Math.sin(a) * rho;
            const slope = .3 * 2 * rho / (R * R) * .5;         // d(surface)/d(rho), tilts the normal outwards
            let nx = 1, ny = slope * Math.cos(a) * 2, nz = slope * Math.sin(a) * 2;
            const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
            row.push(v(surf(rho, front), y, z, nx * s, ny * s, nz * s));
          }
          idx.push(row);
        }
        for(let r = 0; r < RG; r++) for(let g = 0; g < SG; g++){
          const a = idx[r][g], b = idx[r][g + 1], c = idx[r + 1][g], d = idx[r + 1][g + 1];
          if(r > 0) t(a, b, c);
          t(b, d, c);
        }
      }
      for(let g = 0; g < SG; g++){                      // the rim between front and back
        const a0 = g / SG * Math.PI * 2, a1 = (g + 1) / SG * Math.PI * 2;
        const p = a => [[surf(R, true), Math.cos(a) * R, Math.sin(a) * R], [surf(R, false), Math.cos(a) * R, Math.sin(a) * R]];
        const [f0, b0] = p(a0), [f1, b1] = p(a1), m = (a0 + a1) / 2;
        quadFlat(f0, f1, b1, b0, [0, Math.cos(m), Math.sin(m)]);
      }
    }
    end('shield');

    // rock: a lumpy, flat-bottomed icosphere, flat shaded
    open();
    { const g = (1 + Math.sqrt(5)) / 2;
      let verts = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(p => { const l = Math.hypot(...p); return p.map(x => x / l); });
      let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
                   [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
      const cache = new Map(), mid = (a, b) => {
        const k = a < b ? a + ',' + b : b + ',' + a;
        if(cache.has(k)) return cache.get(k);
        const p = verts[a].map((x, i) => (x + verts[b][i]) / 2), l = Math.hypot(...p);
        verts.push(p.map(x => x / l)); cache.set(k, verts.length - 1); return verts.length - 1;
      };
      faces = faces.flatMap(([a, b, c]) => { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
      const rr = ZM.rng(7411), lump = verts.map(() => .78 + rr() * .34);
      const pts = verts.map((p, i) => { let [x, y, z] = p.map(c => c * .5 * lump[i]); if(y < -.18) y = -.18 + (y + .18) * .35; return [x * 1.05, y, z * .95]; });
      for(const [a, b, c] of faces){ const p0 = pts[a], p1 = pts[b], p2 = pts[c]; flat(p0, p1, p2, [(p0[0] + p1[0] + p2[0]), (p0[1] + p1[1] + p2[1]) + .05, (p0[2] + p1[2] + p2[2])]); }
    }
    end('rock');

    // Interleave position and normal.
    const V = new Float32Array(P.length * 2);
    for(let i = 0; i < P.length / 3; i++){ V.set(P.slice(i * 3, i * 3 + 3), i * 6); V.set(N.slice(i * 3, i * 3 + 3), i * 6 + 3); }
    return {vertices:V, indices:new Uint32Array(I), ranges};
  }

  /* ---------- WGSL ---------- */
  const COMMON = /* wgsl */`
struct Frame {
  viewProj : mat4x4f,
  invViewProj : mat4x4f,
  lightNear : mat4x4f,
  lightFar : mat4x4f,
  camPos : vec4f,     // xyz eye, w time
  sunDir : vec4f,     // xyz toward the sun, w shadows on
  sunColor : vec4f,
  skyAmb : vec4f,
  groundAmb : vec4f,
  fogColor : vec4f,   // rgb, w density
  horizon : vec4f,    // rgb, w height falloff of the fog
  zenith : vec4f,
  shadowInfo : vec4f, // x near cascade on, y near texel (uv), z far texel (uv)
};
@group(0) @binding(0) var<uniform> F : Frame;
@group(0) @binding(1) var shadowNear : texture_depth_2d;
@group(0) @binding(2) var shadowFar : texture_depth_2d;
@group(0) @binding(3) var shadowSamp : sampler_comparison;

fn pcf(tex : texture_depth_2d, uv : vec2f, z : f32, t : f32) -> f32 {
  var s = textureSampleCompareLevel(tex, shadowSamp, uv, z) * 2.0;
  s += textureSampleCompareLevel(tex, shadowSamp, uv + vec2f(-t, -t) * 1.3, z);
  s += textureSampleCompareLevel(tex, shadowSamp, uv + vec2f( t, -t) * 1.3, z);
  s += textureSampleCompareLevel(tex, shadowSamp, uv + vec2f(-t,  t) * 1.3, z);
  s += textureSampleCompareLevel(tex, shadowSamp, uv + vec2f( t,  t) * 1.3, z);
  return s / 6.0;
}
fn shadowAt(wp : vec3f, n : vec3f) -> f32 {
  if (F.sunDir.w < 0.5) { return 1.0; }
  let ndl = clamp(dot(n, F.sunDir.xyz), 0.0, 1.0);
  let off = n * (1.0 - ndl * 0.6);
  var sFar = 1.0;
  let pf = F.lightFar * vec4f(wp + off * 0.45, 1.0);
  let uf = vec2f(pf.x * 0.5 + 0.5, 0.5 - pf.y * 0.5);
  if (all(uf > vec2f(0.0)) && all(uf < vec2f(1.0)) && pf.z < 1.0) { sFar = pcf(shadowFar, uf, pf.z - 0.0008, F.shadowInfo.z); }
  if (F.shadowInfo.x < 0.5) { return sFar; }
  let pn = F.lightNear * vec4f(wp + off * 0.05, 1.0);
  let edge = max(abs(pn.x), abs(pn.y));
  if (edge >= 1.0 || pn.z <= 0.0 || pn.z >= 1.0) { return sFar; }
  let un = vec2f(pn.x * 0.5 + 0.5, 0.5 - pn.y * 0.5);
  let sNear = pcf(shadowNear, un, pn.z - 0.00025, F.shadowInfo.y);
  return mix(sNear, min(sNear, sFar), smoothstep(0.75, 1.0, edge));
}
fn fogged(c : vec3f, wp : vec3f) -> vec3f {
  let d = distance(F.camPos.xyz, wp);
  let hf = exp(-max(wp.y - 2.0, 0.0) * F.horizon.w);
  let f = 1.0 - exp(-d * F.fogColor.w * (0.55 + 0.9 * hf));
  let dir = (wp - F.camPos.xyz) / max(d, 0.001);
  let toward = pow(max(dot(dir, F.sunDir.xyz), 0.0), 6.0);
  let fc = mix(F.fogColor.rgb, F.sunColor.rgb * 0.42, toward * 0.6);
  return mix(c, fc, clamp(f, 0.0, 1.0));
}
fn fogAmount(wp : vec3f) -> f32 {
  let d = distance(F.camPos.xyz, wp);
  let hf = exp(-max(wp.y - 2.0, 0.0) * F.horizon.w);
  return clamp(1.0 - exp(-d * F.fogColor.w * (0.55 + 0.9 * hf)), 0.0, 1.0);
}
fn lit(base : vec3f, n : vec3f, wp : vec3f, spec : f32) -> vec3f {
  let L = F.sunDir.xyz;
  let V = normalize(F.camPos.xyz - wp);
  let ndl = max(dot(n, L), 0.0);
  let sh = shadowAt(wp, n);
  let hemi = mix(F.groundAmb.rgb, F.skyAmb.rgb, n.y * 0.5 + 0.5);
  var c = base * (F.sunColor.rgb * ndl * sh + hemi);
  let H = normalize(L + V);
  c += F.sunColor.rgb * pow(clamp(dot(n, H), 0.0, 1.0), 36.0) * spec * sh;
  // pow() of a negative base is NaN, and a dot of unit vectors can round past 1: clamp every base
  c += F.skyAmb.rgb * pow(clamp(1.0 - dot(n, V), 0.0, 1.0), 3.0) * 0.45 * (0.4 + base);
  return c;
}
fn hashu(p : vec2i) -> f32 {
  var h = bitcast<u32>(p.x) * 1664525u + bitcast<u32>(p.y) * 1013904223u;
  h ^= h >> 16u; h *= 2246822519u; h ^= h >> 13u; h *= 3266489917u; h ^= h >> 16u;
  return f32(h) / 4294967295.0;
}
fn vnoise(p : vec2f) -> f32 {
  let i = vec2i(floor(p)); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashu(i), hashu(i + vec2i(1, 0)), u.x), mix(hashu(i + vec2i(0, 1)), hashu(i + vec2i(1, 1)), u.x), u.y);
}
`;

  const MESH_WGSL = COMMON + /* wgsl */`
struct VIn {
  @location(0) pos : vec3f, @location(1) nrm : vec3f,
  @location(2) m0 : vec4f, @location(3) m1 : vec4f, @location(4) m2 : vec4f, @location(5) m3 : vec4f,
  @location(6) col : vec4f, @location(7) ext : vec4f,
};
struct VOut {
  @builtin(position) clip : vec4f,
  @location(0) wp : vec3f, @location(1) n : vec3f, @location(2) col : vec4f,
  @location(3) @interpolate(flat) ext : vec4f,
};
@vertex fn vs(v : VIn) -> VOut {
  let m = mat4x4f(v.m0, v.m1, v.m2, v.m3);
  let wp = m * vec4f(v.pos, 1.0);
  // Normals through R·S matrices: divide by the squared axis scales (exact without shear).
  let c0 = v.m0.xyz; let c1 = v.m1.xyz; let c2 = v.m2.xyz;
  let n = c0 * (v.nrm.x / max(dot(c0, c0), 1e-10)) + c1 * (v.nrm.y / max(dot(c1, c1), 1e-10)) + c2 * (v.nrm.z / max(dot(c2, c2), 1e-10));
  var o : VOut;
  o.clip = F.viewProj * wp;
  o.wp = wp.xyz; o.n = normalize(n); o.col = v.col; o.ext = v.ext;
  return o;
}
@fragment fn fs(i : VOut) -> @location(0) vec4f {
  let n = normalize(i.n);
  let flags = u32(i.ext.y + 0.5);
  let t = F.camPos.w;
  var em = i.col.w;
  var base = i.col.rgb;
  if ((flags & 4u) != 0u) {            // worn: stutters like a failing tube
    let h = hashu(vec2i(i32(floor(t * 11.0)), i32(i.ext.w * 997.0)));
    let k = select(1.0, 0.22, h < 0.34);
    em *= k; base *= mix(0.55, 1.0, k);
  }
  if (i.ext.z > 0.0) { em *= 1.0 - i.ext.z * 0.5 + i.ext.z * 0.5 * sin(t * 2.2 + i.ext.w * 6.283 + i.wp.x * 0.05); }
  if ((flags & 2u) != 0u) { return vec4f(fogged(base * max(em, 1.0), i.wp), 1.0); }
  var c = lit(base, n, i.wp, 0.22);
  let V = normalize(F.camPos.xyz - i.wp);
  let fres = pow(clamp(1.0 - dot(n, V), 0.0, 1.0), 2.5);
  c += vec3f(0.48, 0.75, 0.05) * i.ext.x * (fres * 3.2 + 0.12 + 0.1 * sin(t * 5.0));
  c += base * em;
  return vec4f(fogged(c, i.wp), 1.0);
}
`;

  const TERRAIN_WGSL = COMMON + /* wgsl */`
struct VIn { @location(0) pos : vec3f, @location(1) nrm : vec3f, @location(2) col : vec3f };
struct VOut { @builtin(position) clip : vec4f, @location(0) wp : vec3f, @location(1) n : vec3f, @location(2) col : vec3f };
@vertex fn vs(v : VIn) -> VOut {
  var o : VOut;
  o.clip = F.viewProj * vec4f(v.pos, 1.0);
  o.wp = v.pos; o.n = v.nrm; o.col = v.col;
  return o;
}
@fragment fn fs(i : VOut) -> @location(0) vec4f {
  let n = normalize(i.n);
  let d = distance(F.camPos.xyz, i.wp);
  // grit and mottling so the ground reads at every distance
  let g1 = vnoise(i.wp.xz * 1.7) * 0.5 + vnoise(i.wp.xz * 5.3) * 0.5;
  let g2 = vnoise(i.wp.xz * 0.11);
  let near = 1.0 - smoothstep(30.0, 140.0, d);
  var base = i.col * (0.86 + 0.14 * g2) * (1.0 + (g1 - 0.5) * 0.22 * near);
  // steep ground turns to bare rock
  base = mix(base, base * vec3f(0.78, 0.76, 0.72), 1.0 - smoothstep(0.62, 0.82, n.y));
  // survey contours every 6 m, like the lab's scanned terrain
  let ch = i.wp.y / 6.0;
  let w = fwidth(ch);
  let line = 1.0 - smoothstep(0.0, 1.5 * w, abs(fract(ch - 0.5) - 0.5));
  let fade = (1.0 - smoothstep(40.0, 260.0, d)) * smoothstep(0.02, 0.2, 1.0 - n.y + 0.05);
  var c = lit(base, n, i.wp, 0.04);
  c += vec3f(0.55, 0.62, 0.18) * line * fade * 0.05;
  return vec4f(fogged(c, i.wp), 1.0);
}
`;

  const SKY_WGSL = COMMON + /* wgsl */`
struct VOut { @builtin(position) clip : vec4f, @location(0) ndc : vec2f };
@vertex fn vs(@builtin(vertex_index) vi : u32) -> VOut {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  var o : VOut; o.clip = vec4f(p, 0.0, 1.0); o.ndc = p; return o;
}
@fragment fn fs(i : VOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(i.ndc, 1.0, 1.0);
  let dir = normalize(w.xyz / w.w - F.camPos.xyz);
  let up = dir.y;
  var c = mix(F.horizon.rgb, F.zenith.rgb, pow(clamp(up, 0.0, 1.0), 0.55));
  c = mix(c, F.fogColor.rgb, 1.0 - smoothstep(-0.02, 0.12, up));
  let sd = clamp(dot(dir, F.sunDir.xyz), 0.0, 1.0);
  c += F.sunColor.rgb * (pow(sd, 900.0) * 30.0 + pow(sd, 60.0) * 0.55 + pow(sd, 6.0) * 0.16);
  // thin high streaks of cloud
  let cp = dir.xz / max(up + 0.08, 0.04) * 0.9 + vec2f(F.camPos.w * 0.004, 0.0);
  let cl = smoothstep(0.55, 0.85, vnoise(cp * vec2f(1.2, 3.5)) * 0.65 + vnoise(cp * 4.0) * 0.35);
  c = mix(c, mix(F.horizon.rgb * 1.15, F.sunColor.rgb * 0.5, pow(sd, 3.0)), cl * 0.35 * smoothstep(0.0, 0.25, up));
  return vec4f(c, 1.0);
}
`;

  const FX_WGSL = COMMON + /* wgsl */`
struct VIn { @location(0) pos : vec3f, @location(1) uv : vec2f, @location(2) col : vec4f, @location(3) kp : vec2f };
struct VOut { @builtin(position) clip : vec4f, @location(0) uv : vec2f, @location(1) col : vec4f, @location(2) @interpolate(flat) kp : vec2f, @location(3) wp : vec3f };
@vertex fn vs(v : VIn) -> VOut {
  var o : VOut;
  o.clip = F.viewProj * vec4f(v.pos, 1.0);
  o.uv = v.uv; o.col = v.col; o.kp = v.kp; o.wp = v.pos;
  return o;
}
@fragment fn fs(i : VOut) -> @location(0) vec4f {
  let k = i.kp.x;
  var a = 0.0;
  if (k < 0.5) {                       // soft glow sprite
    let r = length(i.uv); a = pow(max(1.0 - r, 0.0), 2.0) + exp(-r * r * 30.0) * 0.6;
  } else if (k < 1.5) {                // beam: v runs across it
    let x = abs(i.uv.y); a = pow(max(1.0 - x, 0.0), 1.5) * 0.7 + exp(-x * x * 30.0);
  } else if (k < 2.5) {                // ring: param = inner radius / outer radius
    let r = length(i.uv); let hw = (1.0 - i.kp.y) * 0.5; let mid = 1.0 - hw;
    a = max(1.0 - abs(r - mid) / max(hw, 0.001), 0.0); a = a * a;
  } else {                             // disc fading out to the rim
    let r = length(i.uv); a = pow(max(1.0 - r, 0.0), 1.6);
  }
  a *= 1.0 - fogAmount(i.wp) * 0.85;
  return vec4f(i.col.rgb * i.col.a * a, 0.0);
}
`;

  const SHADOW_WGSL = /* wgsl */`
@group(0) @binding(0) var<uniform> LVP : mat4x4f;
struct IIn {
  @location(0) pos : vec3f,
  @location(2) m0 : vec4f, @location(3) m1 : vec4f, @location(4) m2 : vec4f, @location(5) m3 : vec4f,
  @location(7) ext : vec4f,
};
@vertex fn vsMesh(v : IIn) -> @builtin(position) vec4f {
  if ((u32(v.ext.y + 0.5) & 1u) != 0u) { return vec4f(0.0, 0.0, -2.0, 1.0); }   // casts no shadow
  return LVP * (mat4x4f(v.m0, v.m1, v.m2, v.m3) * vec4f(v.pos, 1.0));
}
@vertex fn vsTerrain(@location(0) pos : vec3f) -> @builtin(position) vec4f { return LVP * vec4f(pos, 1.0); }
`;

  const POST_WGSL = /* wgsl */`
struct Post { texel : vec2f, strength : f32, threshold : f32, time : f32, bloomOn : f32, exposure : f32, radius : f32 };
@group(0) @binding(0) var src : texture_2d<f32>;
@group(0) @binding(1) var samp : sampler;
@group(0) @binding(2) var<uniform> P : Post;
@group(0) @binding(3) var bloomTex : texture_2d<f32>;
struct VOut { @builtin(position) clip : vec4f, @location(0) uv : vec2f };
@vertex fn vs(@builtin(vertex_index) vi : u32) -> VOut {
  let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0;
  var o : VOut; o.clip = vec4f(p, 0.0, 1.0); o.uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); return o;
}
fn tap(uv : vec2f) -> vec3f { return textureSampleLevel(src, samp, uv, 0.0).rgb; }
fn luma(c : vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
@fragment fn prefilter(i : VOut) -> @location(0) vec4f {
  let t = P.texel;
  let a = tap(i.uv + vec2f(-t.x, -t.y)); let b = tap(i.uv + vec2f(t.x, -t.y));
  let c = tap(i.uv + vec2f(-t.x, t.y));  let d = tap(i.uv + vec2f(t.x, t.y));
  // Karis average: keeps single hot pixels from flickering
  let wa = 1.0 / (1.0 + luma(a)); let wb = 1.0 / (1.0 + luma(b)); let wc = 1.0 / (1.0 + luma(c)); let wd = 1.0 / (1.0 + luma(d));
  var col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  let br = max(col.r, max(col.g, col.b));
  let knee = P.threshold * 0.5;
  var soft = clamp(br - P.threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  let contrib = max(soft, br - P.threshold) / max(br, 1e-4);
  // a cap keeps one extreme pixel from flooding the whole blur chain
  return vec4f(min(col * contrib, vec3f(48.0)), 1.0);
}
@fragment fn down(i : VOut) -> @location(0) vec4f {
  let t = P.texel;
  var c = tap(i.uv) * 4.0;
  c += tap(i.uv + vec2f(-t.x, -t.y)) + tap(i.uv + vec2f(t.x, -t.y)) + tap(i.uv + vec2f(-t.x, t.y)) + tap(i.uv + vec2f(t.x, t.y));
  c += (tap(i.uv + vec2f(-2.0 * t.x, 0.0)) + tap(i.uv + vec2f(2.0 * t.x, 0.0)) + tap(i.uv + vec2f(0.0, -2.0 * t.y)) + tap(i.uv + vec2f(0.0, 2.0 * t.y))) * 0.5;
  return vec4f(c / 10.0, 1.0);
}
@fragment fn up(i : VOut) -> @location(0) vec4f {
  let t = P.texel * P.radius;
  var c = tap(i.uv) * 4.0;
  c += (tap(i.uv + vec2f(-t.x, 0.0)) + tap(i.uv + vec2f(t.x, 0.0)) + tap(i.uv + vec2f(0.0, -t.y)) + tap(i.uv + vec2f(0.0, t.y))) * 2.0;
  c += tap(i.uv + vec2f(-t.x, -t.y)) + tap(i.uv + vec2f(t.x, -t.y)) + tap(i.uv + vec2f(-t.x, t.y)) + tap(i.uv + vec2f(t.x, t.y));
  return vec4f(c / 16.0 * 0.9, 1.0);
}
fn aces(x : vec3f) -> vec3f {
  let a = 2.51; let b = 0.03; let c = 2.43; let d = 0.59; let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}
fn hash2(p : vec2f) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453); }
@fragment fn composite(i : VOut) -> @location(0) vec4f {
  var c = textureSampleLevel(src, samp, i.uv, 0.0).rgb;
  if (P.bloomOn > 0.5) { c += textureSampleLevel(bloomTex, samp, i.uv, 0.0).rgb * P.strength; }
  c = aces(c * P.exposure);
  let d = distance(i.uv, vec2f(0.5));
  c *= mix(1.0, 0.74, smoothstep(0.38, 0.9, d));
  c = pow(c, vec3f(1.0 / 2.2));
  c += (hash2(i.uv * 1000.0 + vec2f(P.time * 7.0, P.time * 3.0)) - 0.5) * 0.014;
  return vec4f(c, 1.0);
}
`;

  /* ---------- the draw list callers fill every frame ---------- */
  function makeDrawList(){
    const inst = MESHES.map(() => ({data:new Float32Array(STRIDE * 512), n:0}));
    let fx = new Float32Array(FX_FLOATS * 1024), nfx = 0;
    const grow = L => { const d = new Float32Array(L.data.length * 2); d.set(L.data); L.data = d; };
    const pushFx = (kind, a, b, c, d, e, f, g, r, gg, bb, al) => {
      if((nfx + 1) * FX_FLOATS > fx.length){ const n = new Float32Array(fx.length * 2); n.set(fx); fx = n; }
      const o = nfx++ * FX_FLOATS;
      fx[o] = kind; fx[o + 1] = a; fx[o + 2] = b; fx[o + 3] = c; fx[o + 4] = d; fx[o + 5] = e; fx[o + 6] = f; fx[o + 7] = g;
      fx[o + 8] = r; fx[o + 9] = gg; fx[o + 10] = bb; fx[o + 11] = al;
    };
    return {
      inst,
      mesh(name, m, r, g, b, emissive = 0, rim = 0, flags = 0){
        const k = MESH_ID[name];
        if(k === undefined) return;
        const L = inst[k];
        if((L.n + 1) * STRIDE > L.data.length) grow(L);
        const o = L.n * STRIDE, d = L.data;
        d.set(m, o);
        d[o + 16] = r; d[o + 17] = g; d[o + 18] = b; d[o + 19] = emissive;
        d[o + 20] = rim; d[o + 21] = flags; d[o + 22] = 0; d[o + 23] = (L.n * .6180339887) % 1;
        L.n++;
      },
      glow(x, y, z, size, r, g, b, a = 1){ pushFx(0, x, y, z, size, 0, 0, 0, r, g, b, a); },
      beam(ax, ay, az, bx, by, bz, width, r, g, b, a = 1){ pushFx(1, ax, ay, az, bx, by, bz, width, r, g, b, a); },
      ring(x, y, z, radius, width, r, g, b, a = 1){ pushFx(2, x, y, z, radius, width, 0, 0, r, g, b, a); },
      disc(x, y, z, radius, r, g, b, a = 1){ pushFx(3, x, y, z, radius, 0, 0, 0, r, g, b, a); },
      get fx(){ return fx; }, get nfx(){ return nfx; },
      count(){ let n = 0; for(const L of inst) n += L.n; return n; },
      reset(){ for(const L of inst) L.n = 0; nfx = 0; },
    };
  }

  /* ---------- the renderer ---------- */
  const supported = () => typeof navigator !== 'undefined' && !!navigator.gpu;

  async function create(canvas){
    if(!supported()) throw new Error('This browser does not support WebGPU. Use a current Chrome or Edge (version 113 or later).');
    const adapter = await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    if(!adapter) throw new Error('WebGPU is available but no graphics adapter was found. Check that hardware acceleration is turned on.');
    const device = await adapter.requestDevice();
    const context = canvas.getContext('webgpu');
    if(!context) throw new Error('Could not start WebGPU on this page.');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({device, format, alphaMode:'opaque'});
    const R = {settings:{shadows:true, bloom:true, scale:1}, stats:{draws:0, instances:0, fx:0}, lost:false, onLost:null};
    device.lost.then(info => { R.lost = true; if(R.onLost) R.onLost(info); });
    device.addEventListener && device.addEventListener('uncapturederror', e => console.error('[ZoneGPU]', e.error && e.error.message));

    const U = GPUBufferUsage, T = GPUTextureUsage;
    const buffer = (data, usage) => {
      const b = device.createBuffer({size:Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage:usage | U.COPY_DST, mappedAtCreation:true});
      new data.constructor(b.getMappedRange()).set(data); b.unmap(); return b;
    };
    const module = (code, label) => {
      const m = device.createShaderModule({code, label});
      m.getCompilationInfo && m.getCompilationInfo().then(info => {
        for(const msg of info.messages) if(msg.type === 'error') console.error(`[ZoneGPU] ${label}:${msg.lineNum}:${msg.linePos} ${msg.message}`);
      });
      return m;
    };

    /* geometry */
    const G = buildMeshes();
    const meshVB = buffer(G.vertices, U.VERTEX), meshIB = buffer(G.indices, U.INDEX);
    const ranges = G.ranges;

    /* layouts */
    const frameLayout = device.createBindGroupLayout({entries:[
      {binding:0, visibility:GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer:{type:'uniform'}},
      {binding:1, visibility:GPUShaderStage.FRAGMENT, texture:{sampleType:'depth'}},
      {binding:2, visibility:GPUShaderStage.FRAGMENT, texture:{sampleType:'depth'}},
      {binding:3, visibility:GPUShaderStage.FRAGMENT, sampler:{type:'comparison'}},
    ]});
    const lightLayout = device.createBindGroupLayout({entries:[{binding:0, visibility:GPUShaderStage.VERTEX, buffer:{type:'uniform'}}]});
    const postLayout = device.createBindGroupLayout({entries:[
      {binding:0, visibility:GPUShaderStage.FRAGMENT, texture:{sampleType:'float'}},
      {binding:1, visibility:GPUShaderStage.FRAGMENT, sampler:{type:'filtering'}},
      {binding:2, visibility:GPUShaderStage.FRAGMENT, buffer:{type:'uniform'}},
      {binding:3, visibility:GPUShaderStage.FRAGMENT, texture:{sampleType:'float'}},
    ]});
    const mainPL = device.createPipelineLayout({bindGroupLayouts:[frameLayout]});
    const lightPL = device.createPipelineLayout({bindGroupLayouts:[lightLayout]});
    const postPL = device.createPipelineLayout({bindGroupLayouts:[postLayout]});

    const meshBuffers = [
      {arrayStride:24, stepMode:'vertex', attributes:[{shaderLocation:0, offset:0, format:'float32x3'}, {shaderLocation:1, offset:12, format:'float32x3'}]},
      {arrayStride:STRIDE * 4, stepMode:'instance', attributes:[
        {shaderLocation:2, offset:0, format:'float32x4'}, {shaderLocation:3, offset:16, format:'float32x4'},
        {shaderLocation:4, offset:32, format:'float32x4'}, {shaderLocation:5, offset:48, format:'float32x4'},
        {shaderLocation:6, offset:64, format:'float32x4'}, {shaderLocation:7, offset:80, format:'float32x4'}]},
    ];
    const shadowMeshBuffers = [
      {arrayStride:24, stepMode:'vertex', attributes:[{shaderLocation:0, offset:0, format:'float32x3'}]},
      {arrayStride:STRIDE * 4, stepMode:'instance', attributes:[
        {shaderLocation:2, offset:0, format:'float32x4'}, {shaderLocation:3, offset:16, format:'float32x4'},
        {shaderLocation:4, offset:32, format:'float32x4'}, {shaderLocation:5, offset:48, format:'float32x4'},
        {shaderLocation:7, offset:80, format:'float32x4'}]},
    ];
    const terrainBuffers = [{arrayStride:36, stepMode:'vertex', attributes:[
      {shaderLocation:0, offset:0, format:'float32x3'}, {shaderLocation:1, offset:12, format:'float32x3'}, {shaderLocation:2, offset:24, format:'float32x3'}]}];
    const shadowTerrainBuffers = [{arrayStride:36, stepMode:'vertex', attributes:[{shaderLocation:0, offset:0, format:'float32x3'}]}];
    const fxBuffers = [{arrayStride:FX_VERT * 4, stepMode:'vertex', attributes:[
      {shaderLocation:0, offset:0, format:'float32x3'}, {shaderLocation:1, offset:12, format:'float32x2'},
      {shaderLocation:2, offset:20, format:'float32x4'}, {shaderLocation:3, offset:36, format:'float32x2'}]}];

    const depthMain = {format:DEPTH, depthWriteEnabled:true, depthCompare:'greater'};
    const msaa = {count:MSAA};
    const meshMod = module(MESH_WGSL, 'mesh'), terrainMod = module(TERRAIN_WGSL, 'terrain'), skyMod = module(SKY_WGSL, 'sky'),
          fxMod = module(FX_WGSL, 'fx'), shadowMod = module(SHADOW_WGSL, 'shadow'), postMod = module(POST_WGSL, 'post');

    device.pushErrorScope('validation');
    const meshPipe = device.createRenderPipeline({layout:mainPL, vertex:{module:meshMod, entryPoint:'vs', buffers:meshBuffers},
      fragment:{module:meshMod, entryPoint:'fs', targets:[{format:HDR}]}, primitive:{topology:'triangle-list', cullMode:'back'},
      depthStencil:depthMain, multisample:msaa});
    const terrainPipe = device.createRenderPipeline({layout:mainPL, vertex:{module:terrainMod, entryPoint:'vs', buffers:terrainBuffers},
      fragment:{module:terrainMod, entryPoint:'fs', targets:[{format:HDR}]}, primitive:{topology:'triangle-list', cullMode:'back'},
      depthStencil:depthMain, multisample:msaa});
    const skyPipe = device.createRenderPipeline({layout:mainPL, vertex:{module:skyMod, entryPoint:'vs'},
      fragment:{module:skyMod, entryPoint:'fs', targets:[{format:HDR}]}, primitive:{topology:'triangle-list'},
      depthStencil:{format:DEPTH, depthWriteEnabled:false, depthCompare:'greater-equal'}, multisample:msaa});
    const additive = {color:{srcFactor:'one', dstFactor:'one', operation:'add'}, alpha:{srcFactor:'zero', dstFactor:'one', operation:'add'}};
    const fxPipe = device.createRenderPipeline({layout:mainPL, vertex:{module:fxMod, entryPoint:'vs', buffers:fxBuffers},
      fragment:{module:fxMod, entryPoint:'fs', targets:[{format:HDR, blend:additive}]}, primitive:{topology:'triangle-list'},
      depthStencil:{format:DEPTH, depthWriteEnabled:false, depthCompare:'greater'}, multisample:msaa});
    const shadowDepth = {format:DEPTH, depthWriteEnabled:true, depthCompare:'less', depthBias:3, depthBiasSlopeScale:2.5, depthBiasClamp:0.01};
    const shadowMeshPipe = device.createRenderPipeline({layout:lightPL, vertex:{module:shadowMod, entryPoint:'vsMesh', buffers:shadowMeshBuffers},
      primitive:{topology:'triangle-list', cullMode:'none'}, depthStencil:shadowDepth});
    const shadowTerrainPipe = device.createRenderPipeline({layout:lightPL, vertex:{module:shadowMod, entryPoint:'vsTerrain', buffers:shadowTerrainBuffers},
      primitive:{topology:'triangle-list', cullMode:'none'}, depthStencil:shadowDepth});
    const postPipe = (entry, fmt, blend) => device.createRenderPipeline({layout:postPL, vertex:{module:postMod, entryPoint:'vs'},
      fragment:{module:postMod, entryPoint:entry, targets:[blend ? {format:fmt, blend} : {format:fmt}]}, primitive:{topology:'triangle-list'}});
    const prefilterPipe = postPipe('prefilter', HDR), downPipe = postPipe('down', HDR), upPipe = postPipe('up', HDR, additive), compositePipe = postPipe('composite', format);
    const pipeErr = await device.popErrorScope();
    if(pipeErr) throw new Error('The 3D renderer could not start: ' + pipeErr.message);

    /* uniforms and shadow maps */
    const frameUBO = device.createBuffer({size:512, usage:U.UNIFORM | U.COPY_DST});
    const nearUBO = device.createBuffer({size:64, usage:U.UNIFORM | U.COPY_DST});
    const farUBO = device.createBuffer({size:64, usage:U.UNIFORM | U.COPY_DST});
    const shadowNearTex = device.createTexture({size:[NEAR_SIZE, NEAR_SIZE], format:DEPTH, usage:T.RENDER_ATTACHMENT | T.TEXTURE_BINDING});
    const shadowFarTex = device.createTexture({size:[FAR_SIZE, FAR_SIZE], format:DEPTH, usage:T.RENDER_ATTACHMENT | T.TEXTURE_BINDING});
    // Bloom passes have no second input; they bind this instead, because a texture may not be
    // sampled in the same pass that renders into it.
    const blankTex = device.createTexture({size:[1, 1], format:HDR, usage:T.TEXTURE_BINDING});
    const cmpSampler = device.createSampler({compare:'less', magFilter:'linear', minFilter:'linear', addressModeU:'clamp-to-edge', addressModeV:'clamp-to-edge'});
    const linSampler = device.createSampler({magFilter:'linear', minFilter:'linear', addressModeU:'clamp-to-edge', addressModeV:'clamp-to-edge'});
    const frameBG = device.createBindGroup({layout:frameLayout, entries:[
      {binding:0, resource:{buffer:frameUBO}}, {binding:1, resource:shadowNearTex.createView()},
      {binding:2, resource:shadowFarTex.createView()}, {binding:3, resource:cmpSampler}]});
    const nearBG = device.createBindGroup({layout:lightLayout, entries:[{binding:0, resource:{buffer:nearUBO}}]});
    const farBG = device.createBindGroup({layout:lightLayout, entries:[{binding:0, resource:{buffer:farUBO}}]});
    // Clear the far map once so sampling before the first bake reads "lit".
    { const enc = device.createCommandEncoder();
      enc.beginRenderPass({colorAttachments:[], depthStencilAttachment:{view:shadowFarTex.createView(), depthClearValue:1, depthLoadOp:'clear', depthStoreOp:'store'}}).end();
      enc.beginRenderPass({colorAttachments:[], depthStencilAttachment:{view:shadowNearTex.createView(), depthClearValue:1, depthLoadOp:'clear', depthStoreOp:'store'}}).end();
      device.queue.submit([enc.finish()]); }

    /* terrain (set later) */
    let terrain = null, farDirty = false;
    const terrainBox = {min:[0, 0, 0], max:[0, 0, 0]};
    R.setTerrain = t => {
      const {size, res, heights, colors} = t, cell = size / (res - 1), half = size / 2;
      const V = new Float32Array(res * res * 9);
      let lo = Infinity, hi = -Infinity;
      for(let j = 0; j < res; j++) for(let i = 0; i < res; i++){
        const k = j * res + i, o = k * 9, h = heights[k];
        const hl = heights[j * res + Math.max(0, i - 1)], hr = heights[j * res + Math.min(res - 1, i + 1)];
        const hd = heights[Math.max(0, j - 1) * res + i], hu = heights[Math.min(res - 1, j + 1) * res + i];
        let nx = (hl - hr) / (2 * cell), nz = (hd - hu) / (2 * cell), ny = 1;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        V[o] = -half + i * cell; V[o + 1] = h; V[o + 2] = -half + j * cell;
        V[o + 3] = nx; V[o + 4] = ny; V[o + 5] = nz;
        V[o + 6] = colors[k * 3]; V[o + 7] = colors[k * 3 + 1]; V[o + 8] = colors[k * 3 + 2];
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      // patches of cells with contiguous indices, so each can be culled
      const PC = Math.max(1, Math.round((res - 1) / 50)), per = Math.ceil((res - 1) / PC), idx = [], patches = [];
      for(let pj = 0; pj < PC; pj++) for(let pi = 0; pi < PC; pi++){
        const first = idx.length, i0 = pi * per, j0 = pj * per, i1 = Math.min(res - 1, i0 + per), j1 = Math.min(res - 1, j0 + per);
        let plo = Infinity, phi = -Infinity;
        for(let j = j0; j < j1; j++) for(let i = i0; i < i1; i++){
          const a = j * res + i, b = a + 1, c = a + res, d = c + 1;
          idx.push(a, c, d, a, d, b);                      // the a–d diagonal, as world.height() assumes
        }
        for(let j = j0; j <= j1; j++) for(let i = i0; i <= i1; i++){ const h = heights[j * res + i]; plo = Math.min(plo, h); phi = Math.max(phi, h); }
        patches.push({first, count:idx.length - first, min:[-half + i0 * cell, plo, -half + j0 * cell], max:[-half + i1 * cell, phi, -half + j1 * cell]});
      }
      if(terrain){ terrain.vb.destroy(); terrain.ib.destroy(); }
      terrain = {vb:buffer(V, U.VERTEX), ib:buffer(new Uint32Array(idx), U.INDEX), patches, size, lo, hi};
      terrainBox.min = [-half, lo, -half]; terrainBox.max = [half, hi, half];
      farDirty = true;
    };

    /* static props, sorted by mesh then chunk so visible neighbours merge into one draw */
    let statics = null;
    R.setStatic = props => {
      const items = [];
      for(const p of props){
        const k = MESH_ID[p.mesh];
        if(k === undefined || !p.m) continue;
        const x = p.m[12], z = p.m[14];
        const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
        items.push({k, cx, cz, p});
      }
      const keys = [...new Set(items.map(it => it.cx + ',' + it.cz))].sort();
      const chunkIndex = new Map(keys.map((k, i) => [k, i]));
      items.forEach(it => { it.c = chunkIndex.get(it.cx + ',' + it.cz); });
      items.sort((a, b) => a.k - b.k || a.c - b.c);
      const data = new Float32Array(Math.max(1, items.length) * STRIDE);
      const chunks = keys.map(k => { const [cx, cz] = k.split(',').map(Number); return {min:[cx * CHUNK, Infinity, cz * CHUNK], max:[(cx + 1) * CHUNK, -Infinity, (cz + 1) * CHUNK], vis:false, near:false}; });
      const runs = [];                                    // per mesh: [{chunk, first, count}] in chunk order
      MESHES.forEach(() => runs.push([]));
      items.forEach((it, n) => {
        const o = n * STRIDE, p = it.p, m = p.m;
        for(let q = 0; q < 16; q++) data[o + q] = m[q];
        const col = p.color || [.5, .5, .5];
        data[o + 16] = col[0]; data[o + 17] = col[1]; data[o + 18] = col[2]; data[o + 19] = p.emissive || 0;
        data[o + 20] = p.rim || 0; data[o + 21] = (p.cast === false ? 1 : 0) | (p.unlit ? 2 : 0); data[o + 22] = p.pulse || 0; data[o + 23] = (n * .6180339887) % 1;
        // bounds: the transformed unit box's extent
        const ex = (Math.abs(m[0]) + Math.abs(m[4]) + Math.abs(m[8])) / 2, ey = (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) / 2, ez = (Math.abs(m[2]) + Math.abs(m[6]) + Math.abs(m[10])) / 2;
        const ch = chunks[it.c];
        ch.min[0] = Math.min(ch.min[0], m[12] - ex); ch.max[0] = Math.max(ch.max[0], m[12] + ex);
        ch.min[1] = Math.min(ch.min[1], m[13] - ey); ch.max[1] = Math.max(ch.max[1], m[13] + ey);
        ch.min[2] = Math.min(ch.min[2], m[14] - ez); ch.max[2] = Math.max(ch.max[2], m[14] + ez);
        const r = runs[it.k], last = r[r.length - 1];
        if(last && last.chunk === it.c) last.count++; else r.push({chunk:it.c, first:n, count:1});
      });
      if(statics) statics.buf.destroy();
      statics = {buf:buffer(data, U.VERTEX), chunks, runs, count:items.length};
      farDirty = true;
    };

    /* dynamic instances and effects */
    const dl = makeDrawList();
    R.dl = dl;
    let instBuf = device.createBuffer({size:STRIDE * 4 * 4096, usage:U.VERTEX | U.COPY_DST});
    let fxBuf = device.createBuffer({size:FX_VERT * 4 * 4 * 2048, usage:U.VERTEX | U.COPY_DST});
    let fxIB = null, fxIBQuads = 0;
    let fxVerts = new Float32Array(FX_VERT * 4 * 2048);
    const ensureFxIB = quads => {
      if(quads <= fxIBQuads) return;
      fxIBQuads = Math.max(quads, fxIBQuads * 2, 2048);
      const a = new Uint32Array(fxIBQuads * 6);
      for(let q = 0; q < fxIBQuads; q++){ const o = q * 6, v = q * 4; a[o] = v; a[o + 1] = v + 1; a[o + 2] = v + 2; a[o + 3] = v; a[o + 4] = v + 2; a[o + 5] = v + 3; }
      if(fxIB) fxIB.destroy();
      fxIB = buffer(a, U.INDEX);
    };
    ensureFxIB(2048);

    /* size-dependent targets */
    let W = 0, H = 0, cssW = 1, cssH = 1, tg = null;
    function targets(){
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = Math.max(1, canvas.clientWidth); cssH = Math.max(1, canvas.clientHeight);
      const fw = Math.max(1, Math.round(cssW * dpr)), fh = Math.max(1, Math.round(cssH * dpr));
      if(canvas.width !== fw || canvas.height !== fh){ canvas.width = fw; canvas.height = fh; }
      const sc = Math.min(1, Math.max(.4, R.settings.scale || 1));
      const w = Math.max(1, Math.round(fw * sc)), h = Math.max(1, Math.round(fh * sc));
      if(tg && w === W && h === H) return;
      if(tg){ for(const t of tg.all) t.destroy(); }
      W = w; H = h;
      const tex = (w, h, fmt, usage, samples = 1) => device.createTexture({size:[w, h], format:fmt, usage, sampleCount:samples});
      const color = tex(W, H, HDR, T.RENDER_ATTACHMENT, MSAA), depth = tex(W, H, DEPTH, T.RENDER_ATTACHMENT, MSAA);
      const scene = tex(W, H, HDR, T.RENDER_ATTACHMENT | T.TEXTURE_BINDING);
      const mips = [];
      for(let i = 0; i < 5; i++) mips.push(tex(Math.max(1, W >> (i + 1)), Math.max(1, H >> (i + 1)), HDR, T.RENDER_ATTACHMENT | T.TEXTURE_BINDING));
      const postUBO = (texW, texH, radius = 1) => {
        const b = device.createBuffer({size:32, usage:U.UNIFORM | U.COPY_DST});
        device.queue.writeBuffer(b, 0, new Float32Array([1 / texW, 1 / texH, .55, 1.15, 0, 1, 1, radius]));
        return b;
      };
      const pg = (src, ubo, bloom) => device.createBindGroup({layout:postLayout, entries:[
        {binding:0, resource:src.createView()}, {binding:1, resource:linSampler}, {binding:2, resource:{buffer:ubo}}, {binding:3, resource:(bloom || blankTex).createView()}]});
      const ubos = [], passes = [];
      // prefilter reads the scene at its own texel size
      let u = postUBO(W, H); ubos.push(u); passes.push({pipe:prefilterPipe, bg:pg(scene, u), dst:mips[0], load:false});
      for(let i = 1; i < 5; i++){ u = postUBO(mips[i - 1].width, mips[i - 1].height); ubos.push(u); passes.push({pipe:downPipe, bg:pg(mips[i - 1], u), dst:mips[i], load:false}); }
      for(let i = 3; i >= 0; i--){ u = postUBO(mips[i + 1].width, mips[i + 1].height, 1.4); ubos.push(u); passes.push({pipe:upPipe, bg:pg(mips[i + 1], u), dst:mips[i], load:true}); }
      const compUBO = device.createBuffer({size:32, usage:U.UNIFORM | U.COPY_DST}); ubos.push(compUBO);
      const compBG = pg(scene, compUBO, mips[0]);
      tg = {color, depth, scene, mips, passes, compUBO, compBG, colorView:color.createView(), depthView:depth.createView(), sceneView:scene.createView(),
            mipViews:mips.map(m => m.createView()), all:[color, depth, scene, ...mips, ...ubos]};
    }

    /* matrices and culling */
    const view = m4.create(), proj = m4.create(), vp = m4.create(), ivp = m4.create();
    const lightView = m4.create(), lightProj = m4.create(), lightNear = m4.create(), lightFar = m4.create();
    const planes = new Float32Array(24);
    const frameData = new Float32Array(128);
    const camRight = [1, 0, 0], camUp = [0, 1, 0];
    function revPerspective(o, fovy, aspect, near){
      const f = 1 / Math.tan(fovy / 2);
      o.fill(0); o[0] = f / aspect; o[5] = f; o[11] = -1; o[14] = near;
      return o;
    }
    function extractPlanes(m){
      // left, right, bottom, top (reversed infinite depth: near/far are handled by distance)
      const rows = k => [m[k], m[4 + k], m[8 + k], m[12 + k]];
      const r0 = rows(0), r1 = rows(1), r3 = rows(3);
      const set = (i, s, r) => { for(let q = 0; q < 4; q++) planes[i * 4 + q] = r3[q] + s * r[q]; };
      set(0, 1, r0); set(1, -1, r0); set(2, 1, r1); set(3, -1, r1);
    }
    function boxVisible(min, max, eye, far){
      for(let i = 0; i < 4; i++){
        const a = planes[i * 4], b = planes[i * 4 + 1], c = planes[i * 4 + 2], d = planes[i * 4 + 3];
        if(a * (a > 0 ? max[0] : min[0]) + b * (b > 0 ? max[1] : min[1]) + c * (c > 0 ? max[2] : min[2]) + d < 0) return false;
      }
      const dx = Math.max(min[0] - eye[0], 0, eye[0] - max[0]), dz = Math.max(min[2] - eye[2], 0, eye[2] - max[2]);
      return dx * dx + dz * dz < far * far;
    }
    // An orthographic sun camera around `center` covering ±half metres across and ±depth along the light.
    function sunMatrix(out, sun, center, half, depth, texels){
      const eye = [center[0] + sun[0] * depth, center[1] + sun[1] * depth, center[2] + sun[2] * depth];
      const up = Math.abs(sun[1]) > .98 ? [0, 0, 1] : [0, 1, 0];
      m4.lookAt(lightView, eye, center, up);
      if(texels){                                         // snap to whole texels so shadows do not crawl
        const unit = 2 * half / texels;
        lightView[12] = Math.round(lightView[12] / unit) * unit;
        lightView[13] = Math.round(lightView[13] / unit) * unit;
      }
      m4.ortho(lightProj, -half, half, -half, half, 0.5, depth * 2);
      return m4.mul(out, lightProj, lightView);
    }

    function drawStatic(pass, pipe, bg, test){
      if(!statics || !statics.count) return 0;
      pass.setPipeline(pipe); pass.setBindGroup(0, bg);
      pass.setVertexBuffer(0, meshVB); pass.setVertexBuffer(1, statics.buf); pass.setIndexBuffer(meshIB, 'uint32');
      let draws = 0;
      statics.runs.forEach((runs, k) => {
        const rg = ranges[k];
        let start = -1, count = 0;
        const flush = () => { if(count){ pass.drawIndexed(rg.count, count, rg.first, rg.base, start); draws++; } start = -1; count = 0; };
        for(const r of runs){
          if(!test(statics.chunks[r.chunk])){ flush(); continue; }
          if(start >= 0 && start + count === r.first) count += r.count; else { flush(); start = r.first; count = r.count; }
        }
        flush();
      });
      return draws;
    }
    function drawTerrain(pass, pipe, bg, test){
      if(!terrain) return 0;
      pass.setPipeline(pipe); pass.setBindGroup(0, bg);
      pass.setVertexBuffer(0, terrain.vb); pass.setIndexBuffer(terrain.ib, 'uint32');
      let draws = 0;
      for(const p of terrain.patches) if(test(p)){ pass.drawIndexed(p.count, 1, p.first, 0, 0); draws++; }
      return draws;
    }
    const dynRanges = MESHES.map(() => ({first:0, n:0}));
    function drawDynamic(pass, pipe, bg){
      pass.setPipeline(pipe); pass.setBindGroup(0, bg);
      pass.setVertexBuffer(0, meshVB); pass.setVertexBuffer(1, instBuf); pass.setIndexBuffer(meshIB, 'uint32');
      let draws = 0;
      dynRanges.forEach((d, k) => { if(d.n){ const rg = ranges[k]; pass.drawIndexed(rg.count, d.n, rg.first, rg.base, d.first); draws++; } });
      return draws;
    }

    /* expand effect records into camera-facing quads */
    function buildFx(eye){
      const src = dl.fx, n = dl.nfx;
      if(n * 4 * FX_VERT > fxVerts.length) fxVerts = new Float32Array(Math.max(n * 4 * FX_VERT, fxVerts.length * 2));
      const V = fxVerts;
      let q = 0;
      const put = (o, x, y, z, u, w, r, g, b, a, kind, param) => { V[o] = x; V[o + 1] = y; V[o + 2] = z; V[o + 3] = u; V[o + 4] = w; V[o + 5] = r; V[o + 6] = g; V[o + 7] = b; V[o + 8] = a; V[o + 9] = kind; V[o + 10] = param; };
      for(let i = 0; i < n; i++){
        const s = i * FX_FLOATS, kind = src[s], r = src[s + 8], g = src[s + 9], b = src[s + 10], a = src[s + 11];
        const o = q * 4 * FX_VERT;
        if(kind === 0){
          const x = src[s + 1], y = src[s + 2], z = src[s + 3], h = src[s + 4] / 2;
          const rx = camRight[0] * h, ry = camRight[1] * h, rz = camRight[2] * h, ux = camUp[0] * h, uy = camUp[1] * h, uz = camUp[2] * h;
          put(o, x - rx - ux, y - ry - uy, z - rz - uz, -1, -1, r, g, b, a, 0, 0);
          put(o + FX_VERT, x + rx - ux, y + ry - uy, z + rz - uz, 1, -1, r, g, b, a, 0, 0);
          put(o + FX_VERT * 2, x + rx + ux, y + ry + uy, z + rz + uz, 1, 1, r, g, b, a, 0, 0);
          put(o + FX_VERT * 3, x - rx + ux, y - ry + uy, z - rz + uz, -1, 1, r, g, b, a, 0, 0);
        } else if(kind === 1){
          const ax = src[s + 1], ay = src[s + 2], az = src[s + 3], bx = src[s + 4], by = src[s + 5], bz = src[s + 6], w = src[s + 7] / 2;
          const dx = bx - ax, dy = by - ay, dz = bz - az;
          const vx = (ax + bx) / 2 - eye[0], vy = (ay + by) / 2 - eye[1], vz = (az + bz) / 2 - eye[2];
          let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
          const l = Math.hypot(sx, sy, sz) || 1; sx = sx / l * w; sy = sy / l * w; sz = sz / l * w;
          put(o, ax - sx, ay - sy, az - sz, 0, -1, r, g, b, a, 1, 0);
          put(o + FX_VERT, bx - sx, by - sy, bz - sz, 1, -1, r, g, b, a, 1, 0);
          put(o + FX_VERT * 2, bx + sx, by + sy, bz + sz, 1, 1, r, g, b, a, 1, 0);
          put(o + FX_VERT * 3, ax + sx, ay + sy, az + sz, 0, 1, r, g, b, a, 1, 0);
        } else {
          const x = src[s + 1], y = src[s + 2], z = src[s + 3], rad = src[s + 4], wd = src[s + 5];
          const outer = kind === 2 ? rad + wd / 2 : rad, inner = kind === 2 ? Math.max(0, rad - wd / 2) / outer : 0;
          put(o, x - outer, y, z - outer, -1, -1, r, g, b, a, kind, inner);
          put(o + FX_VERT, x + outer, y, z - outer, 1, -1, r, g, b, a, kind, inner);
          put(o + FX_VERT * 2, x + outer, y, z + outer, 1, 1, r, g, b, a, kind, inner);
          put(o + FX_VERT * 3, x - outer, y, z + outer, -1, 1, r, g, b, a, kind, inner);
        }
        q++;
      }
      return q;
    }

    /* the sun and sky palette of the Zone: a low amber sun in olive haze */
    const hx = ZM.hex;
    const look = {
      // a strong sky fill keeps the long shadows of dunes and ridges readable
      sunColor:hx('#ffd9a0').map(c => c * 2.5), skyAmb:hx('#5d6a63').map(c => c * 1.7), groundAmb:hx('#3a3226').map(c => c * 1.35),
      fog:hx('#7d7a63'), fogDensity:.0019, fogFalloff:.012, horizon:hx('#b39a6c'), zenith:hx('#2a3836'),
    };
    R.look = look;

    let lastVP = m4.create(), timeNow = 0;
    R.render = (cam, env = {}) => {
      if(R.lost) return;
      targets();
      timeNow = env.time || 0;
      const sun = env.sunDir ? env.sunDir.slice() : [.55, .32, -.45];
      { const l = Math.hypot(...sun) || 1; sun[0] /= l; sun[1] /= l; sun[2] /= l; }
      const aspect = W / H;
      m4.lookAt(view, cam.eye, cam.target, [0, 1, 0]);
      revPerspective(proj, cam.fov || 1, aspect, cam.near || .1);
      m4.mul(vp, proj, view);
      m4.invert(ivp, vp);
      lastVP.set(vp);
      camRight[0] = view[0]; camRight[1] = view[4]; camRight[2] = view[8];
      camUp[0] = view[1]; camUp[1] = view[5]; camUp[2] = view[9];
      extractPlanes(vp);
      const eye = cam.eye, far = Math.min(cam.far || VIEW_FAR, VIEW_FAR);
      const shadows = !!R.settings.shadows;

      // sun cameras: the far one covers the whole terrain and is baked when the world changes
      const center = env.shadowCenter || cam.target;
      if(shadows) sunMatrix(lightNear, sun, center, NEAR_HALF, 260, NEAR_SIZE);
      if(terrain && (farDirty || !R._sunKey || R._sunKey !== sun.join())){
        const half = terrain.size * .72, mid = [0, (terrain.lo + terrain.hi) / 2, 0];
        sunMatrix(lightFar, sun, mid, half, terrain.size * 1.1, 0);
        device.queue.writeBuffer(farUBO, 0, lightFar);
        R._sunKey = sun.join(); farDirty = true;
      }
      device.queue.writeBuffer(nearUBO, 0, lightNear);

      const f = frameData;
      f.set(vp, 0); f.set(ivp, 16); f.set(lightNear, 32); f.set(lightFar, 48);
      f[64] = eye[0]; f[65] = eye[1]; f[66] = eye[2]; f[67] = timeNow;
      f[68] = sun[0]; f[69] = sun[1]; f[70] = sun[2]; f[71] = shadows ? 1 : 0;
      const put3 = (o, c, w = 0) => { f[o] = c[0]; f[o + 1] = c[1]; f[o + 2] = c[2]; f[o + 3] = w; };
      put3(72, look.sunColor); put3(76, look.skyAmb); put3(80, look.groundAmb);
      put3(84, look.fog, look.fogDensity); put3(88, look.horizon, look.fogFalloff); put3(92, look.zenith);
      f[96] = shadows ? 1 : 0; f[97] = 1 / NEAR_SIZE; f[98] = 1 / FAR_SIZE; f[99] = 0;
      device.queue.writeBuffer(frameUBO, 0, f, 0, 100);

      // dynamic instances, packed mesh by mesh
      let total = 0;
      dl.inst.forEach((L, k) => { dynRanges[k].first = total; dynRanges[k].n = L.n; total += L.n; });
      if(total * STRIDE * 4 > instBuf.size){ instBuf.destroy(); instBuf = device.createBuffer({size:Math.ceil(total * 1.5) * STRIDE * 4, usage:U.VERTEX | U.COPY_DST}); }
      dl.inst.forEach((L, k) => { if(L.n) device.queue.writeBuffer(instBuf, dynRanges[k].first * STRIDE * 4, L.data, 0, L.n * STRIDE); });
      const quads = buildFx(eye);
      if(quads){
        ensureFxIB(quads);
        const bytes = quads * 4 * FX_VERT * 4;
        if(bytes > fxBuf.size){ fxBuf.destroy(); fxBuf = device.createBuffer({size:Math.ceil(bytes * 1.5 / 4) * 4, usage:U.VERTEX | U.COPY_DST}); }
        device.queue.writeBuffer(fxBuf, 0, fxVerts, 0, quads * 4 * FX_VERT);
      }

      const enc = device.createCommandEncoder();
      let draws = 0;
      if(shadows && farDirty && terrain){
        const pass = enc.beginRenderPass({colorAttachments:[], depthStencilAttachment:{view:shadowFarTex.createView(), depthClearValue:1, depthLoadOp:'clear', depthStoreOp:'store'}});
        draws += drawTerrain(pass, shadowTerrainPipe, farBG, () => true);
        draws += drawStatic(pass, shadowMeshPipe, farBG, () => true);
        pass.end();
        farDirty = false;
      }
      if(shadows){
        const pass = enc.beginRenderPass({colorAttachments:[], depthStencilAttachment:{view:shadowNearTex.createView(), depthClearValue:1, depthLoadOp:'clear', depthStoreOp:'store'}});
        const reach = NEAR_HALF * 1.6 + 30;
        const nearTest = b => Math.max(b.min[0] - center[0], 0, center[0] - b.max[0]) < reach && Math.max(b.min[2] - center[2], 0, center[2] - b.max[2]) < reach;
        draws += drawTerrain(pass, shadowTerrainPipe, nearBG, nearTest);
        draws += drawStatic(pass, shadowMeshPipe, nearBG, nearTest);
        draws += drawDynamic(pass, shadowMeshPipe, nearBG);
        pass.end();
      }
      {
        const pass = enc.beginRenderPass({
          colorAttachments:[{view:tg.colorView, resolveTarget:tg.sceneView, clearValue:{r:0, g:0, b:0, a:1}, loadOp:'clear', storeOp:'discard'}],
          depthStencilAttachment:{view:tg.depthView, depthClearValue:0, depthLoadOp:'clear', depthStoreOp:'discard'}});
        const vis = b => boxVisible(b.min, b.max, eye, far);
        draws += drawTerrain(pass, terrainPipe, frameBG, vis);
        draws += drawStatic(pass, meshPipe, frameBG, vis);
        draws += drawDynamic(pass, meshPipe, frameBG);
        pass.setPipeline(skyPipe); pass.setBindGroup(0, frameBG); pass.draw(3); draws++;
        if(quads){
          pass.setPipeline(fxPipe); pass.setBindGroup(0, frameBG);
          pass.setVertexBuffer(0, fxBuf); pass.setIndexBuffer(fxIB, 'uint32');
          pass.drawIndexed(quads * 6); draws++;
        }
        pass.end();
      }
      if(R.settings.bloom){
        tg.passes.forEach((p, i) => {
          const pass = enc.beginRenderPass({colorAttachments:[{view:tg.mipViews[tg.mips.indexOf(p.dst)], loadOp:p.load ? 'load' : 'clear', clearValue:{r:0, g:0, b:0, a:1}, storeOp:'store'}]});
          pass.setPipeline(p.pipe); pass.setBindGroup(0, p.bg); pass.draw(3); pass.end();
        });
      }
      device.queue.writeBuffer(tg.compUBO, 0, new Float32Array([1 / W, 1 / H, .62, 1, timeNow % 100, R.settings.bloom ? 1 : 0, env.exposure || 1, 1]));
      {
        const pass = enc.beginRenderPass({colorAttachments:[{view:context.getCurrentTexture().createView(), loadOp:'clear', clearValue:{r:0, g:0, b:0, a:1}, storeOp:'store'}]});
        pass.setPipeline(compositePipe); pass.setBindGroup(0, tg.compBG); pass.draw(3); pass.end();
      }
      device.queue.submit([enc.finish()]);
      R.stats.draws = draws; R.stats.instances = total + (statics ? statics.count : 0); R.stats.fx = quads;
      dl.reset();
    };

    /* world → CSS pixels on the canvas, from the last rendered camera */
    R.project = (x, y, z) => {
      const m = lastVP;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if(cw <= .05) return {x:0, y:0, vis:false, depth:cw};
      const nx = cx / cw, ny = cy / cw;
      return {x:(nx * .5 + .5) * cssW, y:(.5 - ny * .5) * cssH, vis:nx > -1.05 && nx < 1.05 && ny > -1.05 && ny < 1.05, depth:cw};
    };
    R.size = () => ({w:cssW, h:cssH});
    R.destroy = () => { try{ context.unconfigure(); }catch(e){} device.destroy(); };
    R.info = adapter.info ? `${adapter.info.vendor || ''} ${adapter.info.architecture || ''}`.trim() : '';
    return R;
  }

  return {supported, create, MESHES};
})();
