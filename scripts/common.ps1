$ErrorActionPreference = 'Stop'
$TfDir = Join-Path $PSScriptRoot '..\terraform'

function Get-TfOutput([string]$Name) {
  $value = terraform "-chdir=$TfDir" output -raw $Name
  if ($LASTEXITCODE -ne 0) { throw "terraform output $Name не вдався. Чи виконано terraform apply?" }
  return $value
}

function Get-UtcIso([datetime]$Date = [datetime]::UtcNow) {
  return $Date.ToUniversalTime().ToString("yyyy'-'MM'-'dd'T'HH':'mm':'ss'.'fff'Z'")
}

function New-Measurement([string]$SensorId = 'temp-lviv-01', [string]$Type = 'temperature',
                         [double]$Value = 21.5, [string]$Unit = 'C', [string]$MeasuredAt = (Get-UtcIso)) {
  return [ordered]@{
    sensor_id   = $SensorId
    sensor_type = $Type
    value       = $Value
    unit        = $Unit
    location    = [ordered]@{ lat = 49.8397; lon = 24.0297 }
    measured_at = $MeasuredAt
  }
}

function Invoke-Api([string]$Method, [string]$Url, [string]$ApiKey, $Body = $null) {
  $params = @{ Method = $Method; Uri = $Url; Headers = @{ 'x-api-key' = $ApiKey } }
  if ($null -ne $Body) {
    $params.ContentType = 'application/json'
    $params.Body = if ($Body -is [string]) { $Body } else { $Body | ConvertTo-Json -Depth 5 -Compress }
  }
  try {
    $res = Invoke-WebRequest @params -UseBasicParsing
    $content = if ($res.Content) { $res.Content | ConvertFrom-Json } else { $null }
    return @{ Status = [int]$res.StatusCode; Body = $content }
  } catch {
    $status = [int]$_.Exception.Response.StatusCode
    if ($status -eq 0) { throw }
    $text = $_.ErrorDetails.Message
    $parsed = try { $text | ConvertFrom-Json } catch { $text }
    return @{ Status = $status; Body = $parsed }
  }
}

function Invoke-Admin([string]$Action) {
  $name = (terraform "-chdir=$TfDir" output -json function_names | ConvertFrom-Json).admin
  $payload = Join-Path $env:TEMP 'lab3-admin-payload.json'
  $out = Join-Path $env:TEMP 'lab3-admin-out.json'
  Set-Content -Path $payload -Value (@{ action = $Action } | ConvertTo-Json -Compress) -Encoding ascii
  aws lambda invoke --function-name $name --cli-binary-format raw-in-base64-out `
    --payload "fileb://$payload" $out | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'aws lambda invoke не вдався' }
  return Get-Content $out -Raw | ConvertFrom-Json
}
