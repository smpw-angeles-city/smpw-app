# One table holds everything; the key layout is described in backend/src/dynamo-repo.js.
resource "aws_dynamodb_table" "main" {
  name                        = var.name
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "pk"
  range_key                   = "sk"
  deletion_protection_enabled = true

  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }
  attribute {
    name = "gsi1pk"
    type = "S"
  }
  attribute {
    name = "gsi1sk"
    type = "S"
  }

  # One person's bookings, for their history.
  global_secondary_index {
    name            = "gsi1"
    projection_type = "ALL"

    key_schema {
      attribute_name = "gsi1pk"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "gsi1sk"
      key_type       = "RANGE"
    }
  }

  # Notifications remove themselves after 90 days.
  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  # Restore to any second in the last 35 days. This is the backup.
  point_in_time_recovery {
    enabled = true
  }
}
