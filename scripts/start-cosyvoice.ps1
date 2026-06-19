$ErrorActionPreference = "Stop"

$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$CosyVoiceRoot = "D:\projects\CosyVoice"
$CosyVoiceStartScript = Join-Path $CosyVoiceRoot "start_server.ps1"
$ModelDir = "D:\projects\Fun-CosyVoice3-0.5B-2512"
$Port = 9880
$HealthUrl = "http://localhost:$Port/health"
$OutLog = Join-Path $Root "dev.cosy.log"
$ErrLog = Join-Path $Root "dev.cosy.err.log"

function Test-Health {
  try {
    $res = Invoke-WebRequest -UseBasicParsing $HealthUrl -TimeoutSec 10
    if ($res.StatusCode -eq 200) {
      return $res.Content
    }
  } catch {
    return $null
  }
  return $null
}

$health = Test-Health
if ($health) {
  Write-Host "CosyVoice is already running on $HealthUrl"
  Write-Host $health
  exit 0
}

foreach ($path in @($CosyVoiceStartScript, $ModelDir)) {
  if (-not (Test-Path $path)) {
    throw "Required path not found: $path"
  }
}

$portOwner = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
  Where-Object { $_.State -eq "Listen" } |
  Select-Object -First 1

if ($portOwner) {
  Write-Host "Port $Port is already occupied by PID $($portOwner.OwningProcess). Waiting for health check..."
  $deadline = (Get-Date).AddMinutes(2)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 3
    $health = Test-Health
    if ($health) {
      Write-Host "CosyVoice is ready."
      Write-Host $health
      exit 0
    }
  }
  throw "Port $Port is occupied by PID $($portOwner.OwningProcess), but health check did not pass: $HealthUrl"
}

$args = @(
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  $CosyVoiceStartScript,
  "-Port",
  "$Port",
  "-ModelDir",
  $ModelDir
)

$process = Start-Process `
  -FilePath "powershell" `
  -ArgumentList $args `
  -WorkingDirectory $CosyVoiceRoot `
  -WindowStyle Hidden `
  -RedirectStandardOutput $OutLog `
  -RedirectStandardError $ErrLog `
  -PassThru

Write-Host "Starting CosyVoice via $CosyVoiceStartScript (PID $($process.Id))"
Write-Host "stdout: $OutLog"
Write-Host "stderr: $ErrLog"

$deadline = (Get-Date).AddMinutes(3)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 3
  if ($process.HasExited) {
    $err = if (Test-Path $ErrLog) { Get-Content -Tail 40 $ErrLog -ErrorAction SilentlyContinue } else { "" }
    throw "CosyVoice exited early with code $($process.ExitCode).`n$err"
  }

  $health = Test-Health
  if ($health) {
    Write-Host "CosyVoice is ready."
    Write-Host $health
    exit 0
  }
}

throw "Timed out waiting for CosyVoice health check. See logs: $ErrLog"
