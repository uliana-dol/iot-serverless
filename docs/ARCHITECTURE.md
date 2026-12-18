# Архітектура конвеєра

## Схема

```mermaid
flowchart TB
    subgraph Client["Поза AWS"]
        E[Емулятор датчиків<br/>Docker, Node.js 22]
        U[Користувач / curl]
    end

    subgraph Public["Публічні serverless-сервіси AWS"]
        GW[API Gateway HTTP API<br/>throttling, access logs]
        IN[λ ingest]
        UP[λ upload-url]
        Q[SQS measurements]
        DLQ[SQS measurements-dlq]
        DDB[(DynamoDB<br/>raw-measurements)]
        S3[(S3 images)]
        CW[CloudWatch Logs<br/>+ alarm DLQ]
    end

    subgraph VPC["VPC 10.30.0.0/16 — лише приватні підмережі"]
        P[λ processor]
        H[λ history]
        A[λ admin]
        RDS[(RDS MySQL 8.4)]
    end

    E -- "POST /ingest" --> GW
    E -- "POST /camera/upload-url" --> GW
    E -. "PUT за підписаним URL" .-> S3
    U -- "GET /sensors/{id}/history" --> GW
    GW --> IN --> Q
    GW --> UP
    GW --> H
    Q -- "event source mapping<br/>batch 10, max concurrency 2" --> P
    Q -. "maxReceiveCount = 3" .-> DLQ
    P --> RDS
    P -- "gateway endpoint" --> DDB
    P -- "HeadObject, gateway endpoint" --> S3
    H --> RDS
    H --> DDB
    A -- "migrate / stats" --> RDS
    DLQ --> CW
```

## Компоненти

| Компонент | Сервіс AWS | Призначення |
|---|---|---|
| Емулятор | Docker / Node.js | Єдиний постійно запущений процес. Генерує вимірювання 3 типів датчиків і знімки камери |
| HTTP-шлюз | API Gateway (HTTP API) | Публічна адреса, маршрутизація до функцій, обмеження частоти (429), журнали доступу, TLS |
| `ingest` | Lambda, поза VPC | Перевіряє `x-api-key`, валідує поля, кладе тіло в чергу; відповідає 202 / 400 / 401 |
| Черга | SQS Standard | Буфер між прийманням і обробкою; at-least-once доставка, повтори, зберігання до 4 днів |
| DLQ | SQS Standard | Повідомлення, які не вдалося обробити за 3 спроби; зберігаються 14 днів |
| `processor` | Lambda у VPC, тригер SQS | Диспетчер за `sensor_type`: перерахунок одиниць, діапазони, відхилення, аномалії; ідемпотентний запис |
| Реляційна БД | RDS MySQL 8.4 | Оброблені вимірювання, запити історії з індексом |
| `history` | Lambda у VPC | `GET /sensors/{sensor_id}/history` з RDS або DynamoDB |
| Нереляційна БД | DynamoDB on-demand | Сирі вимірювання (`sensor_id` + `measured_at`) — бонус 6 |
| `upload-url` | Lambda, поза VPC | Видає підписаний URL для завантаження знімка — бонус 7 |
| Об'єктне сховище | S3 | Знімки камери; доступ лише за підписаними URL — бонус 7 |
| `admin` | Lambda у VPC | Створення схеми під час `terraform apply`, статистика бази для демонстрації |
| Моніторинг | CloudWatch | Журнали функцій (зберігаються 3 дні), alarm на непорожню DLQ |

## Чому деякі функції у VPC, а деякі ні

- **У VPC** (`processor`, `history`, `admin`): їм потрібна RDS, яка доступна лише з приватної мережі. Security group бази пропускає порт 3306 тільки від security group функцій.
- **Поза VPC** (`ingest`, `upload-url`): база їм не потрібна. Поза VPC вони без NAT мають прямий доступ до SQS і S3, і їм не треба чекати на мережевий інтерфейс у VPC.
- NAT Gateway немає. До DynamoDB і S3 функції у VPC ходять через безкоштовні **gateway VPC endpoints**. Повідомлення з SQS функції `processor` передає сам сервіс Lambda (poller), тому доступ до SQS із VPC не потрібен.

## Потоки даних

**Вимірювання:** емулятор → `POST /ingest` → λ ingest → SQS → (пакет) → λ processor → DynamoDB (сирі) + RDS (оброблені).

**Історія:** клієнт → `GET /sensors/{id}/history` → λ history → RDS (або DynamoDB з `?source=dynamodb`) → масив від нових до старих.

**Знімок камери:** емулятор → `POST /camera/upload-url` → λ upload-url → підписаний URL → `PUT` прямо в S3 → `POST /ingest` з `object_key` → далі як звичайне вимірювання. Історія камери містить `image_url` з терміном дії 15 хв.

## Безпека

- Ключ API генерує Terraform (`random_password`) і передає функціям у змінних середовища. У репозиторії його немає; емулятор отримує його з `terraform output -raw api_key` у локальний `.env`.
- Пароль БД теж генерує Terraform. База без публічного доступу, з'єднання шифрується TLS (профіль `Amazon RDS` у mysql2).
- Кожна функція має свою IAM-роль з мінімальними правами: ingest може лише `sqs:SendMessage` у свою чергу, upload-url — лише `s3:PutObject` у префікс `camera/` тощо.
- S3: публічний доступ заблоковано, HTTP без TLS заборонено політикою бакета, об'єкти шифруються.
- Terraform state містить секрети, тому він у `.gitignore`.
