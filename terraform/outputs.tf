output "api_base_url" {
  description = "Значення для API_BASE_URL в emulator/.env"
  value       = trimsuffix(aws_apigatewayv2_stage.default.invoke_url, "/")
}

output "ingest_url" {
  value = "${trimsuffix(aws_apigatewayv2_stage.default.invoke_url, "/")}/ingest"
}

output "history_url_example" {
  value = "${trimsuffix(aws_apigatewayv2_stage.default.invoke_url, "/")}/sensors/temp-lviv-01/history?limit=10"
}

output "api_key" {
  description = "terraform output -raw api_key"
  value       = random_password.api_key.result
  sensitive   = true
}

output "queue_url" {
  value = aws_sqs_queue.measurements.url
}

output "dlq_url" {
  value = aws_sqs_queue.dlq.url
}

output "raw_table" {
  value = aws_dynamodb_table.raw.name
}

output "images_bucket" {
  value = aws_s3_bucket.images.bucket
}

output "db_endpoint" {
  value = aws_db_instance.main.address
}

output "function_names" {
  value = local.fn_name
}

output "migration_result" {
  value = jsondecode(aws_lambda_invocation.migrate.result)
}
