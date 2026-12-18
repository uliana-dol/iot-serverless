. "$PSScriptRoot\common.ps1"

$base = Get-TfOutput 'api_base_url'
$key  = Get-TfOutput 'api_key'
Write-Host "API: $base"

Write-Host "`n1/5 Валідне вимірювання -> 202"
$r = Invoke-Api POST "$base/ingest" $key (New-Measurement)
Write-Host "   HTTP $($r.Status) message_id=$($r.Body.message_id)"
if ($r.Status -ne 202) { throw 'Очікувався 202' }

Write-Host "`n2/5 Некоректне вимірювання -> 400 з описом помилок"
$bad = @{ sensor_id = 'temp-lviv-01'; sensor_type = 'pressure'; value = 'warm'; unit = 'C'; measured_at = 'yesterday' }
$r = Invoke-Api POST "$base/ingest" $key $bad
Write-Host "   HTTP $($r.Status)"; $r.Body.details | ForEach-Object { Write-Host "   - $_" }
if ($r.Status -ne 400) { throw 'Очікувався 400' }

Write-Host "`n3/5 Неправильний ключ -> 401"
$r = Invoke-Api POST "$base/ingest" 'wrong-key' (New-Measurement)
Write-Host "   HTTP $($r.Status)"
if ($r.Status -ne 401) { throw 'Очікувався 401' }

Write-Host "`n4/5 Ідемпотентність: те саме вимірювання надсилаємо двічі"
$sensor = 'smoke-' + (Get-Random -Maximum 99999)
$m = New-Measurement -SensorId $sensor -Value 22.2
$r1 = Invoke-Api POST "$base/ingest" $key $m
$r2 = Invoke-Api POST "$base/ingest" $key $m
Write-Host "   два різні message_id: $($r1.Body.message_id) / $($r2.Body.message_id)"
Write-Host '   чекаємо, поки processor збереже вимірювання (до 30 с)...'
$count = 0
for ($i = 0; $i -lt 10 -and $count -eq 0; $i++) {
  Start-Sleep -Seconds 3
  $h = Invoke-Api GET "$base/sensors/$sensor/history?limit=10" $key
  $count = @($h.Body | Where-Object { $_.sensor_id -eq $sensor }).Count
}
Start-Sleep -Seconds 3
$h = Invoke-Api GET "$base/sensors/$sensor/history?limit=10" $key
$count = @($h.Body | Where-Object { $_.sensor_id -eq $sensor }).Count
Write-Host "   записів у базі для $sensor : $count"
if ($count -ne 1) { throw "Очікувався 1 запис, знайдено $count" }

Write-Host "`n5/5 Історія датчика temp-lviv-01 (останні 3)"
$h = Invoke-Api GET "$base/sensors/temp-lviv-01/history?limit=3" $key
$h.Body | Select-Object measured_at, value, unit, delta, status, category | Format-Table

Write-Host 'Усі перевірки пройдено.' -ForegroundColor Green