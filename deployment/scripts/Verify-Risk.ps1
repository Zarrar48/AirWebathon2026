<#
.SYNOPSIS
  Verifies the rule-based cancellation risk endpoints (GET /appointments/risk, GET /insights/cancellation-patterns).
.DESCRIPTION
  Creates disposable synthetic tenants through the API and inserts finished-appointment history for them with sqlcmd
  (only into the registered tenant, only in database NafaFlow or NafaFlow_Test_*). Every expected score and reason is
  derived by hand from the formula in docs/BACKEND.md, so a changed weight fails loudly. Never run it against a
  shared or production database. No passwords are printed.
.EXAMPLE
  ./deployment/scripts/Verify-Risk.ps1 -BaseUrl http://localhost:5080
#>
param(
    [string]$BaseUrl = "http://localhost:5080",
    [string]$Server = ".\SQLEXPRESS",
    [string]$Database = "NafaFlow"
)
$ErrorActionPreference = "Stop"
if ($Database -ne "NafaFlow" -and $Database -notlike "NafaFlow_Test_*") { throw "Refusing database '$Database'." }
Add-Type -AssemblyName System.Net.Http
. "$PSScriptRoot/ApiClient.ps1"

function Sql([string]$q) {
    $file = [IO.Path]::GetTempFileName()
    try {
        Set-Content -Path $file -Value "SET NOCOUNT ON; $q" -Encoding UTF8
        $out = & sqlcmd -S $Server -E -C -I -d $Database -h -1 -W -b -i $file
        if ($LASTEXITCODE -ne 0) { throw "sqlcmd fixture failed: $out" }
        return $out
    } finally { Remove-Item $file -ErrorAction SilentlyContinue }
}

$todayPkt = (Get-Date).ToUniversalTime().AddHours(5).Date
$tomorrow = $todayPkt.AddDays(1)
function Utc([datetime]$day, [int]$hour) { return PktToUtc $day $hour }
function SqlTime([string]$iso) { return $iso.Replace("Z", "+00:00") }
$script:phone = 1000000
function New-Phone { $script:phone++; return "+92300$($script:phone)" }

function New-Tenant([string]$label) {
    $c = New-ApiClient $BaseUrl; $c.RefreshCsrf()
    $email = "$label-$([Guid]::NewGuid().ToString('N').Substring(0, 8))@example.test"
    $pw = [Guid]::NewGuid().ToString('N') + "Aa1"
    $r = $c.Send("POST", "/auth/register", @{ businessName = "Risk $label"; name = "Risk Owner"; email = $email; password = $pw })
    if ($r.Status -ne 201) { throw "register failed: $($r.Status)" }
    $c.RefreshCsrf()
    return @{ Client = $c; Email = $email; Password = $pw; BusinessId = $r.Json.business.id }
}
function New-Service($t, [string]$name) { return $t.Client.Send("POST", "/services", @{ name = $name; durationMinutes = 60; price = 3000; isActive = $true }).Json }
function New-Staff($t, [string]$name) { return $t.Client.Send("POST", "/staff", @{ name = $name; isActive = $true }).Json }
function New-Cust($t, [string]$name) { return $t.Client.Send("POST", "/customers", @{ name = $name; phone = (New-Phone) }).Json }
function Book($t, $cust, $staff, $svc, [string]$startIso) {
    $r = $t.Client.Send("POST", "/appointments", @{ customerId = $cust.id; staffId = $staff.id; serviceId = $svc.id; startAtUtc = $startIso })
    if ($r.Status -ne 201) { throw "booking failed: $($r.Status) $($r.Raw)" }
    return $r.Json
}

