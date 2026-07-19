# Roku Photos

Personal Google Photos slideshow for Roku: pick media in a web companion, link the TV, play photos and videos full-screen.

```text
channel/   SceneGraph Roku app (sideload)
backend/   Companion API (OAuth, Photos Picker, pairing, playlist)
infra/     Terraform for GCP (Cloud Run, Firestore, secrets, AR)
```

## Live companion

**https://roku-photos-dliuigqxeq-uw.a.run.app**

1. Open that URL → Sign in with Google → **Pick media**
2. On the Roku channel, note the pairing code → **Link Roku** on the site
3. Slideshow starts; Instant Replay / Info reloads the playlist after you re-pick

OAuth redirect URI:

`https://roku-photos-dliuigqxeq-uw.a.run.app/oauth/callback`

## Roku controls

| Remote | Action |
| --- | --- |
| Right / OK | Next item |
| Left | Previous |
| Instant Replay / Info | Reload playlist |
| * (Options) | Clear pairing |

## Local development

```bash
make test              # backend unit tests
make test-coverage
make release           # test + deploy to Cloud Run
make sideload          # package + install channel (ROKU_* from backend/.env)
# or: make deploy / make package
```

```bash
# Backend (needs ADC for Firestore)
cd backend && cp .env.example .env   # fill OAuth secrets
gcloud auth application-default login
npm install && npm run dev

# Channel
cd channel
# set apiBaseUrl in components/MainScene.xml if needed
# Or from repo root after setting ROKU_IP / ROKU_PASS in backend/.env:
make sideload
```

## Cloud Run redeploy

```bash
make release   # or: make deploy
```

See [infra/README.md](infra/README.md) for the manual docker/terraform steps.

## Channel Store packaging

See [channel/STORE.md](channel/STORE.md).
