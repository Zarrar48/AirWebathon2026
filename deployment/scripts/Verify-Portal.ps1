<#
.SYNOPSIS
  Verification of the customer portal: invites, accept, customer login, own-appointments only, tenant isolation,
  customer cancel feeding the recovery flow, idempotency, invite expiry/reuse, role separation and token hygiene.
.DESCRIPTION
  Creates disposable synthetic tenants and customers (example.test addresses). The expired-invite and past-appointment
  fixtures use sqlcmd against the target dev database, scoped to rows created by this run. Never run against a shared or
  production database. No tokens, passwords or cookies are printed.
.EXAMPLE
  ./deployment/scripts/Verify-Portal.ps1 -BaseUrl http://localhost:5090 -Database NafaFlow_Test_portal -RateLimitedUrl http://localhost:5092 -ApiLog $env:TEMP\portal-api.log
#>
param(
    [string]$BaseUrl = "http://localhost:5080",
    [string]$Server = ".\SQLEXPRESS",
    [string]$Database = "NafaFlow",
    [string]$RateLimitedUrl,   # optional: second instance started with NafaFlow__AuthRateLimitPerMinute=5
    [string]$ApiLog   # optional: API stdout log; asserts no invite token or customer email appears in it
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
function PropNames($o) { return (($o.PSObject.Properties.Name | Sort-Object) -join ",") }
function TokenOf([string]$url) { return $url.Substring($url.LastIndexOf('/') + 1) }
function PortalCsrf($c) { $c.Csrf = $c.Send("GET", "/portal/auth/csrf", $null, $false).Json.csrfToken }
function StaffCsrf($c) { $c.RefreshCsrf() }

function New-Owner([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $email = "$label-$run@example.test"; $pw = Pw
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Portal $label $run"; name = "Portal Owner"; email = $email; password = $pw })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status) $($r.Raw)" }
    $c.RefreshCsrf()
    $svc = $c.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
    $staff = $c.Send("POST", "/staff", @{ name = "Ayesha Khan"; isActive = $true }).Json
    return @{ Client = $c; Email = $email; Password = $pw; Service = $svc; Staff = $staff; Name = "Portal $label $run" }
}
function New-Cust($t, [string]$name, [string]$email, [string]$phone) {
    $body = @{ name = $name }
    if ($email) { $body.email = $email }
    if ($phone) { $body.phone = $phone }
    return $t.Client.Send("POST", "/customers", $body).Json
}
function Book($t, $cust, [int]$hour) {
    $r = $t.Client.Send("POST", "/appointments", @{ customerId = $cust.id; staffId = $t.Staff.id; serviceId = $t.Service.id; startAtUtc = (Slot $hour) })
    if ($r.Status -ne 201) { throw "book failed: $($r.Status) $($r.Raw)" }
    return $r.Json
}
function Invite($t, $cust) { return $t.Client.Send("POST", "/customers/$($cust.id)/portal-invite", @{}) }

# ---- Fixtures --------------------------------------------------------------------------------------------------------
$A = New-Owner "A"; $B = New-Owner "B"
$aliceEmail = "alice-$run@example.test"; $bobEmail = "bob-$run@example.test"; $daveEmail = "dave-$run@example.test"
$alice = New-Cust $A "Alice Rahman" $aliceEmail $null
$bob   = New-Cust $A "Bob Siddiqui" $null "+923001230099"      # phone only: must supply an email when accepting
$dave  = New-Cust $A "Dave Qureshi" $daveEmail $null
$aliceB = New-Cust $B "Alice Rahman" $aliceEmail $null          # same email, different business, NOT linked yet
$a1 = Book $A $alice 10; $a2 = Book $A $alice 12; $aPast = Book $A $alice 16; $bobAppt = Book $A $bob 14
$bAppt = Book $B $aliceB 11
Sql "UPDATE dbo.Appointments SET StartAtUtc = DATEADD(day,-3,StartAtUtc), EndAtUtc = DATEADD(day,-3,EndAtUtc) WHERE Id = '$($aPast.id)'" | Out-Null

# ---- Invite creation (staff) -------------------------------------------------------------------------------------------
$anon = New-ApiClient $BaseUrl; $anon.RefreshCsrf()
$r = $anon.Send("POST", "/customers/$($alice.id)/portal-invite", @{}); Check "invite without session -> 401" ($r.Status -eq 401)
$saved = $A.Client.Csrf; $A.Client.Csrf = $null
$r = $A.Client.Send("POST", "/customers/$($alice.id)/portal-invite", @{}, $false); Check "invite without CSRF -> 400" ($r.Status -eq 400); $A.Client.Csrf = $saved
$r = $B.Client.Send("POST", "/customers/$($alice.id)/portal-invite", @{}); Check "invite for another tenant's customer -> 404" ($r.Status -eq 404)
$r = $A.Client.Send("POST", "/customers/$([Guid]::NewGuid())/portal-invite", @{}); Check "invite for unknown customer -> 404" ($r.Status -eq 404)
$inv = Invite $A $alice
Check "invite created -> 201 with link and expiry" ($inv.Status -eq 201 -and $inv.Json.inviteUrl -match '/portal/invite/[A-Za-z0-9_-]{43}$' -and $inv.Json.expiresAtUtc)
Check "invite response has exactly inviteUrl + expiresAtUtc" ((PropNames $inv.Json) -eq "expiresAtUtc,inviteUrl")
$aliceToken = TokenOf $inv.Json.inviteUrl
$hex = Sql "SELECT CONVERT(varchar(64), TokenHash, 2) FROM dbo.PortalInvites WHERE CustomerId = '$($alice.id)'"
$b64 = $aliceToken.Replace('-', '+').Replace('_', '/') + "="
$expect = ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Convert]::FromBase64String($b64))) -replace '-', '')
Check "only the SHA-256 of the token is stored" ($hex -eq $expect)