# One finished appointment row for the SQL fixture. Cancelled rows carry a marker reason that must never be echoed.
$marker = "RISKFIXTURE-REASON-$([Guid]::NewGuid().ToString('N').Substring(0, 6))"
function Hist-Row($t, $cust, $staff, $svc, [string]$status, [datetime]$day, [int]$hour) {
    $start = Utc $day $hour
    $startD = [DateTimeOffset]::Parse($start)
    $end = SqlTime $startD.AddHours(1).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    $created = SqlTime $startD.AddDays(-3).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    $cancelledAt = SqlTime $startD.AddDays(-1).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
    $reason = "NULL"; $cancelAt = "NULL"
    if ($status -eq "cancelled") { $reason = "N'$marker'"; $cancelAt = "'$cancelledAt'" }
    return "INSERT INTO dbo.Appointments (Id,BusinessId,CustomerId,StaffId,ServiceId,StartAtUtc,EndAtUtc,Price,Status,CancelReason,CancelledAtUtc,CreatedAtUtc,UpdatedAtUtc) VALUES (NEWID(),'$($t.BusinessId)','$($cust.id)','$($staff.id)','$($svc.id)','$(SqlTime $start)','$end',3000,N'$status',$reason,$cancelAt,'$created','$created');"
}
function Same([object]$actual, [object[]]$expected) { return ((@($actual) -join "|") -eq (@($expected) -join "|")) }
function ToUtcDate($v) { if ($v -is [datetime]) { return $v.ToUniversalTime() } return [DateTimeOffset]::Parse([string]$v).UtcDateTime }

# ================= Tenant 1: customer-history scenarios (one customer, service and staff each, history at 09:00 PKT) =========
$t1 = New-Tenant "risk1"
$svcName = @{}
$cases = @(
    @{ Key = "N";       Hist = @();                                   State = "notEnoughHistory" },
    @{ Key = "One";     Hist = @("completed");                        State = "notEnoughHistory" },
    @{ Key = "Two";     Hist = @("completed", "completed");           Score = 0;  Level = "low";    Reasons = @("No risk signals in the available history.") },
    @{ Key = "Rel";     Hist = @("completed", "completed", "completed"); Score = 0; Level = "low";  Reasons = @("Reliable history: 3 completed, no cancellations or no-shows -10") },
    @{ Key = "NoShow1"; Hist = @("noShow");                           Score = 15; Level = "low";    Reasons = @("Earlier no-shows by this customer: 1 +15") },
    @{ Key = "Low20";   Hist = @("cancelled", "cancelled");           Score = 20; Level = "low";    Reasons = @("Earlier cancellations by this customer: 2 +20") },
    @{ Key = "Edge25";  Hist = @("cancelled", "noShow");              Score = 25; Level = "medium"; Reasons = @("Earlier cancellations by this customer: 1 +10", "Earlier no-shows by this customer: 1 +15") },
    @{ Key = "Med";     Hist = @("cancelled", "cancelled", "noShow"); Score = 35; Level = "medium"; Reasons = @("Earlier cancellations by this customer: 2 +20", "Earlier no-shows by this customer: 1 +15") },
    @{ Key = "Hi50";    Hist = @("cancelled", "cancelled", "noShow", "noShow"); Score = 50; Level = "high"; Reasons = @("Earlier cancellations by this customer: 2 +20", "Earlier no-shows by this customer: 2 +30") },
    @{ Key = "High";    Hist = @("cancelled", "cancelled", "cancelled", "cancelled", "noShow", "noShow", "noShow"); Score = 70; Level = "high";
       Reasons = @("Earlier cancellations by this customer: 4 +30", "Earlier no-shows by this customer: 3 +30", "This service: 4 of 7 past appointments cancelled (57%) +10") }
)
$sql = New-Object System.Collections.Generic.List[string]
foreach ($case in $cases) {
    $case.Cust = New-Cust $t1 "Cust-$($case.Key)"
    $svc = New-Service $t1 "Svc-$($case.Key)"; $svcName[$svc.id] = $svc.name; $case.Svc = $svc
    $staff = New-Staff $t1 "Staff-$($case.Key)"
    $case.Appt = Book $t1 $case.Cust $staff $svc (Utc $tomorrow 14)
    for ($i = 0; $i -lt $case.Hist.Count; $i++) { $sql.Add((Hist-Row $t1 $case.Cust $staff $svc $case.Hist[$i] $todayPkt.AddDays(-($i + 1)) 9)) }
}
$null = Sql ($sql -join "`n")

