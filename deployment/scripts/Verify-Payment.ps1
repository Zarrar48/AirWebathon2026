<#
.SYNOPSIS
  Verification of appointment paid / not paid: POST /appointments/{id}/payment, the new Appointment fields, the read-only
  customer-portal field, idempotency, tenancy, roles, validation and concurrent requests.
.DESCRIPTION
  Creates disposable synthetic tenants (example.test addresses). Past-appointment fixtures use sqlcmd against the target
  database and are only allowed on NafaFlow or NafaFlow_Test_*. Staff-role checks run when -StaffEmail/-StaffPassword (a staff
  account of -OwnerEmail's business, from the demo seeder) are given; otherwise they are skipped. Nothing secret is printed.
.EXAMPLE
  ./deployment/scripts/Verify-Payment.ps1 -BaseUrl http://localhost:5111 -Database NafaFlow_Test_paid1 -StaffEmail s@example.test -StaffPassword $env:STAFF_PW -OwnerEmail o@example.test -OwnerPassword $env:OWNER_PW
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
function Slot([int]$hour) { return PktToUtc $tomorrow $hour }
function Pw { return [Guid]::NewGuid().ToString("N") + "Aa1" }
function PortalCsrf($c) { $c.Csrf = $c.Send("GET", "/portal/auth/csrf", $null, $false).Json.csrfToken }
function PropNames($o) { return (($o.PSObject.Properties.Name | Sort-Object) -join ",") }

function New-Owner([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $email = "$label-$run@example.test"; $pw = Pw
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Pay $label $run"; name = "Pay Owner"; email = $email; password = $pw })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status) $($r.Raw)" }
    $c.RefreshCsrf()
    $svc = $c.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
    $staff = $c.Send("POST", "/staff", @{ name = "Ayesha Khan"; isActive = $true }).Json
    return @{ Client = $c; Service = $svc; Staff = $staff }
}
function New-Cust($t, [string]$name, [string]$email, [string]$phone) {
    $body = @{ name = $name }; if ($email) { $body.email = $email }; if ($phone) { $body.phone = $phone }
    return $t.Client.Send("POST", "/customers", $body).Json
}
function Book($t, $cust, [int]$hour) {
    $r = $t.Client.Send("POST", "/appointments", @{ customerId = $cust.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot $hour) })
    if ($r.Status -ne 201) { throw "book failed: $($r.Status) $($r.Raw)" }
    return $r.Json
}
function Pay($t, $appt, $paid) { return $t.Client.Send("POST", "/appointments/$($appt.id)/payment", @{ paid = $paid }) }
function DbPay([string]$id) { return (Sql "SELECT PaymentStatus + '|' + CASE WHEN PaidAtUtc IS NULL THEN 'null' ELSE 'set' END FROM dbo.Appointments WHERE Id = '$id'") }

# ---- Fixtures --------------------------------------------------------------------------------------------------------
$A = New-Owner "A"; $B = New-Owner "B"
$aliceEmail = "alice-$run@example.test"
$alice = New-Cust $A "Alice Rahman" $aliceEmail $null
$carol = New-Cust $A "Carol Baig" $null "+923001230011"
$bobB  = New-Cust $B "Bob Siddiqui" $null "+923001230022"
$a1 = Book $A $alice 10; $a2 = Book $A $alice 12; $a3 = Book $A $carol 14; $a4 = Book $A $carol 16; $a5 = Book $A $carol 18; $a6 = Book $A $alice 20
$b1 = Book $B $bobB 10

# ---- New appointments are unpaid ---------------------------------------------------------------------------------------
Check "create response has paymentStatus unpaid and paidAtUtc null" ($a1.paymentStatus -eq "unpaid" -and $null -eq $a1.paidAtUtc)
$g = $A.Client.Send("GET", "/appointments/$($a1.id)", $null, $false)
Check "GET appointment has paymentStatus and paidAtUtc fields" ($g.Status -eq 200 -and $g.Json.paymentStatus -eq "unpaid" -and ($g.Json.PSObject.Properties.Name -contains "paidAtUtc"))
$l = $A.Client.Send("GET", "/appointments?pageSize=50", $null, $false)
Check "list items carry paymentStatus" ($l.Status -eq 200 -and @($l.Json.items | Where-Object { $_.paymentStatus -eq "unpaid" }).Count -eq $l.Json.items.Count)
Check "database default is unpaid with no timestamp" ((DbPay $a1.id) -eq "unpaid|null")

