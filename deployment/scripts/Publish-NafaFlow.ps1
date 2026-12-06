#requires -Version 5.1
<#
.SYNOPSIS
  Builds the deployable package: API (dotnet publish) + built frontend in wwwroot + database scripts + manifest.
.DESCRIPTION
  Output layout (under -OutputPath):
    app\        the IIS site content (NafaFlow.API.dll, web.config, wwwroot\index.html + assets)
    database\   schema scripts and Apply-Database.ps1
    scripts\    Install-NafaFlow.ps1
    manifest.json   commit, branch, build time, SDK version, file hashes
  The script fails (no package is produced) when the frontend build is missing index.html or assets.
.EXAMPLE
  ./deployment/scripts/Publish-NafaFlow.ps1                        # builds ./frontend with npm, then publishes
  ./deployment/scripts/Publish-NafaFlow.ps1 -FrontendDist C:\build\dist   # use an already built frontend
#>
[CmdletBinding()]
param(
    [string]$OutputPath,
    [string]$FrontendPath,
    [string]$FrontendDist,
    [string]$Configuration = 'Release',
    [string]$RuntimeIdentifier = 'win-x64'
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $OutputPath) { $OutputPath = Join-Path $repo 'deployment\artifacts\package' }
if (-not $FrontendPath) { $FrontendPath = Join-Path $repo 'frontend' }

function Invoke-Step([string]$What, [scriptblock]$Block) {
    Write-Host "==> $What"
    # Native tools (npm) write warnings to stderr; with 'Stop' and redirected output PowerShell 5.1 would abort on them.
    # The exit code alone decides success.
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $global:LASTEXITCODE = 0
    try { & $Block } finally { $ErrorActionPreference = $previous }
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)." }
}

# 1. Frontend dist
if (-not $FrontendDist) {
    if (-not (Test-Path (Join-Path $FrontendPath 'package.json'))) {
        throw "No frontend found at '$FrontendPath' (package.json missing). Build it first or pass -FrontendDist <path to dist>."
    }
    $lock = Test-Path (Join-Path $FrontendPath 'package-lock.json')
    Push-Location $FrontendPath
    try {
        if ($lock) { Invoke-Step 'npm ci' { npm ci } } else { Invoke-Step 'npm install' { npm install } }
        Invoke-Step 'npm run build' { npm run build }
    } finally { Pop-Location }
    $FrontendDist = Join-Path $FrontendPath 'dist'
}
$FrontendDist = (Resolve-Path $FrontendDist).Path
$indexHtml = Join-Path $FrontendDist 'index.html'
if (-not (Test-Path $indexHtml)) { throw "Frontend build is incomplete: $indexHtml is missing." }
$assets = @(Get-ChildItem (Join-Path $FrontendDist 'assets') -File -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.js', '.css' })
if ($assets.Count -eq 0) { throw "Frontend build is incomplete: no .js/.css files under $FrontendDist\assets." }
Write-Host "Frontend dist OK: index.html + $($assets.Count) script/style assets"

# 2. Clean output
if (Test-Path $OutputPath) { Remove-Item $OutputPath -Recurse -Force }
$app = Join-Path $OutputPath 'app'
New-Item -ItemType Directory -Force $app, (Join-Path $OutputPath 'database'), (Join-Path $OutputPath 'scripts') | Out-Null

# 3. API
Invoke-Step 'dotnet publish' {
    dotnet publish (Join-Path $repo 'backend\src\NafaFlow.API') -c $Configuration -r $RuntimeIdentifier --self-contained false -o $app --nologo -v q
}

# 4. SPA into wwwroot (the API serves it same-origin) and hardened web.config
$webroot = Join-Path $app 'wwwroot'
if (Test-Path $webroot) { Get-ChildItem $webroot -Force | Remove-Item -Recurse -Force }
New-Item -ItemType Directory -Force $webroot | Out-Null
Copy-Item (Join-Path $FrontendDist '*') $webroot -Recurse -Force
Copy-Item (Join-Path $repo 'deployment\config\web.config') (Join-Path $app 'web.config') -Force
if (-not (Test-Path (Join-Path $webroot 'index.html'))) { throw 'index.html did not reach wwwroot.' }

# 5. Database scripts and installer
Copy-Item (Join-Path $repo 'database\schema') (Join-Path $OutputPath 'database\schema') -Recurse
Copy-Item (Join-Path $repo 'database\Apply-Database.ps1') (Join-Path $OutputPath 'database')
Copy-Item (Join-Path $repo 'deployment\scripts\Install-NafaFlow.ps1') (Join-Path $OutputPath 'scripts')

# 6. Manifest
$commit = (git -C $repo rev-parse HEAD 2>$null)
$branch = (git -C $repo rev-parse --abbrev-ref HEAD 2>$null)
$dirty = [bool](git -C $repo status --porcelain 2>$null)
$files = Get-ChildItem $OutputPath -Recurse -File
$manifest = [ordered]@{
    product       = 'NafaFlow'
    builtAtUtc    = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    commit        = $commit
    branch        = $branch
    workingTreeDirty = $dirty
    dotnetSdk     = (dotnet --version)
    runtime       = $RuntimeIdentifier
    configuration = $Configuration
    fileCount     = $files.Count
    apiDllSha256  = (Get-FileHash (Join-Path $app 'NafaFlow.API.dll') -Algorithm SHA256).Hash
    indexHtmlSha256 = (Get-FileHash (Join-Path $webroot 'index.html') -Algorithm SHA256).Hash
    frontendAssets = $assets.Count
}
$manifest | ConvertTo-Json | Set-Content (Join-Path $OutputPath 'manifest.json') -Encoding UTF8
if ($dirty) { Write-Warning 'Working tree has uncommitted changes; the manifest records workingTreeDirty=true.' }
Write-Host "Package ready: $OutputPath ($($files.Count) files, commit $commit)" -ForegroundColor Green