$from = Utc $tomorrow 0; $to = Utc $tomorrow 24
$beforeState = (Sql "SELECT COUNT(*), CONVERT(varchar(20), MAX(RowVersion), 1) FROM dbo.Appointments WHERE BusinessId='$($t1.BusinessId)'") -join '|'
$list = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=100", $null, $false)
Check "risk list 200 (owner)" ($list.Status -eq 200)
Check "risk list has all 10 confirmed future appointments" ($list.Json.totalCount -eq 10 -and @($list.Json.items).Count -eq 10)
$ticks = @($list.Json.items | ForEach-Object { (ToUtcDate $_.startAtUtc).Ticks })
Check "risk list ordered by start" (Same $ticks @($ticks | Sort-Object))
foreach ($case in $cases) {
    $item = @($list.Json.items | Where-Object { $_.customerName -eq "Cust-$($case.Key)" })[0]
    if ($null -eq $item) { Check "$($case.Key): item present" $false; continue }
    Check "$($case.Key): appointment id and names match" ($item.appointmentId -eq $case.Appt.id -and $item.serviceName -eq "Svc-$($case.Key)" -and $item.staffName -eq "Staff-$($case.Key)")
    if ($case.State -eq "notEnoughHistory") {
        Check "$($case.Key): notEnoughHistory with null score and level" ($item.risk.state -eq "notEnoughHistory" -and $null -eq $item.risk.score -and $null -eq $item.risk.level)
        Check "$($case.Key): explains the missing history" (@($item.risk.reasons).Count -eq 1 -and $item.risk.reasons[0] -like "Not enough history:*")
    } else {
        Check "$($case.Key): scored $($case.Score) $($case.Level)" ($item.risk.state -eq "scored" -and $item.risk.score -eq $case.Score -and $item.risk.level -eq $case.Level) "got $($item.risk.state)/$($item.risk.score)/$($item.risk.level)"
        Check "$($case.Key): reasons exact" (Same $item.risk.reasons $case.Reasons) "got: $(@($item.risk.reasons) -join ' | ')"
    }
}
$afterState = (Sql "SELECT COUNT(*), CONVERT(varchar(20), MAX(RowVersion), 1) FROM dbo.Appointments WHERE BusinessId='$($t1.BusinessId)'") -join '|'
Check "risk reads do not modify appointments" ($beforeState -eq $afterState)
Check "no cancellation reason text leaks into the risk response" (-not $list.Raw.Contains($marker))
Check "risk response carries no model claims" (-not ($list.Raw -match '(?i)\bai\b|machine learning|trained|model'))

