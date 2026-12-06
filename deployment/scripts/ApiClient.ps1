Add-Type -AssemblyName System.Net.Http

# Cookie-aware HTTP client with CSRF handling (built at runtime so Add-Type has already loaded System.Net.Http).
# Send = synchronous; Begin/Finish allow genuinely concurrent requests from independent contexts.
function New-ApiClient([string]$base) {
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.CookieContainer = New-Object System.Net.CookieContainer
    $handler.UseCookies = $true
    $client = [pscustomobject]@{ Http = (New-Object System.Net.Http.HttpClient($handler)); Base = $base.TrimEnd('/'); Csrf = $null }
    $client | Add-Member -MemberType ScriptMethod -Name RefreshCsrf -Value {
        $r = $this.Send("GET", "/auth/csrf", $null, $false)
        $this.Csrf = $r.Json.csrfToken
    }
    $client | Add-Member -MemberType ScriptMethod -Name Begin -Value {
        param([string]$method, [string]$path, $body, $withCsrf = $true)
        $req = New-Object System.Net.Http.HttpRequestMessage ([System.Net.Http.HttpMethod]::new($method)), "$($this.Base)/api/v1$path"
        if ($withCsrf -and $this.Csrf) { $req.Headers.Add("X-CSRF-TOKEN", $this.Csrf) }
        if ($null -ne $body) {
            $req.Content = New-Object System.Net.Http.StringContent (($body | ConvertTo-Json -Depth 8 -Compress)), ([Text.Encoding]::UTF8), "application/json"
        } elseif ($method -ne "GET") {
            $req.Content = New-Object System.Net.Http.StringContent "{}", ([Text.Encoding]::UTF8), "application/json"
        }
        return $this.Http.SendAsync($req)
    }
    # Returns @{ Status; Json; Raw; ContentType }
    $client | Add-Member -MemberType ScriptMethod -Name Finish -Value {
        param($task)
        $resp = $task.GetAwaiter().GetResult()
        $raw = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $json = $null
        if ($raw) { try { $json = $raw | ConvertFrom-Json } catch { } }
        return @{ Status = [int]$resp.StatusCode; Json = $json; Raw = $raw; ContentType = $resp.Content.Headers.ContentType }
    }
    $client | Add-Member -MemberType ScriptMethod -Name Send -Value {
        param([string]$method, [string]$path, $body, $withCsrf = $true)
        return $this.Finish($this.Begin($method, $path, $body, $withCsrf))
    }
    return $client
}

$script:failures = 0
function Check([string]$name, [bool]$ok, [string]$info = "") {
    if ($ok) { Write-Host "PASS  $name" } else { Write-Host "FAIL  $name $info"; $script:failures++ }
}

# PKT wall-clock hour on a PKT calendar day -> UTC ISO string
function PktToUtc([datetime]$day, [int]$hour) { return $day.AddHours($hour - 5).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'") }
