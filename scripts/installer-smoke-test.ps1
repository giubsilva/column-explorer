# Installer test: install silently, start the app, uninstall silently, check what is left.
# CI only (.github/workflows/installer.yml). On a PC it would replace and then remove the
# installed app, so it refuses to run outside CI.
# Reasons: docs/decisions/0008-installer-test.md

param(
    [Parameter(Mandatory)] [string] $Installer
)

$ErrorActionPreference = 'Stop'
if ($env:CI -ne 'true') {
    throw 'This test installs and uninstalls Column Explorer. It runs in CI only.'
}

$name = 'Column Explorer'
$dir = Join-Path $env:LOCALAPPDATA $name
$exe = Join-Path $dir 'column-explorer.exe'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk"
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$failed = 0

function Test-Step([bool] $ok, [string] $what) {
    if ($ok) { Write-Host "ok    $what" } else { Write-Host "FAIL  $what"; $script:failed++ }
}

# The "Installed apps" entry, found by its name, not by a guessed registry key.
function Get-UninstallEntry {
    Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' |
        Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -eq $name }
}

function Wait-Until([scriptblock] $done, [int] $seconds) {
    $end = (Get-Date).AddSeconds($seconds)
    while (-not (& $done) -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 500 }
    & $done
}

Write-Host "== Before: $Installer ($([math]::Round((Get-Item $Installer).Length / 1MB, 2)) MB)"
Test-Step (-not (Test-Path $exe)) 'the app is not installed yet'

Write-Host '== Install'
$p = Start-Process $Installer -ArgumentList '/S' -Wait -PassThru
Test-Step ($p.ExitCode -eq 0) "the installer ends with exit code 0 (got $($p.ExitCode))"
Test-Step (Test-Path $exe) 'the app is installed'
Test-Step ($null -ne (Get-UninstallEntry)) 'Installed apps lists the app'
Test-Step (Test-Path $shortcut) 'the Start menu has a shortcut'

Write-Host '== Start'
$app = Start-Process $exe -PassThru
$null = Wait-Until { $app.Refresh(); $app.HasExited -or $app.MainWindowHandle -ne 0 } 30
Test-Step (-not $app.HasExited) 'the app is still running'
Test-Step ($app.MainWindowHandle -ne 0) 'the app shows its window'
Start-Sleep -Seconds 5
Test-Step (-not $app.HasExited) 'the app is still running 5 seconds later'
if (-not $app.HasExited) { Stop-Process -Id $app.Id }
Test-Step (Wait-Until { -not (Get-Process -Name 'column-explorer' -ErrorAction SilentlyContinue) } 20) 'the app stops'

Write-Host '== Uninstall'
Start-Process (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait | Out-Null
# The NSIS uninstaller copies itself to %TEMP% and returns at once: wait for its work.
Test-Step (Wait-Until { -not (Test-Path $exe) } 60) 'the app exe is removed'
Test-Step (Wait-Until { $null -eq (Get-UninstallEntry) } 30) 'Installed apps no longer lists the app'
Test-Step (-not (Test-Path $shortcut)) 'the Start menu shortcut is removed'
$run = Get-ItemProperty $runKey -Name $name -ErrorAction SilentlyContinue
Test-Step ($null -eq $run) 'there is no sign-in entry'
& "$env:SystemRoot\System32\schtasks.exe" /Query /TN 'Column Explorer Search' *> $null
Test-Step ($LASTEXITCODE -ne 0) 'there is no search helper task'

# Data the app made while it ran stays, as in other apps. Show it for the log.
if (Test-Path $dir) {
    Write-Host "== Left in $dir (app data):"
    Get-ChildItem $dir -Recurse -Force | ForEach-Object { Write-Host "  $($_.FullName.Substring($dir.Length + 1))" }
}

if ($failed) { throw "$failed check(s) failed." }
Write-Host '== All checks passed.'
# schtasks above ends with 1 when the task is gone (the good case). GitHub Actions would
# report that last exit code as a failure, so end with 0 on purpose.
exit 0
