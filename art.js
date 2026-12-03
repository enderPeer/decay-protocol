/* ============================================================
   ART — SVG icons, painted portraits, move plates and the hero.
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
  globe:   '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z"/>',
  bulb:    '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  trash:   '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  sound:   '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute:    '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
};
function icon(name, cls = ''){
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/* ---- painted automaton portraits and move plates ----
   The bots, players and moves come from the "Archive // Isotope-74" style pack.
   The six evolved champions were painted to match with Z-Image-Turbo on the
   GPU cluster (cluster/champion-prompts.json). */
let ASSET_BASE = '';                     // '' next to index.html; the server pages use '/'
const setAssetBase = b => { ASSET_BASE = b; };
const asset = p => `${ASSET_BASE}assets/${p}`;
const PORTRAITS = new Set(['p1', 'p2', 'burn', 'ghost', 'leech', 'chameleon', 'mender', 'siphon', 'random',
                           'champ1', 'champ2', 'champ3', 'champ4', 'champ5', 'champ6']);
const MOVE_ART = new Set(['strike', 'guard', 'feint', 'counter', 'focus', 'heal', 'drain', 'yield']);
function avatar(key){
  const k = PORTRAITS.has(key) ? key : 'random';
  return `<img class="avatar-img" src="${asset('portraits/' + k + '.webp')}" alt="" loading="lazy" decoding="async">`;
}
/* A move plate: the painting in a frame tinted with the move's colour, or an icon on standby. */
function moveArt(key, color = 'var(--line-strong)', cls = ''){
  if(MOVE_ART.has(key)) return `<div class="move-art ${cls}" style="--mc:${color}"><img src="${asset('moves/' + key + '.webp')}" alt="" loading="lazy" decoding="async"></div>`;
  return `<div class="move-art standby ${cls}" style="--mc:${color}">${icon(key || 'cpu')}</div>`;
}

/* ---- the welcome screen's specimen photo with its telemetry strip ----
   It moves (embers, oscilloscope, needles) unless the visitor asked for less motion or less data (Save-Data):
   a 4-second loop animated from the still with Wan2.2 on the GPU cluster (cluster/gen-loop.py). */
function heroArt(costText){
  const alt = 'Weathered metal instruction punch-cards over an analog Geiger counter and oscilloscope; the rightmost card is fracturing into glowing embers';
  const moving = typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches
    && !(typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData);
  const media = moving
    ? `<video class="hero-art-img" autoplay muted loop playsinline poster="${asset('bg/hero-anim.webp')}" aria-label="${alt}">
        <source src="${asset('bg/hero-anim.webm')}" type="video/webm"><source src="${asset('bg/hero-anim.mp4')}" type="video/mp4"></video>`
    : `<img class="hero-art-img" src="${asset('bg/hero-art.webp')}" width="1120" height="836" alt="${alt}" decoding="async">`;
  return `<div class="hero-frame">
    ${media}
    <div class="hero-telemetry">
      <span class="hero-tel-item iso">${icon('spark')} Mutation: Strike → Feint</span>
      <span class="hero-tel-item cost">${icon('heart')} ${costText}</span>
    </div>
  </div>`;
}

/* Lets Node (the arena server) reuse the artwork. Browsers ignore it. */
if(typeof module !== 'undefined' && module.exports){ module.exports = {ICONS, icon, avatar, moveArt, MOVE_ART, setAssetBase, heroArt, TREFOIL}; }
