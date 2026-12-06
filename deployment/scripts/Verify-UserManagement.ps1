<#
.SYNOPSIS
  Verification of role-based authorization and owner (admin) user management: the owner / manager / staff permission matrix,
  list/create/update/deactivate users, password reset and change, self-protection, tenant isolation and immediate session effect.
.DESCRIPTION
  Creates disposable synthetic tenants (example.test addresses). Direct SQL is used only to read back stored values, and only on
  NafaFlow or NafaFlow_Test_*. Demo owner and staff checks run when -OwnerEmail/-StaffEmail are given. Nothing secret is printed.
.EXAMPLE
  ./deployment/scripts/Verify-UserManagement.ps1 -BaseUrl http://localhost:5111 -Database NafaFlow_Test_roles1 -OwnerEmail o@example.test -OwnerPassword $env:OWNER_PW -StaffEmail s@example.test -StaffPassword $env:STAFF_PW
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
function Pw { return [Guid]::NewGuid().ToString("N") + "Aa1" }
function Login([string]$email, [string]$pw) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $r = $c.Send("POST", "/auth/login", @{ email = $email; password = $pw })
    if ($r.Status -ne 200) { return $null }
    $c.RefreshCsrf(); return $c
}
function LoginStatus([string]$email, [string]$pw) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    return $c.Send("POST", "/auth/login", @{ email = $email; password = $pw }).Status
}
function New-Owner([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $email = "$label-$run@example.test"; $pw = Pw
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Users $label $run"; name = "Users Owner $label"; email = $email; password = $pw })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status) $($r.Raw)" }
    $c.RefreshCsrf()
    $svc = $c.Send("POST", "/services", @{ name = "Hair Styling"; durationMinutes = 60; price = 3000; isActive = $true }).Json
    $staff = $c.Send("POST", "/staff", @{ name = "Ayesha Khan"; isActive = $true }).Json
    return @{ Client = $c; Email = $email; Password = $pw; Id = $r.Json.user.id; Service = $svc; Staff = $staff; BusinessId = $r.Json.business.id }
}
function NewUser($t, [string]$label, [string]$role) {
    $email = "$label-$run@example.test"; $pw = Pw
    $r = $t.Client.Send("POST", "/users", @{ name = "User $label"; email = $email; role = $role; password = $pw })
    if ($r.Status -ne 201) { throw "create user failed: $($r.Status) $($r.Raw)" }
    return @{ Id = $r.Json.id; Email = $email; Password = $pw; Json = $r.Json }
}

$A = New-Owner "a"; $B = New-Owner "b"; $o = $A.Client

# ---- Anonymous and CSRF ------------------------------------------------------------------------------------------------
$anon = New-ApiClient $BaseUrl; $anon.RefreshCsrf()
Check "GET /users without a session -> 401" ($anon.Send("GET", "/users", $null, $false).Status -eq 401)
Check "POST /users without a session -> 401" ($anon.Send("POST", "/users", @{ name = "x"; email = "x@example.test"; role = "staff"; password = (Pw) }).Status -eq 401)
$saved = $o.Csrf; $o.Csrf = $null
Check "POST /users without CSRF -> 400" ($o.Send("POST", "/users", @{ name = "No Csrf"; email = "nocsrf-$run@example.test"; role = "staff"; password = (Pw) }, $false).Status -eq 400)
$o.Csrf = $saved

# ---- List ---------------------------------------------------------------------------------------------------------------
$r = $o.Send("GET", "/users", $null, $false)
Check "owner lists users -> 200 with only themself" ($r.Status -eq 200 -and $r.Json.totalCount -eq 1 -and $r.Json.items[0].id -eq $A.Id)
$u0 = $r.Json.items[0]
Check "the list item has exactly id,name,email,role,isActive,createdAtUtc,isCurrent" ((($u0.PSObject.Properties.Name | Sort-Object) -join ",") -eq "createdAtUtc,email,id,isActive,isCurrent,name,role")
Check "the current user is flagged isCurrent and is an active owner" ($u0.isCurrent -eq $true -and $u0.role -eq "owner" -and $u0.isActive -eq $true)
Check "no password or hash appears in the list response" ($r.Raw -notmatch "(?i)passw|hash")

