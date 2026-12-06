<#
.SYNOPSIS
  Verification of the customer active / inactive status: the isActive field and filter, the deactivation rules, and what an
  inactive customer can no longer do (be booked, join a waitlist, be offered a recovered slot, be invited to or seen in the portal).
.DESCRIPTION
  Creates disposable synthetic tenants (example.test addresses). Direct SQL is used only to read back stored values and to move one
  synthetic appointment into the past, and only on NafaFlow or NafaFlow_Test_*. Role checks need the demo staff login
  (-StaffEmail/-StaffPassword, the owner is the demo owner of the same business); without them they are skipped.
  Nothing secret is printed.
.EXAMPLE
  ./deployment/scripts/Verify-CustomerStatus.ps1 -BaseUrl http://localhost:5111 -Database NafaFlow_Test_cust1 -OwnerEmail o@example.test -OwnerPassword $env:OWNER_PW -StaffEmail s@example.test -StaffPassword $env:STAFF_PW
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
function TokenOf([string]$url) { return $url.Substring($url.LastIndexOf('/') + 1) }
function PortalCsrf($c) { $c.Csrf = $c.Send("GET", "/portal/auth/csrf", $null, $false).Json.csrfToken }

function New-Owner([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Status $label $run"; name = "Status Owner"; email = "$label-$run@example.test"; password = (Pw) })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status) $($r.Raw)" }
    $c.RefreshCsrf()
    $svc = $c.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
    $staff = $c.Send("POST", "/staff", @{ name = "Ayesha Khan"; isActive = $true }).Json
    return @{ Client = $c; Service = $svc; Staff = $staff; BusinessId = $r.Json.business.id; Name = "Status $label $run" }
}
function New-Cust($t, [string]$name, [string]$email, [string]$phone) {
    $body = @{ name = $name }
    if ($email) { $body.email = $email }
    if ($phone) { $body.phone = $phone }
    return $t.Client.Send("POST", "/customers", $body).Json
}
function SetActive($t, $cust, $active) {
    $body = @{ name = $cust.name; isActive = $active }
    if ($cust.email) { $body.email = $cust.email }
    if ($cust.phone) { $body.phone = $cust.phone }
    return $t.Client.Send("PUT", "/customers/$($cust.id)", $body)
}
function Book($t, $cust, [int]$hour) {
    return $t.Client.Send("POST", "/appointments", @{ customerId = $cust.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot $hour) })
}
function Entry($t, $cust, [int]$fromHour = 9, [int]$toHour = 20) {
    return $t.Client.Send("POST", "/waitlist", @{ customerId = $cust.id; serviceId = $t.Service.id; availableFromUtc = (Slot $fromHour); availableToUtc = (Slot $toHour); consentToContact = $true; priority = "normal" })
}
function DbActive($cust) { return (Sql "SELECT CAST(IsActive AS varchar(1)) FROM dbo.Customers WHERE Id = '$($cust.id)'") }

$A = New-Owner "A"; $B = New-Owner "B"; $c = $A.Client

# ---- Default, create and read-back ------------------------------------------------------------------------------------
$c1 = New-Cust $A "Active Customer" $null "+923001230101"
Check "a new customer is active by default (isActive true in the response)" ($c1.isActive -eq $true)
Check "stored IsActive is 1" ((DbActive $c1) -eq "1")
$r = $c.Send("POST", "/customers", @{ name = "Created Inactive"; phone = "+923001230102"; isActive = $false })
Check "a customer can be created inactive -> 201 isActive false" ($r.Status -eq 201 -and $r.Json.isActive -eq $false); $cInactiveNew = $r.Json
$r = $c.Send("POST", "/customers", @{ name = "Bad Flag"; phone = "+923001230103"; isActive = "yes" })
Check "isActive that is not a boolean -> 400" ($r.Status -eq 400)
$list = $c.Send("GET", "/customers?pageSize=100", $null, $false)
Check "list items carry isActive" (@($list.Json.items | Where-Object { $null -eq $_.isActive }).Count -eq 0 -and $list.Json.totalCount -eq 2)
$act = $c.Send("GET", "/customers?active=true", $null, $false); $ina = $c.Send("GET", "/customers?active=false", $null, $false)
Check "filter active=true returns only active customers" ($act.Json.totalCount -eq 1 -and $act.Json.items[0].id -eq $c1.id)
Check "filter active=false returns only inactive customers" ($ina.Json.totalCount -eq 1 -and $ina.Json.items[0].id -eq $cInactiveNew.id)
$r = $c.Send("GET", "/customers?active=maybe", $null, $false); Check "filter active=maybe -> 400" ($r.Status -eq 400)
$r = $c.Send("GET", "/customers?active=false&q=Created", $null, $false); Check "filter combines with search" ($r.Status -eq 200 -and $r.Json.totalCount -eq 1)

