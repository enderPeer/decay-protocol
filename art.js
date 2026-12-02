/* ============================================================
   ART — hand-drawn SVG icons, bot portraits and hero scene.
   Icons are 24×24, stroke = currentColor, so CSS colours them.
   ============================================================ */
const TREFOIL = '<circle cx="12" cy="12" r="2"/><path d="M7 3.34A10 10 0 0 1 17 3.34L13.75 8.97A3.5 3.5 0 0 0 10.25 8.97Z"/><path d="M22 12A10 10 0 0 1 17 20.66L13.75 15.03A3.5 3.5 0 0 0 15.5 12Z"/><path d="M7 20.66A10 10 0 0 1 2 12L8.5 12A3.5 3.5 0 0 0 10.25 15.03Z"/>';
const HEART = 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z';

const ICONS = {
  /* moves */
  stall:   '<circle cx="12" cy="12" r="8.5"/><path d="M6 18L18 6"/>',
  strike:  '<path d="M17.5 3.5h3v3L10 17l-3-3z"/><path d="M5.5 12.5l6 6"/><path d="M8 16l-3.5 3.5"/><circle cx="4" cy="20" r="1" fill="currentColor"/>',
  guard:   '<path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z"/><path d="M12 7v10"/><path d="M8.5 11h7"/>',
  feint:   '<path d="M3 16c4 0 4-8 8-8s4 8 8 8"/><path d="M16 13l3 3-3 3"/><path d="M3 9.5h2.5M3 6h4" opacity=".55"/>',
  counter: '<path d="M4 11a8 8 0 0 1 14-4.5"/><path d="M18 3v4h-4"/><path d="M20 13a8 8 0 0 1-14 4.5"/><path d="M6 21v-4h4"/>',
  focus:   '<path d="M12 3l7 7-7 11-7-11z"/><path d="M5 10h14"/><path d="M9.5 10L12 3l2.5 7L12 21z"/>',
  heal:    `<path d="${HEART}"/><path d="M12 10v5"/><path d="M9.5 12.5h5"/>`,
  drain:   '<path d="M12 3s-6 6.8-6 11a6 6 0 0 0 12 0c0-4.2-6-11-6-11z"/><path d="M9 14.5a3 3 0 0 0 3 3"/>',
  yield:   '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4.5L17 13H5"/>',
  /* instructions */
  set:     '<path d="M9 4L7 20"/><path d="M17 4l-2 16"/><path d="M4.5 9h15"/><path d="M3.5 15h15"/>',
  load:    '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  add:     '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  sub:     '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  swap:    '<path d="M7 4L3 8l4 4"/><path d="M3 8h14"/><path d="M17 12l4 4-4 4"/><path d="M21 16H7"/>',
  jif:     '<path d="M12 2.5L21.5 12 12 21.5 2.5 12z"/><path d="M10 10a2 2 0 1 1 2.9 1.8c-.6.3-.9.8-.9 1.4"/><path d="M12 16h.01"/>',
  jmp:     '<path d="M4 19C4 11 10 7 18 9"/><path d="M14 5l4 4-4 4"/>',
  out:     '<path d="M7 4.5v15l12-7.5z"/>',
  rep:     '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5l3 3 5.8-5.8a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.3-.7-.7-2.3z"/>',
  /* interface */
  heart:   `<path d="${HEART}" fill="currentColor" stroke="none"/>`,
  gem:     '<path d="M12 3l7 7-7 11-7-11z" fill="currentColor" stroke="none"/>',
  rad:     `<g fill="currentColor" stroke="none">${TREFOIL}</g>`,
  cpu:     '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9h3.5M2.5 15h3.5M18 9h3.5M18 15h3.5"/>',
  skull:   '<path d="M12 3a8 8 0 0 0-8 8c0 2.8 1.4 4.6 3 5.6V20h10v-3.4c1.6-1 3-2.8 3-5.6a8 8 0 0 0-8-8z"/><circle cx="9" cy="11.5" r="1.6" fill="currentColor"/><circle cx="15" cy="11.5" r="1.6" fill="currentColor"/><path d="M10 20v-2.5M14 20v-2.5"/>',
  trophy:  '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M16 5.5h3V7a3 3 0 0 1-3 3M8 5.5H5V7a3 3 0 0 0 3 3"/><path d="M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>',
  play:    '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  pause:   '<path d="M8 5v14M16 5v14"/>',
  ffwd:    '<path d="M4 6l7 6-7 6zM13 6l7 6-7 6z" fill="currentColor"/>',
  home:    '<path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
  book:    '<path d="M4 4.5h6a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4z"/><path d="M20 4.5h-6a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h6z"/>',
  users:   '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14a5 5 0 0 1 5 5"/>',
  bot:     '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="12" cy="3.5" r="1"/><circle cx="9" cy="13.5" r="1.3" fill="currentColor"/><circle cx="15" cy="13.5" r="1.3" fill="currentColor"/><path d="M2 13v3M22 13v3"/>',
  back:    '<path d="M15 5l-7 7 7 7"/>',
  next:    '<path d="M9 5l7 7-7 7"/>',
  up:      '<path d="M6 15l6-6 6 6"/>',
  down:    '<path d="M6 9l6 6 6-6"/>',
  x:       '<path d="M6 6l12 12M18 6L6 18"/>',
  plus:    '<path d="M12 5v14M5 12h14"/>',
  check:   '<path d="M5 12.5l4.5 4.5L19 7"/>',
  spark:   '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  crack:   '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 3l-2 5 3.5 2.5-3 4L12 21"/>',
  dice:    '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1.2" fill="currentColor"/><circle cx="15" cy="9" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="15" r="1.2" fill="currentColor"/><circle cx="15" cy="15" r="1.2" fill="currentColor"/>',
  hourglass:'<path d="M6 3h12M6 21h12"/><path d="M8 3v3.5L12 12l-4 5.5V21M16 3v3.5L12 12l4 5.5V21"/>',
  lock:    '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  eyeoff:  '<path d="M3 3l18 18"/><path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.6 6.6C3.9 8.3 2 12 2 12s3.6 6 10 6a9.6 9.6 0 0 0 4.3-1"/>',
  info:    '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  code:    '<path d="M8 7l-5 5 5 5"/><path d="M16 7l5 5-5 5"/><path d="M13.5 4l-3 16"/>',
  edit:    '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  bolt:    '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  target:  '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  bulb:    '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  trash:   '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};
function icon(name, cls = ''){
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/* ---- portraits: 64×64, clipped to a circle by .avatar ---- */
const BODY = c => `<path d="M12 64c1-6 9-9 20-9s19 3 20 9z" fill="${c}"/>`;
const AVATARS = {
  p1: `<rect width="64" height="64" fill="#231a52"/>${BODY('#4c3bb3')}
       <path d="M14 44a18 18 0 0 1 36 0v5a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5z" fill="#7c5cff"/>
       <rect x="19" y="33" width="26" height="10" rx="5" fill="#0b1020"/>
       <path d="M24 38h9" stroke="#22d3ee" stroke-width="2.6" stroke-linecap="round"/>
       <path d="M42 31l6-11" stroke="#9b85ff" stroke-width="2.6" stroke-linecap="round"/><circle cx="49" cy="18" r="3.2" fill="#e879f9"/>`,
  p2: `<rect width="64" height="64" fill="#0f2c3a"/>${BODY('#0e7490')}
       <path d="M14 44a18 18 0 0 1 36 0v5a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5z" fill="#22d3ee"/>
       <rect x="19" y="33" width="26" height="10" rx="5" fill="#0b1020"/>
       <path d="M31 38h9" stroke="#9b85ff" stroke-width="2.6" stroke-linecap="round"/>
       <path d="M22 31l-6-11" stroke="#67e8f9" stroke-width="2.6" stroke-linecap="round"/><circle cx="15" cy="18" r="3.2" fill="#fbbf24"/>`,
  burn: `<rect width="64" height="64" fill="#3a1420"/>${BODY('#991b1b')}
       <path d="M32 7c3 6 9 8 8 15 3-1 4-4 4-6 4 5 4 10 0 13H21c-4-3-4-8-1-12 0 3 2 5 4 5-1-7 4-10 8-15z" fill="#fbbf24"/>
       <path d="M32 14c2 4 5 6 4 10h-8c-1-4 2-6 4-10z" fill="#fb923c"/>
       <rect x="15" y="26" width="34" height="28" rx="8" fill="#f87171"/>
       <path d="M20 35l9 2.5v4l-9-1zM44 35l-9 2.5v4l9-1z" fill="#2a0d14"/>
       <rect x="23" y="45" width="18" height="5" rx="2" fill="#2a0d14"/>
       <path d="M27 45v5M32 45v5M37 45v5" stroke="#f87171" stroke-width="1.5"/>`,
  ghost: `<rect width="64" height="64" fill="#2b2410"/>
       <path d="M8 24h7M5 31h9M8 38h7" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round" opacity=".6"/>
       <path d="M19 56V30a14 14 0 0 1 28 0v26l-4.7-4-4.6 4-4.7-4-4.7 4-4.6-4z" fill="#fde68a"/>
       <circle cx="28" cy="31" r="3.2" fill="#2b2410"/>
       <path d="M35 31.5q3-3.5 6 0" stroke="#2b2410" stroke-width="2.6" fill="none" stroke-linecap="round"/>
       <path d="M29 40q4 3 8 0" stroke="#2b2410" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  leech: `<rect width="64" height="64" fill="#2e1033"/>${BODY('#9d174d')}
       <circle cx="32" cy="10" r="4.5" fill="none" stroke="#f9a8d4" stroke-width="3"/>
       <path d="M32 14.5v7" stroke="#f9a8d4" stroke-width="3"/>
       <circle cx="32" cy="38" r="17" fill="#f472b6"/>
       <rect x="20" y="31" width="24" height="8" rx="4" fill="#2e1033"/>
       <circle cx="26" cy="35" r="2" fill="#f9a8d4"/><circle cx="38" cy="35" r="2" fill="#f9a8d4"/>
       <path d="M26 46h12" stroke="#2e1033" stroke-width="2.5" stroke-linecap="round"/>
       <path d="M27.5 46l1.8 4.5 1.8-4.5zM32.9 46l1.8 4.5 1.8-4.5z" fill="#fff"/>`,
  chameleon: `<rect width="64" height="64" fill="#0d2b27"/>
       <path d="M19 21l4-7 4 7 4-7 4 7 4-7 4 7" fill="none" stroke="#6ee7b7" stroke-width="2.5" stroke-linejoin="round"/>
       <path d="M10 40c0-14 10-21 23-21s22 8 22 18c0 10-8 16-20 16H19c-6 0-9-5-9-13z" fill="#34d399"/>
       <circle cx="20" cy="44" r="2.5" fill="#22d3ee"/><circle cx="27" cy="48" r="2" fill="#a78bfa"/><circle cx="16" cy="36" r="2" fill="#fbbf24"/>
       <circle cx="39" cy="33" r="8.5" fill="#ecfdf5"/>
       <path d="M37.8 33a1.2 1.2 0 1 1 2.4 0a2.6 2.6 0 1 1-5.2 0a4 4 0 1 1 8 0" fill="none" stroke="#065f46" stroke-width="1.6" stroke-linecap="round"/>
       <path d="M30 45q8 4 18-1" stroke="#065f46" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  mender: `<rect width="64" height="64" fill="#0e2536"/>${BODY('#1d4ed8')}
       <rect x="13" y="20" width="38" height="32" rx="13" fill="#60a5fa"/>
       <path d="M22 34q3.5-4.5 7 0M35 34q3.5-4.5 7 0" stroke="#0e2536" stroke-width="3" fill="none" stroke-linecap="round"/>
       <path d="M26 41q6 5 12 0" stroke="#0e2536" stroke-width="2.6" fill="none" stroke-linecap="round"/>
       <circle cx="18" cy="39" r="2.5" fill="#f9a8d4" opacity=".7"/><circle cx="46" cy="39" r="2.5" fill="#f9a8d4" opacity=".7"/>
       <circle cx="49" cy="17" r="8" fill="#34d399" stroke="#0e2536" stroke-width="2"/>
       <path d="M49 13v8M45 17h8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`,
  siphon: `<rect width="64" height="64" fill="#0f2338"/>
       <rect x="26" y="8" width="12" height="6" rx="2" fill="#67e8f9"/>
       <rect x="17" y="13" width="30" height="44" rx="7" fill="#22d3ee"/>
       <rect x="21" y="37" width="22" height="16" rx="3" fill="#0e7490"/>
       <path d="M35 16l-9 12h6l-3 9 10-13h-6z" fill="#fde047" stroke="#0f2338" stroke-width="1.2" stroke-linejoin="round"/>
       <circle cx="27" cy="44" r="2" fill="#cffafe"/><circle cx="37" cy="44" r="2" fill="#cffafe"/>
       <path d="M28.5 48.5q3.5 2 7 0" stroke="#cffafe" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
  random: `<rect width="64" height="64" fill="#1e1a3d"/>
       <g transform="rotate(-12 32 32)"><rect x="15" y="15" width="34" height="34" rx="9" fill="#a78bfa"/>
       <text x="32" y="42" text-anchor="middle" font-family="Segoe UI,system-ui,sans-serif" font-size="24" font-weight="800" fill="#1e1a3d">?</text></g>
       <circle cx="50" cy="13" r="2" fill="#e879f9"/><circle cx="12" cy="51" r="1.6" fill="#22d3ee"/><circle cx="54" cy="46" r="1.3" fill="#fbbf24"/>`,
};
/* Portraits and move art were generated with Z-Image-Turbo on the GPU cluster (cluster/gen-images.py).
   The SVG drawings above stay as the fallback for anything without a picture. */
let ASSET_BASE = '';                     // '' next to index.html; the server pages use '/'
const setAssetBase = b => { ASSET_BASE = b; };
const asset = p => `${ASSET_BASE}assets/${p}`;
const PORTRAITS = new Set(['burn', 'ghost', 'leech', 'chameleon', 'mender', 'siphon', 'random', 'p1', 'p2',
                           'champ1', 'champ2', 'champ3', 'champ4', 'champ5', 'champ6']);
const MOVE_ART = new Set(['strike', 'guard', 'feint', 'counter', 'focus', 'heal', 'drain', 'yield']);
function avatar(key){
  if(PORTRAITS.has(key)) return `<img src="${asset('portraits/' + key + '.webp')}" alt="" loading="lazy" decoding="async">`;
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${AVATARS[key] || AVATARS.random}</svg>`;
}
const moveArt = key => MOVE_ART.has(key) ? `<img src="${asset('moves/' + key + '.webp')}" alt="" loading="lazy" decoding="async">` : '';

/* ---- hero illustration for the welcome screen ---- */
const ART_MONO = 'font-family="Cascadia Code,Consolas,monospace"';
function artCard(x, y, rot, color, ico, top, bottom, pips, extra = ''){
  return `<g transform="translate(${x} ${y}) rotate(${rot} 75 105)">
    <rect width="150" height="210" rx="18" fill="#141c36" stroke="${color}" stroke-opacity=".75" stroke-width="2"/>
    <rect x="10" y="10" width="130" height="190" rx="12" fill="${color}" fill-opacity=".07"/>
    <text x="20" y="36" fill="${color}" ${ART_MONO} font-size="14" font-weight="700">${top}</text>
    <svg x="39" y="54" width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[ico]}</svg>
    <text x="75" y="156" text-anchor="middle" fill="#e9edff" ${ART_MONO} font-size="13">${bottom}</text>
    <text x="20" y="188" fill="#6371a0" ${ART_MONO} font-size="11">t½</text>
    ${[0,1,2].map(k => `<circle cx="${104 + k*12}" cy="184" r="4" fill="${k < pips ? color : '#283565'}"/>`).join('')}
    ${extra}
  </g>`;
}
function heroArt(){
  const crackPath = 'M78 0L68 48L86 76L70 114L82 152L74 210';
  const crack = `<path d="${crackPath}" fill="none" stroke="#0b1020" stroke-width="5"/>
    <path d="${crackPath}" fill="none" stroke="#f472b6" stroke-width="1.3" stroke-opacity=".9"/>
    <g class="float"><path d="M160 40l11-4 4 11-10 3z" fill="#f472b6" opacity=".7"/></g>
    <g class="float d2"><path d="M168 96l8-2 2 8-8 2z" fill="#e879f9" opacity=".55"/></g>
    <g class="float d3"><path d="M158 150l6-3 3 6-6 2z" fill="#f472b6" opacity=".45"/></g>`;
  const pill = (x, y, w, stroke, color, ico, txt) => `<g transform="translate(${x} ${y})"><rect width="${w}" height="38" rx="19" fill="#131b35" stroke="${stroke}"/>
    <svg x="14" y="10" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:${color}">${ICONS[ico]}</svg>
    <text x="40" y="24" fill="#e9edff" font-family="Segoe UI,system-ui,sans-serif" font-size="13" font-weight="600">${txt}</text></g>`;
  const dots = [[60,80,3,'#22d3ee'],[470,170,2.5,'#e879f9'],[440,330,3,'#22d3ee'],[90,300,2,'#e879f9'],[250,30,2,'#9b85ff'],[500,260,1.8,'#fbbf24']];
  return `<svg viewBox="0 0 520 440" role="img" aria-label="Three program cards floating over a radiation symbol; one card is cracking apart">
    <defs><radialGradient id="hero-glow" cx="50%" cy="48%" r="50%"><stop offset="0" stop-color="#e879f9" stop-opacity=".34"/><stop offset=".55" stop-color="#7c5cff" stop-opacity=".12"/><stop offset="1" stop-color="#7c5cff" stop-opacity="0"/></radialGradient></defs>
    <circle cx="260" cy="215" r="215" fill="url(#hero-glow)"/>
    <circle cx="260" cy="215" r="165" fill="none" stroke="#9aa6cf" stroke-opacity=".14" stroke-dasharray="4 9"/>
    <circle cx="260" cy="215" r="202" fill="none" stroke="#9aa6cf" stroke-opacity=".07"/>
    <g transform="translate(164 119)"><g class="spin-slow"><g transform="scale(8)" fill="#e879f9" opacity=".13">${TREFOIL}</g></g></g>
    ${artCard(62, 128, -16, '#60a5fa', 'jif', 'IF', 'A == B → 05', 3)}
    ${artCard(308, 128, 16, '#f472b6', 'rep', 'REPAIR', 'REPAIR → 03', 1, crack)}
    <g class="float d2">${artCard(185, 88, 0, '#f87171', 'strike', 'OUT', 'Strike ×5', 3)}</g>
    ${dots.map(([x,y,r,c], k) => `<g class="float${k % 3 ? ' d' + (k % 3 + 1) : ''}"><circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity=".8"/></g>`).join('')}
    ${pill(296, 22, 206, '#e879f9', '#e879f9', 'spark', 'Mutation: Strike → Feint')}
    ${pill(22, 378, 196, '#283565', '#f87171', 'heart', '−1 life per instruction')}
  </svg>`;
}

/* Lets Node (the arena server) reuse the artwork. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports){ module.exports = {ICONS, icon, AVATARS, avatar, moveArt, MOVE_ART, setAssetBase, heroArt, TREFOIL}; }
