# Only run inside disposable GitHub-hosted Windows runners.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$IsWindows -or $env:GITHUB_ACTIONS -ne 'true') {
    throw "The installation test requires a hosted Windows runner."
}
$setup = (Resolve-Path 'artifacts/release/MoriTiles-Setup.exe').Path
$dir = Join-Path $env:LOCALAPPDATA 'Programs/MoriTiles'
$exe = Join-Path $dir 'MoriTiles.exe'
$root = Join-Path $env:LOCALAPPDATA 'MoriTiles'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
function Assert-LoginItem([bool]$Enabled) {
    $entry = (Get-Item -LiteralPath $runKey).GetValue('MoriTiles')
    if ($Enabled -and $entry -ne ('"' + $exe + '" --login')) { throw 'Missing or incorrect login command' }
    if (!$Enabled -and $null -ne $entry) { throw 'Unexpected login command' }
}
if ((Test-Path -LiteralPath $dir) -or (Test-Path -LiteralPath $root)) { throw "Expected a clean VM" }
function Invoke-SetupTest([string]$File) {
    $process = Start-Process -FilePath $File -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
    if ($process.ExitCode -ne 0) { throw "Setup failed: $($process.ExitCode)" }
}
Invoke-SetupTest $setup
if (!(Test-Path -LiteralPath $exe)) { throw 'Missing installation' }
Assert-LoginItem $true
node scripts/smoke.mjs $exe
if ($LASTEXITCODE) { throw 'Installed application smoke test failed' }
node --import tsx scripts/seed.mjs
if ($LASTEXITCODE) { throw 'Cannot prepare upgrade fixture' }
Remove-ItemProperty -LiteralPath $runKey -Name MoriTiles
Invoke-SetupTest $setup
Assert-LoginItem $false
node --import tsx scripts/seed.mjs verify
if ($LASTEXITCODE) { throw 'Repair changed local data' }
Set-ItemProperty -LiteralPath $runKey -Name MoriTiles -Value ('"' + $exe + '" --login')
Invoke-SetupTest (Join-Path $dir 'Uninstall MoriTiles.exe')
Assert-LoginItem $false
node --import tsx scripts/seed.mjs verify
if ($LASTEXITCODE) { throw 'Uninstall changed local data' }
Invoke-SetupTest $setup
Assert-LoginItem $true
node --import tsx scripts/seed.mjs verify
if ($LASTEXITCODE) { throw 'Reinstall changed local data' }