# ---- Public invite lookup ----------------------------------------------------------------------------------------------
$pub = New-ApiClient $BaseUrl
$r = $pub.Send("GET", "/portal/invites/$aliceToken", $null, $false)
Check "invite summary -> 200 business + first name only" ($r.Status -eq 200 -and $r.Json.businessName -eq $A.Name -and $r.Json.customerFirstName -eq "Alice" -and $r.Json.requiresEmail -eq $false -and (PropNames $r.Json) -eq "businessName,customerFirstName,expiresAtUtc,requiresEmail")
$r = $pub.Send("GET", "/portal/invites/$([Convert]::ToBase64String([byte[]](1..32)).Replace('+','-').Replace('/','_').TrimEnd('='))", $null, $false); Check "unknown token -> 404" ($r.Status -eq 404)
$r = $pub.Send("GET", "/portal/invites/short", $null, $false); Check "malformed token -> 404" ($r.Status -eq 404 -and $r.ContentType.MediaType -eq "application/problem+json")
$resp = $pub.Http.GetAsync("$BaseUrl/api/v1/portal/invites/$aliceToken").GetAwaiter().GetResult()
Check "invite summary is Cache-Control no-store" ($resp.Headers.CacheControl.NoStore -eq $true)

# ---- Accept ------------------------------------------------------------------------------------------------------------
$alicePw = Pw
$c1 = New-ApiClient $BaseUrl; PortalCsrf $c1
$r = $c1.Send("POST", "/portal/invites/$aliceToken/accept", @{ password = "short" }); Check "accept weak password -> 400" ($r.Status -eq 400)
$saved = $c1.Csrf; $c1.Csrf = $null
$r = $c1.Send("POST", "/portal/invites/$aliceToken/accept", @{ password = $alicePw }, $false); Check "accept without CSRF -> 400" ($r.Status -eq 400); $c1.Csrf = $saved
$r = $c1.Send("POST", "/portal/invites/$aliceToken/accept", @{ password = $alicePw })
Check "accept -> 200 with the account email" ($r.Status -eq 200 -and $r.Json.email -eq $aliceEmail)
Check "accept session lists only the invited business" ($r.Json.businesses.Count -eq 1 -and $r.Json.businesses[0].name -eq $A.Name -and $r.Json.businesses[0].customerFirstName -eq "Alice")
$aliceBizId = $r.Json.businesses[0].id
PortalCsrf $c1
$r = $c1.Send("POST", "/portal/invites/$aliceToken/accept", @{ password = $alicePw }); Check "accept used invite again -> 409" ($r.Status -eq 409)
$r = $pub.Send("GET", "/portal/invites/$aliceToken", $null, $false); Check "used invite summary -> 409" ($r.Status -eq 409)
$r = Invite $A $alice; Check "invite for an already linked customer -> 409" ($r.Status -eq 409)

