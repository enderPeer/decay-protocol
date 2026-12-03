// DECAY//PROTOCOL front door: a permanent workers.dev address for the arena server on the host PC.
//
// Two ways to reach that server, set up by the scripts in the repo root:
// - ORIGIN_VPC (setup-tunnel.ps1): a Workers VPC binding to a named Cloudflare Tunnel that runs
//   on the host PC. The tunnel never changes, so starting the server needs no redeploy, and there
//   is no public tunnel address at all: only this Worker can reach the server.
// - ORIGIN (fallback): the current quick-tunnel address, passed with --var by start-online.ps1
//   when it has no tunnel token. While set it wins, because it is newer than the binding; the next
//   plain deploy (setup-tunnel.ps1, or start-online.ps1 back on the fixed tunnel) clears it.
//
// PROXY_SECRET (an encrypted Worker secret) lets the server trust the visitor IP this
// Worker passes along, so per-player rate limits keep working behind the proxy.

const OFFLINE = 'The DECAY//PROTOCOL server is offline right now. It runs on the host PC, so it can only be reached while that PC is on.';
const GAME = 'https://enderpeer.github.io/decay-protocol/';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith('/api/');
    if (!env.ORIGIN_VPC && !env.ORIGIN) return offline(isApi);

    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.delete('x-decay-proxy');
    headers.delete('x-decay-client-ip');
    if (env.PROXY_SECRET) {
      headers.set('x-decay-proxy', env.PROXY_SECRET);
      headers.set('x-decay-client-ip', request.headers.get('cf-connecting-ip') || '');
    }

    const init = {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? null : request.body,
      redirect: 'manual',
    };
    let res;
    try {
      // Both ways join the path to a fixed host as text: resolving it as a URL would let a path
      // such as "//other.host/x" choose the host (and receive PROXY_SECRET). Through the VPC
      // binding the host only labels the request; the VPC service decides where it goes.
      res = env.ORIGIN
        ? await fetch(new URL(env.ORIGIN).origin + url.pathname + url.search, init)
        : await env.ORIGIN_VPC.fetch(new Request(`http://localhost${url.pathname}${url.search}`, init));
    } catch (e) {
      return offline(isApi);                 // tunnel not connected: the PC is off or the script stopped
    }
    // The arena server sends its errors through send() in server/server.js, which always adds
    // "Referrer-Policy: no-referrer". A 5xx without it was made by Cloudflare because the tunnel or
    // the server behind it is down; the server's own errors (such as "the arena is full") pass through.
    if (res.status >= 500 && res.headers.get('referrer-policy') !== 'no-referrer') return offline(isApi);
    return res;
  },
};

function offline(isApi) {
  if (isApi) {
    return new Response(JSON.stringify({ error: OFFLINE }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
    });
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Server offline · DECAY//PROTOCOL</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0f0d;color:#eae5d7;font:15px/1.55 "IBM Plex Sans","Segoe UI",system-ui,sans-serif;text-align:center;padding:24px;
background-image:linear-gradient(to right,rgba(234,229,215,.028) 1px,transparent 1px),linear-gradient(to bottom,rgba(234,229,215,.028) 1px,transparent 1px);background-size:32px 32px}
.c{max-width:520px;background:linear-gradient(180deg,#151815,#111411);border:1px solid #2a3028;border-top:3px solid #e59a24;border-radius:6px;padding:30px;box-shadow:0 8px 24px rgba(0,0,0,.5)}
.e{font:600 11px "IBM Plex Mono",Consolas,monospace;letter-spacing:.12em;color:#e05a47;text-transform:uppercase}
h1{margin:.3em 0 .4em;font:800 34px/1.05 "Barlow Condensed",Bahnschrift,"Arial Narrow",sans-serif;letter-spacing:.02em;text-transform:uppercase}p{color:#9e9a8d}a{color:#f2b44b;font-weight:600}</style></head>
<body><div class="c"><div class="e">&#9679; Signal lost</div><h1>Server offline</h1><p>${OFFLINE}</p><p><a href="${GAME}">Play the game on GitHub Pages</a>. Everything except online play works there.</p></div></body></html>`;
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