# Paging
$p1 = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=3&page=1", $null, $false).Json
$p4 = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=3&page=4", $null, $false).Json
Check "paging: page 1 has 3, page 4 has 1, total 10" (@($p1.items).Count -eq 3 -and @($p4.items).Count -eq 1 -and $p1.totalCount -eq 10 -and $p1.pageSize -eq 3)
$ids = @(); foreach ($n in 1..4) { $ids += @($t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=3&page=$n", $null, $false).Json.items | ForEach-Object { $_.appointmentId }) }
Check "paging: pages cover 10 distinct appointments" (@($ids | Select-Object -Unique).Count -eq 10)
$big = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=1000", $null, $false).Json
Check "paging: pageSize capped at 100" ($big.pageSize -eq 100)

# Range validation (same rules as the dashboard)
$r = $t1.Client.Send("GET", "/appointments/risk", $null, $false)
Check "no range -> 400 problem+json naming both fields" ($r.Status -eq 400 -and "$($r.ContentType)" -like "application/problem+json*" -and $null -ne $r.Json.errors.fromUtc -and $null -ne $r.Json.errors.toUtc)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from", $null, $false); Check "missing toUtc -> 400 errors.toUtc" ($r.Status -eq 400 -and $null -ne $r.Json.errors.toUtc)
$r = $t1.Client.Send("GET", "/appointments/risk?toUtc=$to", $null, $false); Check "missing fromUtc -> 400 errors.fromUtc" ($r.Status -eq 400 -and $null -ne $r.Json.errors.fromUtc)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$from", $null, $false); Check "toUtc == fromUtc -> 400" ($r.Status -eq 400 -and $null -ne $r.Json.errors.toUtc)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$to&toUtc=$from", $null, $false); Check "reversed range -> 400" ($r.Status -eq 400)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$(Utc $tomorrow.AddDays(91) 0)", $null, $false); Check "range over 90 days -> 400" ($r.Status -eq 400 -and $null -ne $r.Json.errors.toUtc)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$(Utc $tomorrow.AddDays(90) 0)", $null, $false); Check "range of exactly 90 days -> 200" ($r.Status -eq 200)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=not-a-date&toUtc=$to", $null, $false); Check "malformed date -> 400" ($r.Status -eq 400)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$(Utc $todayPkt.AddDays(-10) 0)&toUtc=$(Utc $todayPkt.AddDays(-5) 0)", $null, $false)
Check "past range -> 200 empty page (only future confirmed are scored)" ($r.Status -eq 200 -and $r.Json.totalCount -eq 0 -and @($r.Json.items).Count -eq 0)
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$(Utc $tomorrow.AddDays(30) 0)&toUtc=$(Utc $tomorrow.AddDays(31) 0)", $null, $false)
Check "empty future range -> 200 empty page" ($r.Status -eq 200 -and $r.Json.totalCount -eq 0)

# Cancelled and no longer confirmed appointments leave the list
$gone = @($cases | Where-Object { $_.Key -eq "Two" })[0]   # @() because [0] on a lone hashtable is a key lookup in Windows PowerShell
$cr = $t1.Client.Send("POST", "/appointments/$($gone.Appt.id)/cancel", @{ reason = "fixture" })
Check "fixture: cancel a confirmed appointment -> 200" ($cr.Status -eq 200) "got $($cr.Status) $($cr.Raw)"
$r = $t1.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=100", $null, $false)
Check "cancelled appointment is no longer scored (9 left)" ($r.Json.totalCount -eq 9 -and @($r.Json.items | Where-Object { $_.customerName -eq "Cust-Two" }).Count -eq 0)