# ---- Own appointments only ---------------------------------------------------------------------------------------------
PortalCsrf $c1
$r = $c1.Send("GET", "/portal/me", $null, $false); Check "portal me -> 200" ($r.Status -eq 200 -and $r.Json.businesses.Count -eq 1)
$up = $c1.Send("GET", "/portal/appointments", $null, $false)
$gotIds = (@($up.Json.items | ForEach-Object { $_.id } | Sort-Object)) -join ","; $wantIds = (@($a1.id, $a2.id) | Sort-Object) -join ","
Check "upcoming lists exactly Alice's 2 future bookings (not Bob's, not the other business)" ($up.Status -eq 200 -and $up.Json.totalCount -eq 2 -and $gotIds -eq $wantIds)
Check "upcoming sorted by start and cancellable" ($up.Json.items[0].startAtUtc -lt $up.Json.items[1].startAtUtc -and $up.Json.items[0].canCancel -eq $true)
Check "appointment fields are limited to the customer's view" ((PropNames $up.Json.items[0]) -eq "businessName,canCancel,currency,endAtUtc,id,paymentStatus,price,serviceName,staffFirstName,startAtUtc,status" -and $up.Json.items[0].staffFirstName -eq "Ayesha" -and $up.Json.items[0].price -eq 3000)
Check "raw response carries no other customer, phone or notes" (-not ($up.Raw -match "Bob|Siddiqui|\+9230012300|customerName|notes|customerId"))
$past = $c1.Send("GET", "/portal/appointments?scope=past", $null, $false)
Check "past scope lists the earlier appointment, not cancellable" ($past.Json.totalCount -eq 1 -and $past.Json.items[0].id -eq $aPast.id -and $past.Json.items[0].canCancel -eq $false)
$all = $c1.Send("GET", "/portal/appointments?scope=all&pageSize=2&page=2", $null, $false); Check "paging works (total 3, page 2 has 1)" ($all.Json.totalCount -eq 3 -and $all.Json.items.Count -eq 1)
$r = $c1.Send("GET", "/portal/appointments?scope=nonsense", $null, $false); Check "bad scope -> 400" ($r.Status -eq 400)

# ---- Isolation: same email in another business, not linked ----------------------------------------------------------------
Check "same-email customer of business B is not visible" (-not ($up.Raw -match $B.Name))
PortalCsrf $c1
$r = $c1.Send("POST", "/portal/appointments/$($bAppt.id)/cancel", @{ reason = "not mine" }); Check "cancel another business's appointment (same email) -> 404" ($r.Status -eq 404)
$r = $c1.Send("POST", "/portal/appointments/$($bobAppt.id)/cancel", @{ reason = "not mine" }); Check "cancel another customer's appointment in the same business -> 404" ($r.Status -eq 404)
$r = $c1.Send("POST", "/portal/appointments/$([Guid]::NewGuid())/cancel", @{ reason = "unknown" }); Check "cancel unknown id -> 404" ($r.Status -eq 404)
$stillBob = $A.Client.Send("GET", "/appointments/$($bobAppt.id)", $null, $false).Json
$stillB = $B.Client.Send("GET", "/appointments/$($bAppt.id)", $null, $false).Json
Check "the foreign appointments are untouched" ($stillBob.status -eq "confirmed" -and $stillB.status -eq "confirmed")

