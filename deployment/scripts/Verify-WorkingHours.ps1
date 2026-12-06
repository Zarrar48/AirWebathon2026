<#
.SYNOPSIS
  Verification of per-business working hours: PUT /business/working-hours, Business.workStart/workEnd, the booking rule that uses
  them, validation, roles, tenant isolation and that existing appointments are untouched by a change.
.DESCRIPTION
  Creates disposable synthetic tenants (example.test addresses). Role checks need a demo owner and staff of one business
  (-OwnerEmail/-OwnerPassword, -StaffEmail/-StaffPassword) and restore the owner's window afterwards; without them they are skipped.
  Direct SQL is used only to read back stored values, and only on NafaFlow or NafaFlow_Test_*. Nothing secret is printed.
.EXAMPLE
  ./deployment/scripts/Verify-WorkingHours.ps1 -BaseUrl http://localhost:5111 -Database NafaFlow_Test_paid1 -OwnerEmail o@example.test -OwnerPassword $env:OWNER_PW -StaffEmail s@example.test -StaffPassword $env:STAFF_PW
#>
param(
    [string]$BaseUrl = "http://localhost:5080",
    [string]$Server = ".\SQLEXPRESS",
    [string]$Database = "NafaFlow",
    [string]$OwnerEmail, [string]$OwnerPassword,
    [string]$StaffEmail, [string]$StaffPassword
)
$ErrorActionPreference = "Stop"
if ($Database -ne "NafaFlow" -and $Database -notlike "NafaFlow_Test_*") { throw "Refusing database '$Database'." }
Add-Type -AssemblyName System.Net.Http
. "$PSScriptRoot/ApiClient.ps1"

