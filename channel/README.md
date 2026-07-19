# Roku channel (SceneGraph)

Sideloadable channel that pairs with the companion backend and runs a photo/video slideshow.

## Prerequisites

1. Companion API running and reachable from the TV (same LAN).
2. On your Mac, find LAN IP: `ipconfig getifaddr en0`
3. Edit [`components/MainScene.xml`](components/MainScene.xml) `apiBaseUrl` default, e.g. `http://192.168.1.42:8080`  
   Or after first run, set registry via channel Options (`*`) reset + code path — easiest is edit the XML before sideload.
4. Backend must listen on `0.0.0.0` (not only localhost) so the Roku can reach it. Update backend `BASE_URL` to the LAN URL for OAuth redirects if you re-auth from another device; pairing/playlist from the Roku only need the API reachable.
5. Enable [developer mode](https://developer.roku.com/docs/developer-program/getting-started/developer-account.md) on the Roku.

## Build / install

From repo root (reads `ROKU_IP` / `ROKU_PASS` from `backend/.env`):

```bash
make package    # zip only
make sideload   # zip + install
```

Or from `channel/`:

```bash
./sideload.sh
./sideload.sh install   # also loads ../backend/.env
```

## Flow

1. Channel starts → `POST /api/pair/start` → shows 6-character code
2. On phone/laptop: open `{apiBaseUrl}/link`, sign in, enter code
3. Channel polls until linked, stores `device_token` in registry
4. Fetches `/api/playlist`, plays photos (dwell) and videos (full)
5. Remote: **Right/OK** next, **Left** previous, **Replay/Info** reload playlist, **\*** clear pairing
6. Slideshow: chrome hidden during playback, photo crossfade + light Ken Burns, shuffle on by default

## Notes

- Media URLs in the playlist already include the device token query param.
- If playlist is empty, pick media on the web companion first.
- For Cloud Run later, set `apiBaseUrl` to the HTTPS service URL.
