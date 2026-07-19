# Roku Photos companion backend

Express app for Google OAuth, Photos Picker, device pairing, and a Roku playlist feed.

## Local setup

1. `.env` from `.env.example` with OAuth secrets + `GCP_PROJECT_ID=roku-502821`
2. OAuth redirect: `http://localhost:8080/oauth/callback`
3. Application Default Credentials for Firestore:

```bash
gcloud auth application-default login
gcloud config set project roku-502821
```

4. Run:

```bash
npm install
npm run dev
```

## Tests

```bash
npm test
npm run test:watch
npm run test:coverage
```

Vitest covers config, auth cookies, HTTP helpers, pair-code generation, playlist mapping, and Photos Picker client behavior (mocked fetch). Coverage HTML is written to `coverage/`.

## Web flow

1. Sign in → Pick media → selection is saved to Firestore as your playlist
2. Open **Link Roku** and enter the code shown on the TV

## Roku API

| Step | Call |
| --- | --- |
| Start pairing | `POST /api/pair/start` → `{ code, expiresAt }` |
| Poll | `GET /api/pair/status?code=XXXXXX` → `{ status }` or `{ status: "linked", deviceToken }` |
| Claim (web) | `POST /api/pair/claim` `{ "code": "XXXXXX" }` (browser session) |
| Playlist | `GET /api/playlist` with `Authorization: Bearer <deviceToken>` |
| Media bytes | URLs inside playlist (`/api/media/:id?token=...`) — backend refreshes Google `baseUrl`s |

Playlist JSON shape:

```json
{
  "config": { "photoDwellSeconds": 8, "shuffle": false },
  "items": [
    {
      "id": "...",
      "type": "photo",
      "mime": "image/jpeg",
      "filename": "...",
      "url": "http://localhost:8080/api/media/...?token=..."
    }
  ]
}
```

## Manual pairing smoke test (no Roku yet)

```bash
# 1) Start a pairing code
curl -s -X POST http://localhost:8080/api/pair/start

# 2) In the browser (signed in): /link → enter the code

# 3) Poll until linked
curl -s 'http://localhost:8080/api/pair/status?code=XXXXXX'

# 4) Fetch playlist with the deviceToken from step 3
curl -s -H "Authorization: Bearer DEVICE_TOKEN" http://localhost:8080/api/playlist
```