# ---- Updating without isActive keeps the status ------------------------------------------------------------------------
$r = $c.Send("PUT", "/customers/$($cInactiveNew.id)", @{ name = "Created Inactive Renamed"; phone = "+923001230102" })
Check "PUT without isActive keeps an inactive customer inactive" ($r.Status -eq 200 -and $r.Json.isActive -eq $false -and $r.Json.name -eq "Created Inactive Renamed")
$cInactiveNew = $r.Json
$r = SetActive $A $cInactiveNew $true; Check "reactivate -> 200 isActive true" ($r.Status -eq 200 -and $r.Json.isActive -eq $true -and (DbActive $cInactiveNew) -eq "1")
$r = $c.Send("PUT", "/customers/$($c1.id)", @{ name = "Active Customer"; phone = "+923001230101" })
Check "PUT without isActive keeps an active customer active" ($r.Status -eq 200 -and $r.Json.isActive -eq $true)

# ---- Deactivating is refused while upcoming appointments exist ---------------------------------------------------------
$r = Book $A $c1 10; Check "book an active customer -> 201" ($r.Status -eq 201); $appt1 = $r.Json
$r = SetActive $A $c1 $false
Check "deactivate with an upcoming confirmed appointment -> 409" ($r.Status -eq 409 -and $r.Raw -match "upcoming")
Check "the customer is still active after the refusal" ((DbActive $c1) -eq "1")
$r = $c.Send("POST", "/appointments/$($appt1.id)/cancel", @{ reason = "Customer asked to cancel" }); Check "cancel the upcoming appointment" ($r.Status -eq 200)
$r = SetActive $A $c1 $false
Check "deactivate after the appointment is cancelled -> 200 isActive false" ($r.Status -eq 200 -and $r.Json.isActive -eq $false -and (DbActive $c1) -eq "0")
$r = SetActive $A $c1 $false; Check "deactivating an inactive customer again is a no-op -> 200" ($r.Status -eq 200 -and $r.Json.isActive -eq $false)
$hist = $c.Send("GET", "/appointments?pageSize=100", $null, $false)
Check "the inactive customer's history is kept (cancelled appointment still listed)" (@($hist.Json.items | Where-Object { $_.id -eq $appt1.id -and $_.status -eq "cancelled" }).Count -eq 1)

# ---- An inactive customer cannot be booked or waitlisted ---------------------------------------------------------------
$r = Book $A $c1 11
Check "booking an inactive customer -> 400 on customerId" ($r.Status -eq 400 -and $r.Raw -match "customerId" -and $r.Raw -match "inactive")
$r = Entry $A $c1; Check "new waitlist entry for an inactive customer -> 400 on customerId" ($r.Status -eq 400 -and $r.Raw -match "customerId" -and $r.Raw -match "inactive")
$r = SetActive $A $c1 $true; Check "reactivate -> 200" ($r.Status -eq 200 -and $r.Json.isActive -eq $true)
$r = Book $A $c1 11; Check "booking works again after reactivation -> 201" ($r.Status -eq 201); $appt2 = $r.Json
$c.Send("POST", "/appointments/$($appt2.id)/cancel", @{ reason = "Test cleanup" }) | Out-Null
$r = Entry $A $c1; Check "waitlist entry works again after reactivation -> 201" ($r.Status -eq 201); $e1 = $r.Json

# An existing waiting entry may be edited while its customer is inactive, but cannot be moved to another inactive customer
$c3 = New-Cust $A "Waitlisted Customer" $null "+923001230104"
$r = Entry $A $c3; Check "entry for an active customer -> 201" ($r.Status -eq 201); $e3 = $r.Json
SetActive $A $c3 $false | Out-Null
$r = $c.Send("PUT", "/waitlist/$($e3.id)", @{ customerId = $c3.id; serviceId = $A.Service.id; availableFromUtc = (Slot 9); availableToUtc = (Slot 19); consentToContact = $true; priority = "high" })
Check "editing an entry whose customer became inactive keeps working -> 200" ($r.Status -eq 200 -and $r.Json.priority -eq "high")
SetActive $A $c1 $false | Out-Null
$r = $c.Send("PUT", "/waitlist/$($e3.id)", @{ customerId = $c1.id; serviceId = $A.Service.id; availableFromUtc = (Slot 9); availableToUtc = (Slot 19); consentToContact = $true; priority = "high" })
Check "moving an entry to another inactive customer -> 400" ($r.Status -eq 400 -and $r.Raw -match "inactive")
SetActive $A $c1 $true | Out-Null

