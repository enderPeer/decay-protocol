# DECAY//PROTOCOL

A programmable card battler. Your deck is a tiny program that fights another program:
every instruction it runs costs life, and every card is radioactive, so it mutates and
crumbles over time. Nothing you build lasts forever.

**Play:** https://enderpeer.github.io/decay-protocol/

## How it is hosted

```
 GitHub Pages (static)                     Host PC
 enderpeer.github.io/decay-protocol        ┌──────────────────────────────┐
 ┌────────────────────────┐   HTTPS        │ cloudflared quick tunnel     │
 │ the whole game         │ ─────────────▶ │   https://*.trycloudflare.com│
 │ reads online.json for  │  /api/...      │            │                 │
 │ the arena address      │                │ node server/server.js        │
 └────────────────────────┘                │   127.0.0.1:8787             │
                                           │   /arena  (dynamic pages)    │
                                           │   /api/*  (JSON)             │
                                           └──────────────────────────────┘
```

- **Static page**: GitHub Pages serves the game (`index.html`, `styles.css`, `art.js`,
  `engine.js`, `ui.js`, `arena-client.js`). Everything except the online arena works
  without a server.
- **Dynamic pages**: `server/server.js` (Node, no dependencies) renders the live arena
  leaderboard, program pages and game replays, and offers a JSON API. It listens on
  `127.0.0.1` only; the Cloudflare tunnel is the only way in from the internet.
- **Binding**: a quick tunnel gets a new random address on every start, so
  `start-online.ps1` writes that address to `online.json` and pushes it. The Pages copy
  of the game reads `online.json` to find the arena server.

## Running the online arena

Needs Node.js 18+ and `cloudflared` on the PATH (`winget install Cloudflare.cloudflared`).

```powershell
./start-online.ps1             # server + tunnel, then publish the address to GitHub Pages
./start-online.ps1 -NoPublish  # same, without pushing online.json
./stop-online.ps1              # stop both
```

The arena is only online while this PC is on and the script's processes are running.
Data lives in `server/data/arena.json` (not committed).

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

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css` | page shell and design system |
| `art.js` | hand-drawn SVG icons, bot portraits, hero art |
| `engine.js` | rules, interpreter, combat, decay; also used by the server |
| `ui.js` | screens: home, opponents, editor, battle, rulebook |
| `arena-client.js` | in-game Arena screen |
| `server/` | arena server, storage and server-rendered pages |
| `start-online.ps1`, `stop-online.ps1` | run the server and tunnel |
