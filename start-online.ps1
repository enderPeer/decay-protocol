<#
.SYNOPSIS
  Puts the DECAY//PROTOCOL arena online.
  1. starts the Node arena server on 127.0.0.1
  2. opens a Cloudflare quick tunnel to it (random https://*.trycloudflare.com address)
  3. publishes that address in online.json and pushes it, so the GitHub Pages copy of the game finds the server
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

Write-Host 'Starting arena server...' -ForegroundColor Cyan
Remove-Item $tunnelLog -ErrorAction SilentlyContinue
$env:PORT = "$Port"
$server = Start-Hidden "`"$($node.Source)`" `"$root\server\server.js`" >> `"$serverLog`" 2>&1"
$health = $null
for ($i = 0; $i -lt 40 -and -not $health; $i++) {
  Start-Sleep -Milliseconds 500
  try { $health = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2 } catch {}
}
if (-not $health) {
  Get-Content $serverLog -Tail 20 -ErrorAction SilentlyContinue
  throw "The arena server did not start. See $serverLog"
}
Write-Host ("  server ok: {0} programs, {1} games played" -f $health.programs, $health.games) -ForegroundColor Green

Write-Host 'Opening Cloudflare quick tunnel...' -ForegroundColor Cyan
$state = [ordered]@{
  server = $server.Id; serverStarted = $server.StartTime.ToString('o')
  tunnel = $null; tunnelStarted = $null; port = $Port; url = $null
}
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

# Publish the address so the static GitHub Pages copy of the game can find the server.
[ordered]@{ arena = $url; updated = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content (Join-Path $root 'online.json') -Encoding utf8
$pagesUrl = $null
$remote = git -C $root remote get-url origin 2>$null
if ($remote -match 'github\.com[:/]([^/]+)/([^/]+?)(\.git)?$') { $pagesUrl = "https://$($Matches[1].ToLower()).github.io/$($Matches[2])/" }
if ($NoPublish) {
  Write-Host 'Skipped publishing (-NoPublish).' -ForegroundColor Yellow
} elseif (-not $remote) {
  Write-Warning 'No git remote "origin" yet, so the address was not published.'
} else {
  Write-Host 'Publishing the address to GitHub Pages...' -ForegroundColor Cyan
  git -C $root add online.json
  git -C $root commit --quiet -m "Arena online at $url" | Out-Null
  git -C $root push --quiet
  if ($LASTEXITCODE -ne 0) { Write-Warning 'git push failed; the static page still points to the previous address.' }
  else { Write-Host '  pushed' -ForegroundColor Green }
}

Write-Host ''
Write-Host 'DECAY//PROTOCOL is online' -ForegroundColor Magenta
Write-Host "  Dynamic arena pages : $url/arena"
Write-Host "  Game on the server  : $url/"
if ($pagesUrl) { Write-Host "  Static game (Pages) : $pagesUrl   (sees the new address after Pages rebuilds, about a minute)" }
Write-Host "  Logs                : $data"
Write-Host '  Stop with           : ./stop-online.ps1'
