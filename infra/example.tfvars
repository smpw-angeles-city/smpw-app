# Copy to terraform.tfvars (not committed) and fill in.
region           = "ap-southeast-1"
name             = "smpw"
ses_from_address = "SMPW Scheduler <no-reply@example.org>"
ses_identity     = "example.org" # or the bare address: no-reply@example.org

# Optional custom domain; the certificate must be issued in us-east-1.
# domain_name         = "smpw.example.org"
# acm_certificate_arn = "arn:aws:acm:us-east-1:123456789012:certificate/..."
