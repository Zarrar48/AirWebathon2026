<#
.SYNOPSIS
  Edge-case and concurrency verification for a local NafaFlow instance (roles, tenancy, races, chains, expiry).
.DESCRIPTION
  Creates disposable synthetic tenants. Time-shift fixtures use sqlcmd against the target dev database and are scoped
  to the appointments created by this run. Never run against a shared/production database.
  -ShortExpiryUrl must point to a second API instance started with NafaFlow__OfferExpiryMinutes=0 on the same database.
.EXAMPLE
  ./deployment/scripts/Verify-Edges.ps1 -BaseUrl http://localhost:5080 -ShortExpiryUrl http://localhost:5081
#>
param(
    [string]$BaseUrl = "http://localhost:5080",
    [string]$ShortExpiryUrl,
    [string]$StaffEmail,
    [string]$StaffPassword,
    [string]$Server = ".\SQLEXPRESS",
    [string]$Database = "NafaFlow"
)
$ErrorActionPreference = "Stop"
if ($Database -ne "NafaFlow" -and $Database -notlike "NafaFlow_Test_*") { throw "Refusing database '$Database'." }
Add-Type -AssemblyName System.Net.Http
. "$PSScriptRoot/ApiClient.ps1"

function Sql([string]$q) {
    $out = & sqlcmd -S $Server -E -C -I -d $Database -h -1 -W -b -Q "SET NOCOUNT ON; $q"
    if ($LASTEXITCODE -ne 0) { throw "sqlcmd fixture failed: $out" }
}
$tomorrow = (Get-Date).ToUniversalTime().AddHours(5).Date.AddDays(1)
function Slot([int]$hour) { return PktToUtc $tomorrow $hour }

function New-Tenant([string]$label, [string]$url = $BaseUrl) {
    $c = New-ApiClient $url; $c.RefreshCsrf()
    $email = "$label-$([Guid]::NewGuid().ToString('N').Substring(0, 8))@example.test"
    $pw = [Guid]::NewGuid().ToString('N') + "Aa1"
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Edge $label"; name = "Edge Owner"; email = $email; password = $pw })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status) $($r.Raw)" }
    $c.RefreshCsrf()
    $svc = $c.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
    $staff = $c.Send("POST", "/staff", @{ name = "Ayesha"; isActive = $true }).Json
    return @{ Client = $c; Email = $email; Password = $pw; Service = $svc; Staff = $staff; Url = $url }
}
function New-Session($t) {   # second independent login context for the same owner
    $c = New-ApiClient $t.Url; $c.RefreshCsrf()
    $r = $c.Send("POST", "/auth/login", @{ email = $t.Email; password = $t.Password })
    if ($r.Status -ne 200) { throw "login failed $($r.Status)" }
    $c.RefreshCsrf(); return $c
}
function New-Customer($t, [string]$name) { return $t.Client.Send("POST", "/customers", @{ name = $name; phone = "+92300$(Get-Random -Minimum 1000000 -Maximum 9999999)" }).Json }
function New-Entry($t, $customer, [bool]$consent, [string]$priority, $staffId = $null, [int]$fromHour = 13, [int]$toHour = 17) {
    $body = @{ customerId = $customer.id; serviceId = $t.Service.id; availableFromUtc = (Slot $fromHour); availableToUtc = (Slot $toHour); consentToContact = $consent; priority = $priority }
    if ($staffId) { $body.preferredStaffId = $staffId }
    return $t.Client.Send("POST", "/waitlist", $body).Json
}
function New-Booking($t, $customer, [int]$hour) {
    return $t.Client.Send("POST", "/appointments", @{ customerId = $customer.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot $hour) })
}
function Cancel($t, $appt) { return $t.Client.Send("POST", "/appointments/$($appt.id)/cancel", @{ reason = "edge test" }) }
function Token([string]$url) { return $url.Substring($url.LastIndexOf('/') + 1) }
function New-Public([string]$url = $BaseUrl) { $p = New-ApiClient $url; $p.RefreshCsrf(); return $p }
function Dash($t, [int]$fromHour = 0, [int]$toHour = 24) {
    return $t.Client.Send("GET", "/dashboard?fromUtc=$(Slot $fromHour)&toUtc=$(Slot $toHour)", $null, $false).Json
}
function Confirmed-At($t, [int]$hour) {
    $l = $t.Client.Send("GET", "/appointments?fromUtc=$(Slot 0)&toUtc=$(Slot 24)&staffId=$($t.Staff.id)&status=confirmed", $null, $false).Json
    return @($l.items | Where-Object { $_.startAtUtc -eq (Slot $hour) }).Count
}

