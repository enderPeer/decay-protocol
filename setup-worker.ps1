<#
.SYNOPSIS
  One-time setup of the permanent workers.dev address for DECAY//PROTOCOL.
  Run after logging in once with:  cd worker; .\node_modules\.bin\wrangler.cmd login
  1. creates the shared proxy secret (server/data/proxy-secret.txt)
  2. deploys the Worker in ./worker and stores its address (server/data/worker-url.txt)
  3. gives the Worker the secret
  4. restarts the server + tunnel through start-online.ps1, which binds the game to the permanent address
#>
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$data = Join-Path $root 'server\data'
$workerDir = Join-Path $root 'worker'
$wrangler = Join-Path $workerDir 'node_modules\.bin\wrangler.cmd'
New-Item -ItemType Directory -Force -Path $data | Out-Null
$env:WRANGLER_SEND_METRICS = 'false'

if (-not (Test-Path $wrangler)) {
  Write-Host 'Installing wrangler into worker/ ...' -ForegroundColor Cyan
  Push-Location $workerDir; try { npm install --no-fund --no-audit } finally { Pop-Location }
}

$secretFile = Join-Path $data 'proxy-secret.txt'
if (-not (Test-Path $secretFile)) {
  $bytes = [byte[]]::new(32)
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  Set-Content $secretFile -Value ([Convert]::ToHexString($bytes).ToLower()) -Encoding ascii -NoNewline
  Write-Host 'Created a new proxy secret.' -ForegroundColor Green
}

Push-Location $workerDir
try {
  Write-Host 'Deploying the Worker...' -ForegroundColor Cyan
  $out = & $wrangler deploy 2>&1 | Out-String
  $out | Set-Content (Join-Path $data 'worker-deploy.log') -Encoding utf8
  $m = [regex]::Match($out, 'https://decay-protocol\.[a-z0-9-]+\.workers\.dev')
  if ($LASTEXITCODE -ne 0 -or -not $m.Success) {
    Write-Host $out
    if ($out -match 'workers\.dev subdomain') {
      throw 'Your Cloudflare account needs a workers.dev subdomain first: open dash.cloudflare.com > Workers & Pages, pick a subdomain, then run this script again.'
    }
    throw 'The Worker deploy failed (output above). Are you logged in? Run: cd worker; .\node_modules\.bin\wrangler.cmd login'
  }
  $workerUrl = $m.Value
  Write-Host "  deployed: $workerUrl" -ForegroundColor Green

  # Hand the secret over as JSON so no stray newline ends up in it.
  $json = Join-Path $data 'secret-upload.json'
  @{ PROXY_SECRET = (Get-Content $secretFile -Raw).Trim() } | ConvertTo-Json | Set-Content $json -Encoding utf8
  try { & $wrangler secret bulk $json 2>&1 | Out-Null; if ($LASTEXITCODE -ne 0) { throw 'Could not store the proxy secret in the Worker.' } }
  finally { Remove-Item $json -ErrorAction SilentlyContinue }
  Write-Host '  proxy secret stored in the Worker' -ForegroundColor Green
} finally { Pop-Location }

Set-Content (Join-Path $data 'worker-url.txt') -Value $workerUrl -Encoding ascii -NoNewline
Write-Host 'Restarting the server and tunnel behind the permanent address...' -ForegroundColor Cyan
& (Join-Path $root 'start-online.ps1')