# Patterns: counts derived from the fixture (the cancel above adds one future cancellation to the totals)
$pat = $t1.Client.Send("GET", "/insights/cancellation-patterns", $null, $false)
$hist = @(); foreach ($case in $cases) { for ($i = 0; $i -lt $case.Hist.Count; $i++) { $hist += [pscustomobject]@{ Status = $case.Hist[$i]; Day = $todayPkt.AddDays(-($i + 1)); Svc = $case.Svc.id } } }
$hist += [pscustomobject]@{ Status = "cancelled"; Day = $tomorrow; Svc = $gone.Svc.id; Hour = 14 }   # the cancel above
foreach ($h in $hist) { if (-not $h.Hour) { $h | Add-Member -NotePropertyName Hour -NotePropertyValue 9 } }
$tot = $hist.Count; $can = @($hist | Where-Object Status -eq "cancelled").Count; $nos = @($hist | Where-Object Status -eq "noShow").Count; $cmp = @($hist | Where-Object Status -eq "completed").Count
Check "patterns 200 and lookback metadata" ($pat.Status -eq 200 -and $pat.Json.lookbackDays -eq 365 -and $pat.Json.minSample -eq 5)
Check "patterns overall counts ($tot finished, $can cancelled, $nos noShow, $cmp completed)" ($pat.Json.overall.total -eq $tot -and $pat.Json.overall.cancelled -eq $can -and $pat.Json.overall.noShow -eq $nos -and $pat.Json.overall.completed -eq $cmp -and $pat.Json.overall.enoughData -eq $true)
Check "patterns overall rate" ($pat.Json.overall.cancellationRate -eq [math]::Round($can * 100 / $tot, 2))
Check "byWeekday lists 7 days Monday first" (@($pat.Json.byWeekday).Count -eq 7 -and $pat.Json.byWeekday[0].weekday -eq "monday" -and $pat.Json.byWeekday[6].weekday -eq "sunday")
Check "byWeekday totals add up" ((@($pat.Json.byWeekday | ForEach-Object { $_.total }) | Measure-Object -Sum).Sum -eq $tot)
$hour9 = @($pat.Json.byHour | Where-Object { $_.hour -eq 9 })[0]; $hour14 = @($pat.Json.byHour | Where-Object { $_.hour -eq 14 })[0]
$h9 = @($hist | Where-Object Hour -eq 9).Count
Check "byHour lists only hours with data (09 and 14)" (@($pat.Json.byHour).Count -eq 2 -and $hour9.total -eq $h9 -and $hour14.total -eq 1 -and $hour14.cancelled -eq 1)
$hiSvc = @($cases | Where-Object { $_.Key -eq "High" })[0].Svc
Check "byService: busiest service first with its own counts" ($pat.Json.byService[0].serviceId -eq $hiSvc.id -and $pat.Json.byService[0].total -eq 7 -and $pat.Json.byService[0].cancelled -eq 4 -and $pat.Json.byService[0].noShow -eq 3 -and $pat.Json.byService[0].cancellationRate -eq [math]::Round(400 / 7, 2) -and $pat.Json.byService[0].serviceName -eq "Svc-High")
Check "byService lists only services with history" (@($pat.Json.byService).Count -eq 9)
# Expected top slots: weekday+hour buckets with >= 5 finished and >= 1 cancellation, highest rate first
$slots = $hist | Group-Object { "$(([datetime]$_.Day).DayOfWeek)|$($_.Hour)" } | ForEach-Object {
    $rows = @($_.Group); $c = @($rows | Where-Object Status -eq "cancelled").Count
    $parts = $_.Name.Split("|")
    [pscustomobject]@{ Weekday = $parts[0].ToLowerInvariant(); Hour = [int]$parts[1]; Total = $rows.Count; Cancelled = $c; Rate = [math]::Round($c * 100 / $rows.Count, 2); Ord = ([int][System.Enum]::Parse([DayOfWeek], $parts[0]) + 6) % 7 }
} | Where-Object { $_.Total -ge 5 -and $_.Cancelled -ge 1 } | Sort-Object @{e = "Rate"; Descending = $true }, @{e = "Cancelled"; Descending = $true }, @{e = "Total"; Descending = $true }, Ord, Hour
$expectedSlots = @($slots | ForEach-Object { "$($_.Weekday)|$($_.Hour)|$($_.Total)|$($_.Cancelled)|$($_.Rate)" })
$actualSlots = @($pat.Json.topSlots | ForEach-Object { "$($_.weekday)|$($_.hour)|$($_.total)|$($_.cancelled)|$($_.cancellationRate)" })
Check "topSlots match the fixture ($($expectedSlots.Count) qualifying)" ($expectedSlots.Count -ge 1 -and (Same $actualSlots $expectedSlots)) "expected $($expectedSlots -join ' ; ') got $($actualSlots -join ' ; ')"
Check "no cancellation reason text leaks into the patterns response" (-not $pat.Raw.Contains($marker))

