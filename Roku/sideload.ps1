param(
    [Parameter(Mandatory = $true)][string]$RokuIp,
    [System.Security.SecureString]$Password
)
$ErrorActionPreference = "Stop"
$address = $null
if (-not [System.Net.IPAddress]::TryParse($RokuIp, [ref]$address) -or
    $address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
    throw "Supply the Roku's local IPv4 address."
}
$octets = $address.GetAddressBytes()
if (-not (($octets[0] -eq 10) -or ($octets[0] -eq 192 -and $octets[1] -eq 168) -or
    ($octets[0] -eq 172 -and $octets[1] -ge 16 -and $octets[1] -le 31) -or
    ($octets[0] -eq 169 -and $octets[1] -eq 254))) {
    throw "The Roku address must be on a private local network."
}
Push-Location $PSScriptRoot
try {
    & node armar.mjs
    if ($LASTEXITCODE -ne 0) { throw "Roku build or archive validation failed." }
    if (!$Password) { $Password = Read-Host "Roku developer password" -AsSecureString }
    Add-Type -AssemblyName System.Net.Http
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $handler.UseProxy = $false
    $handler.Credentials = New-Object System.Net.NetworkCredential("rokudev", $Password)
    $client = New-Object System.Net.Http.HttpClient($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(90)
    $form = New-Object System.Net.Http.MultipartFormDataContent
    $file = [System.IO.File]::OpenRead((Join-Path $PSScriptRoot "salida\luNO-eta-roku.zip"))
    $part = New-Object System.Net.Http.StreamContent($file)
    $form.Add((New-Object System.Net.Http.StringContent("Install")), "mysubmit")
    $form.Add($part, "archive", "luNO-eta-roku.zip")
    try {
        $response = $client.PostAsync("http://$RokuIp/plugin_install", $form).GetAwaiter().GetResult()
        $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        if (!$response.IsSuccessStatusCode -or $body -notmatch '(?i)install(?:ation)?\s+(?:success|successful|complete)') {
            throw "Roku installation failed (HTTP $([int]$response.StatusCode)). Check Developer Mode and the password."
        }
        Write-Host "luNO-eta installed successfully on the Roku."
    } finally {
        $form.Dispose() : $file.Dispose() : $client.Dispose() : $handler.Dispose()
    }
} finally {
    $Password = $null
    Pop-Location
}
