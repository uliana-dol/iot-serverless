. "$PSScriptRoot\common.ps1"
$stats = Invoke-Admin 'stats'
Write-Host 'За типами датчиків:'
$stats.by_type | Format-Table sensor_type, total, anomalies, first_at, last_at
Write-Host 'За датчиками:'
$stats.by_sensor | Format-Table sensor_id, sensor_type, total, last_at
Write-Host 'Останні аномалії:'
$stats.recent_anomalies | Format-Table sensor_id, value, unit, delta, anomaly_reason, measured_at
Write-Host "Відкритих з'єднань до БД від застосунку: $($stats.open_db_connections_for_app_user)"
