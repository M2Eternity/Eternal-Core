# Core 4.0.1: starts the built Core once, the way an update does, and fails the build when that start would end in a
# false rollback. Why: 4.0.0 read its folders before they were set, so a whole run of it used a throwaway folder in Temp;
# it never saw the update's record, never said it started, and the version before it was put back over a working Core.
#
# On a build machine only (it writes to this account's %LOCALAPPDATA%\Aster): the app's own files are taken out of the
# MSI, an update's record is written the way the version before writes it, that version's watcher is started, then Core.
# Core has to say it started in the real folder, and nothing may appear in Temp\aster-paths-*.
param(
  [Parameter(Mandatory)][string]$Msi,
  [Parameter(Mandatory)][string]$Version,
  # rollback.rs whose watcher looks on: the version he updates from. Empty: the one in this checkout.
  [string]$WatcherFrom = '',
  [int]$Seconds = 180
)
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'start_check.ps1 is for build machines: it writes to this account''s own Core folder.' }
$work = Join-Path $env:RUNNER_TEMP ('start-check-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force "$work\temp" | Out-Null
$unpack = Start-Process msiexec.exe -ArgumentList '/a', "`"$((Resolve-Path $Msi).Path)`"", '/qn', "TARGETDIR=`"$work\app`"" -Wait -PassThru
if ($unpack.ExitCode -ne 0) { throw "the MSI didn't unpack ($($unpack.ExitCode))" }
# The app is by far the largest program in it that isn't a tool it carries; its own name is Core.exe or aster.exe.
$exe = (Get-ChildItem "$work\app" -Recurse -Filter *.exe | Where-Object { $_.Name -in 'Core.exe', 'aster.exe' } | Select-Object -First 1).FullName
if (-not $exe) { Get-ChildItem "$work\app" -Recurse -Filter *.exe | ForEach-Object { Write-Host $_.FullName }; throw "the app isn't in the MSI" }

$root = Join-Path $env:LOCALAPPDATA 'Aster'
$folder = Join-Path $root 'Cache\Core Rollback'
$log = Join-Path $root 'Logs\aster.log'
New-Item -ItemType Directory -Force $folder, (Split-Path $log) | Out-Null
$started = Join-Path $folder "started-$Version.ok"
$record = Join-Path $folder 'update.json'
$result = Join-Path $folder 'rollback-result.txt'
Remove-Item $started, $result -ErrorAction SilentlyContinue
# Stands in for the kept setup of the version before; where.exe changes nothing when a failing check runs it.
$setup = Join-Path $work 'previous-setup.exe'
Copy-Item "$env:WINDIR\System32\where.exe" $setup
[IO.File]::WriteAllText($record, (@{ from = '0.0.1'; to = $Version; setup = $setup; starts = 0; state = 'pending'; at = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() } | ConvertTo-Json))

if (-not $WatcherFrom) { $WatcherFrom = Join-Path $PSScriptRoot '..\..\src-tauri\src\eternal\rollback.rs' }
$source = [IO.File]::ReadAllText((Resolve-Path $WatcherFrom).Path)
if ($source -notmatch '(?s)const WATCHER: &str = r#"(.*?)"#;') { throw 'no watcher in rollback.rs' }
$script = Join-Path $work 'watch.ps1'
[IO.File]::WriteAllText($script, $Matches[1])

$env:TEMP = "$work\temp"; $env:TMP = "$work\temp"
$q = { param($text) '"' + $text + '"' }
$arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (& $q $script), '-OldPid', '0', '-Started', (& $q $started), '-Setup', (& $q $setup),
  '-Progress', 'eA==', '-Exe', (& $q $exe), '-Mode', '--desktop-mode', '-Result', (& $q $result), '-Seconds', $Seconds,
  '-PidFile', (& $q (Join-Path $folder "core-$Version.pid")), '-Log', (& $q $log), '-Record', (& $q $record), '-OnlyWhile', 'pending')
if ($source -match '\$To\b') { $arguments += @('-To', $Version) }
$watcher = Start-Process powershell.exe -ArgumentList $arguments -PassThru -WindowStyle Hidden
$core = Start-Process $exe -ArgumentList '--desktop-mode' -PassThru
$clock = [Diagnostics.Stopwatch]::StartNew()
while (-not $watcher.HasExited -and $clock.Elapsed.TotalSeconds -lt $Seconds + 90) { Start-Sleep -Seconds 2 }
$took = [int]$clock.Elapsed.TotalSeconds
$alive = -not $core.HasExited
Get-Process | Where-Object { $_.Path -and $_.Path -eq $exe } | Stop-Process -Force -ErrorAction SilentlyContinue
if (-not $watcher.HasExited) { $watcher | Stop-Process -Force }

$faults = @()
$throwaway = @(Get-ChildItem "$work\temp" -Directory -Filter 'aster-paths-*')
if ($throwaway) { $faults += "Core read its folders before they were set: $($throwaway.Name -join ', ') in Temp holds $((Get-ChildItem $throwaway[0].FullName).Name -join ', ')" }
if (-not (Test-Path $started)) { $faults += 'Core never said it started where the version before looks' }
$state = (Get-Content $record -Raw | ConvertFrom-Json).state
if ($state -ne 'confirmed') { $faults += "the update's record says '$state', not 'confirmed'" }
if (Test-Path $result) { $faults += "the watcher tried to put the version before back: '$((Get-Content $result -Raw).Trim())'" }
if ((Get-Content $log -Raw) -match 'folders were read before they were set[^\r\n]*') { $faults += "aster.log: $($Matches[0])" }
Write-Host "Core $Version, watched $took s, running at the end: $alive. aster.log's first lines and the update's:"
Get-Content $log | Select-Object -First 25 | Write-Host
Get-Content $log | Select-String 'core:update|before they were set|PANIC' | Select-Object -Last 30 | ForEach-Object { $_.Line } | Write-Host
if ($faults) { $faults | ForEach-Object { Write-Host "::error::$_" }; throw "Core $Version didn't pass the start check" }
Write-Host "Core $Version says it started in its own folder, and the watcher of the version before let it be."
