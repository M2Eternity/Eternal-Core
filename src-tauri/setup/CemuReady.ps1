function Install-AsterCemuReady([string]$SourceRoot, [string]$WorkRoot) {
    $pinPath = Join-Path $SourceRoot 'src-tauri/cemu-ready-resource.json'
    $pin = Get-Content -LiteralPath $pinPath -Raw | ConvertFrom-Json
    $candidateRoot = Join-Path $WorkRoot 'qa/aster-full-audit/cemu-2.6-frame-ready'
    $compiled = Join-Path $candidateRoot 'build-stage/source/bin/Cemu_release.exe'
    $license = Join-Path $candidateRoot 'build-stage/source/LICENSE.txt'
    $patch = Join-Path $candidateRoot 'cemu-2.6-guest-tv-frame.patch'

    # The folder it was compiled in is needed only to prepare it again. Without it, what was prepared is used as it is, after
    # the same checks.
    $prepared = Join-Path $WorkRoot ("package-resources/CemuReady-$($pin.version)")
    if (!(Test-Path -LiteralPath $compiled -PathType Leaf)) {
        foreach ($record in @($pin.candidate, $pin.license, $pin.patch, $pin.notices)) {
            $file = Get-Item -LiteralPath (Join-Path $prepared $record.filename) -ErrorAction Stop
            if ($file.PSIsContainer -or $record.sha256 -cnotmatch '^[a-f0-9]{64}$' -or $file.Length -ne $record.size -or
                (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ine $record.sha256) {
                throw "Incorrect prepared Cemu resource: $($record.filename)"
            }
        }
        $allowed = @($pin.candidate.filename, $pin.license.filename, $pin.patch.filename, $pin.notices.filename, 'NOTICE.txt')
        if (Get-ChildItem -LiteralPath $prepared -Force | Where-Object { $_.PSIsContainer -or $_.Name -cnotin $allowed }) {
            throw 'Unexpected files in the Cemu package staging folder'
        }
        Copy-Item -LiteralPath (Join-Path $SourceRoot 'src-tauri/resources/CemuReady-NOTICE.txt') -Destination (Join-Path $prepared 'NOTICE.txt') -Force
        return
    }

    $assets = @(
        @{ Source = $compiled; Record = $pin.candidate; Name = "Cemu-Aster-FrameReady-$($pin.version).exe" },
        @{ Source = $license; Record = $pin.license; Name = 'LICENSE.txt' },
        @{ Source = $patch; Record = $pin.patch; Name = 'cemu-2.6-guest-tv-frame.patch' }
    )
    foreach ($asset in $assets) {
        $file = Get-Item -LiteralPath $asset.Source -ErrorAction Stop
        $record = $asset.Record
        if ($file.PSIsContainer -or $record.filename -cne $asset.Name -or
            $record.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
            $file.Length -ne $record.size -or
            (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ine $record.sha256) {
            throw "Incorrect local Cemu resource: $($asset.Name)"
        }
    }

    $vendoredRoot = Join-Path $candidateRoot 'build-stage/source/dependencies'
    $vendoredNotices = foreach ($record in $pin.vendored_notices) {
        $noticePath = Join-Path $vendoredRoot $record.file
        $notice = Get-Item -LiteralPath $noticePath -ErrorAction Stop
        if ($notice.PSIsContainer -or $notice.Length -ne $record.size -or
            $record.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
            (Get-FileHash -LiteralPath $notice.FullName -Algorithm SHA256).Hash -ine $record.sha256) {
            throw "Incorrect vendored Cemu notice: $($record.component)"
        }
        "# $($record.component)"
        Get-Content -LiteralPath $notice.FullName -Raw
        ''
    }

    $package = Join-Path $WorkRoot ("package-resources/CemuReady-$($pin.version)")
    New-Item -ItemType Directory -Path $package -Force | Out-Null
    $allowed = @($assets.Name) + @('NOTICE.txt', 'Third-Party-Notices.txt')
    if (Get-ChildItem -LiteralPath $package -Force | Where-Object { $_.PSIsContainer -or $_.Name -cnotin $allowed }) {
        throw 'Unexpected files in the Cemu package staging folder'
    }
    foreach ($asset in $assets) {
        $destination = Join-Path $package $asset.Name
        if (!(Test-Path -LiteralPath $destination -PathType Leaf) -or
            (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ine $asset.Record.sha256) {
            Copy-Item -LiteralPath $asset.Source -Destination $destination -Force
        }
        if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ine $asset.Record.sha256) {
            throw "Incorrect staged Cemu resource: $($asset.Name)"
        }
    }
    Copy-Item -LiteralPath (Join-Path $SourceRoot 'src-tauri/resources/CemuReady-NOTICE.txt') -Destination (Join-Path $package 'NOTICE.txt') -Force

    $configuration = Join-Path $candidateRoot 'build-stage'
    $triplet = Join-Path $configuration 'vcpkg-installed/aster-cemu-x64-windows-static/share'
    $dependencyNotices = Get-ChildItem -LiteralPath $triplet -Directory -ErrorAction Stop | Sort-Object Name |
        ForEach-Object {
            $notice = Join-Path $_.FullName 'copyright'
            if (Test-Path -LiteralPath $notice -PathType Leaf) {
                "# $($_.Name)"
                Get-Content -LiteralPath $notice -Raw
                ''
            }
        }
    if (!$dependencyNotices) { throw 'The verified Cemu build has no dependency notices' }
    (@($vendoredNotices) + @($dependencyNotices)) | Set-Content -LiteralPath (Join-Path $package 'Third-Party-Notices.txt') -Encoding utf8
}
