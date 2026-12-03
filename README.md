# DECAY//PROTOCOL

A programmable card battler. Your deck is a tiny program that fights another program:
thinking costs life (the first 5 instructions each round are free, every one after that
costs 1 life), and every card is radioactive, so it mutates and crumbles over time.
Nothing you build lasts forever.

**Play:** https://enderpeer.github.io/decay-protocol/

## Story mode: learn by playing

**Story** in the top bar (or the banner on the home page) opens *Night Shift at UNIT//74*:
sixteen containment cells in five acts, narrated by Archivist GRAY. Each cell holds an enemy
program constructed around **one new function** (a card, a move, a sensor or a rule), so the
game is introduced one piece at a time, from `OUT Strike` in cell 01 to a self-repairing boss
under full radiation in cell 16. By the end the player has met all 9 cards and all 8 moves:

- **Briefing**: the mentor explains the new function with the exact numbers, and you read the
  enemy's program line by line, every line annotated in plain English. With `creature.js`
  loaded, the enemy also stands there as the specimen its program grows into.
- **Editor**: your card library holds only what the story has unlocked so far, and the program
  you finished the previous cell with carries over. Three hints per cell, then a program that works.
- **Battle**: a coach explains every round: how many lines each program ran and what that cost,
  why the moves did what they did (Guard absorbs twice its power, a Strike catches a Feint for
  double, ...) and what decayed, with a short note the first time something new happens.
  **Show the thinking** replays both programs step by step, with register values and every IF.
- **Shielded cells**: until decay is the lesson, cells run with `RULES.decayScale` and
  `RULES.focusEvap` at 0, so nothing changes under the player while they learn the basics.
- **Stars**: winning clears a cell; two bonus objectives reward the clean solution. Later cells
  combine functions, the old solutions stop working, and the last cell is a boss.

Progress is kept in the browser. The campaign lives in `story-data.js`; `node ai/story-check.js`
checks it against the real engine: the data of every cell, that its solution wins (95% of games
in shielded cells, 80% under decay), that the listed wrong programs lose (at most 20%), and how
the previous cell's solution and plain one-move programs fare. From cell 05 on, a one-move
program clears nothing in the shielded cells: each new function is actually needed.

## How it is hosted

```
 GitHub Pages (static)       Cloudflare Worker (permanent)        Host PC
 the whole game;             decay-protocol.decay-protocol-       ┌──────────────────────────────┐
 reads online.json           worker.workers.dev                   │ cloudflared: the fixed tunnel│
 ┌──────────────────┐ HTTPS  ┌───────────────────────┐ Workers    │ "decay-protocol" (outbound   │
 │ index.html, …    │ ─────▶ │ forwards every request│ VPC ─────▶ │ only, no public address)     │
 │ online.json ─────┼──────▶ │ through its VPC       │            │            │                 │
 └──────────────────┘        │ binding ORIGIN_VPC    │            │ node server/server.js        │
                             └───────────────────────┘            │   127.0.0.1:8787             │
                                                                   │   /arena  (dynamic pages)    │
                                                                   │   /api/*  (JSON, rooms)      │
                                                                   └──────────────────────────────┘
```

**Permanent address:** https://decay-protocol.decay-protocol-worker.workers.dev (game at `/`,
live leaderboard at `/arena`). It shows a friendly "server offline" page while the host PC is off.

