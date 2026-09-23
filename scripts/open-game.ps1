param(
  [ValidateRange(1024, 65520)][int]$PreferredPort = 4837,
  [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\')
$server = Join-Path $PSScriptRoot 'serve-game.ps1'
$shell = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (![Net.HttpListener]::IsSupported) {
  throw 'The Windows HTTP listener is unavailable in this restricted shell. Run fly.bat from Windows Explorer.'
}
foreach ($file in @('index.html', 'src/main.js', 'src/heightcore.js')) {
  if (!(Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) {
    throw "Game file missing: $file. Keep fly.bat and scripts inside the game folder."
  }
}
if (!(Test-Path -LiteralPath $server -PathType Leaf)) { throw "Missing local server: $server" }

function Get-GameIdentity([int]$Port) {
  $response = $null
  $reader = $null
  try {
    $request = [Net.HttpWebRequest]::Create("http://localhost:$Port/__flighfeel/identity")
    $request.Proxy = $null
    $request.Timeout = 650
    $request.ReadWriteTimeout = 650
    $request.AllowAutoRedirect = $false
    $response = $request.GetResponse()
    if ([int]$response.StatusCode -ne 200) { return $null }
    $reader = New-Object IO.StreamReader($response.GetResponseStream())
    $identity = $reader.ReadToEnd() | ConvertFrom-Json
    if ($identity.app -ne 'flighfeel' -or $identity.protocol -ne 1) { return $null }
    if (![string]::Equals([string]$identity.root, $root, [StringComparison]::OrdinalIgnoreCase)) { return $null }
    return $identity
  } catch { return $null }
  finally {
    if ($reader) { $reader.Dispose() }
    if ($response) { $response.Dispose() }
  }
}

function Test-PortInUse([int]$Port) {
  # A stranger's server must never be reused or stopped, even if it returns HTTP 200.
  foreach ($address in @([Net.IPAddress]::Loopback, [Net.IPAddress]::IPv6Loopback)) {
    $client = New-Object Net.Sockets.TcpClient($address.AddressFamily)
    try {
      $pending = $client.BeginConnect($address, $Port, $null, $null)
      if ($pending.AsyncWaitHandle.WaitOne(200)) {
        try { $client.EndConnect($pending); return $true } catch { }
      }
    } finally { $client.Close() }
  }
  return $false
}

$result = $null
$ports = @($PreferredPort..($PreferredPort + 15)) + @(15370..15385) | Select-Object -Unique
foreach ($port in $ports) {
  $identity = Get-GameIdentity $port
  if ($identity) {
    $result = [ordered]@{ url="http://localhost:$port/"; root=$root; serverPid=$identity.pid; reused=$true }
    break
  }
  if (Test-PortInUse $port) { continue }

  $process = $null
  try {
    # ArgumentList is joined by Start-Process, so -File needs explicit quotes.
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $server + '"'), '-Port', [string]$port)
    $process = Start-Process -FilePath $shell -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -PassThru
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 8) {
      $identity = Get-GameIdentity $port
      if ($identity) {
        $result = [ordered]@{ url="http://localhost:$port/"; root=$root; serverPid=$identity.pid; reused=$false }
        break
      }
      $process.Refresh()
      if ($process.HasExited) { break }
      Start-Sleep -Milliseconds 120
    }
  } catch {
    # Binding can fail on Windows-reserved ports; try the next candidate.
  } finally {
    if ($process -and !$result) {
      $process.Refresh()
      if (!$process.HasExited) { Stop-Process -Id $process.Id -ErrorAction SilentlyContinue }
    }
    if ($process) { $process.Dispose() }
  }
  if ($result) { break }
}
if (!$result) { throw "No usable local port was found for $root. Try fly.bat -PreferredPort 18080." }

if ($NoBrowser) {
  $result | ConvertTo-Json -Compress
} else {
  Write-Host "Game folder: $root"
  Write-Host "Opening $($result.url)"
  Start-Process -FilePath $result.url
}
