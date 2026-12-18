variable "aws_region" {
  type    = string
  default = "eu-north-1"
}

variable "project" {
  type        = string
  default     = "iot-lab3"
  description = "Префікс імен усіх ресурсів"
}

# ---------- База даних ----------

variable "db_instance_class" {
  type    = string
  default = "db.t3.micro"
}

variable "db_engine_version" {
  type    = string
  default = "8.4"
}

# ---------- Обробка ----------

variable "processor_batch_size" {
  type        = number
  default     = 10
  description = "Скільки повідомлень SQS отримує один виклик processor"
}

variable "processor_max_concurrency" {
  type        = number
  default     = 2
  description = "Максимум одночасних екземплярів processor = максимум з'єднань до БД від processor (мінімум 2). 2 вистачає для ~100 повідомлень/с і лишає вільні слоти в ліміті акаунта (на нових акаунтах лише 10 одночасних виконань Lambda)"
  validation {
    condition     = var.processor_max_concurrency >= 2 && var.processor_max_concurrency <= 1000
    error_message = "maximum_concurrency для SQS має бути в межах 2..1000."
  }
}

variable "processor_timeout_sec" {
  type    = number
  default = 10
}

variable "max_receive_count" {
  type        = number
  default     = 3
  description = "Після скількох невдалих спроб повідомлення переходить у DLQ"
}

# ---------- API ----------

variable "api_rate_limit" {
  type        = number
  default     = 200
  description = "Обмеження HTTP API, запитів/с (захист від зловживань і рахунків)"
}

variable "api_burst_limit" {
  type    = number
  default = 400
}

# ---------- Інше ----------

variable "log_retention_days" {
  type    = number
  default = 3
}

variable "alert_email" {
  type        = string
  default     = ""
  description = "Email для сповіщення про повідомлення в DLQ; порожньо — без сповіщення"
}
