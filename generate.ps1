$ErrorActionPreference = 'Stop'
$runtimeInfo = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\selected-framework'
$python = 'python'
if (Test-Path -LiteralPath $runtimeInfo) {
    $runtimePath = (Get-Content -LiteralPath $runtimeInfo -Raw).Trim()
    $candidate = Join-Path $runtimePath 'dependencies\python\python.exe'
    if (Test-Path -LiteralPath $candidate) {
        $python = $candidate
    }
}
& $python -B (Join-Path $PSScriptRoot 'tools\generate.py') @args
if ($LASTEXITCODE -ne 0) { throw "Gallery generation failed ($LASTEXITCODE)" }
