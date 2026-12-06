#requires -Version 5.1
<#
.SYNOPSIS
  Builds the one deployable package: API (dotnet publish) + built frontend in wwwroot (same site, same origin) + efbundle.exe + manifest, and zips it.
.DESCRIPTION
  Output layout (under -OutputPath):
    app\        the IIS site content (NafaFlow.API.dll, web.config, appsettings.Production.json, wwwroot\index.html + assets)
    database\   efbundle.exe (self-contained EF migrations bundle: creates the database, applies missing schema scripts),
                the schema scripts it embeds (for review) and Apply-Database.ps1 (fallback for machines that have sqlcmd)
    scripts\    Install-NafaFlow.ps1
    INSTALL.md  short install guide for the VM
    manifest.json   commit, branch, build time, SDK version, file hashes
  Next to the folder it writes NafaFlow-<commit>-<rid>.zip and a .sha256 file (use -NoZip to skip).
  The script fails (no package is produced) when the frontend build is missing index.html or assets, or when a database/schema script
  has no migration in NafaFlow.Migrations (or the other way round).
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
    [string]$RuntimeIdentifier = 'win-x64',
    [switch]$NoZip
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

# 0. Every schema script must be a migration of the bundle, and every migration a script (a script without one would silently never reach the VM)
$schemaScripts = @(Get-ChildItem (Join-Path $repo 'database\schema') -Filter '*.sql' | Where-Object { $_.Name -notlike '000_*' } | ForEach-Object Name)
$migrationSource = Get-Content (Join-Path $repo 'backend\src\NafaFlow.Migrations\SchemaMigrations.cs') -Raw
$migrationScripts = @([regex]::Matches($migrationSource, 'ScriptName => "([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
$noMigration = @($schemaScripts | Where-Object { $_ -notin $migrationScripts })
$noScript = @($migrationScripts | Where-Object { $_ -notin $schemaScripts })
if ($noMigration -or $noScript) {
    throw ("database/schema and backend/src/NafaFlow.Migrations/SchemaMigrations.cs disagree. Scripts without a migration: [{0}]. Migrations without a script: [{1}]." -f ($noMigration -join ', '), ($noScript -join ', '))
}
Write-Host "Schema scripts and migrations agree ($($schemaScripts.Count) scripts)"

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
Copy-Item (Join-Path $repo 'deployment\config\INSTALL.md') (Join-Path $OutputPath 'INSTALL.md')

# 5b. efbundle.exe: the same SQL scripts as EF migrations, in one self-contained exe (no SDK, no sqlcmd on the VM)
$efbundle = Join-Path $OutputPath 'database\efbundle.exe'
Push-Location (Join-Path $repo 'backend')
try {
    Invoke-Step 'dotnet tool restore' { dotnet tool restore }
    Invoke-Step 'dotnet ef migrations bundle' {
        dotnet ef migrations bundle --project src\NafaFlow.Migrations --startup-project src\NafaFlow.Migrations --configuration $Configuration --self-contained -r $RuntimeIdentifier -o $efbundle --force
    }
} finally { Pop-Location }
if (-not (Test-Path $efbundle)) { throw 'efbundle.exe was not produced.' }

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
    efbundleSha256 = (Get-FileHash $efbundle -Algorithm SHA256).Hash
    schemaScripts = $schemaScripts
    frontendAssets = $assets.Count
}
$manifest | ConvertTo-Json | Set-Content (Join-Path $OutputPath 'manifest.json') -Encoding UTF8
if ($dirty) { Write-Warning 'Working tree has uncommitted changes; the manifest records workingTreeDirty=true.' }
Write-Host "Package ready: $OutputPath ($($files.Count) files, commit $commit)" -ForegroundColor Green

# 7. One zip to copy to the VM
if (-not $NoZip) {
    $short = if ($commit) { $commit.Substring(0, 7) } else { 'local' }
    $zip = Join-Path (Split-Path $OutputPath -Parent) "NafaFlow-$short-$RuntimeIdentifier.zip"
    if (Test-Path $zip) { Remove-Item $zip -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($OutputPath, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
    $zipHash = (Get-FileHash $zip -Algorithm SHA256).Hash
    Set-Content -Path "$zip.sha256" -Value "$zipHash  $(Split-Path $zip -Leaf)" -Encoding ASCII
    Write-Host ("Zip ready: {0} ({1:N1} MB, SHA-256 {2})" -f $zip, ((Get-Item $zip).Length / 1MB), $zipHash) -ForegroundColor Green
}
