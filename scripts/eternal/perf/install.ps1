# Throwaway: installs each version's MSI for real, writes its size and files, keeps a copy in $Work\A and $Work\B.
param([string]$Work)
$ErrorActionPreference = 'Stop'
foreach ($v in 'A','B') {
  $msi = Get-ChildItem "$Work\dl\$v" -Recurse -Filter *.msi | Select-Object -First 1
  $before = @(Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*, HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue | % PSChildName)
  $t = Measure-Command { $p = Start-Process msiexec -ArgumentList "/i `"$($msi.FullName)`" /qn /norestart /l*v `"$Work\out\msi-$v.log`"" -Wait -PassThru }
  Write-Host "$v $($msi.Name) exit $($p.ExitCode) in $($t.TotalSeconds) s"
  if ($p.ExitCode -notin 0,3010) { Get-Content "$Work\out\msi-$v.log" -Tail 60; throw 'install failed' }
  Get-ItemProperty HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*, HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\* -ErrorAction SilentlyContinue | ? { $_.PSChildName -notin $before } | Format-List DisplayName, DisplayVersion, InstallLocation, EstimatedSize
  $exe = Get-ChildItem 'C:\Program Files','C:\Program Files (x86)',"$env:LOCALAPPDATA" -Recurse -Filter aster.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if (!$exe) { throw 'aster.exe not found' }
  $dir = $exe.DirectoryName; Write-Host "installed in $dir"
  Get-Process aster -ErrorAction SilentlyContinue | Stop-Process -Force
  $files = Get-ChildItem $dir -Recurse -File | % { [pscustomobject]@{ path = $_.FullName.Substring($dir.Length + 1); size = $_.Length } }
  @{ version = $v; msi = $msi.Name; msi_size = $msi.Length; dir = $dir; install_s = $t.TotalSeconds; files = $files } | ConvertTo-Json -Depth 4 | Set-Content "$Work\out\installed-$v.json"
  Copy-Item $dir "$Work\$v" -Recurse
  $p = Start-Process msiexec -ArgumentList "/x `"$($msi.FullName)`" /qn /norestart" -Wait -PassThru; Write-Host "uninstall $($p.ExitCode)"
}