# ---- 1. Roles --------------------------------------------------------------------------------------------------------
if ($StaffEmail) {
    $staffClient = New-ApiClient $BaseUrl; $staffClient.RefreshCsrf()
    $r = $staffClient.Send("POST", "/auth/login", @{ email = $StaffEmail; password = $StaffPassword }); $staffClient.RefreshCsrf()
    Check "staff login" ($r.Status -eq 200 -and $r.Json.user.role -eq "staff")
    $r = $staffClient.Send("POST", "/services", @{ name = "Nope"; durationMinutes = 30; price = 100; isActive = $true }); Check "staff cannot create service -> 403" ($r.Status -eq 403)
    $r = $staffClient.Send("POST", "/staff", @{ name = "Nope"; isActive = $true }); Check "staff cannot create staff -> 403" ($r.Status -eq 403)
    $r = $staffClient.Send("PUT", "/business", @{ name = "Hacked" }); Check "staff cannot rename business -> 403" ($r.Status -eq 403)
    $r = $staffClient.Send("GET", "/services", $null, $false); Check "staff can view services" ($r.Status -eq 200)
    # Idempotent: staff accounts only exist in the seeded demo tenant, so reuse one probe customer across runs
    # instead of adding a duplicate every time (customers cannot be deleted through the API)
    $found = $staffClient.Send("GET", "/customers?q=Edge%20Staff%20Probe", $null, $false)
    $probe = @($found.Json.items | Where-Object { $_.name -eq "Edge Staff Probe" })[0]
    if ($probe) { $r = $staffClient.Send("PUT", "/customers/$($probe.id)", @{ name = "Edge Staff Probe"; phone = "+923009990000" }); $okManage = ($r.Status -eq 200) }
    else { $r = $staffClient.Send("POST", "/customers", @{ name = "Edge Staff Probe"; phone = "+923009990000" }); $okManage = ($r.Status -eq 201) }
    Check "staff can create/update customers" $okManage
}

# ---- 2. Tenant isolation -------------------------------------------------------------------------------------------------
$t1 = New-Tenant "iso1"; $t2 = New-Tenant "iso2"
$a1 = New-Customer $t1 "Iso Customer"
$appt1 = (New-Booking $t1 $a1 14).Json
$case1 = (Cancel $t1 $appt1).Json.recoveryCase
$c2 = $t2.Client
Check "cross-tenant GET appointment -> 404" ($c2.Send("GET", "/appointments/$($appt1.id)", $null, $false).Status -eq 404)
Check "cross-tenant cancel -> 404" ($c2.Send("POST", "/appointments/$($appt1.id)/cancel", @{ reason = "x" }).Status -eq 404)
Check "cross-tenant PUT customer -> 404" ($c2.Send("PUT", "/customers/$($a1.id)", @{ name = "Stolen"; phone = "+923001111111" }).Status -eq 404)
Check "cross-tenant GET case -> 404" ($c2.Send("GET", "/recovery/$($case1.id)", $null, $false).Status -eq 404)
Check "cross-tenant candidates -> 404" ($c2.Send("GET", "/recovery/$($case1.id)/candidates", $null, $false).Status -eq 404)
Check "cross-tenant offer -> 404" ($c2.Send("POST", "/recovery/$($case1.id)/offers", @{}).Status -eq 404)
Check "cross-tenant close -> 404" ($c2.Send("POST", "/recovery/$($case1.id)/close", @{ reason = "x" }).Status -eq 404)
Check "cross-tenant customerId in booking -> 404" ($c2.Send("POST", "/appointments", @{ customerId = $a1.id; staffId = $t2.Staff.id; serviceId = $t2.Service.id; startAtUtc = (Slot 10) }).Status -eq 404)
Check "tenant 2 sees nothing of tenant 1" ((Dash $t2).atRiskValue -eq 0 -and $c2.Send("GET", "/customers", $null, $false).Json.totalCount -eq 0)