# ---- Bob (phone only) accepts with an email and only sees his own ---------------------------------------------------------
$inv = Invite $A $bob; $bobToken = TokenOf $inv.Json.inviteUrl
$r = $pub.Send("GET", "/portal/invites/$bobToken", $null, $false); Check "customer without email -> requiresEmail" ($r.Status -eq 200 -and $r.Json.requiresEmail -eq $true)
$bobClient = New-ApiClient $BaseUrl; PortalCsrf $bobClient; $bobPw = Pw
$r = $bobClient.Send("POST", "/portal/invites/$bobToken/accept", @{ password = $bobPw }); Check "accept without required email -> 400" ($r.Status -eq 400)
$r = $bobClient.Send("POST", "/portal/invites/$bobToken/accept", @{ password = $bobPw; email = $bobEmail }); Check "accept with email -> 200" ($r.Status -eq 200)
PortalCsrf $bobClient
$bl = $bobClient.Send("GET", "/portal/appointments", $null, $false)
Check "Bob sees only his own booking" ($bl.Json.totalCount -eq 1 -and $bl.Json.items[0].id -eq $bobAppt.id)
$r = $bobClient.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = "not mine" }); Check "Bob cannot cancel Alice's appointment -> 404" ($r.Status -eq 404)
Check "Alice's appointment still confirmed" ($A.Client.Send("GET", "/appointments/$($a1.id)", $null, $false).Json.status -eq "confirmed")

# ---- Cancel by the customer feeds recovery ------------------------------------------------------------------------------
$r = $c1.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = "  " }); Check "cancel without reason -> 400" ($r.Status -eq 400)
$r = $c1.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = ("x" * 451) }); Check "cancel with over-long reason -> 400" ($r.Status -eq 400)
$saved = $c1.Csrf; $c1.Csrf = $null
$r = $c1.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = "No CSRF" }, $false); Check "cancel without CSRF -> 400" ($r.Status -eq 400); $c1.Csrf = $saved
$r = $c1.Send("POST", "/portal/appointments/$($aPast.id)/cancel", @{ reason = "too late" }); Check "cancel a past appointment -> 409" ($r.Status -eq 409)
$r = $c1.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = "Family event" })
Check "customer cancel -> 200 cancelled, no longer cancellable" ($r.Status -eq 200 -and $r.Json.status -eq "cancelled" -and $r.Json.canCancel -eq $false)
$staffView = $A.Client.Send("GET", "/appointments/$($a1.id)", $null, $false).Json
Check "owner sees the reason, marked as customer-cancelled" ($staffView.status -eq "cancelled" -and $staffView.cancelReason -eq "Cancelled by customer: Family event" -and $staffView.cancelledAtUtc)
$cases = $A.Client.Send("GET", "/recovery?status=open", $null, $false).Json
$mine = @($cases.items | Where-Object { $_.originalAppointmentId -eq $a1.id })
Check "recovery case opened for the owner" ($mine.Count -eq 1 -and $mine[0].status -eq "open")
$r = $c1.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = "Family event" }); Check "repeat cancel is idempotent -> 200" ($r.Status -eq 200 -and $r.Json.status -eq "cancelled")
$r = $c1.Send("POST", "/portal/appointments/$($a1.id)/cancel", @{ reason = "Different reason" }); Check "repeat cancel with another reason -> 200, first reason kept" ($r.Status -eq 200)
$cases = $A.Client.Send("GET", "/recovery?pageSize=100", $null, $false).Json
Check "still exactly one recovery case for it" (@($cases.items | Where-Object { $_.originalAppointmentId -eq $a1.id }).Count -eq 1)
Check "reason unchanged after repeat" ($A.Client.Send("GET", "/appointments/$($a1.id)", $null, $false).Json.cancelReason -eq "Cancelled by customer: Family event")
$from = (Get-Date).ToUniversalTime().AddDays(-1).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"); $to = (Get-Date).ToUniversalTime().AddDays(7).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
$dash = $A.Client.Send("GET", "/dashboard?fromUtc=$from&toUtc=$to", $null, $false).Json
Check "dashboard counts the new recovery case" ($dash.openCaseCount -ge 1 -and $dash.cancelledCount -ge 1)
$up = $c1.Send("GET", "/portal/appointments", $null, $false); Check "cancelled booking left the upcoming list" ($up.Json.totalCount -eq 1)

