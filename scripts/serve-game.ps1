param([ValidateRange(1024, 65535)][int]$Port = 4837)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\')
$prefix = $root + '\'
$listener = New-Object Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$mime = @{
  '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8';
  '.mjs'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8';
  '.json'='application/json; charset=utf-8'; '.glb'='model/gltf-binary';
  '.gltf'='model/gltf+json'; '.bin'='application/octet-stream';
  '.wasm'='application/wasm'; '.png'='image/png'; '.jpg'='image/jpeg';
  '.jpeg'='image/jpeg'; '.webp'='image/webp'; '.svg'='image/svg+xml';
  '.ico'='image/x-icon'; '.ktx2'='image/ktx2'; '.woff2'='font/woff2'
}
try {
  $listener.Start()
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $response = $context.Response
    try {
      $response.Headers['Cache-Control'] = 'no-store'
      $response.Headers['X-Content-Type-Options'] = 'nosniff'
      $method = $context.Request.HttpMethod
      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        $response.StatusCode = 405; $response.Headers['Allow'] = 'GET, HEAD'
        $response.ContentLength64 = 0; continue
      }
      $requestPath = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath)
      if ($requestPath -eq '/__flighfeel/identity') {
        $json = @{ app='flighfeel'; protocol=1; root=$root; pid=$PID } | ConvertTo-Json -Compress
        $bytes = [Text.Encoding]::UTF8.GetBytes($json)
        $response.ContentType = 'application/json; charset=utf-8'
      } else {
        if ($requestPath -eq '/') { $requestPath = '/index.html' }
        # Protect project metadata and reject traversal on both slash styles.
        $relative = $requestPath.TrimStart('/').Replace('/', '\')
        $parts = $relative.Split('\')
        if ($relative.Contains(':') -or $relative.Contains([char]0) -or
            ($parts | Where-Object { $_.StartsWith('.') })) {
          $response.StatusCode = 403; $response.ContentLength64 = 0; continue
        }
        $file = [IO.Path]::GetFullPath((Join-Path $root $relative))
        if (!$file.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
          $response.StatusCode = 403; $response.ContentLength64 = 0; continue
        }
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) {
          $response.StatusCode = 404; $response.ContentLength64 = 0; continue
        }
        $extension = [IO.Path]::GetExtension($file).ToLowerInvariant()
        $response.ContentType = if ($mime.ContainsKey($extension)) { $mime[$extension] } else { 'application/octet-stream' }
        $bytes = [IO.File]::ReadAllBytes($file)
      }
      # Complete length-delimited responses are essential for the aircraft GLB.
      $response.ContentLength64 = $bytes.LongLength
      if ($method -ne 'HEAD') { $response.OutputStream.Write($bytes, 0, $bytes.Length) }
    } catch {
      try { $response.StatusCode = 500; $response.ContentLength64 = 0 } catch { }
    } finally {
      try { $response.Close() } catch { }
    }
  }
} finally {
  $listener.Close()
}