# ---- Recovery: inactive customers are not candidates and cannot take a pending offer ---------------------------------------
$cx = New-Cust $A "Cancelling Customer" $null "+923001230105"
$c4 = New-Cust $A "Active Candidate" $null "+923001230106"
$c5 = New-Cust $A "Offered Then Deactivated" $null "+923001230107"
$apptX = (Book $A $cx 14).Json
$e4 = (Entry $A $c4).Json; $e5 = (Entry $A $c5).Json
$cancel = $c.Send("POST", "/appointments/$($apptX.id)/cancel", @{ reason = "Customer asked to cancel" })
Check "cancel opens a recovery case" ($cancel.Status -eq 200 -and $cancel.Json.recoveryCase.id); $case = $cancel.Json.recoveryCase
$cands = @($c.Send("GET", "/recovery/$($case.id)/candidates", $null, $false).Json)
$names = ($cands | ForEach-Object { $_.customerName }) -join "|"
Check "candidates are the active customers only (c3 is inactive and is left out)" ($cands.Count -eq 3 -and $names -match "Active Candidate" -and $names -match "Offered Then Deactivated" -and $names -match "Active Customer" -and $names -notmatch "Waitlisted Customer")
$off = $c.Send("POST", "/recovery/$($case.id)/offers", @{})
Check "an offer goes to the top active candidate -> 201" ($off.Status -eq 201 -and $off.Json.offerUrl)
$offerName = $off.Json.offer.customerName; $offerToken = TokenOf $off.Json.offerUrl
$offered = @($c4, $c5, $c1) | Where-Object { $_.name -eq $offerName } | Select-Object -First 1
Check "the offered customer is one of the active candidates" ($null -ne $offered)
$r = SetActive $A $offered $false
Check "a customer with a pending offer can be deactivated (no appointment yet) -> 200" ($r.Status -eq 200 -and $r.Json.isActive -eq $false)
$pub = New-ApiClient $BaseUrl; $pub.RefreshCsrf()
$r = $pub.Send("POST", "/public/offers/$offerToken/accept", @{})
Check "accepting the offer of a now-inactive customer is refused -> 409" ($r.Status -eq 409)
$bookedFor = Sql "SELECT COUNT(*) FROM dbo.Appointments WHERE CustomerId = '$($offered.id)' AND Status = 'confirmed'"
Check "no replacement appointment was booked for the inactive customer" ($bookedFor -eq "0")
SetActive $A $offered $true | Out-Null

# ---- Portal: invite, session and appointments are for active customers only ------------------------------------------------
$pEmail = "portal-$run@example.test"; $pPw = Pw
$p = New-Cust $A "Portal Customer" $pEmail $null
$pAppt = (Book $A $p 16).Json
Sql "UPDATE dbo.Appointments SET StartAtUtc = DATEADD(day,-3,StartAtUtc), EndAtUtc = DATEADD(day,-3,EndAtUtc) WHERE Id = '$($pAppt.id)'" | Out-Null
$inv = $c.Send("POST", "/customers/$($p.id)/portal-invite", @{}); Check "invite for an active customer -> 201" ($inv.Status -eq 201); $pToken = TokenOf $inv.Json.inviteUrl
$q = New-Cust $A "Invited Then Deactivated" "invited-$run@example.test" $null
$invQ = $c.Send("POST", "/customers/$($q.id)/portal-invite", @{}); $qToken = TokenOf $invQ.Json.inviteUrl
SetActive $A $q $false | Out-Null
$r = $pub.Send("GET", "/portal/invites/$qToken", $null, $false); Check "invite summary of a deactivated customer -> 409" ($r.Status -eq 409)
$pub.Csrf = $null; PortalCsrf $pub
$r = $pub.Send("POST", "/portal/invites/$qToken/accept", @{ password = (Pw) }); Check "accepting the invite of a deactivated customer -> 409" ($r.Status -eq 409)
$linked = Sql "SELECT COUNT(*) FROM dbo.CustomerAccountLinks WHERE CustomerId = '$($q.id)'"
Check "no portal account was linked to the deactivated customer" ($linked -eq "0")
$r = $c.Send("POST", "/customers/$($q.id)/portal-invite", @{}); Check "a new invite for an inactive customer -> 409" ($r.Status -eq 409 -and $r.Raw -match "inactive")
SetActive $A $q $true | Out-Null
$r = $c.Send("POST", "/customers/$($q.id)/portal-invite", @{}); Check "after reactivation a new invite works -> 201" ($r.Status -eq 201)