# ---- 3. Decline -> next offer, withdraw, manual close ------------------------------------------------------------------------
$t = New-Tenant "chain"; $pub = New-Public
$ca = New-Customer $t "Cust A"; $cb = New-Customer $t "Cust B"; $cc = New-Customer $t "Cust C"; $ce = New-Customer $t "Cust E"
$appt = (New-Booking $t $ca 14).Json
$eb = New-Entry $t $cb $true "high" $t.Staff.id; $ec = New-Entry $t $cc $true "normal"; $ee = New-Entry $t $ce $true "normal"
$case = (Cancel $t $appt).Json.recoveryCase
$cands = @($t.Client.Send("GET", "/recovery/$($case.id)/candidates", $null, $false).Json)
Check "ranking: high+preferred first, tie by createdAt then id" ($cands.Count -eq 3 -and $cands[0].customerName -eq "Cust B" -and $cands[0].score -eq 90 -and $cands[1].customerName -eq "Cust C" -and $cands[1].score -eq 70 -and $cands[2].customerName -eq "Cust E")
$o1 = $t.Client.Send("POST", "/recovery/$($case.id)/offers", @{}).Json; $tok1 = Token $o1.offerUrl
$r = $pub.Send("POST", "/public/offers/$tok1/decline", @{}); Check "decline -> 200 declined" ($r.Status -eq 200 -and $r.Json.status -eq "declined" -and $null -eq $r.Json.appointmentId)
$r = $pub.Send("POST", "/public/offers/$tok1/decline", @{}); Check "repeat decline idempotent" ($r.Status -eq 200 -and $r.Json.status -eq "declined")
Check "accept after decline -> 409" ($pub.Send("POST", "/public/offers/$tok1/accept", @{}).Status -eq 409)
Check "case reopened after decline" ($t.Client.Send("GET", "/recovery/$($case.id)", $null, $false).Json.status -eq "open")
$cands = @($t.Client.Send("GET", "/recovery/$($case.id)/candidates", $null, $false).Json)
Check "next candidates skip the decliner" ($cands.Count -eq 2 -and $cands[0].customerName -eq "Cust C")
$r = $t.Client.Send("POST", "/recovery/$($case.id)/offers", @{ waitlistEntryId = $eb.id }); Check "re-offer to decliner -> 409" ($r.Status -eq 409)
$o2 = $t.Client.Send("POST", "/recovery/$($case.id)/offers", @{}).Json; $tok2 = Token $o2.offerUrl
Check "next offer goes to Cust C" ($o2.offer.customerName -eq "Cust C")
$r = $t.Client.Send("POST", "/waitlist/$($ec.id)/withdraw", @{}); Check "withdraw entry with pending offer -> 200" ($r.Status -eq 200 -and $r.Json.status -eq "withdrawn")
Check "withdraw revoked the offer (public 409)" ($pub.Send("GET", "/public/offers/$tok2", $null, $false).Status -eq 409)
Check "accept revoked offer -> 409" ($pub.Send("POST", "/public/offers/$tok2/accept", @{}).Status -eq 409)
Check "case reopened after withdraw" ($t.Client.Send("GET", "/recovery/$($case.id)", $null, $false).Json.status -eq "open")
$o3 = $t.Client.Send("POST", "/recovery/$($case.id)/offers", @{}).Json; $tok3 = Token $o3.offerUrl
Check "withdrawn entry never eligible; next is Cust E" ($o3.offer.customerName -eq "Cust E")
$r = $t.Client.Send("POST", "/recovery/$($case.id)/close", @{ reason = "" }); Check "close needs reason -> 400" ($r.Status -eq 400)
$r = $t.Client.Send("POST", "/recovery/$($case.id)/close", @{ reason = "Owner decided to keep the slot empty" }); Check "manual close -> closed" ($r.Status -eq 200 -and $r.Json.status -eq "closed" -and $r.Json.closeReason -like "Owner*")
Check "close revoked pending offer" ($pub.Send("GET", "/public/offers/$tok3", $null, $false).Status -eq 409)
Check "close again -> 409" ($t.Client.Send("POST", "/recovery/$($case.id)/close", @{ reason = "again" }).Status -eq 409)
$d = Dash $t
Check "manual close counts as lost (3000), nothing at risk" ($d.lostValue -eq 3000 -and $d.atRiskValue -eq 0 -and $d.recoveredBookingValue -eq 0)
$hist = @($t.Client.Send("GET", "/recovery/$($case.id)/offers", $null, $false).Json)
Check "offer history keeps every offer" ($hist.Count -eq 3 -and $hist[0].status -eq "declined" -and $hist[1].status -eq "revoked")

