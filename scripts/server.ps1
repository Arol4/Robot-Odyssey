param(
    [ValidateSet('start', 'stop')]
    [string]$Action = 'start'
)
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$runtimeDir = Join-Path $projectDir '.runtime'
$stateFile = Join-Path $runtimeDir 'vite.json'

function Get-RecordedServer {
    if (!(Test-Path -LiteralPath $stateFile)) { return }
    $record = Get-Content -Raw -LiteralPath $stateFile | ConvertFrom-Json
    $instance = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
    if ($instance -and $instance.ProcessName -eq 'node' -and
        $instance.StartTime.ToUniversalTime().Ticks.ToString() -eq $record.started) {
        return @{ Process = $instance; Url = $record.url }
    }
}

function Test-GameResponse([string]$Url) {
    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
        return $response.StatusCode -eq 200 -and $response.Content.Contains('world-canvas')
    } catch { return $false }
}

$server = Get-RecordedServer
if ($Action -eq 'stop') {
    if ($server) {
        $server.Process.Kill()
        $server.Process.WaitForExit(5000) | Out-Null
        Write-Output 'Serveur Robot Odyssey arrete.'
    } else { Write-Output 'Aucun serveur Robot Odyssey enregistre en cours.' }
    if (Test-Path -LiteralPath $stateFile) { Remove-Item -LiteralPath $stateFile }
    exit 0
}
if ($server) {
    if (Test-GameResponse $server.Url) { Write-Output $server.Url; exit 0 }
    throw 'Le processus enregistre ne repond pas. Utilisez npm run stop puis npm start.'
}

$viteCli = Join-Path $projectDir 'node_modules/vite/bin/vite.js'
if (!(Test-Path -LiteralPath $viteCli)) { throw 'Vite est introuvable. Executez npm ci.' }
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
$port = 5173
while ($true) {
    $probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
    try { $probe.Start(); break }
    catch [Net.Sockets.SocketException] { $port++ }
    finally { $probe.Stop() }
}
$url = "http://127.0.0.1:$port/"
$arguments = @(('"{0}"' -f $viteCli), '--host', '127.0.0.1', '--port', $port, '--strictPort')
$instance = Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList $arguments `
    -WorkingDirectory $projectDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $runtimeDir 'vite.stdout.log') `
    -RedirectStandardError (Join-Path $runtimeDir 'vite.stderr.log')
for ($attempt = 0; $attempt -lt 80; $attempt++) {
    if ($instance.HasExited) { throw "Vite a quitte. Consultez .runtime/vite.stderr.log." }
    if (Test-GameResponse $url) {
        @{ pid = $instance.Id; started = $instance.StartTime.ToUniversalTime().Ticks.ToString(); url = $url } |
            ConvertTo-Json | Set-Content -LiteralPath $stateFile
        Write-Output $url
        exit 0
    }
    Start-Sleep -Milliseconds 250
}
$instance.Kill()
throw "Vite ne repond pas sur $url. Consultez .runtime/vite.stderr.log."
