output "cloud_run_url" {
  description = "HTTPS URL for the companion API. Use {url}/oauth/callback as the OAuth redirect URI."
  value       = google_cloud_run_v2_service.api.uri
}

output "cloud_run_service_account_email" {
  description = "Runtime service account for Cloud Run."
  value       = google_service_account.cloud_run.email
}

output "artifact_registry_repository" {
  description = "Artifact Registry repository path for docker push."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.app.repository_id}"
}

output "oauth_client_id_secret" {
  description = "Secret Manager secret id for the OAuth client id."
  value       = google_secret_manager_secret.oauth_client_id.secret_id
}

output "oauth_client_secret_secret" {
  description = "Secret Manager secret id for the OAuth client secret."
  value       = google_secret_manager_secret.oauth_client_secret.secret_id
}

output "session_signing_key_secret" {
  description = "Secret Manager secret id for the session signing key."
  value       = google_secret_manager_secret.session_signing_key.secret_id
}

output "firestore_database" {
  description = "Firestore database name."
  value       = google_firestore_database.default.name
}

output "oauth_redirect_uri" {
  description = "Authorized redirect URI to configure on the OAuth web client."
  value       = "${google_cloud_run_v2_service.api.uri}/oauth/callback"
}
