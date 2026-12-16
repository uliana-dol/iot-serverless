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

Очікуваний результат `demo-dlq.ps1` (≈2–3 хв, бо між спробами 60 с):
```
Повідомлень у DLQ до демонстрації: 0
Отруйне повідомлення прийняте приймачем: HTTP 202, message_id=7d1f…
  10:15:20  у DLQ: 0
  10:15:35  у DLQ: 0
  …
  10:17:50  у DLQ: 1

Повідомлення в DLQ (перегляд без видалення):
  MessageId: 7d1f…
  Спроб обробки: 4
  Тіло: {"sensor_id":"temp-broken-99","sensor_type":"temperature","value":-300,…}
```

У журналі обробника три рядки з `receive_count` 1, 2, 3:
```json
{"level":"error","msg":"record_failed","message_id":"7d1f…","receive_count":1,"permanent":true,"error":"temperature -300 C is below absolute zero",…}
```

Паралельно `batch_processed` показує, що решта пакетів обробляється (`inserted` > 0), а `.\scripts\db-stats.ps1` — що кількість записів у базі зростає. **Обробка решти не зупинилася.**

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
   | filter msg = "record_failed" and message_id = "7d1f…"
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
