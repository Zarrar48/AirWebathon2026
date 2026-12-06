<#
.SYNOPSIS
  End-to-end HTTP smoke test of the NafaFlow recovery workflow against a running instance.
.DESCRIPTION
  Registers a disposable synthetic business, books, cancels, ranks, issues an offer, accepts it from a cookie-less
  "customer" client, and verifies metrics, idempotency, conflicts, CSRF and auth behaviour.
  No tokens or passwords are printed. Use only against local/test instances or an approved synthetic demo.
.EXAMPLE
  ./deployment/scripts/Smoke-Test.ps1 -BaseUrl http://localhost:5080
#>
param([string]$BaseUrl = "http://localhost:5080")
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Net.Http

$script:failures = 0
function Check([string]$name, [bool]$ok, [string]$info = "") {
    if ($ok) { Write-Host "PASS  $name" } else { Write-Host "FAIL  $name $info"; $script:failures++ }
}

# Cookie-aware HTTP client with CSRF handling (built at runtime so Add-Type has already loaded System.Net.Http)
function New-ApiClient([string]$base) {
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.CookieContainer = New-Object System.Net.CookieContainer
    $handler.UseCookies = $true
    $client = [pscustomobject]@{ Http = (New-Object System.Net.Http.HttpClient($handler)); Base = $base.TrimEnd('/'); Csrf = $null }
    $client | Add-Member -MemberType ScriptMethod -Name RefreshCsrf -Value {
        $r = $this.Send("GET", "/auth/csrf", $null, $false)
        $this.Csrf = $r.Json.csrfToken
    }
    # Returns @{ Status; Json; Raw; ContentType }
    $client | Add-Member -MemberType ScriptMethod -Name Send -Value {
        param([string]$method, [string]$path, $body, $withCsrf = $true)
        $req = New-Object System.Net.Http.HttpRequestMessage ([System.Net.Http.HttpMethod]::new($method)), "$($this.Base)/api/v1$path"
        if ($withCsrf -and $this.Csrf) { $req.Headers.Add("X-CSRF-TOKEN", $this.Csrf) }
        if ($null -ne $body) {
            $req.Content = New-Object System.Net.Http.StringContent (($body | ConvertTo-Json -Depth 8 -Compress)), ([Text.Encoding]::UTF8), "application/json"
        } elseif ($method -ne "GET") {
            $req.Content = New-Object System.Net.Http.StringContent "{}", ([Text.Encoding]::UTF8), "application/json"
        }
        $resp = $this.Http.SendAsync($req).GetAwaiter().GetResult()
        $raw = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $json = $null
        if ($raw) { try { $json = $raw | ConvertFrom-Json } catch { } }
        return @{ Status = [int]$resp.StatusCode; Json = $json; Raw = $raw; ContentType = $resp.Content.Headers.ContentType }
    }
    return $client
}

$run = [Guid]::NewGuid().ToString("N").Substring(0, 8)
$email = "smoke-$run@example.test"
$password = [Guid]::NewGuid().ToString("N") + "Aa1"   # disposable, never printed

$owner = New-ApiClient $BaseUrl
$customer = New-ApiClient $BaseUrl   # public customer: no session cookie

# Health, CSRF and auth basics
$r = $owner.Send("GET", "/health", $null, $false); Check "health 200" ($r.Status -eq 200 -and $r.Json.status -eq "healthy")
$owner.RefreshCsrf()
$r = $owner.Send("POST", "/auth/register", @{ businessName = "Smoke Salon $run"; name = "Smoke Owner"; email = $email; password = "short" })
Check "register weak password -> 400" ($r.Status -eq 400)
$r = $owner.Send("POST", "/auth/register", @{ businessName = "Smoke Salon $run"; name = "Smoke Owner"; email = $email; password = $password })
Check "register -> 201" ($r.Status -eq 201 -and $r.Json.user.role -eq "owner")
$owner.RefreshCsrf()
$r = $owner.Send("POST", "/auth/register", @{ businessName = "Smoke Salon $run"; name = "Smoke Owner"; email = $email; password = $password })
Check "duplicate email -> 409" ($r.Status -eq 409)
$r = $owner.Send("GET", "/auth/me", $null, $false); Check "me -> 200" ($r.Status -eq 200 -and $r.Json.business.currency -eq "PKR")
$r = $customer.Send("GET", "/auth/me", $null, $false); Check "anonymous me -> 401" ($r.Status -eq 401 -and $r.ContentType.MediaType -eq "application/problem+json")
$saved = $owner.Csrf; $owner.Csrf = $null
$r = $owner.Send("POST", "/services", @{ name = "No CSRF"; durationMinutes = 60; price = 3000; isActive = $true }, $false)
Check "missing CSRF -> 400" ($r.Status -eq 400); $owner.Csrf = $saved
$r = $owner.Send("GET", "/no-such-route", $null, $false); Check "unknown API route -> 404 problem+json" ($r.Status -eq 404 -and $r.ContentType.MediaType -eq "application/problem+json")

