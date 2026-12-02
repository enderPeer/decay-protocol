<#
.SYNOPSIS
  Stops the arena server and Cloudflare tunnel started by start-online.ps1.
  Only stops the exact processes it started (checked by process id and start time).
#>
param([switch]$Quiet)
$pidFile = Join-Path $PSScriptRoot 'server\data\pids.json'
if (-not (Test-Path $pidFile)) { if (-not $Quiet) { Write-Host 'Nothing is running.' }; return }
$state = Get-Content $pidFile -Raw | ConvertFrom-Json
foreach ($entry in @(@($state.tunnel, $state.tunnelStarted), @($state.server, $state.serverStarted))) {
  $procId, $started = $entry
  if (-not $procId) { continue }
  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  # Skip if that id now belongs to some other process (e.g. after a reboot).
  if ($proc -and $started -and ([datetime]$started - $proc.StartTime).Duration().TotalSeconds -lt 2) {
    taskkill /PID $procId /T /F *> $null
  }
}
Remove-Item $pidFile -ErrorAction SilentlyContinue
if (-not $Quiet) { Write-Host 'Arena server and tunnel stopped.' -ForegroundColor Yellow }
