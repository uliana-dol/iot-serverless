param(
  [string]$SensorId = 'temp-lviv-01',
  [int]$Minutes = 15,
  [int]$Limit = 10,
  [ValidateSet('rds', 'dynamodb')][string]$Source = 'rds'
)
. "$PSScriptRoot\common.ps1"

$base = Get-TfOutput 'api_base_url'
$key  = Get-TfOutput 'api_key'
$to   = Get-UtcIso
$from = Get-UtcIso ([datetime]::UtcNow.AddMinutes(-$Minutes))
$url  = "$base/sensors/$SensorId/history?from=$from&to=$to&limit=$Limit&source=$Source"

Write-Host "GET $url"
$r = Invoke-Api GET $url $key
Write-Host "HTTP $($r.Status), записів: $(@($r.Body).Count)"
$r.Body | ConvertTo-Json -Depth 5
