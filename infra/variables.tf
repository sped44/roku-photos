variable "project_id" {
  description = "Existing GCP project ID (billing already linked)."
  type        = string
}

variable "region" {
  description = "Primary region for Cloud Run, Artifact Registry, and Firestore."
  type        = string
  default     = "us-west1"
}

variable "app_name" {
  description = "Short name used for resource naming."
  type        = string
  default     = "roku-photos"
}

variable "container_image" {
  description = "Container image for Cloud Run. Use a real image once the companion API is built."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "public_base_url" {
  description = "Public HTTPS origin for OAuth redirects and media URLs (Cloud Run URL)."
  type        = string
  default     = ""
}

variable "oauth_client_id" {
  description = "Optional initial OAuth client ID. Leave empty to seed a REPLACE_ME placeholder; update via gcloud after console setup."
  type        = string
  default     = ""
  sensitive   = true
}

variable "oauth_client_secret" {
  description = "Optional initial OAuth client secret. Leave empty to seed a REPLACE_ME placeholder; update via gcloud after console setup."
  type        = string
  default     = ""
  sensitive   = true
}