# ================= Tenant 3: slot / service / lead-time terms and sample-size boundaries ===================================
$t3 = New-Tenant "risk3"
$staffA = New-Staff $t3 "StaffA"; $staffB = New-Staff $t3 "StaffB"; $staffC = New-Staff $t3 "StaffC"
$svcA = New-Service $t3 "PatternA"; $svcB = New-Service $t3 "PatternB"; $svcC = New-Service $t3 "PatternC"
$hx = New-Cust $t3 "HistoryHolder"
$wk = $tomorrow.AddDays(-7)
$sql = New-Object System.Collections.Generic.List[string]
# A: exactly 5 finished (3 cancelled, 2 completed) at the weekday+hour slot of the future booking
foreach ($s in @("cancelled", "cancelled", "cancelled", "completed", "completed")) { $sql.Add((Hist-Row $t3 $hx $staffA $svcA $s $wk 14)) }
# B: only 4 finished (all cancelled): below the sample size for slot and service -> notEnoughHistory
foreach ($s in @("cancelled", "cancelled", "cancelled", "cancelled")) { $sql.Add((Hist-Row $t3 $hx $staffB $svcB $s $wk 16)) }
# C: 10 finished, 3 cancelled = 30% exactly (slot +8, service +5)
foreach ($s in @("cancelled", "cancelled", "cancelled", "completed", "completed", "completed", "completed", "completed", "completed", "completed")) { $sql.Add((Hist-Row $t3 $hx $staffC $svcC $s $wk 12)) }
$null = Sql ($sql -join "`n")
$nA = New-Cust $t3 "NewA"; $nB = New-Cust $t3 "NewB"; $nC = New-Cust $t3 "NewC"
$apptA = Book $t3 $nA $staffA $svcA (Utc $tomorrow.AddDays(14) 14)
$apptB = Book $t3 $nB $staffB $svcB (Utc $tomorrow 16)
$apptC = Book $t3 $nC $staffC $svcC (Utc $tomorrow 12)
$r3 = $t3.Client.Send("GET", "/appointments/risk?fromUtc=$(Utc $tomorrow 0)&toUtc=$(Utc $tomorrow.AddDays(16) 0)&pageSize=100", $null, $false)
Check "tenant 3 risk list has its 3 appointments" ($r3.Status -eq 200 -and $r3.Json.totalCount -eq 3)
$ia = @($r3.Json.items | Where-Object { $_.customerName -eq "NewA" })[0]
$leadDays = [int][math]::Floor(((ToUtcDate $ia.startAtUtc) - (ToUtcDate $ia.bookedAtUtc)).TotalDays)
$wdA = ([datetime](ToUtcDate $ia.startAtUtc)).AddHours(5).DayOfWeek
Check "A: lead time is 14 days or more ($leadDays)" ($leadDays -ge 14)
Check "A: lead +10, slot 3 of 5 +15, service 3 of 5 +10 = 35 medium" ($ia.risk.state -eq "scored" -and $ia.risk.score -eq 35 -and $ia.risk.level -eq "medium") "got $($ia.risk.score)"
Check "A: reasons exact and in evaluation order" (Same $ia.risk.reasons @("Booked $leadDays days ahead +10", "$wdA 14:00 PKT slot: 3 of 5 past appointments cancelled (60%) +15", "This service: 3 of 5 past appointments cancelled (60%) +10")) "got: $(@($ia.risk.reasons) -join ' | ')"
$ib = @($r3.Json.items | Where-Object { $_.customerName -eq "NewB" })[0]
Check "B: 4 finished is below the sample size -> notEnoughHistory, null score" ($ib.risk.state -eq "notEnoughHistory" -and $null -eq $ib.risk.score -and $null -eq $ib.risk.level)
$ic = @($r3.Json.items | Where-Object { $_.customerName -eq "NewC" })[0]
$wdC = ([datetime](ToUtcDate $ic.startAtUtc)).AddHours(5).DayOfWeek
Check "C: 30% slot +8 and 30% service +5 = 13 low (no lead term)" ($ic.risk.state -eq "scored" -and $ic.risk.score -eq 13 -and $ic.risk.level -eq "low") "got $($ic.risk.score)"
Check "C: reasons exact" (Same $ic.risk.reasons @("$wdC 12:00 PKT slot: 3 of 10 past appointments cancelled (30%) +8", "This service: 3 of 10 past appointments cancelled (30%) +5")) "got: $(@($ic.risk.reasons) -join ' | ')"
$pat3 = $t3.Client.Send("GET", "/insights/cancellation-patterns", $null, $false).Json
$top = $pat3.topSlots
Check "tenant 3 topSlots: 14:00 (3 of 5, 60%) first; 16:00 (4 of 4) excluded as thin" (@($top).Count -eq 2 -and $top[0].hour -eq 14 -and $top[0].total -eq 5 -and $top[0].cancelled -eq 3 -and $top[0].cancellationRate -eq 60 -and $top[1].hour -eq 12 -and $top[1].cancellationRate -eq 30)
$bHour = @($pat3.byHour | Where-Object { $_.hour -eq 16 })[0]
Check "tenant 3 byHour: 16:00 has 4 cancelled and enoughData=false" ($bHour.total -eq 4 -and $bHour.cancelled -eq 4 -and $bHour.enoughData -eq $false)