# ---- Create ---------------------------------------------------------------------------------------------------------------
$M = NewUser $A "manager" "manager"; $S = NewUser $A "staff" "staff"
Check "create manager -> 201 role manager, active, not current" ($M.Json.role -eq "manager" -and $M.Json.isActive -eq $true -and $M.Json.isCurrent -eq $false -and $M.Json.email -eq $M.Email)
Check "create staff -> 201 role staff" ($S.Json.role -eq "staff")
$stored = Sql "SELECT LEFT(PasswordHash, 6) + '|' + CASE WHEN PasswordHash = '$($M.Password)' THEN 'PLAIN' ELSE 'hashed' END FROM dbo.Users WHERE Id = '$($M.Id)'"
Check "the password is stored hashed (Identity v3), never in plain text" ($stored -eq "AQAAAA|hashed")
$stored = Sql "SELECT Role + '|' + CAST(IsActive AS varchar(1)) + '|' + CAST(BusinessId AS varchar(36)) FROM dbo.Users WHERE Id = '$($M.Id)'"
Check "stored role, status and business are right" ($stored -eq ("manager|1|" + $A.BusinessId).ToUpperInvariant() -or $stored -eq ("manager|1|" + $A.BusinessId))
$r = $o.Send("POST", "/users", @{ name = "Dup"; email = $M.Email.ToUpperInvariant(); role = "staff"; password = (Pw) }); Check "duplicate email (any case) -> 409" ($r.Status -eq 409)
$r = $o.Send("POST", "/users", @{ name = "Dup B"; email = $B.Email; role = "staff"; password = (Pw) }); Check "an email that registered another business -> 409" ($r.Status -eq 409)
$r = $o.Send("POST", "/users", @{ name = "Bad Role"; email = "badrole-$run@example.test"; role = "admin"; password = (Pw) }); Check "unknown role admin -> 400 on role" ($r.Status -eq 400 -and $r.Raw -match "role")
$r = $o.Send("POST", "/users", @{ name = "No Role"; email = "norole-$run@example.test"; password = (Pw) }); Check "missing role -> 400 on role" ($r.Status -eq 400 -and $r.Raw -match "role")
$r = $o.Send("POST", "/users", @{ name = "Short Pw"; email = "shortpw-$run@example.test"; role = "staff"; password = "short" }); Check "short password -> 400 on password" ($r.Status -eq 400 -and $r.Raw -match "password")
$r = $o.Send("POST", "/users", @{ name = "Bad Mail"; email = "not-an-email"; role = "staff"; password = (Pw) }); Check "invalid email -> 400 on email" ($r.Status -eq 400 -and $r.Raw -match "email")
$r = $o.Send("POST", "/users", @{ name = "x"; email = "short-$run@example.test"; role = "staff"; password = (Pw) }); Check "one-letter name -> 400 on name" ($r.Status -eq 400 -and $r.Raw -match "name")
$r = $o.Send("GET", "/users", $null, $false); Check "the list now has 3 users" ($r.Json.totalCount -eq 3)

# ---- New users can sign in with their role ----------------------------------------------------------------------------------
$mc = Login $M.Email $M.Password; $sc = Login $S.Email $S.Password
Check "the manager can sign in" ($null -ne $mc); Check "the staff user can sign in" ($null -ne $sc)
Check "session reports role manager" ($mc.Send("GET", "/auth/me", $null, $false).Json.user.role -eq "manager")
Check "session reports role staff" ($sc.Send("GET", "/auth/me", $null, $false).Json.user.role -eq "staff")

