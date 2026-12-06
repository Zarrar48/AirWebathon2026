<#
.SYNOPSIS
  Verification of the business logo endpoints (upload, replace, remove, serve, tenancy, validation, public offer logo).
.DESCRIPTION
  Uses disposable synthetic tenants and tiny synthetic images generated in this script (no real logos, no files on disk).
  Owner/staff roles of the same business come from the demo seeder (-OwnerEmail/-OwnerPassword, -StaffEmail/-StaffPassword);
  without them the role tests are skipped and a disposable owner is registered. Expiry fixtures use sqlcmd on the target
  database and are only allowed on NafaFlow or NafaFlow_Test_*. Run against local/test instances only. Nothing secret is printed.
.EXAMPLE
  ./deployment/scripts/Verify-Logo.ps1 -BaseUrl http://localhost:5080 -OwnerEmail o@example.test -OwnerPassword $env:OWNER_PW -StaffEmail s@example.test -StaffPassword $env:STAFF_PW
#>
param(
    [string]$BaseUrl = "http://localhost:5080",
    [string]$OwnerEmail, [string]$OwnerPassword,
    [string]$StaffEmail, [string]$StaffPassword,
    [string]$Server = ".\SQLEXPRESS",
    [string]$Database = "NafaFlow"
)
$ErrorActionPreference = "Stop"
if ($Database -ne "NafaFlow" -and $Database -notlike "NafaFlow_Test_*") { throw "Refusing database '$Database'." }
Add-Type -AssemblyName System.Net.Http
. "$PSScriptRoot/ApiClient.ps1"

# ---- helpers ---------------------------------------------------------------------------------------------------------
function Invoke-Raw($c, [string]$method, [string]$path, $content = $null, [hashtable]$headers = @{}, [bool]$csrf = $true) {
    $req = New-Object System.Net.Http.HttpRequestMessage ([System.Net.Http.HttpMethod]::new($method)), "$($c.Base)/api/v1$path"
    if ($csrf -and $c.Csrf) { $req.Headers.Add("X-CSRF-TOKEN", $c.Csrf) }
    foreach ($k in $headers.Keys) { [void]$req.Headers.TryAddWithoutValidation($k, $headers[$k]) }
    if ($null -ne $content) { $req.Content = $content }
    $resp = $c.Http.SendAsync($req).GetAwaiter().GetResult()
    $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $h = @{}
    foreach ($x in $resp.Headers) { $h[$x.Key.ToLower()] = ($x.Value -join ",") }
    foreach ($x in $resp.Content.Headers) { $h[$x.Key.ToLower()] = ($x.Value -join ",") }
    $ct = if ($resp.Content.Headers.ContentType) { $resp.Content.Headers.ContentType.MediaType } else { "" }
    $json = $null
    if ($ct -match "json" -and $bytes.Length -gt 0) { try { $json = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json } catch { } }
    return @{ Status = [int]$resp.StatusCode; Bytes = $bytes; Headers = $h; Json = $json; ContentType = $ct }
}
function New-Upload([byte[]]$bytes, [string]$partName = "file", [string]$fileName = "logo.png", [string]$claimedType = "image/png") {
    $mp = New-Object System.Net.Http.MultipartFormDataContent
    $part = New-Object System.Net.Http.ByteArrayContent (, $bytes)
    $part.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse($claimedType)
    $mp.Add($part, $partName, $fileName)
    return , $mp   # the comma stops PowerShell from unrolling the (enumerable) multipart content into its parts
}
function Put-Logo($c, [byte[]]$bytes, [string]$fileName = "logo.png", [string]$claimedType = "image/png", [string]$partName = "file") {
    return Invoke-Raw $c "PUT" "/business/logo" (New-Upload $bytes $partName $fileName $claimedType)
}
function Same([byte[]]$a, [byte[]]$b) { return ([Convert]::ToBase64String($a) -eq [Convert]::ToBase64String($b)) }
function Padded([byte[]]$head, [int]$total) { $x = New-Object byte[] $total; [Array]::Copy($head, $x, [Math]::Min($head.Length, $total)); return , $x }
function Sql([string]$q) {
    $out = & sqlcmd -S $Server -E -C -I -d $Database -h -1 -W -b -Q "SET NOCOUNT ON; $q"
    if ($LASTEXITCODE -ne 0) { throw "sqlcmd fixture failed: $out" }
}
function Register-Tenant([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $email = "$label-$([Guid]::NewGuid().ToString('N').Substring(0, 8))@example.test"
    $pw = [Guid]::NewGuid().ToString('N') + "Aa1"
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Logo $label"; name = "Logo Owner"; email = $email; password = $pw })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status)" }
    $c.RefreshCsrf()
    return $c
}
function Login($email, $password) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $r = $c.Send("POST", "/auth/login", @{ email = $email; password = $password })
    if ($r.Status -ne 200) { throw "login failed: $($r.Status)" }
    $c.RefreshCsrf()
    return @{ Client = $c; Role = $r.Json.user.role }
}

