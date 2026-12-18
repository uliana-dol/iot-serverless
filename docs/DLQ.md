# Черга недоставлених повідомлень (бонус 5)

## Налаштування (`terraform/sqs.tf`)

```hcl
resource "aws_sqs_queue" "measurements" {
  visibility_timeout_seconds = var.processor_timeout_sec * 6   # 60 с
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_sqs_queue" "dlq" {
  message_retention_seconds = 1209600   # 14 днів
}
```

Плюс:
- `aws_sqs_queue_redrive_allow_policy`: DLQ може бути DLQ лише для черги `measurements`;
- `function_response_types = ["ReportBatchItemFailures"]` у тригері: у DLQ йде лише невдале повідомлення, а не весь пакет;
- `aws_cloudwatch_metric_alarm.dlq_not_empty`: alarm, коли в DLQ з'являється хоч одне повідомлення (з `alert_email` — ще й лист через SNS).

## Як повідомлення потрапляє в DLQ

1. Processor не зміг обробити повідомлення і повернув його `messageId` у `batchItemFailures`.
2. Повідомлення стає видимим знову через 60 с, і SQS доставляє його ще раз (`ApproximateReceiveCount` = 2, потім 3).
3. Коли лічильник отримань перевищує `maxReceiveCount = 3`, SQS **сам** переносить повідомлення в DLQ. Код функції для цього нічого не робить.

Без DLQ було б два погані варіанти: зіпсоване повідомлення повторювалося б нескінченно (до 4 днів зберігання), витрачаючи виклики й засмічуючи журнали; або обробник мусив би його «проковтнути», і воно зникло б без сліду.

## Демонстрація

Потрібне повідомлення, яке **проходить валідацію приймача, але не може бути оброблене**: температура −300 °C. Це число, тож приймач його приймає, але воно нижче абсолютного нуля, і обробник кидає `PoisonMessageError`.

```powershell
# Вікно 1: емулятор працює, потік нормальних даних
docker run --rm --name emulator --env-file .env iot-lab3-emulator

# Вікно 2: журнал обробника, лише помилки
aws logs tail /aws/lambda/iot-lab3-processor --follow --format short --filter-pattern record_failed

# Вікно 3: сама демонстрація
.\scripts\demo-dlq.ps1
```

Результат `demo-dlq.ps1` (17.12.2026; між спробами 60 с, тому весь процес зайняв ~3,5 хв):
```
Повідомлень у DLQ: 0
Надіслано temp-broken-99, value = -300 C: HTTP 202, message_id=65e9e9bc-5b5f-43b5-be77-7461b10198d1
Очікування переносу в DLQ (maxReceiveCount = 3, visibility timeout = 60 с)
  01:32:09  у DLQ: 0
  …
  01:35:12  у DLQ: 0
  01:35:28  у DLQ: 1

Повідомлення в DLQ:
  MessageId: 65e9e9bc-5b5f-43b5-be77-7461b10198d1
  ApproximateReceiveCount: 4
  Тіло: {"sensor_id":"temp-broken-99","sensor_type":"temperature","value":-300.0,"unit":"C",…}
```
`ApproximateReceiveCount = 4`: три отримання функцією processor з основної черги і четверте — сам перегляд повідомлення в DLQ скриптом.

У журналі обробника три рядки з `receive_count` 1, 2, 3 з інтервалом ~60 с, тобто visibility timeout (час у журналі CloudWatch — UTC, у скрипті — київський):
```
23:32:11  {"level":"error","msg":"record_failed","message_id":"65e9e9bc-…","receive_count":1,"permanent":true,"error":"temperature -300 C is below absolute zero",…}
23:33:10  {"level":"error","msg":"record_failed","message_id":"65e9e9bc-…","receive_count":2,"permanent":true,…}
23:34:10  {"level":"error","msg":"record_failed","message_id":"65e9e9bc-…","receive_count":3,"permanent":true,…}
```

Демонстрація запускається при працюючому емуляторі (вікно 1). Поки отруйне повідомлення тричі повертається в чергу, журнал без фільтра (`aws logs tail … --follow`) і далі показує `batch_processed` з `inserted` > 0, а `.\scripts\db-stats.ps1` — що кількість записів у базі зростає. **Одне некоректне повідомлення не зупиняє обробку решти**: завдяки `ReportBatchItemFailures` повторюється лише воно, а не весь пакет.

Через CLI без скрипта:
```bash
aws sqs get-queue-attributes --queue-url $(terraform -chdir=terraform output -raw dlq_url) \
  --attribute-names ApproximateNumberOfMessages
```

## Хто і як має розбирати DLQ

**Хто.** Черговий інженер (on-call) команди, яка відповідає за конвеєр. Сигнал — alarm `iot-lab3-dlq-not-empty` (лист через SNS, якщо задано `alert_email`). DLQ не повинна накопичуватися мовчки: непорожня DLQ означає, що якісь вимірювання не потрапили в базу.

**Порядок розбору:**
1. **Подивитися повідомлення**, не видаляючи їх: консоль SQS → *Send and receive messages → Poll*, або `aws sqs receive-message`.
2. **Знайти причину** в журналі processor за `message_id`: CloudWatch Logs Insights
   ```
   fields @timestamp, receive_count, permanent, error
   | filter msg = "record_failed" and message_id = "65e9e9bc-5b5f-43b5-be77-7461b10198d1"
   ```
3. **Класифікувати:**
   - **Некоректні дані** (`permanent: true`: неможливе значення, зіпсований JSON). Повтор не допоможе. Повідомити власника датчика (несправний сенсор / помилка прошивки), за потреби зберегти для аналізу, видалити з DLQ.
   - **Баг в обробнику** (валідні дані, але код падає). Виправити код, розгорнути, потім **повернути повідомлення в основну чергу**.
   - **Тимчасовий збій** (база була недоступна, файл камери не завантажився). Після усунення причини повернути повідомлення в основну чергу.
4. **Повернути (redrive)**: консоль SQS → DLQ → *Start DLQ redrive*, або
   ```bash
   aws sqs start-message-move-task --source-arn <arn DLQ>
   ```
   Завдяки ідемпотентності повторна обробка безпечна, навіть якщо частину цих повідомлень уже було збережено.
5. **Перевірити**, що DLQ порожня і alarm повернувся в стан OK.

Повідомлення в DLQ зберігаються 14 днів; за цей час їх треба розібрати, інакше SQS видалить їх назавжди.
