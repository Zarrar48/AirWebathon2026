#requires -Version 5.1
<#
.SYNOPSIS
  Installs or upgrades NafaFlow on a Windows IIS host from a package built by Publish-NafaFlow.ps1.
.DESCRIPTION
  Idempotent. Creates an app pool (No Managed Code, ApplicationPoolIdentity), a site, folder permissions, the Data Protection
  key folder, writes the domain-specific settings into web.config, runs database\efbundle.exe (creates the database on first run, then
  applies only the missing schema scripts), grants the app pool identity least-privilege access (db_datareader + db_datawriter) and
  checks /api/v1/health. The SQL server defaults to "." (the default instance on this VM); the connection string lives in the shipped
  appsettings.Production.json and is rewritten only when -SqlServer or -Database differ from it. The previous site content is copied to
  <DataPath>\releases\<timestamp> first, so a rollback is a folder copy (see docs/DEPLOYMENT.md).
  Requires: elevated PowerShell, IIS with the ASP.NET Core Hosting Bundle (.NET 10), a SQL Server the installing account may create
  databases on. No SDK and no sqlcmd. Use -WhatIf to preview.
.EXAMPLE
  ./Install-NafaFlow.ps1 -PackagePath C:\drop\package -PublicBaseUrl https://nafaflow.example.com -HostName nafaflow.example.com -HttpsPort 443 -CertThumbprint <thumbprint>
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [Parameter(Mandatory)][string]$PackagePath,
    [Parameter(Mandatory)][string]$PublicBaseUrl,
    [string]$SiteName = 'NafaFlow',
    [string]$SitePath = 'C:\inetpub\NafaFlow',
    [string]$DataPath = 'C:\ProgramData\NafaFlow',
    [string]$HostName = '',
    [int]$HttpPort = 80,
    [int]$HttpsPort = 0,
    [string]$CertThumbprint,
    [string]$SqlServer = '.',
    [string]$Database = 'NafaFlow',
    [switch]$SkipDatabase
)
$ErrorActionPreference = 'Stop'
$pool = $SiteName
$identity = "IIS APPPOOL\$pool"
$app = Join-Path $PackagePath 'app'

function Step([string]$m) { Write-Host "==> $m" }

# --- Preconditions ---------------------------------------------------------------------------------------------------
if (-not (Test-Path (Join-Path $app 'NafaFlow.API.dll'))) { throw "Not a NafaFlow package: $app\NafaFlow.API.dll missing." }
if (-not (Test-Path (Join-Path $app 'wwwroot\index.html'))) { throw "Package has no frontend: $app\wwwroot\index.html missing." }
if ($Database -notmatch '^[A-Za-z0-9_]+$') { throw "Unsafe database name '$Database'." }
if ($SiteName -notmatch '^[A-Za-z0-9_.-]+$') { throw "Unsafe site name '$SiteName'." }
if (-not $SkipDatabase -and -not (Test-Path (Join-Path $PackagePath 'database\efbundle.exe')) -and -not (Test-Path (Join-Path $PackagePath 'database\Apply-Database.ps1'))) {
    throw "Package has neither database\efbundle.exe nor database\Apply-Database.ps1. Rebuild it with Publish-NafaFlow.ps1 or use -SkipDatabase."
}
if ($HttpsPort -gt 0 -and -not $CertThumbprint) { throw '-HttpsPort needs -CertThumbprint (a certificate already in LocalMachine\My).' }
if ($PublicBaseUrl -notmatch '^https?://[^/\s]+$') { throw "-PublicBaseUrl must be an origin such as https://nafaflow.example.com (no path)." }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin -and -not $WhatIfPreference) { throw 'Run this script from an elevated PowerShell (or use -WhatIf).' }
if ($isAdmin) {
    Import-Module WebAdministration -ErrorAction Stop
    if (-not (Get-WebGlobalModule -Name AspNetCoreModuleV2 -ErrorAction SilentlyContinue)) {
        throw 'AspNetCoreModuleV2 is not installed. Install the .NET 10 ASP.NET Core Hosting Bundle, then re-run.'
    }
    # Live updates (/hubs/live) use WebSockets; without the IIS feature clients fall back to long polling, so this is a warning only
    if (-not (Get-WebGlobalModule -Name WebSocketModule -ErrorAction SilentlyContinue)) {
        Write-Warning 'IIS WebSocket Protocol feature not found (WebSocketModule): live updates will use long polling. Install it: Install-WindowsFeature Web-WebSockets (Server) or Enable-WindowsOptionalFeature -Online -FeatureName IIS-WebSockets (Windows 10/11).'
    }
}
$runtimes = (& dotnet --list-runtimes 2>$null) -join "`n"
if ($runtimes -notmatch 'Microsoft\.AspNetCore\.App 10\.') { Write-Warning 'No ASP.NET Core 10 runtime found by `dotnet --list-runtimes`; the Hosting Bundle must provide it.' }

