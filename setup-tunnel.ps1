<#
.SYNOPSIS
  One-time setup: a fixed Cloudflare Tunnel for the arena server, reached by the workers.dev
  front door through Workers VPC. Afterwards start-online.ps1 runs that tunnel with a stored
  token: no quick tunnel, no rate limits on new tunnels, no Worker redeploy on every start, and
  no public tunnel address (only the Worker can reach the server).
  Safe to run again: it reuses the tunnel and the VPC service if they exist.
.NOTES
  Needs wrangler logged in (worker/, see setup-worker.ps1), cloudflared 2025.7 or newer, and
  outbound UDP 7844 (the tunnel must use QUIC for Workers VPC). Workers VPC is free while in beta.
  The tunnel token is saved to server/data/tunnel-token.txt, which is never committed.
.EXAMPLE
  ./setup-tunnel.ps1
#>
param([string]$Name = 'decay-protocol', [string]$Service = 'decay-arena', [int]$Port = 8787)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$data = Join-Path $root 'server\data'
New-Item -ItemType Directory -Force -Path $data | Out-Null
$workerDir = Join-Path $root 'worker'
$wrangler = Join-Path $workerDir 'node_modules\.bin\wrangler.cmd'
if (-not (Test-Path $wrangler)) { throw 'wrangler is missing: run "npm install" in worker/ first.' }
$env:WRANGLER_SEND_METRICS = 'false'
$uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
function Invoke-Wrangler([string[]]$WranglerArgs) {
  Push-Location $workerDir
  try { $out = (& $wrangler @WranglerArgs 2>&1 | Out-String); [pscustomobject]@{ ok = ($LASTEXITCODE -eq 0); out = $out } }
  finally { Pop-Location }
}

# 1. The tunnel (remotely managed, so it needs no local config file).
Write-Host "Tunnel '$Name'..." -ForegroundColor Cyan
$info = Invoke-Wrangler @('tunnel', 'info', $Name)
if ($info.ok -and $info.out -match "ID:\s*($uuid)") {
  $tunnelId = $Matches[1]
  Write-Host "  exists: $tunnelId"
} else {
  $created = Invoke-Wrangler @('tunnel', 'create', $Name)
  if (-not $created.ok -or $created.out -notmatch "($uuid)") {
    Write-Host $created.out
    throw 'Could not create the tunnel. If Cloudflare answered 503, its tunnel service is busy: try again later.'
  }
  $tunnelId = $Matches[1]
  Write-Host "  created: $tunnelId" -ForegroundColor Green
}

# 2. Its token. Same API call wrangler's "tunnel run" makes, with the login wrangler just refreshed.
#    It is saved only once the VPC service is right, so a failure below leaves the old setup working.
Write-Host 'Fetching the tunnel token...' -ForegroundColor Cyan
$who = Invoke-Wrangler @('whoami')
if ($who.out -notmatch '\b([0-9a-f]{32})\b') { throw 'Could not read the Cloudflare account id from "wrangler whoami".' }
$account = $Matches[1]
$config = Join-Path $env:APPDATA 'xdg.config\.wrangler\config\default.toml'
$login = (Select-String -Path $config -Pattern '^oauth_token\s*=\s*"([^"]+)"' -ErrorAction SilentlyContinue | Select-Object -First 1)
if (-not $login) { throw "No wrangler login found in $config. Log in first: worker\node_modules\.bin\wrangler.cmd login" }
$reply = Invoke-RestMethod -Uri "https://api.cloudflare.com/client/v4/accounts/$account/cfd_tunnel/$tunnelId/token" `
  -Headers @{ Authorization = "Bearer $($login.Matches[0].Groups[1].Value)" }
if (-not $reply.success -or -not $reply.result) { throw 'Cloudflare did not return a tunnel token.' }
$token = [string]$reply.result
Write-Host '  received'

# 3. The VPC service: where the tunnel delivers the Worker's requests (the arena server on this PC).
Write-Host "VPC service '$Service'..." -ForegroundColor Cyan
$list = Invoke-Wrangler @('vpc', 'service', 'list')
if (-not $list.ok) { Write-Host $list.out; throw 'Could not list the VPC services.' }
# One table row per service: id, name, type, ports, host, the tunnel's first 8 characters + "...".
# The pattern does not rely on the table's line characters, which a non-UTF-8 console garbles.
$serviceId = $null; $current = $false
foreach ($line in ($list.out -split "`n")) {
  if ($line -match "($uuid)\s+\S+\s+(\S+)\s.*?\b([0-9a-f]{8})\.\.\." -and $Matches[2] -eq $Service) {
    $serviceId = $Matches[1]
    $current = ($Matches[3] -eq $tunnelId.Substring(0, 8)) -and ($line -match "HTTP:$Port\b") -and ($line -match '\b127\.0\.0\.1\b')
    if ($current) { break }
  }
}
$where = @('--type', 'http', '--tunnel-id', $tunnelId, '--ipv4', '127.0.0.1', '--http-port', "$Port")
if ($current) { Write-Host "  exists: $serviceId" }
elseif ($serviceId) {
  # Same name, but it still leads to another tunnel or port (an older setup): point it here.
  $moved = Invoke-Wrangler (@('vpc', 'service', 'update', $serviceId, '--name', $Service) + $where)
  if (-not $moved.ok) { Write-Host $moved.out; throw "Could not point the VPC service '$Service' at this tunnel." }
  Write-Host "  pointed at this tunnel: $serviceId" -ForegroundColor Green
} else {
  $made = Invoke-Wrangler (@('vpc', 'service', 'create', $Service) + $where)
  $ids = [regex]::Matches($made.out, $uuid) | ForEach-Object Value | Where-Object { $_ -ne $tunnelId }
  if (-not $made.ok -or -not $ids) { Write-Host $made.out; throw 'Could not create the VPC service.' }
  $serviceId = @($ids)[0]
  Write-Host "  created: $serviceId" -ForegroundColor Green
}

$tokenFile = Join-Path $data 'tunnel-token.txt'
Set-Content -Path $tokenFile -Value $token -NoNewline -Encoding ascii
Write-Host "Tunnel token saved to $tokenFile (not committed)" -ForegroundColor Green

# 4. Bind the Worker to it and deploy once. From now on starting the server needs no redeploy.
$toml = Join-Path $workerDir 'wrangler.toml'
$text = (Get-Content $toml -Raw).TrimEnd()
$block = "[[vpc_services]]`nbinding = `"ORIGIN_VPC`"`nservice_id = `"$serviceId`""
if ($text -match '(?ms)^\[\[vpc_services\]\].*?(?=^\[|\z)') { $text = $text.Replace($Matches[0].TrimEnd(), $block) }
else { $text = "$text`n`n# The fixed tunnel (setup-tunnel.ps1): requests reach the arena server through Workers VPC.`n$block" }
Set-Content -Path $toml -Value "$text`n" -NoNewline -Encoding utf8
Write-Host 'Deploying the front door with the VPC binding...' -ForegroundColor Cyan
$deploy = Invoke-Wrangler @('deploy')
$deploy.out | Set-Content (Join-Path $data 'worker-deploy.log')
if (-not $deploy.ok) { Write-Host $deploy.out; throw 'The Worker deploy failed (see server\data\worker-deploy.log).' }
Write-Host '  deployed' -ForegroundColor Green
Write-Host ''
Write-Host 'Fixed tunnel ready. Start everything with ./start-online.ps1' -ForegroundColor Magenta