# Catalog
$svc = $owner.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
$r = $owner.Send("POST", "/services", @{ name = "Bad"; durationMinutes = 5; price = 0; isActive = $true }); Check "invalid service -> 400" ($r.Status -eq 400)
$staff = $owner.Send("POST", "/staff", @{ name = "Ayesha"; isActive = $true }).Json
$a = $owner.Send("POST", "/customers", @{ name = "Customer A"; phone = "03001230001" }).Json
$b = $owner.Send("POST", "/customers", @{ name = "Customer B"; phone = "+923001230002" }).Json
$c = $owner.Send("POST", "/customers", @{ name = "Customer C"; email = "c-$run@example.test" }).Json
$d = $owner.Send("POST", "/customers", @{ name = "Customer D"; phone = "+923001230004" }).Json
Check "customer phone normalized" ($a.phone -eq "+923001230001")
$r = $owner.Send("POST", "/customers", @{ name = "No contact" }); Check "customer needs contact -> 400" ($r.Status -eq 400)

# Booking: tomorrow 14:00 PKT = 09:00Z
$tomorrow = (Get-Date).ToUniversalTime().AddHours(5).Date.AddDays(1)   # PKT date
function PktToUtc([datetime]$day, [int]$hour) { return $day.AddHours($hour - 5).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'") }
$start = PktToUtc $tomorrow 14
$r = $owner.Send("POST", "/appointments", @{ customerId = $a.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = $start })
Check "book appointment -> 201 with price snapshot" ($r.Status -eq 201 -and $r.Json.price -eq 3000 -and $r.Json.endAtUtc -eq (PktToUtc $tomorrow 15))
$appt = $r.Json
$r = $owner.Send("POST", "/appointments", @{ customerId = $b.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = $start })
Check "same staff overlap -> 409" ($r.Status -eq 409)
$r = $owner.Send("POST", "/appointments", @{ customerId = $b.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = (PktToUtc $tomorrow 15) })
Check "adjacent slot allowed" ($r.Status -eq 201)
$adjacent = $r.Json
$r = $owner.Send("POST", "/appointments", @{ customerId = $b.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = (PktToUtc $tomorrow 22) })
Check "after hours -> 400" ($r.Status -eq 400)
$r = $owner.Send("POST", "/appointments", @{ customerId = $b.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = "2020-01-01T09:00:00Z" })
Check "past slot -> 400" ($r.Status -eq 400)
# the adjacent booking for B must not block B's waitlist match at 14:00-15:00
$r = $owner.Send("POST", "/appointments/$($adjacent.id)/cancel", @{ reason = "smoke cleanup" }); Check "cancel adjacent -> 200" ($r.Status -eq 200)
$caseAdjacent = $r.Json.recoveryCase

# Waitlist
function Entry($customerId, $consent, $priority, $staffId) {
    $body = @{ customerId = $customerId; serviceId = $svc.id; availableFromUtc = (PktToUtc $tomorrow 13); availableToUtc = (PktToUtc $tomorrow 17); consentToContact = $consent; priority = $priority }
    if ($staffId) { $body.preferredStaffId = $staffId }
    return $owner.Send("POST", "/waitlist", $body)
}
$rb = Entry $b.id $true "high" $staff.id; $rc = Entry $c.id $true "normal" $null; $rd = Entry $d.id $false "high" $null
$wb = $rb.Json; $wc = $rc.Json; $wd = $rd.Json
Check "waitlist B/C/D created -> 201" ($rb.Status -eq 201 -and $rc.Status -eq 201 -and $rd.Status -eq 201) "B=$($rb.Status) C=$($rc.Status) D=$($rd.Status) $($rd.Raw)"
Check "waitlist consent stored" ($wb.status -eq "waiting" -and $wd.consentToContact -eq $false)

# Dashboard before cancellation
$from = PktToUtc $tomorrow 0; $to = PktToUtc $tomorrow 24
$dash = $owner.Send("GET", "/dashboard?fromUtc=$from&toUtc=$to", $null, $false).Json
Check "dashboard before: atRisk 3000 (only the adjacent cancelled slot)" ($dash.atRiskValue -eq 3000) "atRisk=$($dash.atRiskValue)"

# Cancellation and recovery
$r = $owner.Send("POST", "/appointments/$($appt.id)/cancel", @{ reason = "customer request" })
Check "cancel -> 200 open case" ($r.Status -eq 200 -and $r.Json.recoveryCase.status -eq "open" -and $r.Json.appointment.status -eq "cancelled")
$case = $r.Json.recoveryCase
$r2 = $owner.Send("POST", "/appointments/$($appt.id)/cancel", @{ reason = "again" })
Check "repeat cancel idempotent (same case)" ($r2.Status -eq 200 -and $r2.Json.recoveryCase.id -eq $case.id)
$dash = $owner.Send("GET", "/dashboard?fromUtc=$from&toUtc=$to", $null, $false).Json
Check "dashboard: atRisk rises by 3000 after cancel" ($dash.atRiskValue -eq 6000) "atRisk=$($dash.atRiskValue)"

$cands = $owner.Send("GET", "/recovery/$($case.id)/candidates", $null, $false).Json
Check "candidates: B first, D excluded, A excluded" ($cands.Count -eq 2 -and $cands[0].customerName -eq "Customer B" -and $cands[0].score -ge 90) "got $($cands.Count)"
Check "score reasons explained" (($cands[0].reasons -join ";") -like "Service match +50*Available for entire slot +20*Preferred staff +10*High priority +10*")

# Offer
$r = $owner.Send("POST", "/recovery/$($case.id)/offers", @{ waitlistEntryId = $wd.id }); Check "offer for ineligible (no consent) -> 409" ($r.Status -eq 409)
$r = $owner.Send("POST", "/recovery/$($case.id)/offers", @{})
Check "offer created -> 201 with URL" ($r.Status -eq 201 -and $r.Json.offerUrl -like "*/offer/*" -and $r.Json.case.status -eq "offered")
$offerUrl = $r.Json.offerUrl; $token = $offerUrl.Substring($offerUrl.LastIndexOf('/') + 1)
$r = $owner.Send("POST", "/recovery/$($case.id)/offers", @{}); Check "second pending offer -> 409" ($r.Status -eq 409)

# Public customer view and accept (separate cookie-less client)
$customer.RefreshCsrf()
$r = $customer.Send("GET", "/public/offers/$token", $null, $false)
Check "public view: safe fields only" ($r.Status -eq 200 -and $r.Json.price -eq 3000 -and -not ($r.Raw -match "Customer|customerId|phone|email|businessId"))
$r = $customer.Send("GET", "/public/offers/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", $null, $false); Check "unknown token -> 404" ($r.Status -eq 404)
$r = $customer.Send("POST", "/public/offers/$token/accept", @{}); Check "accept -> 200" ($r.Status -eq 200 -and $r.Json.status -eq "accepted" -and $r.Json.appointmentId)
$replacementId = $r.Json.appointmentId
$r = $customer.Send("POST", "/public/offers/$token/accept", @{}); Check "repeat accept idempotent (same appointment)" ($r.Status -eq 200 -and $r.Json.appointmentId -eq $replacementId)
$r = $customer.Send("POST", "/public/offers/$token/decline", @{}); Check "decline after accept -> 409" ($r.Status -eq 409)

# Results
$dash = $owner.Send("GET", "/dashboard?fromUtc=$from&toUtc=$to", $null, $false).Json
Check "dashboard: recovered 3000, atRisk back to 3000, realized 0" ($dash.recoveredBookingValue -eq 3000 -and $dash.atRiskValue -eq 3000 -and $dash.realizedRecoveredValue -eq 0) ($dash | ConvertTo-Json -Compress)
$rep = $owner.Send("GET", "/appointments/$replacementId", $null, $false).Json
Check "replacement confirmed for B, same slot and price" ($rep.status -eq "confirmed" -and $rep.customerName -eq "Customer B" -and $rep.startAtUtc -eq $appt.startAtUtc -and $rep.price -eq 3000)
$list = $owner.Send("GET", "/appointments?fromUtc=$from&toUtc=$to&staffId=$($staff.id)", $null, $false).Json
Check "no double booking for the slot" (@($list.items | Where-Object { $_.status -eq "confirmed" -and $_.startAtUtc -eq $appt.startAtUtc }).Count -eq 1)
$caseNow = $owner.Send("GET", "/recovery/$($case.id)", $null, $false).Json
Check "case recovered with replacement" ($caseNow.status -eq "recovered" -and $caseNow.replacementAppointmentId -eq $replacementId)

# Manual booking over the filled slot is rejected
$r = $owner.Send("POST", "/appointments", @{ customerId = $c.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = $start }); Check "booking recovered slot -> 409" ($r.Status -eq 409)

# Logout
$r = $owner.Send("POST", "/auth/logout", @{}); Check "logout -> 204" ($r.Status -eq 204)
$r = $owner.Send("GET", "/auth/me", $null, $false); Check "after logout me -> 401" ($r.Status -eq 401)

if ($script:failures -gt 0) { Write-Host "`n$($script:failures) check(s) FAILED"; exit 1 }
Write-Host "`nAll smoke checks passed."
