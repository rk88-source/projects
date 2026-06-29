# Deploy to Vibecode (set $env:VIBE_API_KEY before run)

param(
  [string]$ServerId = "cd5562f4-b7b7-4368-916f-6eb376e85305",
  [string]$PortalHost = "ite.bitrix24.ru"
)

$ErrorActionPreference = "Stop"
if (-not $env:VIBE_API_KEY) {
  throw "Set VIBE_API_KEY environment variable"
}

$root = Split-Path $PSScriptRoot -Parent

Set-Location $root
if (Test-Path deploy.tgz) { Remove-Item deploy.tgz }
tar -czf deploy.tgz package.json tsconfig.json src public .gitignore

$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$root\deploy.tgz"))
$body = @{
  source = @{ content = $b64 }
  runtime = "node20"
  install = "cd /opt/app && npm install --engine-strict=false && npm run build"
  start = "cd /opt/app && node dist/server.js"
  port = 3000
  env = @{
    VIBE_API_KEY = $env:VIBE_API_KEY
    PORTAL_HOST = $PortalHost
  }
}

$headers = @{ "X-Api-Key" = $env:VIBE_API_KEY; "Content-Type" = "application/json" }
$url = "https://vibecode.bitrix24.tech/v1/infra/servers/$ServerId/deploy?stream=false"

for ($i = 0; $i -lt 6; $i++) {
  try {
    $r = Invoke-RestMethod -Uri $url -Method POST -Headers $headers -Body ($body | ConvertTo-Json -Depth 5 -Compress)
    $r | ConvertTo-Json -Depth 6
    exit 0
  } catch {
    $msg = $_.Exception.Message
    Write-Host "Attempt $($i + 1) failed: $msg"
    Start-Sleep -Seconds 20
  }
}
throw "Deploy failed after retries"