# ---- Same account in a second business (same email), existing-account protection ----------------------------------------------
$inv = Invite $B $aliceB; $bToken = TokenOf $inv.Json.inviteUrl
$c2 = New-ApiClient $BaseUrl; PortalCsrf $c2
$r = $c2.Send("POST", "/portal/invites/$bToken/accept", @{ password = (Pw) }); Check "invite cannot overwrite an existing account's password -> 401" ($r.Status -eq 401)
$r = $pub.Send("GET", "/portal/invites/$bToken", $null, $false); Check "failed accept leaves the invite usable" ($r.Status -eq 200)
$r = $c2.Send("POST", "/portal/invites/$bToken/accept", @{ password = $alicePw }); Check "existing password links the second business -> 200" ($r.Status -eq 200 -and $r.Json.businesses.Count -eq 2)
PortalCsrf $c2
$up2 = $c2.Send("GET", "/portal/appointments", $null, $false)
Check "one account sees both businesses' bookings" ($up2.Json.totalCount -eq 2 -and (@($up2.Json.items | ForEach-Object { $_.businessName }) -contains $B.Name) -and (@($up2.Json.items | ForEach-Object { $_.businessName }) -contains $A.Name))
$r = $c2.Send("POST", "/portal/appointments/$($bAppt.id)/cancel", @{ reason = "Travelling" }); Check "now linked: cancel in business B -> 200" ($r.Status -eq 200 -and $r.Json.status -eq "cancelled")
$caseB = $B.Client.Send("GET", "/recovery?status=open", $null, $false).Json
Check "business B owner sees its own recovery case, business A does not" (@($caseB.items | Where-Object { $_.originalAppointmentId -eq $bAppt.id }).Count -eq 1 -and @($A.Client.Send("GET", "/recovery?pageSize=100", $null, $false).Json.items | Where-Object { $_.originalAppointmentId -eq $bAppt.id }).Count -eq 0)

# ---- Login / logout ------------------------------------------------------------------------------------------------------------
$lc = New-ApiClient $BaseUrl; PortalCsrf $lc
$r = $lc.Send("POST", "/portal/auth/login", @{ email = $aliceEmail; password = "wrong-password-123" }); Check "login wrong password -> 401" ($r.Status -eq 401)
$r = $lc.Send("POST", "/portal/auth/login", @{ email = "nobody-$run@example.test"; password = "wrong-password-123" }); Check "login unknown email -> 401" ($r.Status -eq 401)
$r = $lc.Send("POST", "/portal/auth/login", @{ email = $aliceEmail.ToUpperInvariant(); password = $alicePw }); Check "login (email case-insensitive) -> 200" ($r.Status -eq 200 -and $r.Json.businesses.Count -eq 2)
PortalCsrf $lc
$fresh = New-ApiClient $BaseUrl; PortalCsrf $fresh
$r = $fresh.Send("POST", "/portal/auth/login", @{ email = $A.Email; password = $A.Password }); Check "a staff login is not a customer login -> 401" ($r.Status -eq 401)
$r = $lc.Send("POST", "/portal/auth/logout", @{}); Check "logout -> 204" ($r.Status -eq 204)
$r = $lc.Send("GET", "/portal/me", $null, $false); Check "me after logout -> 401" ($r.Status -eq 401 -and $r.ContentType.MediaType -eq "application/problem+json")
$r = $anon.Send("GET", "/portal/appointments", $null, $false); Check "anonymous portal list -> 401" ($r.Status -eq 401)

