[CmdletBinding()]
param(
    [switch]$Open,
    [switch]$Check,
    [switch]$RequirePasskey,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$oldOpenssl = $env:BUSINESSOS_LOCAL_OPENSSL
Push-Location -LiteralPath $repo
try {
    $nodeVersion = & node --version
    if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v22\.(?:1[3-9]|[2-9][0-9])\.') {
        throw 'Use Node.js 22.13 or later in the Node 22 series.'
    }
    Get-Command pnpm.cmd, docker -ErrorAction Stop | Out-Null
    if (-not (Test-Path -LiteralPath 'node_modules/.pnpm')) {
        & pnpm.cmd install --frozen-lockfile
        if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    }
    $openssl = Get-Command openssl.exe -ErrorAction SilentlyContinue
    if (-not $oldOpenssl) {
        $env:BUSINESSOS_LOCAL_OPENSSL = if ($openssl) { $openssl.Source } else {
            Join-Path $env:ProgramFiles 'Git/usr/bin/openssl.exe'
        }
    }
    if (-not (Test-Path -LiteralPath $env:BUSINESSOS_LOCAL_OPENSSL -PathType Leaf)) {
        throw 'Install Git for Windows or set BUSINESSOS_LOCAL_OPENSSL to the full OpenSSL executable path.'
    }
    if (-not $SkipBuild) {
        & pnpm.cmd exec turbo run build --filter=@businessos/api --filter=@businessos/business-web
        if ($LASTEXITCODE -ne 0) { throw 'BusinessOS build failed.' }
    }
    if (-not (Test-Path -LiteralPath 'apps/api/dist/workspaces/synthetic.js') -or
        -not (Test-Path -LiteralPath 'apps/business-web/.next/BUILD_ID')) {
        throw 'Build output is missing. Run the launcher without -SkipBuild.'
    }

    $desktopState = & docker desktop status --format json
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Desktop is required. Start Docker Desktop with Linux containers enabled.'
    }
    if (($desktopState | ConvertFrom-Json).Status -ne 'running') {
        & docker desktop start
        if ($LASTEXITCODE -ne 0) { throw 'Could not start Docker Desktop.' }
    }
    $arguments = @('scripts/local/session.mjs')
    if ($Open) { $arguments += '--open' }
    if ($Check) { $arguments += '--check' }
    if ($RequirePasskey) { $arguments += '--require-passkey' }
    & node @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Local BusinessOS stopped with an error. See the output above.' }
} finally {
    $env:BUSINESSOS_LOCAL_OPENSSL = $oldOpenssl
    Pop-Location
}
