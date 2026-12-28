# Only run inside disposable GitHub-hosted Windows runners.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$IsWindows -or $env:GITHUB_ACTIONS -ne 'true') {
    throw "The installation test requires a hosted Windows runner."
}
$setup = (Resolve-Path 'artifacts/release/MoriTiles-Setup.exe').Path
$dir = Join-Path $env:LOCALAPPDATA 'Programs/MoriTiles'
$exe = Join-Path $dir 'MoriTiles.exe'
$root = Join-Path $env:LOCALAPPDATA 'MoriTiles'
if ((Test-Path -LiteralPath $dir) -or (Test-Path -LiteralPath $root)) { throw "Expected a clean VM" }
function Invoke-SetupTest([string]$File) {
    $process = Start-Process -FilePath $File -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
    if ($process.ExitCode -ne 0) { throw "Setup failed: $($process.ExitCode)" }
}
Invoke-SetupTest $setup
if (!(Test-Path -LiteralPath $exe)) { throw 'Missing installation' }
node scripts/smoke.mjs $exe
if ($LASTEXITCODE) { throw 'Installed application smoke test failed' }
node --import tsx scripts/seed.mjs
if ($LASTEXITCODE) { throw 'Cannot prepare upgrade fixture' }
Invoke-SetupTest $setup
node --import tsx scripts/seed.mjs verify
if ($LASTEXITCODE) { throw 'Repair changed local data' }
Invoke-SetupTest (Join-Path $dir 'Uninstall MoriTiles.exe')
node --import tsx scripts/seed.mjs verify
if ($LASTEXITCODE) { throw 'Uninstall changed local data' }
Invoke-SetupTest $setup
node --import tsx scripts/seed.mjs verify
if ($LASTEXITCODE) { throw 'Reinstall changed local data' }