# ---- Validation, auth, tenancy -----------------------------------------------------------------------------------------
$anon = New-ApiClient $BaseUrl; $anon.RefreshCsrf()
$r = $anon.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = $true }); Check "payment without a session -> 401" ($r.Status -eq 401)
$saved = $A.Client.Csrf
$r = $A.Client.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = $true }, $false); Check "payment without CSRF -> 400" ($r.Status -eq 400)
$A.Client.Csrf = $saved
$r = $A.Client.Send("POST", "/appointments/$($a1.id)/payment", @{}); Check "empty body -> 400 with a paid field error" ($r.Status -eq 400 -and ($r.Raw -match "paid"))
$r = $A.Client.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = $null }); Check "paid null -> 400" ($r.Status -eq 400)
$r = $A.Client.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = "yes" }); Check "paid as a string -> 400" ($r.Status -eq 400)
$r = $A.Client.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = 1 }); Check "paid as a number -> 400" ($r.Status -eq 400)
Check "failed requests changed nothing" ((DbPay $a1.id) -eq "unpaid|null")
$r = $A.Client.Send("POST", "/appointments/$([Guid]::NewGuid())/payment", @{ paid = $true }); Check "unknown appointment -> 404" ($r.Status -eq 404)
$r = $B.Client.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = $true }); Check "another tenant's appointment -> 404" ($r.Status -eq 404)
Check "the other tenant's attempt changed nothing" ((DbPay $a1.id) -eq "unpaid|null")
$r = $A.Client.Send("POST", "/appointments/not-a-guid/payment", @{ paid = $true }); Check "malformed id -> 404" ($r.Status -eq 404)

# ---- Mark paid / unpaid ------------------------------------------------------------------------------------------------
$before = (Get-Date).ToUniversalTime().AddSeconds(-5); 
$r = Pay $A $a1 $true
Check "mark paid -> 200 paid with a timestamp" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid" -and $null -ne $r.Json.paidAtUtc)
$paidAt = [DateTimeOffset]::Parse($r.Json.paidAtUtc)
Check "paidAtUtc is now and in UTC" (([DateTimeOffset]::UtcNow - $paidAt).TotalSeconds -lt 60 -and $paidAt.Offset.TotalSeconds -eq 0 -and $r.Json.paidAtUtc -match "(Z|\+00:00)$")
Check "marking paid does not touch status, price or times" ($r.Json.status -eq "confirmed" -and $r.Json.price -eq 3000 -and $r.Json.startAtUtc -eq $a1.startAtUtc -and $r.Json.endAtUtc -eq $a1.endAtUtc)
Check "database holds paid with a timestamp" ((DbPay $a1.id) -eq "paid|set")
Start-Sleep -Milliseconds 1200
$r = Pay $A $a1 $true
Check "mark paid again -> 200 and the first paidAtUtc is kept" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid" -and [DateTimeOffset]::Parse($r.Json.paidAtUtc) -eq $paidAt)
$g = $A.Client.Send("GET", "/appointments/$($a1.id)", $null, $false)
Check "GET shows paid and the same timestamp" ($g.Json.paymentStatus -eq "paid" -and [DateTimeOffset]::Parse($g.Json.paidAtUtc) -eq $paidAt)
$r = Pay $A $a1 $false
Check "mark unpaid -> 200 unpaid and the timestamp is cleared" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "unpaid" -and $null -eq $r.Json.paidAtUtc)
Check "database holds unpaid with no timestamp" ((DbPay $a1.id) -eq "unpaid|null")
$r = Pay $A $a1 $false; Check "mark unpaid again -> 200 unchanged" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "unpaid")
$r = Pay $A $a1 $true; Check "can be marked paid again after unpaid (new timestamp)" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid" -and [DateTimeOffset]::Parse($r.Json.paidAtUtc) -ge $paidAt)
$l = $A.Client.Send("GET", "/appointments?pageSize=50", $null, $false)
Check "list reflects exactly one paid appointment" (@($l.Json.items | Where-Object { $_.paymentStatus -eq "paid" }).Count -eq 1)
Check "the other tenant's appointment is untouched" ((DbPay $b1.id) -eq "unpaid|null")