$pc = New-ApiClient $BaseUrl; PortalCsrf $pc
$r = $pc.Send("POST", "/portal/invites/$pToken/accept", @{ password = $pPw }); Check "active customer accepts the invite -> 200 with the business" ($r.Status -eq 200 -and $r.Json.businesses.Count -eq 1)
PortalCsrf $pc   # the token is tied to the new session
$mine = $pc.Send("GET", "/portal/appointments?scope=all", $null, $false); Check "portal lists the customer's appointment" ($mine.Json.totalCount -eq 1)
SetActive $A $p $false | Out-Null
$me = $pc.Send("GET", "/portal/me", $null, $false)
Check "deactivated customer: the business disappears from the portal session" ($me.Status -eq 200 -and $me.Json.businesses.Count -eq 0)
$mine = $pc.Send("GET", "/portal/appointments?scope=all", $null, $false); Check "deactivated customer: portal shows no appointments" ($mine.Status -eq 200 -and $mine.Json.totalCount -eq 0)
$r = $pc.Send("POST", "/portal/appointments/$($pAppt.id)/cancel", @{ reason = "Trying anyway" }); Check "deactivated customer: cancel -> 404" ($r.Status -eq 404)
$lc = New-ApiClient $BaseUrl; PortalCsrf $lc
$r = $lc.Send("POST", "/portal/auth/login", @{ email = $pEmail; password = $pPw }); Check "the portal account can still sign in, with no businesses" ($r.Status -eq 200 -and $r.Json.businesses.Count -eq 0)
SetActive $A $p $true | Out-Null
$me = $pc.Send("GET", "/portal/me", $null, $false); Check "reactivated: the business is back in the portal session" ($me.Status -eq 200 -and $me.Json.businesses.Count -eq 1)
$mine = $pc.Send("GET", "/portal/appointments?scope=all", $null, $false); Check "reactivated: the appointment is back" ($mine.Json.totalCount -eq 1)
$r = $pc.Send("POST", "/portal/appointments/$($pAppt.id)/cancel", @{ reason = "Trying after reactivation" }); Check "reactivated: cancel reaches the appointment (409 past, not 404)" ($r.Status -eq 409)

# ---- Tenant isolation and roles -------------------------------------------------------------------------------------------
$r = SetActive $B $c1 $false; Check "another tenant cannot change the status -> 404" ($r.Status -eq 404 -and (DbActive $c1) -eq "1")
$r = $B.Client.Send("GET", "/customers?active=false", $null, $false); Check "another tenant's list shows none of these customers" ($r.Json.totalCount -eq 0)
$r = SetActive $A ([pscustomobject]@{ id = [Guid]::NewGuid(); name = "Nobody"; phone = "+923001230199"; email = $null }) $false; Check "unknown customer -> 404" ($r.Status -eq 404)
$anon = New-ApiClient $BaseUrl; $anon.RefreshCsrf()
$r = $anon.Send("PUT", "/customers/$($c1.id)", @{ name = "x"; phone = "+923001230101"; isActive = $false }); Check "without a session -> 401" ($r.Status -eq 401)
$saved = $c.Csrf; $c.Csrf = $null
$r = $c.Send("PUT", "/customers/$($c1.id)", @{ name = "Active Customer"; phone = "+923001230101"; isActive = $false }, $false); Check "without CSRF -> 400" ($r.Status -eq 400); $c.Csrf = $saved

if ($StaffEmail -and $OwnerEmail) {
    $o = New-ApiClient $BaseUrl; $o.RefreshCsrf()
    $r = $o.Send("POST", "/auth/login", @{ email = $OwnerEmail; password = $OwnerPassword }); if ($r.Status -ne 200) { throw "owner login failed" }; $o.RefreshCsrf()
    $s = New-ApiClient $BaseUrl; $s.RefreshCsrf()
    $r = $s.Send("POST", "/auth/login", @{ email = $StaffEmail; password = $StaffPassword }); if ($r.Status -ne 200) { throw "staff login failed" }; $s.RefreshCsrf()
    $dc = $o.Send("POST", "/customers", @{ name = "Role Check $run"; phone = "+923001230188" }).Json
    $r = $s.Send("PUT", "/customers/$($dc.id)", @{ name = $dc.name; phone = $dc.phone; isActive = $false }); Check "staff can deactivate a customer -> 200" ($r.Status -eq 200 -and $r.Json.isActive -eq $false)
    $r = $o.Send("PUT", "/customers/$($dc.id)", @{ name = $dc.name; phone = $dc.phone; isActive = $true }); Check "owner can reactivate a customer -> 200" ($r.Status -eq 200 -and $r.Json.isActive -eq $true)
} else { Write-Host "SKIP  role checks need -OwnerEmail/-StaffEmail" }

Write-Host ""
if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) failed."; exit 1 }
Write-Host "Customer status verification passed."