# ---- 4. Replacement cancel chain, no-show, complete ---------------------------------------------------------------------------
$t = New-Tenant "repl"; $pub = New-Public
$ca = New-Customer $t "Cust A"; $cb = New-Customer $t "Cust B"; $cc = New-Customer $t "Cust C"
$appt = (New-Booking $t $ca 14).Json
$null = New-Entry $t $cb $true "high" $t.Staff.id; $null = New-Entry $t $cc $true "normal"
$case1 = (Cancel $t $appt).Json.recoveryCase
$tok = Token ($t.Client.Send("POST", "/recovery/$($case1.id)/offers", @{}).Json.offerUrl)
$rep1Id = $pub.Send("POST", "/public/offers/$tok/accept", @{}).Json.appointmentId
$d = Dash $t
Check "recovered 3000 after accept" ($d.recoveredBookingValue -eq 3000 -and $d.atRiskValue -eq 0 -and $d.recoveredCaseCount -eq 1 -and $d.recoveryRate -eq 100)
$rep1 = $t.Client.Send("GET", "/appointments/$rep1Id", $null, $false).Json
Check "replacement links its case" ($rep1.recoveryCaseId -eq $case1.id)
$r = $t.Client.Send("POST", "/appointments/$rep1Id/complete", @{}); Check "complete before start -> 409" ($r.Status -eq 409)
$r = $t.Client.Send("POST", "/appointments/$rep1Id/no-show", @{}); Check "no-show before start -> 409" ($r.Status -eq 409)
$r = $t.Client.Send("POST", "/appointments/$rep1Id/cancel", @{ reason = "replacement customer cancelled" })
Check "cancel replacement -> new open case" ($r.Status -eq 200 -and $r.Json.recoveryCase.status -eq "open" -and $r.Json.recoveryCase.id -ne $case1.id -and $r.Json.recoveryCase.price -eq 3000)
$case2 = $r.Json.recoveryCase
$old = $t.Client.Send("GET", "/recovery/$($case1.id)", $null, $false).Json
Check "previous case closed (not recovered)" ($old.status -eq "closed" -and $old.closeReason -like "*replacement*cancelled*")
$d = Dash $t
Check "no double counting: recovered 0, atRisk 3000, lost 0, cancelled gross 6000, eligible 1" ($d.recoveredBookingValue -eq 0 -and $d.atRiskValue -eq 3000 -and $d.lostValue -eq 0 -and $d.cancelledValue -eq 6000 -and $d.eligibleCaseCount -eq 1 -and $d.recoveryRate -eq 0) ($d | ConvertTo-Json -Compress)
$tok = Token ($t.Client.Send("POST", "/recovery/$($case2.id)/offers", @{}).Json.offerUrl)
$rep2Id = $pub.Send("POST", "/public/offers/$tok/accept", @{}).Json.appointmentId
Check "second recovery in the chain" ($rep2Id -and (Dash $t).recoveredBookingValue -eq 3000)
# Move the whole slot into the past (isolated fixture): original, first replacement, second replacement
Sql "UPDATE dbo.Appointments SET StartAtUtc = DATEADD(day,-3,StartAtUtc), EndAtUtc = DATEADD(day,-3,EndAtUtc) WHERE Id IN ('$($appt.id)','$rep1Id','$rep2Id')"
$past = $tomorrow.AddDays(-3)
$pastDash = { $t.Client.Send("GET", "/dashboard?fromUtc=$(PktToUtc $past 0)&toUtc=$(PktToUtc $past 24)", $null, $false).Json }
$r = $t.Client.Send("POST", "/appointments/$rep2Id/no-show", @{}); Check "no-show on started replacement -> 200" ($r.Status -eq 200 -and $r.Json.status -eq "noShow")
$c2n = $t.Client.Send("GET", "/recovery/$($case2.id)", $null, $false).Json
Check "no-show replacement closes its case as lost, no new case" ($c2n.status -eq "closed" -and $c2n.closeReason -like "*no-show*" -and (@($t.Client.Send("GET", "/recovery?status=open", $null, $false).Json.items).Count -eq 0))
$d = & $pastDash
Check "lost 3000 and recovered 0 after replacement no-show" ($d.lostValue -eq 3000 -and $d.recoveredBookingValue -eq 0 -and $d.openCaseCount -eq 0) ($d | ConvertTo-Json -Compress)