# ---- Cancelled, completed, no-show -------------------------------------------------------------------------------------
$r = $A.Client.Send("POST", "/appointments/$($a2.id)/cancel", @{ reason = "Customer asked to cancel" })
$r = Pay $A $a2 $true
Check "cancelled appointment cannot be marked paid -> 409" ($r.Status -eq 409 -and (DbPay $a2.id) -eq "unpaid|null")
$r = Pay $A $a2 $false; Check "cancelled appointment can be marked unpaid (idempotent) -> 200" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "unpaid" -and $r.Json.status -eq "cancelled")
# paid first, then cancelled: the record is kept, and unpaid is the only change allowed afterwards
$r = Pay $A $a3 $true
$c3 = $A.Client.Send("POST", "/appointments/$($a3.id)/cancel", @{ reason = "Customer asked to cancel" })
Check "cancelling a paid appointment keeps the paid record" ($c3.Status -eq 200 -and $c3.Json.appointment.paymentStatus -eq "paid")
$r = Pay $A $a3 $true; Check "repeating paid on a cancelled paid appointment is still 200 (nothing to change)" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid")
$r = Pay $A $a3 $false; Check "a cancelled paid appointment can be corrected to unpaid" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "unpaid" -and $null -eq $r.Json.paidAtUtc)
$r = Pay $A $a3 $true; Check "and then cannot be marked paid again -> 409" ($r.Status -eq 409)

# a4 completed, a5 no-show (move both into the past first; scoped to rows created by this run)
Sql "UPDATE dbo.Appointments SET StartAtUtc = DATEADD(day,-3,StartAtUtc), EndAtUtc = DATEADD(day,-3,EndAtUtc) WHERE Id IN ('$($a4.id)','$($a5.id)')" | Out-Null
$r = $A.Client.Send("POST", "/appointments/$($a4.id)/complete", @{}); Check "complete a past appointment" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "unpaid")
$r = Pay $A $a4 $true; Check "completed appointment can be marked paid" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid" -and $r.Json.status -eq "completed")
$r = $A.Client.Send("POST", "/appointments/$($a4.id)/complete", @{}); Check "completing again keeps the paid state" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid")
$r = $A.Client.Send("POST", "/appointments/$($a5.id)/no-show", @{}); Check "mark a past appointment no-show" ($r.Status -eq 200)
$r = Pay $A $a5 $true; Check "no-show appointment can be marked paid (a no-show fee)" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid" -and $r.Json.status -eq "noShow")

# ---- Concurrency: two simultaneous requests end in one consistent state -----------------------------------------------
$t1 = $A.Client.Begin("POST", "/appointments/$($a6.id)/payment", @{ paid = $true })
$t2 = $A.Client.Begin("POST", "/appointments/$($a6.id)/payment", @{ paid = $true })
$t3 = $A.Client.Begin("POST", "/appointments/$($a6.id)/payment", @{ paid = $true })
$rs = @($A.Client.Finish($t1), $A.Client.Finish($t2), $A.Client.Finish($t3))
Check "three concurrent mark-paid requests all succeed" (@($rs | Where-Object { $_.Status -eq 200 }).Count -eq 3)
Check "they all report the same paidAtUtc (one writer, two idempotent repeats)" (@($rs | ForEach-Object { $_.Json.paidAtUtc } | Sort-Object -Unique).Count -eq 1)
Check "database holds paid with one timestamp" ((DbPay $a6.id) -eq "paid|set")

