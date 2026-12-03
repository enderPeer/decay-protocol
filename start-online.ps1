<#
.SYNOPSIS
  Puts the DECAY//PROTOCOL arena online.
  1. starts the Node arena server on 127.0.0.1
  2. connects it to Cloudflare:
     - with the fixed tunnel from setup-tunnel.ps1 (server\data\tunnel-token.txt exists): the
       workers.dev front door reaches the server through Workers VPC, so normally nothing else
       changes (if a start without the token left its quick tunnel in the front door or in
       online.json, this puts the permanent address back in both);
     - otherwise with a quick tunnel (random https://*.trycloudflare.com address), then points the
       front door at it and publishes the address in online.json, so the GitHub Pages copy finds it
.EXAMPLE
  ./start-online.ps1              # start everything and publish the address
  ./start-online.ps1 -NoPublish   # start server + tunnel only, don't push to GitHub
#>
param([switch]$NoPublish, [int]$Port = 8787)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$data = Join-Path $root 'server\data'
New-Item -ItemType Directory -Force -Path $data | Out-Null
$pidFile   = Join-Path $data 'pids.json'
$serverLog = Join-Path $data 'server.log'
$tunnelLog = Join-Path $data 'tunnel.log'

# Stop an earlier run first.
& (Join-Path $root 'stop-online.ps1') -Quiet

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js was not found. Install it from https://nodejs.org' }
$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $cf) { throw 'cloudflared was not found. Install it with: winget install Cloudflare.cloudflared' }

