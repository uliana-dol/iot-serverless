# Усі Lambda-функції з одного пакета functions/ (різні handler-и).
# Один опис у locals -> п'ять функцій через for_each.

resource "random_password" "api_key" {
  length  = 40
  special = false
}

locals {
  lambda_functions = {
    ingest     = { handler = "src/ingest/index.handler", timeout = 5, in_vpc = false }
    processor  = { handler = "src/processor/index.handler", timeout = var.processor_timeout_sec, in_vpc = true }
    history    = { handler = "src/history/index.handler", timeout = 10, in_vpc = true }
    upload_url = { handler = "src/upload-url/index.handler", timeout = 5, in_vpc = false }
    admin      = { handler = "src/admin/index.handler", timeout = 30, in_vpc = true }
  }

  fn_name = { for k, _ in local.lambda_functions : k => "${var.project}-${replace(k, "_", "-")}" }

  db_env = {
    DB_HOST      = aws_db_instance.main.address
    DB_PORT      = tostring(aws_db_instance.main.port)
    DB_NAME      = aws_db_instance.main.db_name
    DB_USER      = aws_db_instance.main.username
    DB_PASSWORD  = random_password.db.result
    DB_POOL_SIZE = "1"
  }

  lambda_env = {
    ingest = {
      QUEUE_URL = aws_sqs_queue.measurements.url
      API_KEY   = random_password.api_key.result
    }
    processor = merge(local.db_env, {
      RAW_TABLE        = aws_dynamodb_table.raw.name
      IMAGES_BUCKET    = aws_s3_bucket.images.bucket
      LOG_EACH_MESSAGE = "false"
    })
    history = merge(local.db_env, {
      API_KEY          = random_password.api_key.result
      RAW_TABLE        = aws_dynamodb_table.raw.name
      IMAGES_BUCKET    = aws_s3_bucket.images.bucket
      READ_URL_TTL_SEC = "900"
    })
    upload_url = {
      API_KEY            = random_password.api_key.result
      IMAGES_BUCKET      = aws_s3_bucket.images.bucket
      UPLOAD_URL_TTL_SEC = "300"
    }
    admin = local.db_env
  }

  lambda_policies = {
    ingest = jsonencode({
      Version = "2012-10-17"
      Statement = [
        { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.measurements.arn },
      ]
    })
    processor = jsonencode({
      Version = "2012-10-17"
      Statement = [
        {
          Effect   = "Allow"
          Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes", "sqs:ChangeMessageVisibility"]
          Resource = aws_sqs_queue.measurements.arn
        },
        { Effect = "Allow", Action = ["dynamodb:PutItem"], Resource = aws_dynamodb_table.raw.arn },
        { Effect = "Allow", Action = ["s3:GetObject"], Resource = "${aws_s3_bucket.images.arn}/camera/*" },
        # ListBucket потрібен, щоб HeadObject для відсутнього файлу повертав 404, а не 403
        {
          Effect    = "Allow"
          Action    = ["s3:ListBucket"]
          Resource  = aws_s3_bucket.images.arn
          Condition = { StringLike = { "s3:prefix" = ["camera/*"] } }
        },
      ]
    })
    history = jsonencode({
      Version = "2012-10-17"
      Statement = [
        { Effect = "Allow", Action = ["dynamodb:Query"], Resource = aws_dynamodb_table.raw.arn },
        # Підписаний URL на читання діє з правами функції, яка його підписала
        { Effect = "Allow", Action = ["s3:GetObject"], Resource = "${aws_s3_bucket.images.arn}/camera/*" },
      ]
    })
    upload_url = jsonencode({
      Version = "2012-10-17"
      Statement = [
        { Effect = "Allow", Action = ["s3:PutObject"], Resource = "${aws_s3_bucket.images.arn}/camera/*" },
      ]
    })
  }
}

# ---------- Пакет коду ----------

data "archive_file" "functions" {
  type        = "zip"
  source_dir  = "${path.module}/../functions"
  output_path = "${path.module}/build/functions.zip"
  excludes    = ["tests/**", "local/**", ".env"]
}

# ---------- IAM ----------

resource "aws_iam_role" "fn" {
  for_each = local.lambda_functions
  name     = "${local.fn_name[each.key]}-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "basic" {
  for_each   = local.lambda_functions
  role       = aws_iam_role.fn[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy_attachment" "vpc" {
  for_each   = { for k, v in local.lambda_functions : k => v if v.in_vpc }
  role       = aws_iam_role.fn[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.lambda_policies
  name     = "${local.fn_name[each.key]}-access"
  role     = aws_iam_role.fn[each.key].id
  policy   = each.value
}

# ---------- Журнали ----------

resource "aws_cloudwatch_log_group" "fn" {
  for_each          = local.lambda_functions
  name              = "/aws/lambda/${local.fn_name[each.key]}"
  retention_in_days = var.log_retention_days
}

# ---------- Функції ----------

resource "aws_lambda_function" "fn" {
  for_each = local.lambda_functions

  function_name    = local.fn_name[each.key]
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"] # Graviton: дешевше за x86 при тій самій пам'яті
  handler          = each.value.handler
  filename         = data.archive_file.functions.output_path
  source_code_hash = data.archive_file.functions.output_base64sha256
  timeout          = each.value.timeout
  memory_size      = 256

  environment {
    variables = local.lambda_env[each.key]
  }

  dynamic "vpc_config" {
    for_each = each.value.in_vpc ? [1] : []
    content {
      subnet_ids         = aws_subnet.private[*].id
      security_group_ids = [aws_security_group.lambda.id]
    }
  }

  lifecycle {
    precondition {
      condition     = fileexists("${path.module}/../functions/node_modules/mysql2/package.json")
      error_message = "Не знайдено functions/node_modules. Спершу виконай: cd functions; npm install --omit=dev"
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.fn,
    aws_iam_role_policy_attachment.basic,
    aws_iam_role_policy_attachment.vpc,
    aws_iam_role_policy.fn,
  ]
}

# ---------- Тригер: SQS -> processor ----------

resource "aws_lambda_event_source_mapping" "processor" {
  event_source_arn                   = aws_sqs_queue.measurements.arn
  function_name                      = aws_lambda_function.fn["processor"].arn
  batch_size                         = var.processor_batch_size
  maximum_batching_window_in_seconds = 1

  function_response_types = ["ReportBatchItemFailures"]

  scaling_config {
    maximum_concurrency = var.processor_max_concurrency
  }
}

# ---------- Схема бази: створюється автоматично під час apply ----------

resource "aws_lambda_invocation" "migrate" {
  function_name = aws_lambda_function.fn["admin"].function_name
  input         = jsonencode({ action = "migrate" })

  triggers = {
    schema = filesha256("${path.module}/../functions/src/shared/schema.js")
    db     = aws_db_instance.main.id
  }
}
