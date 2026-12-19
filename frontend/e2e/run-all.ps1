#requires -Version 5.1
# Run every frontend/e2e/*.mjs once against a Vite dev server on :5174 (started and stopped here).
# Backend and user data are not needed - each script mocks /api or uses its own harness page.
#
#   powershell -File frontend/e2e/run-all.ps1                 # all scripts
#   powershell -File frontend/e2e/run-all.ps1 -Only gantt,md-editor
#
# Screenshots go to frontend/e2e-out (gitignored). gantt only takes a screenshot (PASS 0 is normal - look at the png).
param([string[]]$Only)
$ErrorActionPreference = 'Continue'
$fe = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $fe 'e2e-out'
$port = 5174
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { "port $port is busy - stop the other server first"; exit 1 }
$log = Join-Path $env:TEMP ('atlas-e2e-vite-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$vite = Start-Process 'cmd.exe' -ArgumentList '/d', '/c', "npx vite --port $port --strictPort" -WorkingDirectory $fe -PassThru -WindowStyle Hidden -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
$failed = 0
try {
    $up = $false
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep 1; if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) { $up = $true; break } }
    if (-not $up) { 'vite did not start'; Get-Content "$log.err" -Tail 20; exit 1 }
    $files = Get-ChildItem $PSScriptRoot -Filter *.mjs | Sort-Object Name
    if ($Only) {
        # -File passes "a,b" as one string - split it.
        $names = @($Only | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
        $files = @($files | Where-Object { $names -contains $_.BaseName })
        if ($files.Count -ne $names.Count) { "unknown script name in: $($names -join ', ')"; exit 1 }
    }
    foreach ($f in $files) {
        $r = & node $f.FullName $outDir "http://localhost:$port" 2>&1 | ForEach-Object { "$_" }
        $code = $LASTEXITCODE
        $pass = @($r | Where-Object { $_ -match '^PASS' }).Count
        $fail = @($r | Where-Object { $_ -match '^FAIL' })
        "== $($f.BaseName): PASS $pass / FAIL $($fail.Count) (exit $code)"
        $fail | ForEach-Object { "   $_" }
        if ($code -ne 0) { $failed++; if ($fail.Count -eq 0) { $r | Select-Object -Last 8 | ForEach-Object { "   ! $_" } } }
    }
}
finally {
    & taskkill.exe /PID $vite.Id /T /F 2>$null | Out-Null
    Remove-Item "$log.out", "$log.err" -ErrorAction SilentlyContinue
}
if ($failed) { "$failed script(s) failed"; exit 1 } else { 'all e2e scripts passed' }