$useHttps = $HttpsPort -gt 0
$keysPath = Join-Path $DataPath 'keys'
$releases = Join-Path $DataPath 'releases'

# --- Folders, backup, content ----------------------------------------------------------------------------------------
foreach ($dir in $DataPath, $keysPath, $releases, $SitePath, (Join-Path $SitePath 'logs')) {
    if ($PSCmdlet.ShouldProcess($dir, 'Create folder')) { New-Item -ItemType Directory -Force $dir | Out-Null }
}
if ((Test-Path (Join-Path $SitePath 'NafaFlow.API.dll')) -and $PSCmdlet.ShouldProcess($SitePath, "Back up current release to $releases")) {
    $backup = Join-Path $releases (Get-Date -Format 'yyyyMMdd-HHmmss')
    Step "Backing up the current release to $backup"
    robocopy $SitePath $backup /MIR /XD logs /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Backup failed (robocopy exit $LASTEXITCODE)." }
}

if ($isAdmin -and (Test-Path "IIS:\AppPools\$pool") -and $PSCmdlet.ShouldProcess($pool, 'Stop app pool')) {
    Stop-WebAppPool $pool
    while ((Get-WebAppPoolState $pool).Value -ne 'Stopped') { Start-Sleep -Milliseconds 300 }
}
if ($PSCmdlet.ShouldProcess($SitePath, 'Copy release content')) {
    Step 'Copying the release'
    robocopy $app $SitePath /MIR /XD logs /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copy failed (robocopy exit $LASTEXITCODE)." }
}

