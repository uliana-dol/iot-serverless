. "$PSScriptRoot\common.ps1"

$base = Get-TfOutput 'api_base_url'
$key  = Get-TfOutput 'api_key'
$dlq  = Get-TfOutput 'dlq_url'

function Get-DlqCount {
  $raw = aws sqs get-queue-attributes --queue-url $dlq --attribute-names ApproximateNumberOfMessages --output json
  return [int](($raw | ConvertFrom-Json).Attributes.ApproximateNumberOfMessages)
}

$before = Get-DlqCount
Write-Host "Повідомлень у DLQ до демонстрації: $before"

$poison = New-Measurement -SensorId 'temp-broken-99' -Value -300 -Unit 'C'
$r = Invoke-Api POST "$base/ingest" $key $poison
Write-Host "Отруйне повідомлення прийняте приймачем: HTTP $($r.Status), message_id=$($r.Body.message_id)"
Write-Host 'Обробник тричі спробує його обробити (між спробами — visibility timeout 60 с).'
Write-Host 'У сусідньому вікні можна дивитися журнал:'
Write-Host '  aws logs tail /aws/lambda/iot-lab3-processor --follow --format short --filter-pattern record_failed'

$deadline = (Get-Date).AddMinutes(6)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 15
  $now = Get-DlqCount
  Write-Host ("  {0:HH:mm:ss}  у DLQ: {1}" -f (Get-Date), $now)
  if ($now -gt $before) { break }
}

if ((Get-DlqCount) -le $before) { throw 'Повідомлення не з''явилося в DLQ за 6 хв — перевір журнал processor' }

Write-Host "`nПовідомлення в DLQ (перегляд без видалення):"
$msg = aws sqs receive-message --queue-url $dlq --max-number-of-messages 1 --visibility-timeout 5 `
  --attribute-names ApproximateReceiveCount --output json | ConvertFrom-Json
$msg.Messages | ForEach-Object {
  Write-Host "  MessageId: $($_.MessageId)"
  Write-Host "  Спроб обробки: $($_.Attributes.ApproximateReceiveCount)"
  Write-Host "  Тіло: $($_.Body)"
}
Write-Host "`nНаступний крок: .\scripts\db-stats.ps1 — нормальні вимірювання продовжують надходити в базу." -ForegroundColor Green
