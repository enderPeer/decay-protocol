// DECAY//PROTOCOL front door.
// A permanent workers.dev address that forwards every request to the arena server's
// current Cloudflare quick tunnel. start-online.ps1 redeploys this Worker with the new
// tunnel address (ORIGIN) every time the tunnel restarts.
//
// PROXY_SECRET (an encrypted Worker secret) lets the server trust the visitor IP this
// Worker passes along, so per-player rate limits keep working behind the proxy.

const OFFLINE = 'The DECAY//PROTOCOL server is offline right now. It runs on the host PC, so it can only be reached while that PC is on.';
const GAME = 'https://enderpeer.github.io/decay-protocol/';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname.startsWith('/api/');
    if (!env.ORIGIN) return offline(isApi);

    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.delete('x-decay-proxy');
    headers.delete('x-decay-client-ip');
    if (env.PROXY_SECRET) {
      headers.set('x-decay-proxy', env.PROXY_SECRET);
      headers.set('x-decay-client-ip', request.headers.get('cf-connecting-ip') || '');
    }

    let res;
    try {
      res = await fetch(new URL(url.pathname + url.search, env.ORIGIN), {
        method: request.method,
        headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? null : request.body,
        redirect: 'manual',
      });
    } catch (e) {
      return offline(isApi);
    }
    // 520-530 come from Cloudflare when the tunnel behind ORIGIN is gone (PC off, script stopped).
    if (res.status >= 520 && res.status <= 530) return offline(isApi);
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
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1020;color:#e9edff;font:16px/1.55 "Segoe UI",system-ui,sans-serif;text-align:center;padding:24px}
.c{max-width:520px;background:#131b35;border:1px solid #283565;border-radius:16px;padding:32px}h1{margin:.2em 0 .4em}p{color:#9aa6cf}a{color:#22d3ee;font-weight:600}</style></head>
<body><div class="c"><h1>&#9762; Server offline</h1><p>${OFFLINE}</p><p><a href="${GAME}">Play the game on GitHub Pages</a>. Everything except online play works there.</p></div></body></html>`;
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
