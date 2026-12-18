# IoT Serverless

**Конвеєр обробки даних з IoT-датчиків на serverless-сервісах AWS.** Проєкт реалізує завдання лабораторної роботи №3: емулятор датчиків надсилає вимірювання через REST у чергу повідомлень, Lambda-функції обробляють повідомлення з черги і зберігають результати в базі даних, окремий REST-запит повертає історію вимірювань.

**Публічна адреса приймача:** `https://czsw2l8tz8.execute-api.eu-north-1.amazonaws.com/ingest`

На відміну від лабораторної №2, тут немає постійно запущених EC2 і контейнерів у хмарі: усі обчислення виконують функції, які запускаються подіями й оплачуються за виклик. Інфраструктура описана в Terraform, емулятор запускається в Docker, документація — українською.

## Можливості

- Емулятор трьох типів датчиків (температура, вологість, освітленість) з окремою частотою кожного (20–100 мс) і камери, що раз на 15 с робить знімок.
- Приймач `POST /ingest`: перевірка ключа `x-api-key`, валідація полів, відповідь `202 Accepted` з ідентифікатором повідомлення або `400` з описом помилок.
- Черга Amazon SQS між прийманням і обробкою.
- Обробка однією функцією-диспетчером за `sensor_type`: перерахунок одиниць, перевірка діапазону, відхилення від попереднього вимірювання, позначення аномалій.
- Ідемпотентність: повторна доставка того самого повідомлення не створює дубля в базі.
- Черга недоставлених повідомлень (DLQ) після **3** невдалих спроб і CloudWatch alarm на неї.
- Історія `GET /sensors/{sensor_id}/history` з RDS MySQL або DynamoDB (`?source=dynamodb`).
- Знімки камери завантажуються напряму в S3 за підписаним URL; історія камери повертає тимчасові посилання на читання.

## Архітектура

```mermaid
flowchart TB
    Emulator[Емулятор датчиків — Docker] -->|POST /ingest| APIGW[API Gateway HTTP API]
    Emulator -->|POST /camera/upload-url| APIGW
    Emulator -.->|PUT знімка за підписаним URL| S3[(Amazon S3 — знімки)]
    Client[Браузер / curl] -->|GET /sensors/id/history| APIGW
    APIGW --> Ingest[Lambda ingest]
    APIGW --> Upload[Lambda upload-url]
    APIGW --> History[Lambda history]
    Ingest --> SQS[Amazon SQS]
    SQS --> Processor[Lambda processor]
    SQS -.->|після 3 спроб| DLQ[SQS DLQ]
    Processor --> RDS[(Amazon RDS MySQL)]
    Processor --> DDB[(Amazon DynamoDB — сирі дані)]
    Processor --> S3
    History --> RDS
    History --> DDB
    DLQ --> CW[CloudWatch alarm]
    Admin[Lambda admin — схема БД] --> RDS
```

Емулятор — єдиний компонент, що працює як звичайний процес. API Gateway приймає запити й передає їх функціям. `ingest` лише перевіряє повідомлення і кладе його в SQS, не звертаючись до бази. `processor` запускається, коли в черзі з'являються повідомлення, обробляє їх пачками по 10 і записує в RDS (оброблені дані) та DynamoDB (сирі дані). Функції, яким потрібна база, працюють у приватній мережі VPC разом з RDS; до DynamoDB і S3 вони ходять через безкоштовні VPC endpoints, без NAT Gateway.

