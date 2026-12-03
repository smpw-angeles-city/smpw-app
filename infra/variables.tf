variable "region" {
  description = "AWS region for everything except CloudFront. Singapore is the closest to the Philippines."
  type        = string
  default     = "ap-southeast-1"
}

variable "name" {
  description = "Prefix for resource names."
  type        = string
  default     = "smpw"
}

variable "ses_from_address" {
  description = "Address the sign-in codes are sent from, e.g. \"SMPW Scheduler <no-reply@example.org>\". The address or its domain is verified in Amazon SES by this configuration; someone must click the link SES sends, or add the DNS records for a domain."
  type        = string
}

variable "ses_identity" {
  description = "What to verify in SES: the bare e-mail address used in ses_from_address, or its domain."
  type        = string
}

variable "domain_name" {
  description = "Optional custom domain for the site, e.g. smpw.example.org. Leave empty to use the CloudFront address."
  type        = string
  default     = ""
}

variable "acm_certificate_arn" {
  description = "Certificate for domain_name, issued in us-east-1 (a CloudFront requirement). Required when domain_name is set."
  type        = string
  default     = ""
}