# ---- synthetic images (a 1x1 PNG, a 1x1 lossless WebP and a minimal JFIF header; the API checks magic bytes, never the file name) ----
$png  = [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
$webp = [Convert]::FromBase64String("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")
$jpeg = [byte[]](0xFF,0xD8,0xFF,0xE0,0x00,0x10,0x4A,0x46,0x49,0x46,0x00,0x01,0x01,0x00,0x00,0x01,0x00,0x01,0x00,0x00,0xFF,0xD9)
$svg  = [Text.Encoding]::UTF8.GetBytes('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>')
$gif  = [Text.Encoding]::ASCII.GetBytes("GIF89a") + [byte[]](1,0,1,0,0,0,0,0x3B)
$fakePng = [Text.Encoding]::ASCII.GetBytes("this is plain text pretending to be a png file, padded to be long enough for any header check")
Check "synthetic fixtures are what they claim" ($png[1] -eq 0x50 -and [Text.Encoding]::ASCII.GetString($webp, 0, 4) -eq "RIFF" -and [Text.Encoding]::ASCII.GetString($webp, 8, 4) -eq "WEBP")

$anon = New-ApiClient $BaseUrl

# ---- owner and staff of one business ---------------------------------------------------------------------------------
$owner = $null; $staff = $null
if ($OwnerEmail) { $owner = (Login $OwnerEmail $OwnerPassword).Client } else { $owner = Register-Tenant "logoA" }
if ($StaffEmail) { $staff = Login $StaffEmail $StaffPassword; Check "staff login (role staff)" ($staff.Role -eq "staff"); $staff = $staff.Client }
else { Write-Host "SKIP  staff role checks (no -StaffEmail/-StaffPassword)" }
# start from a known state: no logo
[void](Invoke-Raw $owner "DELETE" "/business/logo")

# ---- no logo yet -----------------------------------------------------------------------------------------------------
$r = Invoke-Raw $anon "GET" "/business/logo" $null @{} $false
Check "anonymous GET logo -> 401" ($r.Status -eq 401)
$r = Invoke-Raw $anon "PUT" "/business/logo" (New-Upload $png) @{} $false
Check "anonymous PUT logo -> 401" ($r.Status -eq 401)
$r = Invoke-Raw $owner "GET" "/business/logo"
Check "no logo -> 404 problem+json" ($r.Status -eq 404 -and $r.ContentType -eq "application/problem+json")
$r = $owner.Send("GET", "/business", $null, $false)
Check "business.logoVersion is null without a logo" ($r.Status -eq 200 -and $null -eq $r.Json.logoVersion -and $r.Raw -match '"logoVersion":null')

# ---- upload, serve, validators ---------------------------------------------------------------------------------------
$saved = $owner.Csrf; $owner.Csrf = $null
$r = Put-Logo $owner $png
Check "PUT without CSRF token -> 400, nothing stored" ($r.Status -eq 400); $owner.Csrf = $saved
$r = Put-Logo $owner $png
Check "owner PUT PNG -> 200 business with logoVersion" ($r.Status -eq 200 -and $r.Json.logoVersion -match "^[0-9a-f]{16}$" -and $r.Json.currency -eq "PKR") "status=$($r.Status)"
$vPng = $r.Json.logoVersion
$r = Invoke-Raw $owner "GET" "/business/logo"
$etag = $r.Headers["etag"]
Check "GET returns identical PNG bytes" ($r.Status -eq 200 -and (Same $r.Bytes $png))
Check "GET content type is the detected type" ($r.ContentType -eq "image/png")
Check "GET nosniff + inline disposition" ($r.Headers["x-content-type-options"] -eq "nosniff" -and $r.Headers["content-disposition"] -eq "inline; filename=logo")
# HttpClient re-orders Cache-Control directives, so compare the directive set (the exact wire string is checked in docs/BACKEND.md's curl example)
$cc = ($r.Headers["cache-control"] -split "\s*,\s*" | Sort-Object) -join ","
Check "GET Cache-Control private, max-age=0, must-revalidate" ($cc -eq "max-age=0,must-revalidate,private") $r.Headers["cache-control"]
Check "GET strong ETag" ($etag -match '^"[0-9a-f]{64}"$')
$r = Invoke-Raw $owner "GET" "/business/logo" $null @{ "If-None-Match" = $etag }
Check "If-None-Match with the ETag -> 304, no body" ($r.Status -eq 304 -and $r.Bytes.Length -eq 0 -and $r.Headers["etag"] -eq $etag)
$r = Invoke-Raw $owner "GET" "/business/logo" $null @{ "If-None-Match" = '"0000"' }
Check "If-None-Match with another tag -> 200" ($r.Status -eq 200 -and (Same $r.Bytes $png))
$r = $owner.Send("GET", "/business", $null, $false)
Check "GET /business carries the same logoVersion" ($r.Json.logoVersion -eq $vPng)
$r = $owner.Send("GET", "/auth/me", $null, $false)
Check "GET /auth/me carries the same logoVersion" ($r.Json.business.logoVersion -eq $vPng)
$r = $owner.Send("PUT", "/business", @{ name = "Logo Salon Renamed" })
Check "renaming the business keeps logoVersion" ($r.Status -eq 200 -and $r.Json.logoVersion -eq $vPng)

# ---- roles -----------------------------------------------------------------------------------------------------------
if ($staff) {
    $r = Put-Logo $staff $webp "x.webp" "image/webp"; Check "staff PUT -> 403" ($r.Status -eq 403 -and $r.ContentType -eq "application/problem+json")
    $r = Invoke-Raw $staff "DELETE" "/business/logo"; Check "staff DELETE -> 403" ($r.Status -eq 403)
    $r = Invoke-Raw $staff "GET" "/business/logo"; Check "staff GET -> 200 same bytes" ($r.Status -eq 200 -and (Same $r.Bytes $png) -and $r.Headers["etag"] -eq $etag)
    $r = $staff.Send("GET", "/business", $null, $false); Check "staff sees logoVersion" ($r.Json.logoVersion -eq $vPng)
    $r = Invoke-Raw $owner "GET" "/business/logo"; Check "logo untouched after staff attempts" ($r.Status -eq 200 -and (Same $r.Bytes $png))
}

# ---- replace (type comes from the bytes, not from the client's claim) ------------------------------------------------
$r = Put-Logo $owner $webp "logo.webp" "image/webp"
Check "replace with WebP -> 200, new version" ($r.Status -eq 200 -and $r.Json.logoVersion -match "^[0-9a-f]{16}$" -and $r.Json.logoVersion -ne $vPng)
$vWebp = $r.Json.logoVersion
$r = Invoke-Raw $owner "GET" "/business/logo"
Check "GET returns the WebP bytes with image/webp" ($r.Status -eq 200 -and (Same $r.Bytes $webp) -and $r.ContentType -eq "image/webp" -and $r.Headers["etag"] -ne $etag)
$r = Put-Logo $owner $jpeg "evil.svg" "image/png"      # lying file name and content type
Check "JPEG bytes labelled .svg / image/png are stored as image/jpeg" ($r.Status -eq 200)
$r = Invoke-Raw $owner "GET" "/business/logo"
Check "GET returns the JPEG bytes with image/jpeg" ($r.Status -eq 200 -and (Same $r.Bytes $jpeg) -and $r.ContentType -eq "image/jpeg" -and $r.Headers["x-content-type-options"] -eq "nosniff")
$vJpeg = ($owner.Send("GET", "/business", $null, $false)).Json.logoVersion

# ---- rejections leave the stored logo untouched ----------------------------------------------------------------------
$r = Put-Logo $owner $svg "logo.svg" "image/svg+xml"; Check "SVG -> 415" ($r.Status -eq 415 -and $r.ContentType -eq "application/problem+json")
$r = Put-Logo $owner $svg "logo.png" "image/png"; Check "SVG disguised as PNG (name and type) -> 415" ($r.Status -eq 415)
$r = Put-Logo $owner $fakePng "logo.png" "image/png"; Check "text bytes labelled PNG -> 415" ($r.Status -eq 415)
$r = Put-Logo $owner $gif "logo.gif" "image/gif"; Check "GIF -> 415" ($r.Status -eq 415)
$r = Put-Logo $owner ([Text.Encoding]::ASCII.GetBytes("RIFF....WEBP")) "x.webp" "image/webp"; Check "truncated WebP header -> 415" ($r.Status -eq 415)
$r = Put-Logo $owner (Padded $png 600000) "big.png" "image/png"; Check "600 KB -> 413" ($r.Status -eq 413 -and $r.ContentType -eq "application/problem+json")
$r = Put-Logo $owner (Padded $png 524289) "big.png" "image/png"; Check "512 KB + 1 byte -> 413" ($r.Status -eq 413)
$r = Invoke-Raw $owner "PUT" "/business/logo"; Check "empty body -> 400" ($r.Status -eq 400 -and $r.ContentType -eq "application/problem+json") "status=$($r.Status)"
$r = Invoke-Raw $owner "PUT" "/business/logo" (New-Object System.Net.Http.StringContent "", ([Text.Encoding]::UTF8), "multipart/form-data")
Check "multipart header without a body -> 400" ($r.Status -eq 400) "status=$($r.Status)"
$r = Put-Logo $owner ([byte[]]@()) "empty.png" "image/png"; Check "empty file part -> 400" ($r.Status -eq 400)
$r = Put-Logo $owner $png "logo.png" "image/png" "photo"; Check "file part with another name -> 400" ($r.Status -eq 400)
$r = Invoke-Raw $owner "PUT" "/business/logo" (New-Object System.Net.Http.StringContent '{"file":"x"}', ([Text.Encoding]::UTF8), "application/json")
Check "JSON body instead of multipart -> 415" ($r.Status -eq 415)
$r = Invoke-Raw $owner "GET" "/business/logo"
Check "stored logo unchanged after all rejected uploads" ($r.Status -eq 200 -and (Same $r.Bytes $jpeg) -and $r.ContentType -eq "image/jpeg")
$r = Put-Logo $owner (Padded $png 524288) "max.png" "image/png"; Check "exactly 512 KB is accepted" ($r.Status -eq 200)
$r = Invoke-Raw $owner "GET" "/business/logo"; Check "512 KB logo served intact" ($r.Status -eq 200 -and $r.Bytes.Length -eq 524288)

# ---- tenant isolation ------------------------------------------------------------------------------------------------
$other = Register-Tenant "logoB"
[void](Put-Logo $owner $png)
$r = Invoke-Raw $other "GET" "/business/logo"; Check "business B cannot read business A's logo (404)" ($r.Status -eq 404)
Check "business B has no logoVersion" ((($other.Send("GET", "/business", $null, $false)).Json.logoVersion) -eq $null)
$r = Invoke-Raw $other "DELETE" "/business/logo"; Check "business B delete is a no-op (204)" ($r.Status -eq 204)
$r = Invoke-Raw $owner "GET" "/business/logo"; Check "business A logo survives B's delete" ($r.Status -eq 200 -and (Same $r.Bytes $png))
[void](Put-Logo $other $webp "b.webp" "image/webp")
$r = Invoke-Raw $owner "GET" "/business/logo"; Check "business B upload does not touch A" ($r.Status -eq 200 -and (Same $r.Bytes $png))
$r = Invoke-Raw $other "GET" "/business/logo"; Check "business B serves its own logo" ($r.Status -eq 200 -and (Same $r.Bytes $webp))

# ---- public offer logo -----------------------------------------------------------------------------------------------
$tomorrow = (Get-Date).ToUniversalTime().AddHours(5).Date.AddDays(1)
$svc = $other.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
$stf = $other.Send("POST", "/staff", @{ name = "Ayesha"; isActive = $true }).Json
$ca = $other.Send("POST", "/customers", @{ name = "Customer A"; phone = "+923001230001" }).Json
$cb = $other.Send("POST", "/customers", @{ name = "Customer B"; phone = "+923001230002" }).Json
function New-Offer([int]$hour) {
    $appt = $other.Send("POST", "/appointments", @{ customerId = $ca.id; staffId = $stf.id; serviceId = $svc.id; startAtUtc = (PktToUtc $tomorrow $hour) }).Json
    $w = $other.Send("POST", "/waitlist", @{ customerId = $cb.id; serviceId = $svc.id; availableFromUtc = (PktToUtc $tomorrow 9); availableToUtc = (PktToUtc $tomorrow 18); consentToContact = $true; priority = "normal" })
    $case = $other.Send("POST", "/appointments/$($appt.id)/cancel", @{ reason = "logo check" }).Json.recoveryCase
    $o = $other.Send("POST", "/recovery/$($case.id)/offers", @{ waitlistEntryId = $w.Json.id })
    if ($o.Status -ne 201) { throw "offer failed: $($o.Status) $($o.Raw)" }
    $url = $o.Json.offerUrl
    return @{ Token = $url.Substring($url.LastIndexOf('/') + 1); CaseId = $case.id; OfferId = $o.Json.offer.id; WaitlistId = $w.Json.id }
}
[void]$other.Send("DELETE", "/business/logo")      # B starts the public checks without a logo
$offer = New-Offer 10; $t = $offer.Token
$pub = New-ApiClient $BaseUrl
$r = $pub.Send("GET", "/public/offers/$t", $null, $false)
Check "public offer: hasLogo false without a logo" ($r.Status -eq 200 -and $r.Json.hasLogo -eq $false -and $r.Raw -match '"hasLogo":false')
$r = Invoke-Raw $pub "GET" "/public/offers/$t/logo" $null @{} $false
Check "public logo without a logo -> 404 problem+json" ($r.Status -eq 404 -and $r.ContentType -eq "application/problem+json")
[void](Put-Logo $other $webp "b.webp" "image/webp")
$r = $pub.Send("GET", "/public/offers/$t", $null, $false)
Check "public offer: hasLogo true after upload, no business id or customer data" ($r.Json.hasLogo -eq $true -and -not ($r.Raw -match "businessId|customerId|phone|email|logoVersion"))
$r = Invoke-Raw $pub "GET" "/public/offers/$t/logo" $null @{} $false
Check "public logo -> 200 identical WebP bytes" ($r.Status -eq 200 -and (Same $r.Bytes $webp) -and $r.ContentType -eq "image/webp")
Check "public logo headers: nosniff, inline, no-store, no-referrer" ($r.Headers["x-content-type-options"] -eq "nosniff" -and $r.Headers["content-disposition"] -eq "inline; filename=logo" -and $r.Headers["cache-control"] -eq "no-store" -and $r.Headers["referrer-policy"] -eq "no-referrer") ($r.Headers | ConvertTo-Json -Compress)
Check "public logo response never exposes the tenant id" (-not ($r.Headers.Values -join " " -match [Regex]::Escape((($other.Send("GET", "/business", $null, $false)).Json.id))))
$r = Invoke-Raw $pub "GET" "/public/offers/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/logo" $null @{} $false
Check "unknown token -> 404" ($r.Status -eq 404 -and $r.ContentType -eq "application/problem+json")
$r = Invoke-Raw $pub "GET" "/public/offers/not-a-token/logo" $null @{} $false; Check "malformed token -> 404" ($r.Status -eq 404)
$r = $pub.Send("GET", "/public/offers/$t/logo", $null, $false); Check "public logo is anonymous (no cookie) and idempotent" ($r.Status -eq 200)
$pub.RefreshCsrf()
$r = $pub.Send("POST", "/public/offers/$t/decline", @{}); Check "decline -> 200" ($r.Status -eq 200)
$r = Invoke-Raw $pub "GET" "/public/offers/$t/logo" $null @{} $false; Check "declined offer still serves the logo (200)" ($r.Status -eq 200)
$offer2 = New-Offer 11
$r = $other.Send("POST", "/recovery/$($offer2.CaseId)/close", @{ reason = "logo check closed" })
$r2 = Invoke-Raw $pub "GET" "/public/offers/$($offer2.Token)/logo" $null @{} $false
Check "revoked offer -> 409 (closing the case revoked it)" ($r.Status -eq 200 -and $r2.Status -eq 409) "close=$($r.Status) logo=$($r2.Status)"
$offer3 = New-Offer 12
Sql "UPDATE dbo.RecoveryOffers SET CreatedAtUtc = DATEADD(minute, -60, CreatedAtUtc), ExpiresAtUtc = DATEADD(minute, -30, SYSUTCDATETIME()) WHERE Id = '$($offer3.OfferId)'"
$r = Invoke-Raw $pub "GET" "/public/offers/$($offer3.Token)/logo" $null @{} $false
Check "expired offer -> 410" ($r.Status -eq 410) "status=$($r.Status)"

# ---- delete ----------------------------------------------------------------------------------------------------------
$r = Invoke-Raw $owner "DELETE" "/business/logo"; Check "owner DELETE -> 204" ($r.Status -eq 204 -and $r.Bytes.Length -eq 0)
$r = Invoke-Raw $owner "DELETE" "/business/logo"; Check "DELETE again is idempotent (204)" ($r.Status -eq 204)
$r = Invoke-Raw $owner "GET" "/business/logo"; Check "after delete GET -> 404" ($r.Status -eq 404)
Check "after delete logoVersion is null again" ((($owner.Send("GET", "/business", $null, $false)).Json.logoVersion) -eq $null)
if ($staff) { $r = Invoke-Raw $staff "GET" "/business/logo"; Check "after delete staff GET -> 404" ($r.Status -eq 404) }
$r = Invoke-Raw $other "GET" "/business/logo"; Check "B's logo is unaffected by A's delete" ($r.Status -eq 200 -and (Same $r.Bytes $webp))
$r = Invoke-Raw $pub "GET" "/public/offers/$t/logo" $null @{} $false; Check "public logo of B still served" ($r.Status -eq 200)

# ---- public rate limit (last: it throttles this client for a minute) ------------------------------------------------
$limited = 0
1..140 | ForEach-Object { if ((Invoke-Raw $pub "GET" "/public/offers/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/logo" $null @{} $false).Status -eq 429) { $limited++ } }
Check "public logo route is rate limited (429 within 140 requests)" ($limited -gt 0) "429s=$limited"

Write-Host ""
if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) FAILED" -ForegroundColor Red; exit 1 }
Write-Host "All logo checks passed." -ForegroundColor Green