# ================= Tenant isolation, roles, auth ==========================================================================
$t2 = New-Tenant "risk2"
$r = $t2.Client.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$(Utc $tomorrow.AddDays(16) 0)&pageSize=100", $null, $false)
Check "tenant isolation: another business sees an empty risk list" ($r.Status -eq 200 -and $r.Json.totalCount -eq 0 -and @($r.Json.items).Count -eq 0 -and -not $r.Raw.Contains("Cust-") -and -not $r.Raw.Contains("NewA"))
$r = $t2.Client.Send("GET", "/insights/cancellation-patterns", $null, $false)
Check "tenant isolation: another business sees all-zero patterns" ($r.Status -eq 200 -and $r.Json.overall.total -eq 0 -and $r.Json.overall.enoughData -eq $false -and @($r.Json.byHour).Count -eq 0 -and @($r.Json.byService).Count -eq 0 -and @($r.Json.topSlots).Count -eq 0 -and @($r.Json.byWeekday).Count -eq 7 -and -not $r.Raw.Contains("Svc-"))

$anon = New-ApiClient $BaseUrl; $anon.RefreshCsrf()
$r = $anon.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to", $null, $false); Check "anonymous risk -> 401 problem+json" ($r.Status -eq 401 -and "$($r.ContentType)" -like "application/problem+json*")
$r = $anon.Send("GET", "/insights/cancellation-patterns", $null, $false); Check "anonymous patterns -> 401" ($r.Status -eq 401)

# Staff role: a staff user in tenant 1 reusing the owner's password hash (staff accounts cannot be created through the API)
$staffEmail = "risk-staff-$([Guid]::NewGuid().ToString('N').Substring(0, 8))@example.test"
$null = Sql "INSERT INTO dbo.Users (BusinessId, Name, Email, NormalizedEmail, PasswordHash, Role) SELECT BusinessId, N'Risk Staff', N'$staffEmail', UPPER(N'$staffEmail'), PasswordHash, N'staff' FROM dbo.Users WHERE NormalizedEmail = UPPER(N'$($t1.Email)');"
$sc = New-ApiClient $BaseUrl; $sc.RefreshCsrf()
$r = $sc.Send("POST", "/auth/login", @{ email = $staffEmail; password = $t1.Password }); $sc.RefreshCsrf()
Check "staff login" ($r.Status -eq 200 -and $r.Json.user.role -eq "staff")
$r = $sc.Send("GET", "/appointments/risk?fromUtc=$from&toUtc=$to&pageSize=100", $null, $false)
Check "staff can read risk for the same tenant (9 scored)" ($r.Status -eq 200 -and $r.Json.totalCount -eq 9)
$r = $sc.Send("GET", "/insights/cancellation-patterns", $null, $false); Check "staff can read patterns" ($r.Status -eq 200 -and $r.Json.overall.total -eq $tot)

if ($script:failures -gt 0) { Write-Host "`n$script:failures check(s) FAILED"; exit 1 }
Write-Host "`nAll risk checks passed."
