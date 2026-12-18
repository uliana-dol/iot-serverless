. "$PSScriptRoot\common.ps1"

$base = Get-TfOutput 'api_base_url'
$key  = Get-TfOutput 'api_key'
$dlq  = Get-TfOutput 'dlq_url'

function Get-DlqCount {
  $raw = aws sqs get-queue-attributes --queue-url $dlq --attribute-names ApproximateNumberOfMessages --output json
  return [int](($raw | ConvertFrom-Json).Attributes.ApproximateNumberOfMessages)
}

$before = Get-DlqCount
Write-Host "Повідомлень у DLQ: $before"

$poison = New-Measurement -SensorId 'temp-broken-99' -Value -300 -Unit 'C'
$r = Invoke-Api POST "$base/ingest" $key $poison
Write-Host "Надіслано temp-broken-99, value = -300 C: HTTP $($r.Status), message_id=$($r.Body.message_id)"
Write-Host 'Очікування переносу в DLQ (maxReceiveCount = 3, visibility timeout = 60 с)'

$deadline = (Get-Date).AddMinutes(6)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 15
  $now = Get-DlqCount
  Write-Host ("  {0:HH:mm:ss}  у DLQ: {1}" -f (Get-Date), $now)
  if ($now -gt $before) { break }
}

if ($now -le $before) { throw 'Повідомлення не з''явилося в DLQ за 6 хв — перевір журнал processor' }

$sentId = $r.Body.message_id
$found = $null
for ($i = 0; $i -lt 5 -and -not $found; $i++) {
  $batch = aws sqs receive-message --queue-url $dlq --max-number-of-messages 10 --wait-time-seconds 2 `
    --visibility-timeout 5 --attribute-names ApproximateReceiveCount --output json | ConvertFrom-Json
  $found = $batch.Messages | Where-Object { $_.MessageId -eq $sentId } | Select-Object -First 1
}

Write-Host "`nПовідомлення в DLQ:"
if ($found) {
  Write-Host "  MessageId: $($found.MessageId)"
  Write-Host "  ApproximateReceiveCount: $($found.Attributes.ApproximateReceiveCount)"
  Write-Host "  Тіло: $($found.Body)"
} else {
  Write-Host "  $sentId (у DLQ: $now; саме повідомлення зараз невидиме, повтори перегляд через кілька секунд)"
}
