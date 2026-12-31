param(
    [string]$VlcPath = "$env:ProgramFiles\VideoLAN\VLC",
    [string]$OutputPath = "",
    [switch]$Run
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = if (!$OutputPath) { Join-Path $PSScriptRoot "salida\preview" }
    elseif ([System.IO.Path]::IsPathRooted($OutputPath)) { [System.IO.Path]::GetFullPath($OutputPath) }
    else { [System.IO.Path]::GetFullPath((Join-Path $PWD.ProviderPath $OutputPath)) }
$vlcOut = Join-Path $out "vlc"
foreach ($name in @("libvlc.dll", "libvlccore.dll", "plugins")) {
    if (-not (Test-Path -LiteralPath (Join-Path $VlcPath $name))) {
        throw "Install x64 VLC 3 or supply -VlcPath with its installation directory."
    }
}

Push-Location $root
try {
    & node Windows/armar.mjs
    if ($LASTEXITCODE -ne 0) { throw "Windows UI build failed." }
    & dotnet build Windows/programa/Luneta.csproj --nologo -o $out
    if ($LASTEXITCODE -ne 0) { throw ".NET build failed." }
    $appOut = Join-Path $out "app"
    New-Item -ItemType Directory -Force -Path $appOut, $vlcOut | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot "salida\app") -Force |
        Copy-Item -Destination $appOut -Recurse -Force
    foreach ($name in @("libvlc.dll", "libvlccore.dll", "plugins", "hrtfs")) {
        $source = Join-Path $VlcPath $name
        if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination $vlcOut -Recurse -Force }
    }
    $exe = Join-Path $out "Luneta.exe"
    Write-Host "Windows preview built at $exe"
    if ($Run) { Start-Process -FilePath $exe -WorkingDirectory $out }
}
finally { Pop-Location }
