# Roku Photos

<p align="center">
  <img src="./channel/images/channel-poster_fhd.png" alt="Roku Photos App" width="540">
</p>

A self-hosted Google Photos slideshow for Roku. You pick photos and videos in a web companion; a Roku channel pairs to your account and plays them full-screen.

Google’s Photos Library API no longer allows apps to sync a user’s full library. This project uses the **Photos Picker API** instead: media enters the playlist only when you explicitly select it.

## Architecture

```mermaid
flowchart LR
  subgraph user [You]
    Browser[Browser]
    Roku[Roku channel]
  end

  subgraph gcp [Your GCP project]
    Run[Cloud Run<br/>companion API]
    FS[(Firestore)]
    SM[Secret Manager]
    AR[Artifact Registry]
  end

  subgraph google [Google]
    OAuth[OAuth 2.0]
    Picker[Photos Picker API]
    Media[Google media CDN]
  end

  Browser -->|Sign in / pick / link| Run
  Browser --> OAuth
  Browser --> Picker
  Run --> FS
  Run --> SM
  Run --> OAuth
  Run --> Picker
  Roku -->|Pair + playlist + media proxy| Run
  Run -->|Stream bytes| Media
  AR -->|Container image| Run
```

### End-to-end flow

1. **Sign in** — Browser OAuth against Google; tokens stored per user in Firestore.
2. **Pick media** — Photos Picker session; selected items become the user’s playlist.
3. **Link Roku** — TV shows a short code; you claim it on the web site; the channel receives a device token.
4. **Play** — Channel fetches the playlist, then loads each item through the companion’s media proxy (Google URLs refreshed with a valid access token).

## Design components

| Component | Role |
| --- | --- |
| **Roku channel** (`channel/`) | SceneGraph app: pairing UI, photo/video slideshow, remote controls. Talks only to your companion API (configurable `apiBaseUrl`). |
| **Companion API** (`backend/`) | Express/TypeScript service: OAuth, Picker web UI, device pairing, playlist JSON, authenticated media streaming. |
| **Firestore** | Users, OAuth tokens, playlists, pairing codes, device tokens. |
| **Secret Manager** | OAuth client id/secret and session signing key (injected into Cloud Run). |
| **Cloud Run + Artifact Registry** | Hosts the API container; Terraform under `infra/` provisions the GCP footing. |

### Why a companion backend?

Roku cannot complete Google OAuth or call the Photos Picker directly in a practical way. The companion:

- Holds Google credentials and refreshes access tokens
- Exposes a simple pairing + playlist API for the TV
- Proxies media bytes so the channel never needs a Google bearer token

### Security model (high level)

- Browser sessions are cookie-signed; Roku devices use opaque **device tokens** after pairing
- Media proxy only fetches allowlisted Google Photos CDN hosts
- Cloud Run can be publicly reachable; authorization is application-level (session or device token), not “open Firestore”

## Repository layout

```text
channel/   Roku SceneGraph channel (sideload or package for Store)
backend/   Companion API (Node / TypeScript / Express)
infra/     Terraform (APIs, Cloud Run, Firestore, secrets, IAM, Artifact Registry)
Makefile   Common tasks: test, deploy, sideload
```

## Roku remote controls

| Remote | Action |
| --- | --- |
| Right / OK | Next item |
| Left | Previous |
| Instant Replay / Info | Reload playlist |
| * (Options) | Clear pairing |

## Getting started

### Prerequisites

- A Google Cloud project with billing enabled
- [gcloud](https://cloud.google.com/sdk) CLI and Terraform `>= 1.5`
- A Roku in [developer mode](https://developer.roku.com/docs/developer-program/getting-started/developer-account.md) (for sideload)
- An OAuth 2.0 Web client (Photos Picker scope) with redirect URI `{YOUR_PUBLIC_BASE_URL}/oauth/callback`

### Deploy infrastructure and API

See [infra/README.md](infra/README.md) for Terraform apply, OAuth client setup, and secret seeding.

```bash
# After infra is up and backend/.env is filled from .env.example:
make test
make deploy          # build/push image + terraform apply container_image
# or: make release   # test then deploy
```

Set the channel’s `apiBaseUrl` (in `channel/components/MainScene.xml`) to your Cloud Run HTTPS URL, then:

```bash
# backend/.env: ROKU_IP, ROKU_PASS (developer-mode password)
make sideload
```

### Local backend development

```bash
cd backend
cp .env.example .env   # OAuth secrets, GCP_PROJECT_ID, etc.
gcloud auth application-default login
npm install && npm run dev
```

Point `apiBaseUrl` at your LAN IP (API must listen on `0.0.0.0`) if the TV should hit your laptop.

More detail: [backend/README.md](backend/README.md), [channel/README.md](channel/README.md).

### Make targets

| Target | What it does |
| --- | --- |
| `make test` | Backend unit tests |
| `make test-coverage` | Tests + coverage report |
| `make deploy` | Docker build/push + Cloud Run via Terraform |
| `make release` | `test` then `deploy` |
| `make package` | Build `channel/roku-photos.zip` |
| `make sideload` | Package and install on the Roku |

Config for deploy/sideload is read from `backend/.env` (`GCP_PROJECT_ID`, `GCP_REGION`, `PUBLIC_BASE_URL`, `ROKU_IP`, `ROKU_PASS`, …).

## Channel Store

Packaging notes: [channel/STORE.md](channel/STORE.md).

## License

MIT — see [LICENSE](LICENSE).
