resource "google_secret_manager_secret" "oauth_client_id" {
  project   = var.project_id
  secret_id = "${var.app_name}-oauth-client-id"

  replication {
    auto {}
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "oauth_client_secret" {
  project   = var.project_id
  secret_id = "${var.app_name}-oauth-client-secret"

  replication {
    auto {}
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret" "session_signing_key" {
  project   = var.project_id
  secret_id = "${var.app_name}-session-signing-key"

  replication {
    auto {}
  }

  depends_on = [google_project_service.apis]
}

# Seed versions so Cloud Run can mount the secrets on first apply.
# After creating the OAuth web client in console, replace values with:
#   echo -n 'REAL_VALUE' | gcloud secrets versions add SECRET_ID --data-file=-
resource "google_secret_manager_secret_version" "oauth_client_id" {
  secret      = google_secret_manager_secret.oauth_client_id.id
  secret_data = var.oauth_client_id != "" ? var.oauth_client_id : "REPLACE_ME"

  lifecycle {
    ignore_changes = [secret_data]
  }
}

resource "google_secret_manager_secret_version" "oauth_client_secret" {
  secret      = google_secret_manager_secret.oauth_client_secret.id
  secret_data = var.oauth_client_secret != "" ? var.oauth_client_secret : "REPLACE_ME"

  lifecycle {
    ignore_changes = [secret_data]
  }
}

resource "google_secret_manager_secret_version" "session_signing_key" {
  secret = google_secret_manager_secret.session_signing_key.id
  # Placeholder; replace with a strong random value before production use.
  secret_data = "REPLACE_ME"

  lifecycle {
    ignore_changes = [secret_data]
  }
}
