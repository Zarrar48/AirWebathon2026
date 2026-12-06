<#
.SYNOPSIS
  Applies NafaFlow SQL scripts (schema, then upgrades) to a SQL Server database, once each.
.DESCRIPTION
  - Creates the database if absent (never drops anything).
  - Runs database/schema/*.sql then database/upgrades/*.sql in name order.
  - Scripts already recorded in dbo.SchemaVersions are skipped, so reruns are safe.
  - Refuses names other than NafaFlow or NafaFlow_Test_* unless -AllowOtherName is passed.
.EXAMPLE
  ./database/Apply-Database.ps1 -Server ".\SQLEXPRESS" -Database NafaFlow
  ./database/Apply-Database.ps1 -Server ".\SQLEXPRESS" -Database NafaFlow_Test_20261206a
#>
param(
    [string]$Server = ".\SQLEXPRESS",
    [string]$Database = "NafaFlow",
    [string]$User,
    [string]$Password,
    [switch]$AllowOtherName
)
$ErrorActionPreference = "Stop"
if (-not $AllowOtherName -and $Database -ne "NafaFlow" -and $Database -notlike "NafaFlow_Test_*") {
    throw "Refusing to touch database '$Database'. Use NafaFlow or NafaFlow_Test_<runId>."
}
if ($Database -notmatch '^[A-Za-z0-9_]+$') { throw "Invalid database name." }

$root = $PSScriptRoot
[string[]]$auth = if ($User) { @("-U", $User, "-P", $Password) } else { @("-E") }
function Invoke-Sql([string[]]$sqlArgs) {
    & sqlcmd -S $Server @auth -C -b -I @sqlArgs
    if ($LASTEXITCODE -ne 0) { throw "sqlcmd failed (exit $LASTEXITCODE)" }
}

Invoke-Sql @("-d", "master", "-v", "DbName=$Database", "-i", (Join-Path $root "schema/000_create_database.sql"))

$scripts = @()
$scripts += Get-ChildItem (Join-Path $root "schema") -Filter "*.sql" | Where-Object { $_.Name -ne "000_create_database.sql" } | Sort-Object Name
$scripts += Get-ChildItem (Join-Path $root "upgrades") -Filter "*.sql" -ErrorAction SilentlyContinue | Sort-Object Name

foreach ($script in $scripts) {
    $check = "SET NOCOUNT ON; SELECT CASE WHEN OBJECT_ID(N'dbo.SchemaVersions') IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = N'$($script.Name)') THEN 1 ELSE 0 END"
    $applied = (& sqlcmd -S $Server @auth -C -b -d $Database -h -1 -W -Q $check).Trim()
    if ($applied -eq "1") { Write-Host "skip   $($script.Name) (already applied)"; continue }
    Write-Host "apply  $($script.Name)"
    Invoke-Sql @("-d", $Database, "-i", $script.FullName)
}
Write-Host "Database $Database is up to date."
