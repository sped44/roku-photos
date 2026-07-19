# GCP infra (Terraform)

Provisions the companion backend footing for the Roku Google Photos slideshow:

- API enablement (Photos Picker, Cloud Run, Artifact Registry, Firestore, Secret Manager, IAM)
- Artifact Registry Docker repo
- Cloud Run service (placeholder image until the API is built)
- Firestore native database in `us-west1`
- Secret Manager secrets for OAuth + session signing
- Runtime service account with least-privilege IAM

## Prerequisites

- Existing GCP project with billing enabled
- `gcloud` authenticated (`gcloud auth application-default login`)
- Terraform `>= 1.5`

## Apply

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
# edit project_id

terraform init
terraform plan
terraform apply
```

Useful outputs after apply: `cloud_run_url`, `oauth_redirect_uri`, secret ids, Artifact Registry path.

If Cloud Run fails with opaque `REVISION_FAILED` / "internal error", re-run `terraform apply` after the IAM wait (45s) lands — secret-accessor propagation is a common cause.

If apply fails with `cannot destroy service without setting deletion_protection=false`, the service is **tainted** and Terraform wants to replace it before protection is cleared. Fix with:

```bash
terraform untaint google_cloud_run_v2_service.api
terraform apply   # in-place: sets deletion_protection=false (+ IAM/sleep fixes)
# if the revision is still bad:
terraform apply -replace=google_cloud_run_v2_service.api
```

Or remove and recreate outside TF:

```bash
terraform state rm google_cloud_run_v2_service.api
gcloud run services delete roku-photos --region=us-west1 --project=roku-502821 --quiet
terraform apply
```

## After apply (OAuth — console)

1. APIs & Services → OAuth consent screen → External, Testing → add yourself as a test user.
2. Credentials → Create OAuth client ID → Web application.
3. Authorized redirect URI = terraform output `oauth_redirect_uri` (`{cloud_run_url}/oauth/callback`).
4. Scope used by the app later: `https://www.googleapis.com/auth/photospicker.mediaitems.readonly`.
5. Store credentials:

```bash
echo -n 'YOUR_CLIENT_ID' | gcloud secrets versions add "$(terraform output -raw oauth_client_id_secret)" --data-file=-
echo -n 'YOUR_CLIENT_SECRET' | gcloud secrets versions add "$(terraform output -raw oauth_client_secret_secret)" --data-file=-
openssl rand -base64 32 | tr -d '\n' | gcloud secrets versions add "$(terraform output -raw session_signing_key_secret)" --data-file=-
```

6. Redeploy/restart Cloud Run so new secret versions are picked up (new revision or traffic update).

## Deploy companion to Cloud Run

```bash
# from backend/
IMAGE=us-west1-docker.pkg.dev/roku-502821/roku-photos/api:$(date +%Y%m%d-%H%M%S)
gcloud auth configure-docker us-west1-docker.pkg.dev --quiet
docker build --platform=linux/amd64 -t "$IMAGE" .
docker push "$IMAGE"

cd ../infra
terraform apply \
  -var="container_image=$IMAGE" \
  -var="public_base_url=https://roku-photos-dliuigqxeq-uw.a.run.app"
```

Then set the Roku channel `apiBaseUrl` to that HTTPS URL and re-sideload.

OAuth redirect URI must include:
`https://roku-photos-dliuigqxeq-uw.a.run.app/oauth/callback`