# Runs a command line in a hidden window that keeps running after this script ends.
function Start-Hidden([string]$cmdLine) {
  Start-Process -FilePath $env:ComSpec -WindowStyle Hidden -PassThru -WorkingDirectory $root -ArgumentList "/d /s /c `"$cmdLine`""
}

# The port must be free. If another process holds it, the new server would quit at once while
# that process answered the health check below, and this script would report a server that never ran.
# stop-online.ps1 has just ended the earlier run, so give that server a moment to let go of it.
function Test-PortTaken { $c = [Net.Sockets.TcpClient]::new(); try { $c.ConnectAsync('127.0.0.1', $Port).Wait(1000) } catch { $false } finally { $c.Dispose() } }
$taken = $true
for ($i = 0; $i -lt 10 -and $taken; $i++) { $taken = Test-PortTaken; if ($taken) { Start-Sleep -Milliseconds 500 } }
if ($taken) { throw "Port $Port is already in use by another process (not one this script started). Stop it, or pass another -Port, and try again." }

Write-Host 'Starting arena server...' -ForegroundColor Cyan
Remove-Item $tunnelLog -ErrorAction SilentlyContinue
$env:PORT = "$Port"
$server = Start-Hidden "`"$($node.Source)`" `"$root\server\server.js`" >> `"$serverLog`" 2>&1"
# Recorded at once, so stop-online.ps1 can stop it even if a later step fails.
$state = [ordered]@{
  server = $server.Id; serverStarted = $server.StartTime.ToString('o')
  tunnel = $null; tunnelStarted = $null; port = $Port; url = $null
}
$state | ConvertTo-Json | Set-Content $pidFile -Encoding utf8
$health = $null
for ($i = 0; $i -lt 40 -and -not $health; $i++) {
  Start-Sleep -Milliseconds 500
  try { $health = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2 } catch {}
}
if (-not $health) {
  Get-Content $serverLog -Tail 20 -ErrorAction SilentlyContinue
  throw "The arena server did not start. See $serverLog"
}
# Second guard for a process that took the port after the check above.
if ($server.HasExited) {
  Get-Content $serverLog -Tail 5 -ErrorAction SilentlyContinue
  throw "The new arena server quit; another process answered on port $Port. See $serverLog"
}
Write-Host ("  server ok: {0} programs, {1} games played" -f $health.programs, $health.games) -ForegroundColor Green

$tokenFile = Join-Path $data 'tunnel-token.txt'
$token = if (Test-Path $tokenFile) { "$(Get-Content $tokenFile -Raw)".Trim() } else { '' }
$workerUrlFile = Join-Path $data 'worker-url.txt'   # the permanent address, from setup-worker.ps1
$workerUrl = if (Test-Path $workerUrlFile) { (Get-Content $workerUrlFile -Raw).Trim() } else { $null }
$wrangler = Join-Path $root 'worker\node_modules\.bin\wrangler.cmd'
$onlineFile = Join-Path $root 'online.json'
$remote = git -C $root remote get-url origin 2>$null
$pagesUrl = if ($remote -match 'github\.com[:/]([^/]+)/([^/]+?)(\.git)?$') { "https://$($Matches[1].ToLower()).github.io/$($Matches[2])/" } else { $null }

# Asks the permanent address for the server's health until it answers (one try every 2 s or so).
function Wait-Live([int]$Tries) {
  for ($i = 0; $i -lt $Tries; $i++) {
    Start-Sleep -Seconds 2
    try { if ((Invoke-RestMethod "$workerUrl/api/health" -TimeoutSec 8).ok) { return $true } } catch {}
  }
  $false
}
# Deploys the front door (worker/); the arguments go on to wrangler. True when the deploy worked.
function Update-FrontDoor([string[]]$Extra = @()) {
  $env:WRANGLER_SEND_METRICS = 'false'
  Push-Location (Join-Path $root 'worker')
  try { & $wrangler deploy @Extra *> (Join-Path $data 'worker-deploy.log'); $LASTEXITCODE -eq 0 }
  finally { Pop-Location }
}
# Puts the address in online.json, where the static GitHub Pages copy of the game looks for the
# server, and commits and pushes it unless -NoPublish. Nothing happens when it is already there.
function Publish-Address([string]$Address) {
  $published = try { (Get-Content $onlineFile -Raw | ConvertFrom-Json).arena } catch { $null }
  if ($published -eq $Address) { Write-Host 'GitHub Pages already points at this address; nothing to publish.' -ForegroundColor Green; return }
  [ordered]@{ arena = $Address; updated = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content $onlineFile -Encoding utf8
  if ($NoPublish) {
    Write-Host 'Skipped publishing (-NoPublish).' -ForegroundColor Yellow
  } elseif (-not $remote) {
    Write-Warning 'No git remote "origin" yet, so the address was not published.'
  } else {
    Write-Host 'Publishing the address to GitHub Pages...' -ForegroundColor Cyan
    git -C $root add online.json
    git -C $root commit --quiet -m "Arena online at $Address" | Out-Null
    git -C $root push --quiet
    if ($LASTEXITCODE -ne 0) { Write-Warning 'git push failed; the static page still points to the previous address.' }
    else { Write-Host '  pushed (GitHub Pages picks it up in about a minute)' -ForegroundColor Green }
  }
}

# The fixed tunnel (setup-tunnel.ps1). The token goes to cloudflared through its environment,
# so it never shows up in a process list. Normally nothing is redeployed or published: the
# front door already reaches this tunnel through its Workers VPC binding.
if ($token) {
  Write-Host 'Connecting the fixed Cloudflare tunnel...' -ForegroundColor Cyan
  # cloudflared quits at once when it cannot reach Cloudflare at all (for example when the
  # network is not up yet after logon), so start it again a few times with growing pauses.
  $connected = $false
  $attempts = 5
  for ($attempt = 1; $attempt -le $attempts -and -not $connected; $attempt++) {
    if ($attempt -gt 1) {
      $wait = 20 * ($attempt - 1)
      Write-Host "  cloudflared stopped before it connected; retrying in $wait s (attempt $attempt of $attempts)..." -ForegroundColor Yellow
      Start-Sleep -Seconds $wait
    }
    Remove-Item $tunnelLog -ErrorAction SilentlyContinue
    $env:TUNNEL_TOKEN = $token
    try { $tunnel = Start-Hidden "`"$($cf.Source)`" tunnel --no-autoupdate --loglevel info run >> `"$tunnelLog`" 2>&1" }
    finally { Remove-Item Env:TUNNEL_TOKEN -ErrorAction SilentlyContinue }
    $state.tunnel = $tunnel.Id; $state.tunnelStarted = $tunnel.StartTime.ToString('o'); $state.url = 'fixed tunnel'
    $state | ConvertTo-Json | Set-Content $pidFile -Encoding utf8
    for ($i = 0; $i -lt 60 -and -not $connected; $i++) {
      Start-Sleep -Seconds 1
      $log = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
      if ($log -match 'Registered tunnel connection') { $connected = $true }
      elseif ($tunnel.HasExited) { break }
    }
    if (-not $connected -and -not $tunnel.HasExited) { break }   # still trying on its own: leave it be
  }
  if (-not $connected) {
    Get-Content $tunnelLog -Tail 20 -ErrorAction SilentlyContinue
    if ($tunnel.HasExited) { throw "The fixed tunnel did not connect. See $tunnelLog (cloudflared needs the network and outbound port 7844)." }
    throw "The fixed tunnel has not connected within a minute; cloudflared keeps trying in the background. See $tunnelLog."
  }
  Write-Host '  tunnel connected' -ForegroundColor Green
  if ($workerUrl) {
    $live = Wait-Live 20
    if (-not $live -and (Test-Path $wrangler)) {
      # A start without the token since then left its quick tunnel in the front door (ORIGIN),
      # which wins over the binding. A plain deploy clears it.
      Write-Host '  the permanent address does not answer; redeploying the front door for the fixed tunnel...' -ForegroundColor Yellow
      if (Update-FrontDoor) { $live = Wait-Live 30 }
      else { Write-Warning "The Worker deploy failed (see $data\worker-deploy.log)." }
    }
    if ($live) {
      Write-Host "  permanent address is live: $workerUrl" -ForegroundColor Green
      Publish-Address $workerUrl   # in case a start without the token published its quick tunnel
    }
    else { Write-Warning "The tunnel is connected but $workerUrl does not answer yet; give it a minute." }
  }
  Write-Host ''
  Write-Host 'DECAY//PROTOCOL is online (fixed tunnel)' -ForegroundColor Magenta
  if ($workerUrl) { Write-Host "  Permanent address   : $workerUrl"; Write-Host "  Dynamic arena pages : $workerUrl/arena" }
  if ($pagesUrl) { Write-Host "  Static game (Pages) : $pagesUrl" }
  Write-Host "  Logs                : $data"
  Write-Host '  Stop with           : ./stop-online.ps1'
  return
}

