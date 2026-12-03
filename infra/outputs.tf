output "site_url" {
  description = "Where the app is served."
  value       = local.custom_domain ? "https://${var.domain_name}" : "https://${aws_cloudfront_distribution.site.domain_name}"
}

output "cloudfront_domain" {
  description = "Point the custom domain's DNS record here."
  value       = aws_cloudfront_distribution.site.domain_name
}

output "table_name" {
  description = "Set as TABLE_NAME when loading the starting data (npm run seed)."
  value       = aws_dynamodb_table.main.name
}

output "user_pool_id" {
  value = aws_cognito_user_pool.main.id
}

output "user_pool_client_id" {
  value = aws_cognito_user_pool_client.web.id
}
