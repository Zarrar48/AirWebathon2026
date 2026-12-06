#requires -Version 5.1
<#
.SYNOPSIS
  Builds a clean NafaFlow_Test_<runId> database from the schema scripts, runs the SQL verification, then drops it.
.EXAMPLE
  ./database/verification/Run-Verification.ps1 -Server '.\SQLEXPRESS'
  ./database/verification/Run-Verification.ps1 -Server 'host' -User sa -Password $env:SA_PASSWORD -Keep
#>
[CmdletBinding()]
param(
    [string]$Server = '.\SQLEXPRESS',
    [string]$User,
    [string]$Password,
    [string]$RunId = (Get-Date -Format 'yyyyMMddHHmmss'),
    [switch]$Keep
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$db = "NafaFlow_Test_$RunId"
if ($db -notmatch '^NafaFlow_Test_[A-Za-z0-9_]+$') { throw "Refusing unsafe database name '$db'." }

[string[]]$auth = if ($User) { '-U', $User, '-P', $Password } else { '-E' }
$apply = @{ Server = $Server; Database = $db }
if ($User) { $apply.User = $User; $apply.Password = $Password }

Write-Host "Creating and migrating $db on $Server"
& (Join-Path $here '..\Apply-Database.ps1') @apply | Out-Host
$ok = $false
try {
    foreach ($file in Get-ChildItem $here -Filter '*.sql' | Sort-Object Name) {
        Write-Host "Running $($file.Name)"
        sqlcmd -S $Server @auth -C -I -d $db -b -i $file.FullName
        if ($LASTEXITCODE -ne 0) { throw "$($file.Name) failed (sqlcmd exit $LASTEXITCODE)." }
    }
    $ok = $true
    Write-Host "Database verification passed on $db" -ForegroundColor Green
}
finally {
    if (-not $Keep) {
        # only ever drops the throwaway database created above
        sqlcmd -S $Server @auth -C -b -Q "IF DB_ID(N'$db') IS NOT NULL BEGIN ALTER DATABASE [$db] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$db]; END" | Out-Null
        Write-Host "Dropped $db"
    }
}
if (-not $ok) { exit 1 }