Детально: [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Технології

| Компонент | Технологія |
|---|---|
| Емулятор | Node.js 22, Docker |
| Функції | AWS Lambda (Node.js 22, arm64) |
| HTTP-шлюз | Amazon API Gateway (HTTP API) |
| Черга | Amazon SQS + DLQ |
| Реляційна БД | Amazon RDS MySQL 8.4 |
| Нереляційна БД | Amazon DynamoDB (on-demand) |
| Об'єктне сховище | Amazon S3 |
| Моніторинг | CloudWatch Logs, CloudWatch Alarms |
| Infrastructure as Code | Terraform |

## Структура проєкту

```
emulator/      емулятор датчиків, Dockerfile, інструкція із запуску
functions/     код Lambda-функцій
  src/ingest/      приймач
  src/processor/   обробка повідомлень з черги
  src/history/     запит історії
  src/upload-url/  підписаний URL для камери
  src/admin/       створення таблиць і статистика бази
  src/shared/      спільний код: валідація, БД, S3, DynamoDB
  local/           локальний приймач для перевірки емулятора без хмари
  tests/           модульні тести
terraform/     уся інфраструктура
scripts/       PowerShell-скрипти перевірки та демонстрації
docs/          документація до завдань
```

## Запуск локально

Потрібен Node.js 22. Команди виконуються з кореня репозиторію.

```powershell
# Термінал 1 — тести та локальний приймач (http://localhost:8080, ключ dev-key)
cd functions
npm test
node local/server.js
```

```powershell
# Термінал 2 — емулятор
cd emulator
npm test
Copy-Item .env.example .env
node --env-file=.env src/index.js
```

Емулятор у Docker з локальним приймачем:

```powershell
docker build -t iot-lab3-emulator .
docker run --rm --name emulator --env-file .env -e API_BASE_URL=http://host.docker.internal:8080 iot-lab3-emulator
```

## Розгортання в AWS

```powershell
cd functions
npm install --omit=dev
cd ..\terraform
Copy-Item terraform.tfvars.example terraform.tfvars
terraform init
terraform apply
```

Після розгортання адресу і ключ для емулятора можна отримати так:

```powershell
terraform output -raw api_base_url
terraform output -raw api_key
```

Ці значення записуються в `emulator/.env` (`API_BASE_URL`, `API_KEY`) без лапок. **Не публікувати `.env`.** Таблиці в базі створюються автоматично під час `terraform apply`.

## Основні маршрути API

| Метод | Маршрут | Призначення |
|---|---|---|
| `POST` | `/ingest` | Приймання вимірювання, `202 Accepted` |
| `GET` | `/sensors/{sensor_id}/history?from=&to=&limit=` | Історія датчика від нових до старих |
| `GET` | `/sensors/{sensor_id}/history?source=dynamodb` | Історія з DynamoDB |
| `POST` | `/camera/upload-url` | Підписаний URL для завантаження знімка |

Усі маршрути вимагають заголовок `x-api-key`.

## Перевірки

| Що перевіряється | Команда |
|---|---|
| Обробка в реальному часі | `aws logs tail /aws/lambda/iot-lab3-processor --follow --format short` |
| Наповнення бази | `.\scripts\db-stats.ps1` |
| Історія з RDS / DynamoDB | `.\scripts\history.ps1 -SensorId temp-lviv-01 -Limit 5 [-Source dynamodb]` |
| Відповіді 202 / 400 / 401 і відсутність дублів | `.\scripts\smoke.ps1` |
| Черга недоставлених повідомлень | `.\scripts\demo-dlq.ps1` |

## Результати перевірки в AWS (17–18.12.2026)

| Перевірка | Результат |
|---|---|
| Емулятор, 3 датчики + камера | прогін 120 с: 5283 з 5283 повідомлень прийнято (`202`), 0 помилок, ~44 повідомлення/с, 8 знімків у S3; прогін 300 с: понад 11 000 повідомлень, 0 помилок |
| Обробка | пачки по 7–10 повідомлень за 100–250 мс, `failed: 0`, аномалії `spike` позначаються |
| Валідація і доступ | некоректне тіло — `400` з переліком усіх помилок, неправильний ключ — `401` |
| Ідемпотентність | два POST з однаковим вимірюванням (різні `message_id`) — один рядок у базі |
| База | 54 380 вимірювань (24 494 температури, 17 520 вологості, 12 283 освітленості, 83 знімки), до 3 одночасних з'єднань від функцій |
| Історія | однакові вимірювання з RDS (з результатами обробки) і з DynamoDB (сирі дані) |
| DLQ | температура −300 °C: 3 невдалі спроби з інтервалом 60 с → DLQ; емулятор у цей час працював без помилок |

Обмеження, виявлене під час перевірки: на акаунті ліміт **10** одночасних виконань Lambda. На холодному старті частина викликів `ingest` отримувала `503`, тому `maximum_concurrency` обробника зменшено до 2, а емулятор повторює запит до 3 разів з паузою 250/500/1000 мс.

Емулятор у Docker:

![Емулятор](docs/screenshots/emulator.png)

Обробка повідомлень у реальному часі (CloudWatch Logs):

![Журнал processor](docs/screenshots/processor-logs.png)

Наповнення бази:

![Статистика бази](docs/screenshots/db-stats.png)

Історія датчика з RDS і з DynamoDB:

![Історія з RDS](docs/screenshots/history-rds.png)
![Історія з DynamoDB](docs/screenshots/history-dynamodb.png)

Знімок камери за підписаним URL:

![Знімок камери](docs/screenshots/camera-image.png)

Перевірка відповідей API та ідемпотентності:

![Smoke-тест](docs/screenshots/smoke.png)

Черга недоставлених повідомлень: емулятор працює, повідомлення з −300 °C після трьох спроб у DLQ:

![Демонстрація DLQ](docs/screenshots/dlq-demo.png)
![DLQ і журнал спроб](docs/screenshots/dlq-logs.png)

## Документація

| Документ | Зміст |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Схема конвеєра і призначення компонентів |
| [INGEST.md](docs/INGEST.md) | Схема повідомлення, приклад curl, чому приймач не обробляє дані |
| [PROCESSING.md](docs/PROCESSING.md) | Потік даних, вибір дизайну обробки, ідемпотентність |
| [DATA.md](docs/DATA.md) | Схема таблиці, індекс, запит історії, з'єднання з БД |
| [DLQ.md](docs/DLQ.md) | Налаштування і демонстрація DLQ |
| [NOSQL.md](docs/NOSQL.md) | Порівняння RDS і DynamoDB для телеметрії |
| [BLOB.md](docs/BLOB.md) | Знімки в S3, підписані URL |

## Видалення ресурсів

```powershell
cd terraform
terraform destroy
```

Погодинно оплачується лише RDS; функції, черги, API Gateway і DynamoDB у простої практично не коштують. Видалення функцій, підключених до VPC, може тривати 20–40 хвилин — AWS поступово звільняє їхні мережеві інтерфейси.