# ---- Permission matrix ------------------------------------------------------------------------------------------------------
$newUser = @{ name = "Nope"; email = "nope-$run@example.test"; role = "staff"; password = (Pw) }
foreach ($who in @(@{ N = "manager"; C = $mc }, @{ N = "staff"; C = $sc })) {
    $c = $who.C; $n = $who.N
    Check "$n cannot list users -> 403" ($c.Send("GET", "/users", $null, $false).Status -eq 403)
    Check "$n cannot create users -> 403" ($c.Send("POST", "/users", $newUser).Status -eq 403)
    Check "$n cannot update users -> 403" ($c.Send("PUT", "/users/$($S.Id)", @{ name = "Hacked Name" }).Status -eq 403)
    Check "$n cannot reset a password -> 403" ($c.Send("POST", "/users/$($S.Id)/password", @{ password = (Pw) }).Status -eq 403)
    Check "$n cannot rename the business -> 403" ($c.Send("PUT", "/business", @{ name = "Hijacked" }).Status -eq 403)
    Check "$n cannot change working hours -> 403" ($c.Send("PUT", "/business/working-hours", @{ start = "08:00"; end = "20:00" }).Status -eq 403)
    Check "$n can read services, staff and business" (($c.Send("GET", "/services", $null, $false).Status -eq 200) -and ($c.Send("GET", "/staff", $null, $false).Status -eq 200) -and ($c.Send("GET", "/business", $null, $false).Status -eq 200))
    $cu = $c.Send("POST", "/customers", @{ name = "Made by $n"; phone = "+92300123$((Get-Random -Minimum 1000 -Maximum 9999))" })
    Check "$n can create customers -> 201" ($cu.Status -eq 201)
    $slotHour = if ($n -eq "manager") { 11 } else { 13 }
    $ap = $c.Send("POST", "/appointments", @{ customerId = $cu.Json.id; staffId = $A.Staff.id; serviceId = $A.Service.id; startAtUtc = $tomorrow.AddHours($slotHour - 5).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'") })
    Check "$n can book appointments -> 201" ($ap.Status -eq 201)
    Check "$n can see the dashboard -> 200" ($c.Send("GET", "/dashboard?fromUtc=$($tomorrow.AddHours(-5).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"))&toUtc=$($tomorrow.AddHours(19).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'"))", $null, $false).Status -eq 200)
}
Check "staff cannot create a service -> 403" ($sc.Send("POST", "/services", @{ name = "Staff Service"; durationMinutes = 30; price = 100; isActive = $true }).Status -eq 403)
Check "staff cannot create a team member -> 403" ($sc.Send("POST", "/staff", @{ name = "Staff Added"; isActive = $true }).Status -eq 403)
Check "staff cannot update a service -> 403" ($sc.Send("PUT", "/services/$($A.Service.id)", @{ name = "Renamed"; durationMinutes = 60; price = 3000; isActive = $true }).Status -eq 403)
$r = $mc.Send("POST", "/services", @{ name = "Manager Service"; durationMinutes = 30; price = 1500; isActive = $true }); Check "manager can create a service -> 201" ($r.Status -eq 201); $msvc = $r.Json
$r = $mc.Send("PUT", "/services/$($msvc.id)", @{ name = "Manager Service 2"; durationMinutes = 45; price = 1800; isActive = $true }); Check "manager can update a service -> 200" ($r.Status -eq 200 -and $r.Json.name -eq "Manager Service 2")
$r = $mc.Send("POST", "/staff", @{ name = "Manager Added"; isActive = $true }); Check "manager can create a team member -> 201" ($r.Status -eq 201); $mst = $r.Json
$r = $mc.Send("PUT", "/staff/$($mst.id)", @{ name = "Manager Added 2"; isActive = $true }); Check "manager can update a team member -> 200" ($r.Status -eq 200)
Check "owner can still do all of it (create service -> 201)" ($o.Send("POST", "/services", @{ name = "Owner Service"; durationMinutes = 30; price = 100; isActive = $true }).Status -eq 201)

# ---- Update: rename, role change, immediate effect on the session -----------------------------------------------------------
$r = $o.Send("PUT", "/users/$($M.Id)", @{ name = "Renamed Manager" }); Check "owner renames a user -> 200" ($r.Status -eq 200 -and $r.Json.name -eq "Renamed Manager" -and $r.Json.role -eq "manager")
$r = $o.Send("PUT", "/users/$($M.Id)", @{ }); Check "update with nothing to change -> 400" ($r.Status -eq 400)
$r = $o.Send("PUT", "/users/$($M.Id)", @{ role = "admin" }); Check "update to an unknown role -> 400" ($r.Status -eq 400 -and $r.Raw -match "role")
$r = $o.Send("PUT", "/users/$($M.Id)", @{ role = "staff" }); Check "demote manager to staff -> 200" ($r.Status -eq 200 -and $r.Json.role -eq "staff")
Check "the demoted user's old session is rejected at once -> 401" ($mc.Send("GET", "/auth/me", $null, $false).Status -eq 401)
$mc = Login $M.Email $M.Password
Check "signing in again gives role staff" ($mc.Send("GET", "/auth/me", $null, $false).Json.user.role -eq "staff")
Check "and the manager powers are gone (create service -> 403)" ($mc.Send("POST", "/services", @{ name = "Nope"; durationMinutes = 30; price = 100; isActive = $true }).Status -eq 403)
$r = $o.Send("PUT", "/users/$($M.Id)", @{ role = "manager" }); Check "promote back to manager -> 200" ($r.Status -eq 200 -and $r.Json.role -eq "manager")
$mc = Login $M.Email $M.Password
Check "the manager can create a service again -> 201" ($mc.Send("POST", "/services", @{ name = "Back Again"; durationMinutes = 30; price = 100; isActive = $true }).Status -eq 201)

# ---- Self-protection -------------------------------------------------------------------------------------------------------
$r = $o.Send("PUT", "/users/$($A.Id)", @{ role = "staff" }); Check "an owner cannot change their own role -> 409" ($r.Status -eq 409)
$r = $o.Send("PUT", "/users/$($A.Id)", @{ isActive = $false }); Check "an owner cannot deactivate themself -> 409" ($r.Status -eq 409)
Check "the owner is still an active owner after the refusals" ((Sql "SELECT Role + '|' + CAST(IsActive AS varchar(1)) FROM dbo.Users WHERE Id = '$($A.Id)'") -eq "owner|1")
$r = $o.Send("PUT", "/users/$($A.Id)", @{ name = "Users Owner A Renamed" }); Check "an owner can rename themself -> 200" ($r.Status -eq 200 -and $r.Json.isCurrent -eq $true)
$r = $o.Send("PUT", "/users/$($A.Id)", @{ role = "owner"; isActive = $true }); Check "sending their own current values is not a change -> 200" ($r.Status -eq 200)

# ---- Deactivate / reactivate -----------------------------------------------------------------------------------------------
$r = $o.Send("PUT", "/users/$($S.Id)", @{ isActive = $false }); Check "deactivate a user -> 200 isActive false" ($r.Status -eq 200 -and $r.Json.isActive -eq $false)
Check "the deactivated user's open session is rejected at once -> 401" ($sc.Send("GET", "/auth/me", $null, $false).Status -eq 401)
Check "the deactivated user cannot sign in -> 401" ((LoginStatus $S.Email $S.Password) -eq 401)
$r = $o.Send("GET", "/users?active=false", $null, $false); Check "filter active=false lists exactly the deactivated user" ($r.Json.totalCount -eq 1 -and $r.Json.items[0].id -eq $S.Id)
$r = $o.Send("GET", "/users?active=true", $null, $false); Check "filter active=true leaves them out" ($r.Json.totalCount -eq 2 -and @($r.Json.items | Where-Object { $_.id -eq $S.Id }).Count -eq 0)
$r = $o.Send("PUT", "/users/$($S.Id)", @{ isActive = $true }); Check "reactivate -> 200" ($r.Status -eq 200 -and $r.Json.isActive -eq $true)
$sc = Login $S.Email $S.Password; Check "the reactivated user can sign in again" ($null -ne $sc)

# ---- Password reset by the owner ------------------------------------------------------------------------------------------------
$newPw = Pw
$r = $o.Send("POST", "/users/$($S.Id)/password", @{ password = $newPw }); Check "owner resets a user's password -> 204" ($r.Status -eq 204)
Check "the old password no longer works -> 401" ((LoginStatus $S.Email $S.Password) -eq 401)
$S.Password = $newPw; $sc = Login $S.Email $S.Password; Check "the new password works" ($null -ne $sc)
Check "reset with a short password -> 400" ($o.Send("POST", "/users/$($S.Id)/password", @{ password = "short" }).Status -eq 400)
Check "reset your own password through this endpoint -> 409" ($o.Send("POST", "/users/$($A.Id)/password", @{ password = (Pw) }).Status -eq 409)
Check "reset an unknown user -> 404" ($o.Send("POST", "/users/$([Guid]::NewGuid())/password", @{ password = (Pw) }).Status -eq 404)
Check "staff cannot reset a password -> 403" ($sc.Send("POST", "/users/$($M.Id)/password", @{ password = (Pw) }).Status -eq 403)

# ---- Change own password -----------------------------------------------------------------------------------------------------
Check "change password without a session -> 401" ($anon.Send("POST", "/auth/change-password", @{ currentPassword = "x"; newPassword = (Pw) }).Status -eq 401)
$r = $sc.Send("POST", "/auth/change-password", @{ currentPassword = (Pw); newPassword = (Pw) }); Check "wrong current password -> 400 on currentPassword" ($r.Status -eq 400 -and $r.Raw -match "currentPassword")
Check "still signed in after a wrong current password" ($sc.Send("GET", "/auth/me", $null, $false).Status -eq 200)
$r = $sc.Send("POST", "/auth/change-password", @{ currentPassword = $S.Password; newPassword = "short" }); Check "short new password -> 400 on newPassword" ($r.Status -eq 400 -and $r.Raw -match "newPassword")
$r = $sc.Send("POST", "/auth/change-password", @{ currentPassword = $S.Password; newPassword = $S.Password }); Check "new password equal to the current one -> 400" ($r.Status -eq 400 -and $r.Raw -match "newPassword")
$r = $sc.Send("POST", "/auth/change-password", @{ newPassword = (Pw) }); Check "missing current password -> 400" ($r.Status -eq 400 -and $r.Raw -match "currentPassword")
$own = Pw
$r = $sc.Send("POST", "/auth/change-password", @{ currentPassword = $S.Password; newPassword = $own }); Check "change password -> 204" ($r.Status -eq 204)
Check "the old password no longer works" ((LoginStatus $S.Email $S.Password) -eq 401)
$S.Password = $own; Check "the new password works" ($null -ne (Login $S.Email $S.Password))
$saved = $sc.Csrf; $sc.Csrf = $null
Check "change password without CSRF -> 400" ($sc.Send("POST", "/auth/change-password", @{ currentPassword = $S.Password; newPassword = (Pw) }, $false).Status -eq 400); $sc.Csrf = $saved

# ---- List filters and paging ----------------------------------------------------------------------------------------------------
$r = $o.Send("GET", "/users?role=manager", $null, $false); Check "filter role=manager" ($r.Json.totalCount -eq 1 -and $r.Json.items[0].id -eq $M.Id)
$r = $o.Send("GET", "/users?role=superuser", $null, $false); Check "unknown role filter -> 400" ($r.Status -eq 400)
$r = $o.Send("GET", "/users?q=$($S.Email.Substring(0, 8))", $null, $false); Check "search by email" ($r.Json.totalCount -eq 1 -and $r.Json.items[0].id -eq $S.Id)
$r = $o.Send("GET", "/users?pageSize=1&page=2", $null, $false); Check "paging works (3 users, page 2 of size 1 has 1)" ($r.Json.totalCount -eq 3 -and $r.Json.items.Count -eq 1 -and $r.Json.page -eq 2)

# ---- Tenant isolation ---------------------------------------------------------------------------------------------------------------
$bl = $B.Client.Send("GET", "/users", $null, $false); Check "another business sees only its own users" ($bl.Json.totalCount -eq 1 -and $bl.Json.items[0].id -eq $B.Id)
Check "another business cannot update our user -> 404" ($B.Client.Send("PUT", "/users/$($S.Id)", @{ name = "Cross Tenant" }).Status -eq 404)
Check "another business cannot reset our user's password -> 404" ($B.Client.Send("POST", "/users/$($S.Id)/password", @{ password = (Pw) }).Status -eq 404)
Check "our user was not touched by those attempts" ((Sql "SELECT Name FROM dbo.Users WHERE Id = '$($S.Id)'") -eq "User staff")
Check "unknown user id on update -> 404" ($o.Send("PUT", "/users/$([Guid]::NewGuid())", @{ name = "Nobody" }).Status -eq 404)

# ---- A second owner: shares the admin role, and the business always keeps an owner -----------------------------------------------------
$Second = NewUser $A "owner2" "owner"; $secondClient = Login $Second.Email $Second.Password
Check "a second owner can list users" ($secondClient.Send("GET", "/users", $null, $false).Status -eq 200)
Check "a second owner cannot deactivate themself -> 409" ($secondClient.Send("PUT", "/users/$($Second.Id)", @{ isActive = $false }).Status -eq 409)
$r = $secondClient.Send("PUT", "/users/$($A.Id)", @{ role = "manager" }); Check "the second owner can demote the first -> 200" ($r.Status -eq 200 -and $r.Json.role -eq "manager")
Check "the demoted first owner's session is rejected at once -> 401" ($o.Send("GET", "/users", $null, $false).Status -eq 401)
$o = Login $A.Email $A.Password
Check "the first user signs in again as a manager and cannot manage users -> 403" ($o.Send("GET", "/users", $null, $false).Status -eq 403)
Check "at least one active owner remains" ([int](Sql "SELECT COUNT(*) FROM dbo.Users WHERE BusinessId = '$($A.BusinessId)' AND Role = 'owner' AND IsActive = 1") -ge 1)

# ---- Demo accounts (optional) --------------------------------------------------------------------------------------------------------------
if ($OwnerEmail -and $StaffEmail) {
    $do = Login $OwnerEmail $OwnerPassword; $ds = Login $StaffEmail $StaffPassword
    $r = $do.Send("GET", "/users", $null, $false)
    Check "demo owner lists the demo users (owner and staff)" ($r.Status -eq 200 -and @($r.Json.items | Where-Object { $_.role -eq "owner" }).Count -ge 1 -and @($r.Json.items | Where-Object { $_.role -eq "staff" }).Count -ge 1)
    Check "demo staff cannot list users -> 403" ($ds.Send("GET", "/users", $null, $false).Status -eq 403)
} else { Write-Host "SKIP  demo account checks need -OwnerEmail/-StaffEmail" }

Write-Host ""
if ($script:failures -gt 0) { Write-Host "$($script:failures) check(s) failed."; exit 1 }
Write-Host "User management verification passed."