# --- Connection string: appsettings.Production.json ships with "Server=." (default instance on the VM, Windows authentication, no password).
#     It is rewritten only when another server or database name is requested.
$conn = "Server=$SqlServer;Database=$Database;Trusted_Connection=True;TrustServerCertificate=True;Encrypt=True"
$prodSettings = Join-Path $SitePath 'appsettings.Production.json'
if ($SqlServer -ne '.' -or $Database -ne 'NafaFlow') {
    if ($PSCmdlet.ShouldProcess($prodSettings, "Set the connection string to server '$SqlServer', database '$Database'")) {
        if (-not (Test-Path $prodSettings)) { throw "$prodSettings is missing; the package is incomplete." }
        $json = [System.IO.File]::ReadAllText($prodSettings)
        $escaped = $conn.Replace('\', '\\')
        $updated = [regex]::Replace($json, '("DefaultConnection"\s*:\s*")[^"]*(")', { param($m) $m.Groups[1].Value + $escaped + $m.Groups[2].Value })
        if ($updated -eq $json) { throw 'Could not find "DefaultConnection" in appsettings.Production.json.' }
        [System.IO.File]::WriteAllText($prodSettings, $updated, (New-Object System.Text.UTF8Encoding($false)))
    }
}

# --- web.config environment: only values that depend on the domain and the host (no secrets) ---------------------------
$envVars = [ordered]@{
    ASPNETCORE_ENVIRONMENT                 = 'Production'
    'NafaFlow__PublicBaseUrl'              = $PublicBaseUrl
    'NafaFlow__RequireSecureCookies'       = $(if ($useHttps -or $PublicBaseUrl.StartsWith('https')) { 'true' } else { 'false' })
    'NafaFlow__DataProtectionKeyPath'      = $keysPath
}
$webConfig = Join-Path $SitePath 'web.config'
if ($PSCmdlet.ShouldProcess($webConfig, 'Write environment variables')) {
    [xml]$xml = Get-Content $webConfig -Raw
    $node = $xml.SelectSingleNode('//aspNetCore/environmentVariables')
    if (-not $node) { throw 'web.config has no <environmentVariables> element.' }
    $node.RemoveAll()
    foreach ($k in $envVars.Keys) {
        $e = $xml.CreateElement('environmentVariable'); $e.SetAttribute('name', $k); $e.SetAttribute('value', [string]$envVars[$k]); [void]$node.AppendChild($e)
    }
    $xml.Save($webConfig)
}

# --- App pool and site -----------------------------------------------------------------------------------------------
if ($isAdmin) {
    if (-not (Test-Path "IIS:\AppPools\$pool") -and $PSCmdlet.ShouldProcess($pool, 'Create app pool')) { New-WebAppPool $pool | Out-Null }
    if (Test-Path "IIS:\AppPools\$pool") {
        Set-ItemProperty "IIS:\AppPools\$pool" managedRuntimeVersion ''
        Set-ItemProperty "IIS:\AppPools\$pool" processModel.identityType ApplicationPoolIdentity
        Set-ItemProperty "IIS:\AppPools\$pool" startMode AlwaysRunning
    }
    if (-not (Get-Website -Name $SiteName -ErrorAction SilentlyContinue) -and $PSCmdlet.ShouldProcess($SiteName, 'Create site')) {
        New-Website -Name $SiteName -PhysicalPath $SitePath -ApplicationPool $pool -Port $HttpPort -HostHeader $HostName | Out-Null
    }
    if ($useHttps -and -not (Get-WebBinding -Name $SiteName -Protocol https -ErrorAction SilentlyContinue) -and $PSCmdlet.ShouldProcess($SiteName, "Add HTTPS binding on $HttpsPort")) {
        New-WebBinding -Name $SiteName -Protocol https -Port $HttpsPort -HostHeader $HostName -SslFlags $(if ($HostName) { 1 } else { 0 })
        (Get-WebBinding -Name $SiteName -Protocol https).AddSslCertificate($CertThumbprint, 'My')
    }
}

# --- Permissions: read-only app, writable logs and key ring -----------------------------------------------------------
if ($isAdmin) {
    if ($PSCmdlet.ShouldProcess("$SitePath, $keysPath", "Grant $identity")) {
        icacls $SitePath /grant "${identity}:(OI)(CI)RX" /T | Out-Null
        icacls (Join-Path $SitePath 'logs') /grant "${identity}:(OI)(CI)M" | Out-Null
        icacls $keysPath /grant "${identity}:(OI)(CI)M" | Out-Null
    }
}

# --- Database ---------------------------------------------------------------------------------------------------------
function Invoke-SqlText([string]$Server, [string]$Db, [string]$Text) {
    # System.Data.SqlClient ships with Windows PowerShell: no sqlcmd needed on the VM
    $c = New-Object System.Data.SqlClient.SqlConnection "Server=$Server;Database=$Db;Trusted_Connection=True;TrustServerCertificate=True"
    try { $c.Open(); $cmd = $c.CreateCommand(); $cmd.CommandText = $Text; [void]$cmd.ExecuteNonQuery() } finally { $c.Dispose() }
}
if (-not $SkipDatabase -and $PSCmdlet.ShouldProcess("$SqlServer/$Database", 'Create or upgrade the database and grant app pool access')) {
    $efbundle = Join-Path $PackagePath 'database\efbundle.exe'
    if (Test-Path $efbundle) {
        Step "Creating or upgrading database '$Database' on '$SqlServer' with efbundle.exe"
        & $efbundle --connection $conn
        if ($LASTEXITCODE -ne 0) { throw "efbundle.exe failed (exit $LASTEXITCODE). The installing account needs permission to create databases on '$SqlServer'." }
    } else {
        Write-Warning 'database\efbundle.exe not found; falling back to Apply-Database.ps1 (needs sqlcmd).'
        & (Join-Path $PackagePath 'database\Apply-Database.ps1') -Server $SqlServer -Database $Database -AllowOtherName
    }
    Step "Granting $identity read/write on '$Database' (no DDL rights)"
    try {
        Invoke-SqlText $SqlServer 'master' "IF SUSER_ID(N'$identity') IS NULL CREATE LOGIN [$identity] FROM WINDOWS;"
        Invoke-SqlText $SqlServer $Database @"
IF USER_ID(N'$identity') IS NULL CREATE USER [$identity] FOR LOGIN [$identity];
ALTER ROLE db_datareader ADD MEMBER [$identity];
ALTER ROLE db_datawriter ADD MEMBER [$identity];
"@
    } catch { throw "Granting database access failed: $($_.Exception.Message) Create the login/user manually, see docs/DEPLOYMENT.md." }
}

# --- Start and health check -------------------------------------------------------------------------------------------
if ($isAdmin -and $PSCmdlet.ShouldProcess($pool, 'Start app pool and check health')) {
    Start-WebAppPool $pool
    $probe = "http://localhost:$HttpPort/api/v1/health"
    $healthy = $false
    foreach ($i in 1..20) {
        try {
            # HttpWebRequest lets us set Host (Windows PowerShell 5.1 refuses it in Invoke-WebRequest -Headers), so a host-header binding matches
            $req = [System.Net.HttpWebRequest]::Create($probe)
            if ($HostName) { $req.Host = if ($HttpPort -eq 80) { $HostName } else { "${HostName}:$HttpPort" } }
            $req.Timeout = 5000
            $resp = $req.GetResponse()
            $body = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd()
            if ([int]$resp.StatusCode -eq 200 -and $body -match 'healthy') { $healthy = $true; $resp.Close(); break }
            $resp.Close()
        } catch { Start-Sleep -Seconds 2 }
    }
    if (-not $healthy) { throw "Health check failed at $probe. See $SitePath\logs, the Windows Event Log (IIS AspNetCore Module) and docs/DEPLOYMENT.md." }
    Write-Host "NafaFlow is up: $PublicBaseUrl (health OK)" -ForegroundColor Green
}
