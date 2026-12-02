<#
.SYNOPSIS
  Starts DECAY//PROTOCOL online automatically when you log in to Windows.
  Adds a scheduled task for your user (no admin rights) that runs start-online.ps1
  30 seconds after logon. Output goes to server\data\autostart.log.
.EXAMPLE
  ./autostart.ps1          # install (or update) the task
  ./autostart.ps1 -Remove  # remove it again
#>
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'DECAY-PROTOCOL online'
if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Autostart removed ('$name')." -ForegroundColor Yellow
  return
}
$pwsh = (Get-Command pwsh -ErrorAction Stop).Source
$script = Join-Path $PSScriptRoot 'start-online.ps1'
$log = Join-Path $PSScriptRoot 'server\data\autostart.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute $pwsh -WorkingDirectory $PSScriptRoot `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"& '$script' *> '$log'`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$trigger.Delay = 'PT30S'   # give the network a moment after logon
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description 'Starts the DECAY//PROTOCOL arena server and Cloudflare tunnel after logon.' -Force | Out-Null
Write-Host "Autostart installed: '$name' runs start-online.ps1 30 s after you log in." -ForegroundColor Green
Write-Host "Log: $log   Remove with: ./autostart.ps1 -Remove"