Write-Host 'Opening Cloudflare quick tunnel...' -ForegroundColor Cyan
$url = $null
# trycloudflare.com sometimes refuses a new quick tunnel for a while ("invalid UUID length: 0"),
# especially right after another one was created. Retry with growing pauses.
$attempts = 5
for ($attempt = 1; $attempt -le $attempts -and -not $url; $attempt++) {
  if ($attempt -gt 1) {
    $wait = 20 * ($attempt - 1)
    Write-Host "  Cloudflare refused the quick tunnel; retrying in $wait s (attempt $attempt of $attempts)..." -ForegroundColor Yellow
    Start-Sleep -Seconds $wait
  }
  Remove-Item $tunnelLog -ErrorAction SilentlyContinue
  $tunnel = Start-Hidden "`"$($cf.Source)`" tunnel --no-autoupdate --url http://127.0.0.1:$Port >> `"$tunnelLog`" 2>&1"
  $state.tunnel = $tunnel.Id; $state.tunnelStarted = $tunnel.StartTime.ToString('o')
  $state | ConvertTo-Json | Set-Content $pidFile -Encoding utf8
  for ($i = 0; $i -lt 60 -and -not $url; $i++) {
    Start-Sleep -Seconds 1
    $log = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
    if ($log -and $log -match 'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com') { $url = $Matches[0] }
    elseif ($tunnel.HasExited) { break }
  }
  if (-not $url -and -not $tunnel.HasExited) { taskkill /PID $tunnel.Id /T /F *> $null }
}
if (-not $url) {
  Get-Content $tunnelLog -Tail 20 -ErrorAction SilentlyContinue
  throw "Cloudflare did not hand out a quick tunnel. See $tunnelLog and try again in a few minutes."
}
$state.url = $url
$state | ConvertTo-Json | Set-Content $pidFile -Encoding utf8
Write-Host "  tunnel: $url" -ForegroundColor Green

Write-Host 'Waiting for the tunnel to answer...' -ForegroundColor Cyan
# Ask Cloudflare's DNS (1.1.1.1) directly. Asking the local resolver this early would make it
# cache "name not found" for the brand-new address, and then this PC could not open it for a while.
$hostName = ([uri]$url).Host
$reachable = $false
for ($i = 0; $i -lt 45 -and -not $reachable; $i++) {
  Start-Sleep -Seconds 2
  try {
    $ip = (Resolve-DnsName $hostName -Type A -Server 1.1.1.1 -ErrorAction Stop | Where-Object IPAddress | Select-Object -First 1).IPAddress
    if ($ip -and ((curl.exe -s --max-time 8 --resolve "${hostName}:443:$ip" "$url/api/health") -match '"ok":true')) { $reachable = $true }
  } catch {}
}
if ($reachable) { Write-Host '  reachable from the internet' -ForegroundColor Green }
else { Write-Warning 'The tunnel is up but not answering yet. New quick tunnels usually start working within a minute.' }

# Permanent address (set up once with setup-worker.ps1): point the workers.dev front door
# at this tunnel. Then the address the game uses never changes and nothing needs pushing.
$publicUrl = $url
if ((Test-Path $wrangler) -and $workerUrl) {
  Write-Host "Pointing the permanent address at the new tunnel..." -ForegroundColor Cyan
  # ORIGIN wins over the Workers VPC binding, and the old tunnel is gone, so a healthy answer
  # means the new deploy is serving.
  $live = (Update-FrontDoor @('--var', "ORIGIN:$url")) -and (Wait-Live 30)
  if ($live) { $publicUrl = $workerUrl; Write-Host "  permanent address is live: $workerUrl" -ForegroundColor Green }
  else { Write-Warning "The permanent address did not come up (see server\data\worker-deploy.log). Publishing the tunnel address instead." }
}

Publish-Address $publicUrl

Write-Host ''
Write-Host 'DECAY//PROTOCOL is online' -ForegroundColor Magenta
if ($publicUrl -ne $url) { Write-Host "  Permanent address   : $publicUrl" }
Write-Host "  Dynamic arena pages : $publicUrl/arena"
Write-Host "  Game on the server  : $publicUrl/"
if ($pagesUrl) { Write-Host "  Static game (Pages) : $pagesUrl" }
Write-Host "  Tunnel (changes)    : $url"
Write-Host "  Logs                : $data"
Write-Host '  Stop with           : ./stop-online.ps1'
