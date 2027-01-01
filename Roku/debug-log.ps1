param(
    [Parameter(Mandatory = $true)][string]$RokuIp,
    [ValidateRange(0, 86400)][int]$TimeoutSeconds = 120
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
    throw "The Roku address must be on your private local network."
}
$directory = Join-Path $PSScriptRoot "salida"
[System.IO.Directory]::CreateDirectory($directory) | Out-Null
$path = Join-Path $directory "last-roku-log.txt"
$client = New-Object System.Net.Sockets.TcpClient
$reader = $null
$writer = $null
try {
    $connection = $client.ConnectAsync($address, 8085)
    if (-not $connection.Wait(5000)) { throw "Roku debug console connection timed out." }
    $connection.GetAwaiter().GetResult()
    $reader = New-Object System.IO.StreamReader($client.GetStream(), [System.Text.Encoding]::UTF8)
    $writer = New-Object System.IO.StreamWriter($path, $false, (New-Object System.Text.UTF8Encoding($false)))
    $writer.AutoFlush = $true
    Write-Host "Connected to Roku. Launch luNO-eta now. Log: $path" -ForegroundColor Cyan
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $pending = $reader.ReadLineAsync()
    while ($TimeoutSeconds -eq 0 -or $clock.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
        if (-not $pending.Wait(200)) { continue }
        $line = $pending.GetAwaiter().GetResult()
        if ($null -eq $line) { break }
        $line = [regex]::Replace($line, '(?i)https?://[^\s"''<>]+', '[URL redacted]')
        if ($line -match '(?i)authkey|password|authorization|bearer\s|token=|apikey|api_key') {
            $line = "[Sensitive line redacted]"
        }
        $writer.WriteLine($line)
        $color = if ($line -match '(?i)error|fail|exception|crash') { "Red" }
            elseif ($line -match '\[luNO-eta\]') { "Cyan" } else { "Gray" }
        Write-Host $line -ForegroundColor $color
        $pending = $reader.ReadLineAsync()
    }
} finally {
    if ($writer) { $writer.Dispose() }
    if ($reader) { $reader.Dispose() }
    $client.Close()
}