# ---- Roles --------------------------------------------------------------------------------------------------------------
if ($OwnerEmail -and $StaffEmail) {
    $so = New-ApiClient $BaseUrl; $so.RefreshCsrf()
    $lo = $so.Send("POST", "/auth/login", @{ email = $OwnerEmail; password = $OwnerPassword }); $so.RefreshCsrf()
    $ss = New-ApiClient $BaseUrl; $ss.RefreshCsrf()
    $ls = $ss.Send("POST", "/auth/login", @{ email = $StaffEmail; password = $StaffPassword }); $ss.RefreshCsrf()
    if ($lo.Status -eq 200 -and $ls.Status -eq 200 -and $ls.Json.user.role -eq "staff") {
        $svc = $so.Send("POST", "/services", @{ name = "Role Probe $run"; durationMinutes = 30; price = 1500; isActive = $true }).Json
        $st = $so.Send("POST", "/staff", @{ name = "Role Probe $run"; isActive = $true }).Json
        $cu = $so.Send("POST", "/customers", @{ name = "Role Probe $run"; phone = "+923001230033" }).Json
        $ap = $so.Send("POST", "/appointments", @{ customerId = $cu.id; staffId = $st.id; serviceId = $svc.id; startAtUtc = (Slot 11) })
        $r = $ss.Send("POST", "/appointments/$($ap.Json.id)/payment", @{ paid = $true })
        Check "staff role can mark paid -> 200" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "paid")
        $r = $so.Send("POST", "/appointments/$($ap.Json.id)/payment", @{ paid = $false })
        Check "owner role can mark unpaid -> 200" ($r.Status -eq 200 -and $r.Json.paymentStatus -eq "unpaid")
    } else { Write-Host "SKIP  role checks (could not log in both demo accounts)" }
} else { Write-Host "SKIP  role checks (no -OwnerEmail/-StaffEmail given)" }

# ---- Customer portal: read-only paymentStatus, no timestamp -------------------------------------------------------------
$inv = $A.Client.Send("POST", "/customers/$($alice.id)/portal-invite", @{})
$token = $inv.Json.inviteUrl.Substring($inv.Json.inviteUrl.LastIndexOf('/') + 1)
$pc = New-ApiClient $BaseUrl; PortalCsrf $pc
$acc = $pc.Send("POST", "/portal/invites/$token/accept", @{ password = (Pw) }); PortalCsrf $pc
Check "portal account created for the synthetic customer" ($acc.Status -eq 200)
$pa = $pc.Send("GET", "/portal/appointments?scope=all", $null, $false)
$mine1 = @($pa.Json.items | Where-Object { $_.id -eq $a1.id })[0]
$mineCancelled = @($pa.Json.items | Where-Object { $_.id -eq $a2.id })[0]
Check "portal shows paymentStatus paid for the paid appointment" ($pa.Status -eq 200 -and $mine1.paymentStatus -eq "paid")
Check "portal shows paymentStatus unpaid for the unpaid appointment" ($mineCancelled.paymentStatus -eq "unpaid")
Check "portal item has paymentStatus but no paidAtUtc and no notes" (($mine1.PSObject.Properties.Name -contains "paymentStatus") -and -not ($mine1.PSObject.Properties.Name -contains "paidAtUtc") -and -not ($mine1.PSObject.Properties.Name -contains "notes"))
$r = $pc.Send("POST", "/portal/appointments/$($a1.id)/payment", @{ paid = $false }); Check "a customer cannot change payment through the portal (no such route) -> 404/405" ($r.Status -in 404, 405)
$r = $pc.Send("POST", "/appointments/$($a1.id)/payment", @{ paid = $false }); Check "a customer session cannot use the staff payment route -> 401/403" ($r.Status -in 401, 403)
Check "the customer's attempts changed nothing" ((DbPay $a1.id) -eq "paid|set")

Write-Host ""
if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) FAILED" -ForegroundColor Red; exit 1 }
Write-Host "All payment checks passed." -ForegroundColor Green
