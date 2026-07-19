# Roku Photos — common tasks from repo root
#
#   make test            Run backend unit tests
#   make test-coverage   Run tests with coverage report
#   make deploy          Build/push image and apply Cloud Run via Terraform
#   make release         test + deploy
#   make package         Zip the Roku channel
#   make sideload        Zip + install to Roku (ROKU_* from backend/.env)

ENV_FILE ?= backend/.env

# Load KEY=VALUE from .env (GCP_PROJECT_ID, ROKU_*, etc.)
ifneq (,$(wildcard $(ENV_FILE)))
  include $(ENV_FILE)
  export
endif

PROJECT         ?= $(or $(GCP_PROJECT_ID),roku-502821)
REGION          ?= $(or $(GCP_REGION),us-west1)
APP             ?= $(or $(APP_NAME),roku-photos)
PUBLIC_BASE_URL ?= https://roku-photos-dliuigqxeq-uw.a.run.app

IMAGE_REPO := $(REGION)-docker.pkg.dev/$(PROJECT)/$(APP)/api
IMAGE      ?= $(IMAGE_REPO):$(shell date +%Y%m%d-%H%M%S)

.PHONY: help test test-coverage deploy release package sideload

help:
	@echo "Targets:"
	@echo "  make test            Run backend unit tests"
	@echo "  make test-coverage   Run tests with coverage"
	@echo "  make deploy          Build, push, and deploy backend to Cloud Run"
	@echo "  make release         Run tests, then deploy"
	@echo "  make package         Build channel/roku-photos.zip"
	@echo "  make sideload        Package and install on Roku"
	@echo ""
	@echo "From $(ENV_FILE):"
	@echo "  GCP_PROJECT_ID / PROJECT, GCP_REGION / REGION, APP_NAME / APP,"
	@echo "  PUBLIC_BASE_URL, ROKU_IP, ROKU_PASS, ROKU_USER"
	@echo "CLI still wins, e.g. make deploy REGION=us-central1"
	@echo "Current PROJECT=$(PROJECT) REGION=$(REGION) APP=$(APP)"

test:
	cd backend && npm test

test-coverage:
	cd backend && npm run test:coverage

deploy:
	@echo "Deploying $(IMAGE)"
	gcloud auth configure-docker $(REGION)-docker.pkg.dev --quiet
	docker build --platform=linux/amd64 -t "$(IMAGE)" backend
	docker push "$(IMAGE)"
	cd infra && terraform apply -auto-approve \
		-var="container_image=$(IMAGE)" \
		-var="public_base_url=$(PUBLIC_BASE_URL)"
	@echo "Deployed: $(PUBLIC_BASE_URL)"

release: test deploy

package:
	cd channel && ./sideload.sh

sideload:
	@test -f "$(ENV_FILE)" || { echo "Missing $(ENV_FILE) — copy backend/.env.example and set ROKU_IP / ROKU_PASS"; exit 1; }
	cd channel && ./sideload.sh install
