/* ============================================================
   ZONE MATH — vectors, matrices, colours, noise and seeded
   randomness shared by the open-world modules (zone-*.js).
   Conventions (every zone module follows them):
     units      metres and seconds
     axes       +Y up, east = +X, north = −Z (right-handed)
     facing     yaw 0 looks along +Z; forward = (sin yaw, 0, cos yaw)
     matrices   4×4, column-major Float32Array(16), like WGSL;
                points are column vectors: world = M · local
     euler      compose() builds T · Ry(yaw) · Rx(pitch) · Rz(roll) · S
     colours    hex() returns LINEAR rgb in 0..1 (the renderer works
                in linear light and converts to sRGB at the end)
   No DOM access in here; Node can load it for tests.
   ============================================================ */
const ZM = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  /* Angle helpers (radians). */
  const wrap = a => { a = (a + Math.PI) % TAU; if(a < 0) a += TAU; return a - Math.PI; };
  const angleTo = (from, to) => wrap(to - from);
  const turn = (from, to, maxStep) => wrap(from + clamp(angleTo(from, to), -maxStep, maxStep));
  const yawOf = (dx, dz) => Math.atan2(dx, dz);           // inverse of forward = (sin, 0, cos)
  /* Frame-rate independent smoothing: move a toward b with rate lambda (1/s). */
  const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
  const dampAngle = (a, b, lambda, dt) => wrap(a + angleTo(a, b) * (1 - Math.exp(-lambda * dt)));

  /* ---------- colours ---------- */
  const s2l = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  const HEX = new Map();
  /* '#e05a47' → [r, g, b] linear. Cached and frozen: copy before changing it. */
  function hex(h){
    let c = HEX.get(h);
    if(c) return c;
    let s = String(h).replace('#', '');
    if(s.length === 3) s = s.split('').map(x => x + x).join('');
    const n = parseInt(s, 16) || 0;
    c = Object.freeze([s2l((n >> 16 & 255) / 255), s2l((n >> 8 & 255) / 255), s2l((n & 255) / 255)]);
    HEX.set(h, c);
    return c;
  }
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  /* ---------- seeded randomness ---------- */
  function rng(seed){                                     // mulberry32: same generator as engine.js
    let a = (typeof seed === 'string' ? strSeed(seed) : seed) >>> 0;
    const f = () => {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    f.range = (lo, hi) => lo + (hi - lo) * f();
    f.int = n => Math.floor(f() * n);
    f.pick = arr => arr[Math.floor(f() * arr.length)];
    f.sign = () => f() < .5 ? -1 : 1;
    return f;
  }
  function strSeed(str){
    let h = 2166136261 >>> 0;
    for(const ch of String(str)){ h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* ---------- 2D gradient noise (Perlin style), seeded ---------- */
  function noise(seed){
    const r = rng(seed), p = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256);
    const perm = Array.from({length:256}, (_, i) => i);
    for(let i = 255; i > 0; i--){ const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    for(let i = 0; i < 512; i++) p[i] = perm[i & 255];
    for(let i = 0; i < 256; i++){ const a = r() * TAU; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    /* n2(x, y) is roughly in −1..1 (exactly 0 on integer lattice points). */
    function n2(x, y){
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const X = xi & 255, Y = yi & 255;
      const g = (ix, iy, dx, dy) => { const h = p[p[ix] + iy]; return gx[h] * dx + gy[h] * dy; };
      const n00 = g(X, Y, xf, yf), n10 = g(X + 1, Y, xf - 1, yf), n01 = g(X, Y + 1, xf, yf - 1), n11 = g(X + 1, Y + 1, xf - 1, yf - 1);
      const u = fade(xf), v = fade(yf);
      return 1.41 * lerp(lerp(n00, n10, u), lerp(n01, n11, u), v);
    }
    /* Fractal sum, normalised back to about −1..1. */
    function fbm(x, y, oct = 4, lac = 2, gain = .5){
      let s = 0, a = 1, f = 1, norm = 0;
      for(let o = 0; o < oct; o++){ s += a * n2(x * f + o * 17.3, y * f - o * 9.1); norm += a; a *= gain; f *= lac; }
      return s / norm;
    }
    /* Ridged fractal (sharp crests), 0..1. */
    function ridge(x, y, oct = 4, lac = 2, gain = .5){
      let s = 0, a = 1, f = 1, norm = 0;
      for(let o = 0; o < oct; o++){ const n = 1 - Math.abs(n2(x * f + o * 31.7, y * f + o * 7.7)); s += a * n * n; norm += a; a *= gain; f *= lac; }
      return s / norm;
    }
    return {n2, fbm, ridge};
  }

  /* ---------- vec3 as plain arrays [x, y, z] ---------- */
  const v3 = {
    make: (x = 0, y = 0, z = 0) => [x, y, z],
    set: (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; return o; },
    copy: (o, a) => { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; },
    add: (o, a, b) => { o[0] = a[0] + b[0]; o[1] = a[1] + b[1]; o[2] = a[2] + b[2]; return o; },
    sub: (o, a, b) => { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; },
    scale: (o, a, s) => { o[0] = a[0] * s; o[1] = a[1] * s; o[2] = a[2] * s; return o; },
    addScaled: (o, a, b, s) => { o[0] = a[0] + b[0] * s; o[1] = a[1] + b[1] * s; o[2] = a[2] + b[2] * s; return o; },
    lerp: (o, a, b, t) => { o[0] = lerp(a[0], b[0], t); o[1] = lerp(a[1], b[1], t); o[2] = lerp(a[2], b[2], t); return o; },
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (o, a, b) => { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; o[0] = x; o[1] = y; o[2] = z; return o; },
    len: a => Math.hypot(a[0], a[1], a[2]),
    dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    distXZ: (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]),
    norm: (o, a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; o[0] = a[0] / l; o[1] = a[1] / l; o[2] = a[2] / l; return o; },
  };

  /* ---------- mat4, column-major: element (row r, col c) is m[c * 4 + r] ---------- */
  const m4 = {
    create(){ const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
    identity(o){ o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; },
    copy(o, a){ o.set(a); return o; },
    /* o = a · b (apply b first, then a). o may alias a or b. */
    mul(o, a, b){
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
            a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      for(let c = 0; c < 4; c++){
        const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
        o[c * 4]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
        o[c * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
        o[c * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
        o[c * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
      }
      return o;
    },
    translation(o, x, y, z){ m4.identity(o); o[12] = x; o[13] = y; o[14] = z; return o; },
    scaling(o, x, y, z){ m4.identity(o); o[0] = x; o[5] = y; o[10] = z; return o; },
    rotX(o, a){ const c = Math.cos(a), s = Math.sin(a); m4.identity(o); o[5] = c; o[6] = s; o[9] = -s; o[10] = c; return o; },
    rotY(o, a){ const c = Math.cos(a), s = Math.sin(a); m4.identity(o); o[0] = c; o[2] = -s; o[8] = s; o[10] = c; return o; },
    rotZ(o, a){ const c = Math.cos(a), s = Math.sin(a); m4.identity(o); o[0] = c; o[1] = s; o[4] = -s; o[5] = c; return o; },
    /* T · Ry(yaw) · Rx(pitch) · Rz(roll) · S in one go. */
    compose(o, tx, ty, tz, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = 1, sz = 1){
      const cy = Math.cos(yaw), sy_ = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
      // R = Ry · Rx · Rz, columns:
      const r00 = cy * cr + sy_ * sp * sr, r10 = cp * sr, r20 = -sy_ * cr + cy * sp * sr;
      const r01 = -cy * sr + sy_ * sp * cr, r11 = cp * cr, r21 = sy_ * sr + cy * sp * cr;
      const r02 = sy_ * cp, r12 = -sp, r22 = cy * cp;
      o[0] = r00 * sx; o[1] = r10 * sx; o[2] = r20 * sx; o[3] = 0;
      o[4] = r01 * sy; o[5] = r11 * sy; o[6] = r21 * sy; o[7] = 0;
      o[8] = r02 * sz; o[9] = r12 * sz; o[10] = r22 * sz; o[11] = 0;
      o[12] = tx; o[13] = ty; o[14] = tz; o[15] = 1;
      return o;
    },
    /* A transform whose local +Y axis runs from a to b (length |b − a|), scaled sx × sz across.
       Handy for bones, stalks, beams and pillars drawn with the unit 'cyl' or 'box' meshes. */
    between(o, ax, ay, az, bx, by, bz, sx = 1, sz = sx){
      let dx = bx - ax, dy = by - ay, dz = bz - az;
      const L = Math.hypot(dx, dy, dz) || 1e-6;
      dx /= L; dy /= L; dz /= L;
      // pick a helper axis not parallel to the direction
      let hx = 0, hy = 0, hz = 1;
      if(Math.abs(dz) > .9){ hx = 1; hz = 0; }
      // X = normalize(helper × Y), Z = X × Y
      let xx = hy * dz - hz * dy, xy = hz * dx - hx * dz, xz = hx * dy - hy * dx;
      const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
      const zx = xy * dz - xz * dy, zy = xz * dx - xx * dz, zz = xx * dy - xy * dx;
      o[0] = xx * sx; o[1] = xy * sx; o[2] = xz * sx; o[3] = 0;
      o[4] = dx * L;  o[5] = dy * L;  o[6] = dz * L;  o[7] = 0;
      o[8] = zx * sz; o[9] = zy * sz; o[10] = zz * sz; o[11] = 0;
      o[12] = (ax + bx) / 2; o[13] = (ay + by) / 2; o[14] = (az + bz) / 2; o[15] = 1;
      return o;
    },
    /* Perspective for WebGPU clip space (depth 0..1). fovy in radians. */
    perspective(o, fovy, aspect, near, far){
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      o.fill(0);
      o[0] = f / aspect; o[5] = f; o[10] = far * nf; o[11] = -1; o[14] = far * near * nf;
      return o;
    },
    /* Orthographic for WebGPU clip space (depth 0..1). */
    ortho(o, l, r, b, t, n, f){
      o.fill(0);
      o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = 1 / (n - f);
      o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = n / (n - f); o[15] = 1;
      return o;
    },
    /* View matrix (world → camera), camera looking from eye to target. */
    lookAt(o, eye, target, up = [0, 1, 0]){
      let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
      l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
      o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
      o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
      o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
      o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
      o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
      o[15] = 1;
      return o;
    },
    invert(o, a){
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
            a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
            b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
            b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if(!det) return m4.identity(o);
      det = 1 / det;
      o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
      o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
      o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
      o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
      o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
      o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
      o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
      o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
      return o;
    },
    /* o = M · (x, y, z, 1), without the projective divide. */
    point(o, m, x, y, z){
      o[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
      o[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      o[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      return o;
    },
    /* o = upper 3×3 of M · (x, y, z): a direction. */
    dir(o, m, x, y, z){
      o[0] = m[0] * x + m[4] * y + m[8] * z;
      o[1] = m[1] * x + m[5] * y + m[9] * z;
      o[2] = m[2] * x + m[6] * y + m[10] * z;
      return o;
    },
  };

  return {TAU, clamp, lerp, smooth, wrap, angleTo, turn, yawOf, damp, dampAngle, hex, mix3, rng, strSeed, noise, v3, m4};
})();

/* Lets Node load this file for tests. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports) module.exports = ZM;