# ---- Role separation -----------------------------------------------------------------------------------------------------------
foreach ($path in @("/appointments", "/dashboard", "/customers", "/recovery", "/waitlist", "/services", "/staff", "/business", "/auth/me")) {
    $r = $c1.Send("GET", $path, $null, $false); Check "customer cookie on staff GET $path -> 401/403" ($r.Status -in 401, 403)
}
$r = $c1.Send("POST", "/appointments/$($a2.id)/cancel", @{ reason = "customer using the staff endpoint" }); Check "customer cookie on staff cancel -> 401/403" ($r.Status -in 401, 403)
Check "...and the appointment is still confirmed" ($A.Client.Send("GET", "/appointments/$($a2.id)", $null, $false).Json.status -eq "confirmed")
$r = $c1.Send("POST", "/customers/$($dave.id)/portal-invite", @{}); Check "customer cookie cannot create invites -> 401/403" ($r.Status -in 401, 403)
foreach ($path in @("/portal/me", "/portal/appointments")) {
    $r = $A.Client.Send("GET", $path, $null, $false); Check "staff cookie on portal GET $path -> 401/403" ($r.Status -in 401, 403)
}
$r = $A.Client.Send("POST", "/portal/appointments/$($a2.id)/cancel", @{ reason = "staff using the portal" }); Check "staff cookie on portal cancel -> 401/403" ($r.Status -in 401, 403)
# One browser holding both cookies keeps the two sessions apart
$both = New-ApiClient $BaseUrl; $both.RefreshCsrf()
$null = $both.Send("POST", "/auth/login", @{ email = $A.Email; password = $A.Password }); $both.RefreshCsrf(); $staffCsrf = $both.Csrf
PortalCsrf $both; $portalCsrf = $both.Csrf
$null = $both.Send("POST", "/portal/auth/login", @{ email = $aliceEmail; password = $alicePw }); PortalCsrf $both; $portalCsrf = $both.Csrf
$r = $both.Send("GET", "/portal/me", $null, $false); Check "both cookies: portal sees the customer" ($r.Status -eq 200 -and $r.Json.email -ne $null)
$r = $both.Send("GET", "/auth/me", $null, $false); Check "both cookies: staff endpoint sees the staff user" ($r.Status -eq 200 -and $r.Json.user.role -eq "owner")
$both.Csrf = $staffCsrf; $r = $both.Send("POST", "/customers", @{ name = "Both Cookies"; phone = "+923001230055" }); Check "both cookies: staff write works with the staff CSRF token" ($r.Status -eq 201)

# ---- Expired and superseded invites --------------------------------------------------------------------------------------------
$A.Client.RefreshCsrf()
$inv1 = Invite $A $dave; $t1 = TokenOf $inv1.Json.inviteUrl
$inv2 = Invite $A $dave; $t2 = TokenOf $inv2.Json.inviteUrl
$r = $pub.Send("GET", "/portal/invites/$t1", $null, $false); Check "a newer invite supersedes the older one -> 410" ($r.Status -eq 410)
Sql "UPDATE dbo.PortalInvites SET ExpiresAtUtc = DATEADD(hour,-1,SYSUTCDATETIME()) WHERE CustomerId = '$($dave.id)' AND UsedAtUtc IS NULL" | Out-Null
$r = $pub.Send("GET", "/portal/invites/$t2", $null, $false); Check "expired invite summary -> 410" ($r.Status -eq 410 -and $r.ContentType.MediaType -eq "application/problem+json")
$ec = New-ApiClient $BaseUrl; PortalCsrf $ec
$r = $ec.Send("POST", "/portal/invites/$t2/accept", @{ password = (Pw) }); Check "accept expired invite -> 410" ($r.Status -eq 410)
Check "expired accept created no account" ((Sql "SELECT COUNT(*) FROM dbo.CustomerAccounts WHERE NormalizedEmail = '$($daveEmail.ToUpperInvariant())'") -eq "0")
$inv3 = Invite $A $dave; $t3 = TokenOf $inv3.Json.inviteUrl
$r = $ec.Send("POST", "/portal/invites/$t3/accept", @{ password = (Pw) }); Check "a fresh invite works after expiry -> 200" ($r.Status -eq 200)