- **Static page**: GitHub Pages serves the game (`index.html`, `styles.css`, `art.js`,
  `engine.js`, `ui.js`, `creature.js`, `arena-client.js`, and the Zone's `zone*.js` and `zone.css`).
  Everything except the online arena works without a server.
- **Dynamic pages**: `server/server.js` (Node, no dependencies) renders the live arena
  leaderboard, program pages and game replays, and offers a JSON API. It listens on
  `127.0.0.1` only; the Cloudflare tunnel is the only way in from the internet.
- **Binding**: a named Cloudflare Tunnel runs on the host PC and connects outward to
  Cloudflare. The Worker in `worker/` reaches it through a **Workers VPC** binding
  (`ORIGIN_VPC`; free while in beta), so the tunnel has no public address and never changes:
  starting the server redeploys nothing, and Cloudflare's rate limit on new quick tunnels no
  longer matters. A shared secret lets the server trust the visitor IP the Worker passes on,
  so per-player rate limits still work.
- **Fallback**: without the fixed tunnel (no `server/data/tunnel-token.txt`), `start-online.ps1`
  opens a quick tunnel with a random address and redeploys the Worker with it (`ORIGIN`, which
  wins over the binding while it is set). If the Worker is missing or does not answer, it
  publishes the raw tunnel address in `online.json` instead. The next start with the fixed tunnel
  notices a silent permanent address, clears `ORIGIN` with one plain deploy, and puts the
  permanent address back in `online.json`.

## Running the online arena

Needs Node.js 18+ and `cloudflared` on the PATH (`winget install Cloudflare.cloudflared`).

```powershell
./start-online.ps1             # server + tunnel, then point the permanent address at it
./start-online.ps1 -NoPublish  # same, without pushing online.json if it would change
./stop-online.ps1              # stop both
./autostart.ps1                # run start-online.ps1 30 s after each Windows logon
./autostart.ps1 -Remove        # undo that
```

One-time setup of the permanent address and the fixed tunnel (already done on the host PC):

```powershell
cd worker; .\node_modules\.bin\wrangler.cmd login; cd ..   # after npm install in worker/
./setup-worker.ps1                                         # the workers.dev front door
./setup-tunnel.ps1                                         # the fixed tunnel + Workers VPC binding
```

`setup-tunnel.ps1` creates the tunnel `decay-protocol` and the VPC service `decay-arena`
(127.0.0.1:8787 on the tunnel's machine), saves the tunnel token to
`server/data/tunnel-token.txt` (never committed), binds the Worker to the service and deploys
it once. The tunnel needs outbound UDP 7844, because Workers VPC uses QUIC.

On the fixed tunnel `start-online.ps1` does not redeploy the Worker, so after changing
`worker/index.js` deploy it yourself: `cd worker; .\node_modules\.bin\wrangler.cmd deploy`
(without `--var`, which would set `ORIGIN` and take precedence over the tunnel).

The arena is only online while this PC is on and the script's processes are running.
Data lives in `server/data/arena.json` (not committed).

## Online 1v1

**Online 1v1** in the top bar: one player creates a room and sends the 5-character code
or the invite link (`…/#room=ABCDE`); the other joins. Each locks in a program from their
own editor, hidden from the other. When both are in, the server decides the match once
with a random seed and gives both browsers the two programs and the seed, so both
screens play the identical battle, mutation for mutation. Rooms keep a running score,
live in memory and expire after two idle hours.

(Two players on one screen still works offline via **Two players** on the home page.)

## The specimen: your program as a creature

The editor grows your program into a creature in the **specimen chamber** (`creature.js`).
Every card is one element of it, and the card's settings shape that element:

| Card | Element | What its settings change |
|---|---|---|
| LOAD | sensor eye | the fact it reads picks the iris (a heartbeat for MY_LIFE, a crosshair for FOE_LIFE, a scanning slit for FOE_LAST, …); register A makes a round eye, B a narrow one |
| SET | core segment | the number lights up in binary on the plate; bigger numbers make a wider plate |
| ADD / SUB | core segment | ADD grows a spike per point, SUB cuts a vent per point (up to 12, the editor's largest value); adding or subtracting a register runs an energy conduit instead |
| SWAP | core segment | a spinning gyro ring |
| IF | feeler | `<` bends it left, `>` right, `==` and `!=` stand straight with a double or forked tip; the jump target sets its reach |
| JUMP | tail segment | a jump back curls the tail, a jump ahead straightens it |
| OUT | limb | the move picks the weapon (claw, shield, sickle, mirror, crystal, pod, needle, flag); the power sets its reach and size, and a register power makes it pulse |
| REPAIR | drone | hovers by the element on the line it repairs (below the drone, if it repairs another REPAIR), linked by a beam; with nothing to repair it parks beside the head |

Each new card is printed into the chamber as a hologram. **Create creature** brings the
assembled specimen to life, with a name from the shape of the code and a class from its
strongest move. Changing a card turns just that element back into a hologram until you
re-create; the game remembers what you created (also across page reloads), so returning to an
unchanged program finds its creature still alive. Hovering a program line lights up its
element (and the nerve to wherever an IF or JUMP leads). In battle both creatures stand above
their code: each element lights up as its line runs, mutated elements keep an isotope rim,
worn ones fade and badly worn ones flicker, and crumbled cards fall off the body. The creature
is cosmetic; it never changes the rules.

**Painted on the GPU cluster.** The creature is drawn by code, so it works for any program,
but its surfaces and weapons are paintings in the style pack's look:

- **Metals by card category:** data and action parts are gunmetal, math copper and repair drones
  cream enamel, painted by Z-Image-Turbo (`cluster/material-prompts.json`,
  `cluster/creature-prompts.json`) and made to repeat without seams by `cluster/tileable.py`.
  Joints and eye bezels are brass, feelers and tail blued steel. Those small parts get flat
  metal colours instead of textures, because Safari redraws textures on every animation frame.
  The card's colour stays in the outline and the lamps.
- **Weapons:** each limb holds the same painted object as its move plate, cut out of the pack's
  art with rembg (`cluster/cutout.py`).
- **Mutations** show as a glowing crack web on the plate.
- **The chamber** is a painted containment tank. In the editor it moves: Wan2.2 animated it
  into a seamless loop (`cluster/chamber-loop.json`), and the same video element survives every
  redraw, so clicking never restarts it.
- **Sounds** (`cluster/creature-sfx.json`, MOSS-SoundEffect): a printer buzz for each new card,
  an electrical surge on Create creature, steam as the tanks open in battle, a servo as the
  eyes open, and a clatter when a crumbled part falls off.

Holograms keep the drawn outlines, so you can always tell an element that is not alive yet.

## The Zone: an open-world arena fighter

**The Zone** (top bar, or `index.html#zone`) turns your program into a fighter in a 3D open world,
played with mouse and keyboard. It draws with WebGPU, so it needs a current Chrome or Edge (113 or
later) with hardware acceleration on; everything else in the game works without it.

**Your program, compiled.** Entering the Zone compiles the program in your editor. The creature from
the specimen chamber grows into 3D, and every card becomes a part of it with a job:

| Card | Element | In the Zone |
|---|---|---|
| OUT move ×power | a limb with the move's weapon | an ability on a key; several limbs of one move form a combo chain |
| LOAD | a sensor eye | +6 m sensor range and a perk by the fact it reads (FOE_LAST: see which move an enemy has primed) |
| SET, ADD, SUB, SWAP | a core plate | +4 max life; ADD spikes hurt strikers, SUB vents add speed, SWAP's gyro stops knockback |
| IF | a feeler | a 6% chance to sidestep a hit (up to 30%) |
| JUMP | a tail segment | an extra air jump |
| REPAIR | a drone | repairs its line whenever that line runs, and heals 1 life per cycle |

**The kernel.** While you fight, the card game's own interpreter runs your program every 2 seconds,
with the live fight as its facts. It primes a move: use that limb and the hit is in SYNC (×1.5).
Thinking still costs life after the first 5 lines, and cards still decay: they mutate and crumble
mid-fight, and your body and abilities change with them. Tab hands the fight to your program
(autopilot). Enemies are programs too, the house bots and the evolved champions: their bodies grow
from their code, and their AI is that code running in the same kernel.

**The world.** A 1.6 km zone of six biomes around the Lab, where the compiler terminal opens the editor
and the repair bay restores your program. Wild specimens roam the biomes and attack once they notice
you. Six arenas each hold a champion, from Burn Bot (tier 1) to Halflife (tier 5); press G inside the
ring to challenge it. The browser remembers which arenas you have conquered.

| Keys | |
|---|---|
| W A S D, Shift, Space | move, sprint, jump |
| mouse, wheel | look (click the game to capture the mouse), zoom |
| left click, right click (hold) | Strike, Guard |
| Q, E, F (hold), C, R, X | Feint, Counter, Focus, Heal, Drain, Yield |
| T or middle click | lock on to an enemy |
| Tab | autopilot: your program fights by itself |
| G, M, K, Esc | use a terminal, bay or arena; map; kernel panel; pause |

## AI Lab: bots that taught themselves

`ai/evolve.js` evolves programs by self-play with the game's own engine (Node worker
threads, one "island" per machine). Fitness is the score against the house bots plus a
**hall of fame** of earlier champions; a newcomer only enters the hall of fame by beating
the recent champions (60% on average, and the newest one head to head), so every
generation trains against the best so far. Islands exchange their newest champions.
`ai/tournament.js` plays a large round robin of all hall-of-fame entrants and writes the 6
best distinct programs to `champions.js`. They appear in the opponent picker, as house
bots in the online arena, and in the **AI Lab** screen (fight them, or watch two of them
play each other).

**The balance study changed the rules.** Running the same evolution under different rules
(`cluster/balance-study.sh`, measured with `ai/analyze.js`, results in `ai/balance.json`)
showed that with "every line costs 1 life" the winners never thought at all: every
champion was a blind `OUT`. With the first 5 lines per round free, evolved programs read
the fight and branch; halving Drain's healing kept Drain from dominating long games.

## Look and art

The interface follows the **"Archive // Isotope-74"** style pack: lab hardware rather than
neon. Dark olive panels on a grid, square corners, tactile buttons, amber for anything you
can press, mono labels, Barlow Condensed headings and IBM Plex text.

The fonts are served with the game from `assets/fonts/`, so visitors' browsers contact no
third party. IBM Plex Sans and Mono are IBM's own split web fonts, unmodified ("Plex" is a
Reserved Font Name). Barlow Condensed is Google Fonts' latin and latin-ext subsets. All are
under the SIL Open Font License 1.1; the licence texts sit next to the fonts.

- **From the style pack:** the painted bot and player portraits, the eight move plates and
  the hero image (WebP in `assets/`).
- **Painted to match:** the six evolved champions' portraits, made with Z-Image-Turbo
  (Apache-2.0) on the GPU cluster from `cluster/champion-prompts.json` via
  `cluster/gen-images.py`, then cropped to the pack's head-and-shoulders framing.
- **Earlier look:** `cluster/setup-art.sh` (Blender 4.5 LTS and Z-Image-Turbo in a user venv),
  `cluster/art-prompts.json`, `cluster/contact-sheet.py`, `cluster/select-art.py` and
  `cluster/blender/hero.py` made the previous neon art; the setup script is still what the
  champion portraits run on.

## Sound and motion

Everything was generated on the GPU cluster with open models (`cluster/setup-sfx.sh` installs
them in user space on rig A):

- **Sound effects** (`assets/sfx/*.mp3`): MOSS-SoundEffect v2.0 (Apache-2.0) made four takes
  of each sound from `cluster/sfx-prompts.json` (`cluster/gen-sfx.py`). LAION CLAP
  (Apache-2.0) ranked the takes against their descriptions (`cluster/rank-sfx.py`), and
  `cluster/export-sfx.py` trimmed, levelled and encoded the winners. The lab ambience is
  cross-faded into a seamless loop.
- **Moving backgrounds** (`assets/bg/hero-anim.*`, `battle-anim.*`): Wan2.2 TI2V-5B
  (Apache-2.0) animated the hero image and a painted lab wall (`cluster/backdrop-prompts.json`)
  from `cluster/loop-prompts.json` (`cluster/gen-loop.py`). `cluster/make-loop.py` cross-fades
  the ends into a seamless loop and encodes WebM, MP4 and a poster.
- **In the game** (`fx.js`): sound starts with your first click (a browser rule) and the
  speaker button in the top bar turns it off for good. Every move has its own hit, decay and
  REPAIR have theirs, and a quiet lab hum plays during battles. Hits throw sparks and shake
  the screen a little; heals rise as embers; crumbling cards fall to dust. With
  "reduce motion" switched on in the system, the backgrounds stand still and the effects stop.

## The arena

Upload a program from the in-game **Arena** screen. It plays every other program 8 times
with seeded randomness, so any of those games can be replayed exactly later. Ranking is
wins plus half the draws, out of all games played. Each browser can keep up to 3 entries
(re-upload a name to replace it). All programs are public.

### API

| Method | Path | |
|---|---|---|
| GET | `/api/health` | server status |
| GET | `/api/leaderboard` | standings |
| GET | `/api/programs/:id` | a program, its code and matchups |
| POST | `/api/programs` | `{name, author, ownerKey, cards}` upload and fight everyone |
| DELETE | `/api/programs/:id` | header `X-Owner-Key`; remove your own entry |
| GET | `/api/replay/:a/:b/:game` | round-by-round log of one game |
| POST | `/api/rooms` | `{name}` create a 1v1 room, returns your seat token |
| POST | `/api/rooms/:code/join` | `{name}` take the second seat |
| GET | `/api/rooms/:code` | header `X-Player-Token`; room state |
| POST | `/api/rooms/:code/program` | `{cards}` lock in your program |
| POST | `/api/rooms/:code/next` | `{match}` start the next match |

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css` | page shell and the "Archive // Isotope-74" design system |
| `art.js` | SVG icons, painted portraits, move plates, hero image |
| `engine.js` | rules, interpreter, combat, decay; also used by the server |
| `ui.js` | screens: home, opponents, editor, battle, rulebook |
| `creature.js` | the specimen: draws your program as a creature, in the editor and in battle |
| `arena-client.js` | in-game Arena screen |
| `online-client.js` | in-game Online 1v1 rooms |
| `story.js`, `story.css`, `story-data.js` | story mode: map, briefings, round coach, results; the campaign (checked by `ai/story-check.js`) |
| `ai-lab.js`, `champions.js` | AI Lab screen; the evolved champions (generated) |
| `fx.js` | sound, the moving battle backdrop and the sparks, embers and dust of play |
| `zone.js` | the Zone: game loop, input, camera, spawns, arenas and stations, wiring into the screens |
| `zone-gpu.js`, `zone-math.js` | the Zone's WebGPU renderer (shadows, bloom, instanced meshes) and its shared math |
| `zone-world.js`, `zone-body.js` | the procedural open world; your program grown into a 3D creature |
| `zone-combat.js` | the live kernel, the eight moves in real time, physics and the AI of specimens and champions |
| `zone-hud.js`, `zone.css`, `zone-sfx.js` | the Zone's HUD and screens, and its synthesized sound |
| `ai/` | self-play evolution, analysis, final tournament, balance study results |
| `cluster/` | GPU-cluster scripts: art toolchain, image generation, Blender, training |
| `assets/` | portraits, move plates and the hero image (WebP) |
| `server/` | arena server, storage and server-rendered pages |
| `start-online.ps1`, `stop-online.ps1` | run the server and tunnel |
| `worker/` | Cloudflare Worker behind the permanent address |
| `setup-worker.ps1`, `setup-tunnel.ps1`, `autostart.ps1` | one-time Worker and fixed-tunnel setup; start at Windows logon |