# complete -> realized value
$t = New-Tenant "done"; $pub = New-Public
$ca = New-Customer $t "Cust A"; $cb = New-Customer $t "Cust B"
$appt = (New-Booking $t $ca 14).Json; $null = New-Entry $t $cb $true "normal"
$case = (Cancel $t $appt).Json.recoveryCase
$tok = Token ($t.Client.Send("POST", "/recovery/$($case.id)/offers", @{}).Json.offerUrl)
$repId = $pub.Send("POST", "/public/offers/$tok/accept", @{}).Json.appointmentId
$d = Dash $t; Check "before completion: recovered 3000, realized 0" ($d.recoveredBookingValue -eq 3000 -and $d.realizedRecoveredValue -eq 0)
Sql "UPDATE dbo.Appointments SET StartAtUtc = DATEADD(day,-3,StartAtUtc), EndAtUtc = DATEADD(day,-3,EndAtUtc) WHERE Id IN ('$($appt.id)','$repId')"
$r = $t.Client.Send("POST", "/appointments/$repId/complete", @{}); Check "complete started replacement -> 200" ($r.Status -eq 200 -and $r.Json.status -eq "completed")
$past = $tomorrow.AddDays(-3)
$d = $t.Client.Send("GET", "/dashboard?fromUtc=$(PktToUtc $past 0)&toUtc=$(PktToUtc $past 24)", $null, $false).Json
Check "after completion: recovered 3000 and realized 3000" ($d.recoveredBookingValue -eq 3000 -and $d.realizedRecoveredValue -eq 3000 -and $d.completedBookingValue -eq 3000) ($d | ConvertTo-Json -Compress)

# ---- 5. Manual fill and races -----------------------------------------------------------------------------------------------
$t = New-Tenant "race"; $pub = New-Public
$ca = New-Customer $t "Cust A"; $cb = New-Customer $t "Cust B"; $cc = New-Customer $t "Cust C"
$appt = (New-Booking $t $ca 14).Json; $null = New-Entry $t $cb $true "high" $t.Staff.id
$case = (Cancel $t $appt).Json.recoveryCase
$tok = Token ($t.Client.Send("POST", "/recovery/$($case.id)/offers", @{}).Json.offerUrl)
$r = New-Booking $t $cc 14
Check "manual booking of the freed slot -> 201" ($r.Status -eq 201)
$cn = $t.Client.Send("GET", "/recovery/$($case.id)", $null, $false).Json
Check "manual fill closes the case and revokes its offer" ($cn.status -eq "closed" -and $cn.activeOfferId -eq $null -and $pub.Send("POST", "/public/offers/$tok/accept", @{}).Status -eq 409)
$d = Dash $t; Check "manual fill excluded from lost and at-risk" ($d.lostValue -eq 0 -and $d.atRiskValue -eq 0 -and $d.recoveredBookingValue -eq 0)
Check "exactly one occupant" ((Confirmed-At $t 14) -eq 1)

# Accept vs manual booking, truly concurrent from independent contexts
$ca2 = New-Customer $t "Cust A2"; $cb2 = New-Customer $t "Cust B2"; $cd2 = New-Customer $t "Cust D2"
$appt2 = (New-Booking $t $ca2 16).Json; $null = New-Entry $t $cb2 $true "high" $null 9 21
$case2 = (Cancel $t $appt2).Json.recoveryCase
$tok = Token ($t.Client.Send("POST", "/recovery/$($case2.id)/offers", @{}).Json.offerUrl)
$ownerB = New-Session $t; $pubB = New-Public
$tAccept = $pubB.Begin("POST", "/public/offers/$tok/accept", @{}); $tBook = $ownerB.Begin("POST", "/appointments", @{ customerId = $cd2.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot 16) })
$rAccept = $pubB.Finish($tAccept); $rBook = $ownerB.Finish($tBook)
$oneWins = ($rAccept.Status -eq 200 -and $rBook.Status -eq 409) -or ($rAccept.Status -eq 409 -and $rBook.Status -eq 201)
Check "REC-08 accept vs manual booking: exactly one wins" $oneWins "accept=$($rAccept.Status) book=$($rBook.Status)"
Check "REC-08 one occupant in the slot" ((Confirmed-At $t 16) -eq 1)