# ---- Concurrency: two accepts of the same invite -------------------------------------------------------------------------------
$A.Client.RefreshCsrf(); $erin = New-Cust $A "Erin Malik" "erin-$run@example.test" $null
$inv = Invite $A $erin; $tE = TokenOf $inv.Json.inviteUrl
$x = New-ApiClient $BaseUrl; PortalCsrf $x; $y = New-ApiClient $BaseUrl; PortalCsrf $y
$tx = $x.Begin("POST", "/portal/invites/$tE/accept", @{ password = (Pw) }); $ty = $y.Begin("POST", "/portal/invites/$tE/accept", @{ password = (Pw) })
$rx = $x.Finish($tx); $ry = $y.Finish($ty)
$codes = @($rx.Status, $ry.Status) | Sort-Object
Check "concurrent accepts: exactly one 200 and one 409" ($codes[0] -eq 200 -and $codes[1] -eq 409) "got $($codes -join ',')"
Check "...and exactly one link exists" ((Sql "SELECT COUNT(*) FROM dbo.CustomerAccountLinks WHERE CustomerId = '$($erin.id)'") -eq "1")

# ---- Rate limiting (needs an instance with NafaFlow__AuthRateLimitPerMinute=5) ------------------------------------------------
if ($RateLimitedUrl) {
    $rl = New-ApiClient $RateLimitedUrl; $rl.Csrf = $rl.Send("GET", "/portal/auth/csrf", $null, $false).Json.csrfToken
    $codes = 1..9 | ForEach-Object { $rl.Send("POST", "/portal/auth/login", @{ email = "nobody-$run@example.test"; password = "wrong-password-123" }).Status }
    Check "portal login is rate limited (401s then 429)" ($codes[0] -eq 401 -and $codes -contains 429) ($codes -join ",")
    $r = $rl.Send("POST", "/portal/auth/login", @{ email = "nobody-$run@example.test"; password = "wrong-password-123" })
    Check "429 is problem+json" ($r.Status -eq 429 -and $r.ContentType.MediaType -eq "application/problem+json")
    $rl2 = New-ApiClient $RateLimitedUrl; $rl2.Csrf = $rl2.Send("GET", "/portal/auth/csrf", $null, $false).Json.csrfToken
    $r = $rl2.Send("POST", "/portal/invites/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/accept", @{ password = "a-long-enough-password" })
    Check "invite accept shares the auth limit (429 once exhausted)" ($r.Status -eq 429) "got $($r.Status)"
}

# ---- Token hygiene ------------------------------------------------------------------------------------------------------------
if ($ApiLog) {
    $secrets = @($aliceToken, $bobToken, $bToken, $t1, $t2, $t3, $tE, $aliceEmail, $bobEmail, $daveEmail, $alicePw)
    $logText = Get-Content $ApiLog -Raw -ErrorAction SilentlyContinue
    $leaks = @($secrets | Where-Object { $logText -and $logText.Contains($_) })
    Check "API log contains no invite token, customer email or password" ($leaks.Count -eq 0)
}

Write-Host ""
if ($script:failures -gt 0) { Write-Host "$script:failures check(s) FAILED" -ForegroundColor Red; exit 1 }
Write-Host "All portal checks passed" -ForegroundColor Green