function Sql([string]$q) {
    $out = & sqlcmd -S $Server -E -C -I -d $Database -h -1 -W -b -Q "SET NOCOUNT ON; $q"
    if ($LASTEXITCODE -ne 0) { throw "sqlcmd fixture failed: $out" }
    return ($out -join "`n").Trim()
}
$run = [Guid]::NewGuid().ToString("N").Substring(0, 8)
$tomorrow = (Get-Date).ToUniversalTime().AddHours(5).Date.AddDays(1)
function SlotAt([int]$h, [int]$m = 0) { return $tomorrow.AddHours($h - 5).AddMinutes($m).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'") }
function Pw { return [Guid]::NewGuid().ToString("N") + "Aa1" }

function New-Owner([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Hours $label $run"; name = "Hours Owner"; email = "$label-$run@example.test"; password = (Pw) })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status) $($r.Raw)" }
    $c.RefreshCsrf()
    $svc = $c.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
    $staff = $c.Send("POST", "/staff", @{ name = "Ayesha Khan"; isActive = $true }).Json
    $cust = $c.Send("POST", "/customers", @{ name = "Hours Customer"; phone = "+923001230044" }).Json
    $cust2 = $c.Send("POST", "/customers", @{ name = "Hours Customer Two"; phone = "+923001230055" }).Json
    return @{ Client = $c; Service = $svc; Staff = $staff; Customer = $cust; Customer2 = $cust2; BusinessId = $r.Json.business.id; RegisterJson = $r.Json }
}
# Book with a distinct customer per call so only the working-hours rule can reject
function Book($t, [int]$h, [int]$m = 0, $cust = $null) {
    if (-not $cust) { $cust = $t.Customer }
    return $t.Client.Send("POST", "/appointments", @{ customerId = $cust.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (SlotAt $h $m) })
}
function SetHours($t, $start, $end) { return $t.Client.Send("PUT", "/business/working-hours", @{ start = $start; end = $end }) }
function Biz($t) { return $t.Client.Send("GET", "/business", $null, $false).Json }
function Db($t) { return (Sql "SELECT CAST(WorkStartMinute AS varchar(5)) + '|' + CAST(WorkEndMinute AS varchar(5)) FROM dbo.Businesses WHERE Id = '$($t.BusinessId)'") }

$A = New-Owner "A"; $B = New-Owner "B"

# ---- Defaults ---------------------------------------------------------------------------------------------------------
Check "register response carries the default window 09:00-21:00" ($A.RegisterJson.business.workStart -eq "09:00" -and $A.RegisterJson.business.workEnd -eq "21:00")
$g = Biz $A; Check "GET /business has workStart/workEnd defaults" ($g.workStart -eq "09:00" -and $g.workEnd -eq "21:00")
Check "stored defaults are 540|1260" ((Db $A) -eq "540|1260")
$r = Book $A 8 45;  Check "default: 08:45 -> 400 on startAtUtc" ($r.Status -eq 400 -and $r.Raw -match "startAtUtc")
$r = Book $A 9 0;   Check "default: 09:00 -> 201" ($r.Status -eq 201); $a0900 = $r.Json
$r = Book $A 20 0;  Check "default: 20:00 (ends exactly 21:00) -> 201" ($r.Status -eq 201); $a2000 = $r.Json
$r = Book $A 20 30 $A.Customer2; Check "default: 20:30 (ends 21:30) -> 400" ($r.Status -eq 400 -and $r.Raw -match "09:00-21:00")

# ---- Owner narrows the window -------------------------------------------------------------------------------------------
$r = SetHours $A "10:00" "18:00"
Check "owner sets 10:00-18:00 -> 200 with the new window" ($r.Status -eq 200 -and $r.Json.workStart -eq "10:00" -and $r.Json.workEnd -eq "18:00" -and $r.Json.id -eq $A.BusinessId)
Check "stored as 600|1080" ((Db $A) -eq "600|1080")
$g = Biz $A; Check "GET /business reflects the window" ($g.workStart -eq "10:00" -and $g.workEnd -eq "18:00")
$me = $A.Client.Send("GET", "/auth/me", $null, $false); Check "session (/auth/me) reflects the window" ($me.Json.business.workStart -eq "10:00" -and $me.Json.business.workEnd -eq "18:00")
$r = Book $A 9 0 $A.Customer2;   Check "after narrowing: 09:00 -> 400" ($r.Status -eq 400 -and $r.Raw -match "10:00-18:00")
$r = Book $A 9 45 $A.Customer2;  Check "after narrowing: 09:45 -> 400" ($r.Status -eq 400)
$r = Book $A 10 0 $A.Customer2;  Check "after narrowing: 10:00 -> 201" ($r.Status -eq 201); $a1000 = $r.Json
$r = Book $A 17 0;  Check "after narrowing: 17:00 (ends exactly 18:00) -> 201" ($r.Status -eq 201)
$r = Book $A 17 30 $A.Customer2; Check "after narrowing: 17:30 (ends 18:30) -> 400" ($r.Status -eq 400)
$r = Book $A 20 0 $A.Customer2;  Check "after narrowing: 20:00 -> 400 (it was allowed before)" ($r.Status -eq 400)
$l = $A.Client.Send("GET", "/appointments?pageSize=50", $null, $false)
Check "appointments made under the old window are untouched (09:00 and 20:00 still confirmed)" (@($l.Json.items | Where-Object { $_.id -in $a0900.id, $a2000.id -and $_.status -eq "confirmed" }).Count -eq 2)
$r = $A.Client.Send("POST", "/appointments/$($a0900.id)/cancel", @{ reason = "Customer asked to cancel" }); Check "an appointment outside the new window can still be cancelled" ($r.Status -eq 200)
$r = SetHours $A "10:00" "18:00"; Check "repeating the same window -> 200 no-op" ($r.Status -eq 200 -and $r.Json.workStart -eq "10:00")
$r = $A.Client.Send("PUT", "/business", @{ name = "Hours A renamed $run" }); Check "renaming the business keeps the window" ($r.Status -eq 200 -and $r.Json.workStart -eq "10:00" -and $r.Json.workEnd -eq "18:00")

# ---- Tenant isolation ---------------------------------------------------------------------------------------------------
$g = Biz $B; Check "tenant B still has the default window" ($g.workStart -eq "09:00" -and $g.workEnd -eq "21:00" -and (Db $B) -eq "540|1260")
$r = Book $B 20 0; Check "tenant B can still book 20:00" ($r.Status -eq 201)
$r = Book $B 9 0 $B.Customer2; Check "tenant B can still book 09:00" ($r.Status -eq 201)

# ---- Widening, including midnight ---------------------------------------------------------------------------------------
$r = SetHours $A "00:00" "24:00"
Check "owner sets 00:00-24:00 -> 200" ($r.Status -eq 200 -and $r.Json.workStart -eq "00:00" -and $r.Json.workEnd -eq "24:00" -and (Db $A) -eq "0|1440")
$r = Book $A 23 0 $A.Customer2; Check "24h window: 23:00 (ends exactly midnight) -> 201" ($r.Status -eq 201)
$r = Book $A 23 30; Check "24h window: 23:30 (crosses midnight) -> 400" ($r.Status -eq 400)
$r = Book $A 0 0 $A.Customer2; Check "24h window: 00:00 PKT (previous day in UTC) -> 201" ($r.Status -eq 201)
$r = SetHours $A "23:00" "24:00"; Check "one-hour window 23:00-24:00 -> 200" ($r.Status -eq 200 -and $r.Json.workStart -eq "23:00" -and $r.Json.workEnd -eq "24:00")
$r = SetHours $A "08:15" "20:45"; Check "quarter-hour window 08:15-20:45 -> 200" ($r.Status -eq 200 -and $r.Json.workStart -eq "08:15" -and $r.Json.workEnd -eq "20:45")
$r = Book $A 8 0;   Check "08:15 window: 08:00 -> 400" ($r.Status -eq 400)
$A.Client.Send("POST", "/appointments/$($a2000.id)/cancel", @{ reason = "Customer asked to cancel" }) | Out-Null   # frees 20:00-21:00 so only the window can reject
$r = Book $A 19 45 $A.Customer2; Check "08:15-20:45 window: 19:45 (ends 20:45) -> 201" ($r.Status -eq 201)
$r = Book $A 20 0;  Check "08:15-20:45 window: 20:00 (ends 21:00, after closing) -> 400" ($r.Status -eq 400)

# ---- Validation (nothing is stored on failure) ---------------------------------------------------------------------------
$keep = Db $A
$bad = @(
    @{ n = "empty body"; b = @{} },
    @{ n = "start only"; b = @{ start = "10:00" } },
    @{ n = "end only"; b = @{ end = "18:00" } },
    @{ n = "single-digit hour"; b = @{ start = "9:00"; end = "18:00" } },
    @{ n = "missing leading zero in minutes"; b = @{ start = "09:0"; end = "18:00" } },
    @{ n = "with seconds"; b = @{ start = "09:00:00"; end = "18:00" } },
    @{ n = "am/pm text"; b = @{ start = "9am"; end = "6pm" } },
    @{ n = "hour 25"; b = @{ start = "25:00"; end = "18:00" } },
    @{ n = "minute 60"; b = @{ start = "09:60"; end = "18:00" } },
    @{ n = "start not on a quarter hour"; b = @{ start = "09:10"; end = "18:00" } },
    @{ n = "end not on a quarter hour"; b = @{ start = "09:00"; end = "18:20" } },
    @{ n = "start 24:00"; b = @{ start = "24:00"; end = "24:00" } },
    @{ n = "end 24:15"; b = @{ start = "09:00"; end = "24:15" } },
    @{ n = "end equals start"; b = @{ start = "10:00"; end = "10:00" } },
    @{ n = "end before start"; b = @{ start = "18:00"; end = "10:00" } },
    @{ n = "shorter than one hour"; b = @{ start = "10:00"; end = "10:45" } },
    @{ n = "numbers instead of text"; b = @{ start = 9; end = 18 } },
    @{ n = "blank strings"; b = @{ start = " "; end = "" } }
)
foreach ($x in $bad) {
    $r = $A.Client.Send("PUT", "/business/working-hours", $x.b)
    Check "invalid window ($($x.n)) -> 400" ($r.Status -eq 400)
}
Check "none of the invalid requests changed the stored window" ((Db $A) -eq $keep)
$r = $A.Client.Send("PUT", "/business/working-hours", @{ start = "09:10"; end = "18:20" })
Check "validation errors name both fields and use Problem Details" ($r.Status -eq 400 -and $r.Json.errors.start -and $r.Json.errors.end -and $r.Json.status -eq 400)

# ---- Auth ---------------------------------------------------------------------------------------------------------------
$anon = New-ApiClient $BaseUrl; $anon.RefreshCsrf()
$r = $anon.Send("PUT", "/business/working-hours", @{ start = "10:00"; end = "18:00" }); Check "without a session -> 401" ($r.Status -eq 401)
$saved = $A.Client.Csrf
$r = $A.Client.Send("PUT", "/business/working-hours", @{ start = "10:00"; end = "18:00" }, $false); Check "without CSRF -> 400" ($r.Status -eq 400)
$A.Client.Csrf = $saved
Check "unauthenticated attempts changed nothing" ((Db $A) -eq $keep)

# ---- Roles (demo owner + staff of one business) ---------------------------------------------------------------------------
if ($OwnerEmail -and $StaffEmail) {
    $so = New-ApiClient $BaseUrl; $so.RefreshCsrf()
    $lo = $so.Send("POST", "/auth/login", @{ email = $OwnerEmail; password = $OwnerPassword }); $so.RefreshCsrf()
    $ss = New-ApiClient $BaseUrl; $ss.RefreshCsrf()
    $ls = $ss.Send("POST", "/auth/login", @{ email = $StaffEmail; password = $StaffPassword }); $ss.RefreshCsrf()
    if ($lo.Status -eq 200 -and $ls.Status -eq 200 -and $ls.Json.user.role -eq "staff") {
        $orig = $so.Send("GET", "/business", $null, $false).Json
        $r = $ss.Send("PUT", "/business/working-hours", @{ start = "11:00"; end = "17:00" }); Check "staff cannot change working hours -> 403" ($r.Status -eq 403)
        Check "the staff attempt changed nothing" (($so.Send("GET", "/business", $null, $false).Json.workStart) -eq $orig.workStart)
        $r = $so.Send("PUT", "/business/working-hours", @{ start = "11:00"; end = "17:00" }); Check "owner changes the shared business window -> 200" ($r.Status -eq 200)
        $g = $ss.Send("GET", "/business", $null, $false); Check "staff of that business reads the new window" ($g.Status -eq 200 -and $g.Json.workStart -eq "11:00" -and $g.Json.workEnd -eq "17:00")
        $me = $ss.Send("GET", "/auth/me", $null, $false); Check "staff session carries the window" ($me.Json.business.workStart -eq "11:00")
        $so.Send("PUT", "/business/working-hours", @{ start = $orig.workStart; end = $orig.workEnd }) | Out-Null
        Check "owner's original window restored" (($so.Send("GET", "/business", $null, $false).Json.workStart) -eq $orig.workStart)
    } else { Write-Host "SKIP  role checks (could not log in both demo accounts)" }
} else { Write-Host "SKIP  role checks (no -OwnerEmail/-StaffEmail given)" }

Write-Host ""
if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) FAILED" -ForegroundColor Red; exit 1 }
Write-Host "All working-hours checks passed." -ForegroundColor Green