# Parallel accepts of the same token
$ca3 = New-Customer $t "Cust A3"; $cb3 = New-Customer $t "Cust B3"
$appt3 = (New-Booking $t $ca3 18).Json; $null = New-Entry $t $cb3 $true "normal" $null 9 21
$case3 = (Cancel $t $appt3).Json.recoveryCase
$tok = Token ($t.Client.Send("POST", "/recovery/$($case3.id)/offers", @{}).Json.offerUrl)
$p1 = New-Public; $p2 = New-Public; $p3 = New-Public
$k1 = $p1.Begin("POST", "/public/offers/$tok/accept", @{}); $k2 = $p2.Begin("POST", "/public/offers/$tok/accept", @{}); $k3 = $p3.Begin("POST", "/public/offers/$tok/accept", @{})
$x1 = $p1.Finish($k1); $x2 = $p2.Finish($k2); $x3 = $p3.Finish($k3)
Check "REC-07 parallel accepts: all 200 with the same appointment" ($x1.Status -eq 200 -and $x2.Status -eq 200 -and $x3.Status -eq 200 -and $x1.Json.appointmentId -eq $x2.Json.appointmentId -and $x2.Json.appointmentId -eq $x3.Json.appointmentId)
Check "REC-07 exactly one replacement" ((Confirmed-At $t 18) -eq 1)

# Parallel manual bookings for the same slot
$cx = New-Customer $t "Cust X"; $cy = New-Customer $t "Cust Y"; $ownerC = New-Session $t
$k1 = $t.Client.Begin("POST", "/appointments", @{ customerId = $cx.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot 19) })
$k2 = $ownerC.Begin("POST", "/appointments", @{ customerId = $cy.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot 19) })
$y1 = $t.Client.Finish($k1); $y2 = $ownerC.Finish($k2)
Check "BOOK-03 parallel bookings: one 201 and one 409" ((@($y1.Status, $y2.Status) | Sort-Object) -join "," -eq "201,409") "got $($y1.Status),$($y2.Status)"
Check "BOOK-03 one booking persisted" ((Confirmed-At $t 19) -eq 1)

# ---- 6. Offer expiry (needs the OfferExpiryMinutes=0 instance) --------------------------------------------------------------------
if ($ShortExpiryUrl) {
    $t = New-Tenant "expiry" $ShortExpiryUrl; $pub = New-Public $ShortExpiryUrl
    $ca = New-Customer $t "Cust A"; $cb = New-Customer $t "Cust B"
    $appt = (New-Booking $t $ca 14).Json; $null = New-Entry $t $cb $true "normal"
    $case = (Cancel $t $appt).Json.recoveryCase
    $tok = Token ($t.Client.Send("POST", "/recovery/$($case.id)/offers", @{}).Json.offerUrl)
    Start-Sleep -Seconds 2
    $r = $pub.Send("GET", "/public/offers/$tok", $null, $false); Check "REC-10 expired offer view -> 410" ($r.Status -eq 410)
    $r = $pub.Send("POST", "/public/offers/$tok/accept", @{}); Check "REC-10 expired accept -> 410, no replacement" ($r.Status -eq 410)
    Check "REC-10 no booking at the slot" ((Confirmed-At $t 14) -eq 0)
    $cn = $t.Client.Send("GET", "/recovery/$($case.id)", $null, $false).Json
    Check "REC-10 case reopened (slot still in the future)" ($cn.status -eq "open" -and $null -eq $cn.activeOfferId)
    $hist = @($t.Client.Send("GET", "/recovery/$($case.id)/offers", $null, $false).Json)
    Check "REC-10 offer recorded as expired" ($hist.Count -eq 1 -and $hist[0].status -eq "expired")
    Check "REC-10 expired candidate is skipped (no candidates left)" (@($t.Client.Send("GET", "/recovery/$($case.id)/candidates", $null, $false).Json).Count -eq 0)
}

if ($script:failures -gt 0) { Write-Host "`n$($script:failures) edge check(s) FAILED"; exit 1 }
Write-Host "`nAll edge checks passed."
