import crypto from "node:crypto";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import cookieSession from "cookie-session";
import dotenv from "dotenv";
import express, { type Request, type Response, type NextFunction } from "express";
import {
  authUrl,
  exchangeCode,
  ensureFreshToken,
  fetchGoogleUser,
  type TokenSet,
} from "./auth.js";
import { loadConfig } from "./config.js";
import {
  createSession,
  durationToMs,
  getSession,
  listMediaItems,
  type PickedMediaItem,
} from "./picker.js";
import { MediaCache } from "./mediaCache.js";
import { parseRange, sliceStream, type ByteRange } from "./range.js";
import { DEFAULT_CONFIG, Store, toPlaylistItem, type UserRecord } from "./store.js";
import {
  deviceTokenFrom,
  isAllowedMediaUpstream,
  publicBaseUrl,
} from "./http.js";

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.env");
dotenv.config({ path: envPath, override: true });

type SpikeSessionData = {
  tokens?: TokenSet;
  userId?: string;
  oauthState?: string;
};

function readSession(req: Request): SpikeSessionData {
  return (req.session ?? {}) as SpikeSessionData;
}

function writeSession(req: Request, data: SpikeSessionData): void {
  req.session = data as NonNullable<typeof req.session>;
}

const cfg = loadConfig();
const store = new Store(cfg.projectId);
const mediaCache = new MediaCache();

/** Cloud Run rejects responses that declare a length over 32 MiB; those must be chunked. */
const MAX_DECLARED_LENGTH = 31 * 1024 * 1024;
const app = express();

app.set("trust proxy", 1);
app.use(express.json());
app.use(
  cookieSession({
    name: "roku_photos_spike",
    keys: [cfg.sessionSigningKey],
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: "lax",
    httpOnly: true,
    secure: cfg.baseUrl.startsWith("https://"),
  }),
);

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    :root { color-scheme: light; font-family: ui-sans-serif, system-ui, sans-serif; }
    body { margin: 0; background: #f4f4f1; color: #1a1a1a; }
    main { max-width: 960px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
    p { line-height: 1.5; }
    a.button, button {
      display: inline-block; background: #1a1a1a; color: #fff; text-decoration: none;
      border: 0; border-radius: 6px; padding: 0.7rem 1rem; cursor: pointer; font: inherit;
    }
    a.button.secondary { background: #555; }
    input {
      font: inherit; padding: 0.6rem 0.75rem; border: 1px solid #ccc; border-radius: 6px;
      letter-spacing: 0.15em; text-transform: uppercase; width: 10rem;
    }
    .card { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 1rem 1.25rem; margin: 1rem 0; }
    .muted { color: #666; font-size: 0.95rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 1rem; }
    figure { margin: 0; background: #111; border-radius: 8px; overflow: hidden; }
    figure img, figure video { width: 100%; display: block; max-height: 320px; object-fit: contain; background: #000; }
    figcaption { padding: 0.5rem 0.75rem; font-size: 0.8rem; color: #eee; word-break: break-all; }
    code { font-size: 0.9em; }
    .err { color: #8b0000; white-space: pre-wrap; }
    .ok { color: #0a7a32; }
  </style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    ${body}
  </main>
</body>
</html>`;
}

function requestPublicBase(req: Request): string {
  return publicBaseUrl(req, cfg.baseUrl, process.env.PUBLIC_BASE_URL);
}

async function withTokens(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const session = readSession(req);
    if (!session.tokens) {
      next();
      return;
    }
    session.tokens = await ensureFreshToken(cfg, session.tokens);
    writeSession(req, session);
    next();
  } catch (err) {
    next(err);
  }
}

app.use(withTokens);

app.get("/", (req, res) => {
  const loggedIn = Boolean(readSession(req).tokens);
  res.type("html").send(
    layout(
      "Roku Photos companion",
      `
      <p class="muted">Pick Google Photos media, link a Roku, and serve a playlist feed.</p>
      <div class="card">
        <p><strong>Status:</strong> ${loggedIn ? "signed in" : "signed out"}</p>
        ${
          loggedIn
            ? `<p>
                <a class="button" href="/pick">Pick media</a>
                <a class="button secondary" href="/link">Link Roku</a>
                <a class="button secondary" href="/logout">Log out</a>
               </p>`
            : `<p><a class="button" href="/auth/login">Sign in with Google</a></p>`
        }
      </div>
      <div class="card">
        <p class="muted"><strong>Roku API</strong></p>
        <p><code>POST /api/pair/start</code> → pairing code</p>
        <p><code>GET /api/pair/status?code=XXXXXX</code> → poll until linked + device token</p>
        <p><code>GET /api/playlist</code> with <code>Authorization: Bearer &lt;deviceToken&gt;</code></p>
      </div>
      `,
    ),
  );
});

app.get("/auth/login", (req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  const session = readSession(req);
  session.oauthState = state;
  writeSession(req, session);
  res.redirect(authUrl(cfg, state));
});

app.get("/oauth/callback", async (req, res, next) => {
  try {
    const code = String(req.query.code ?? "");
    const state = String(req.query.state ?? "");
    const session = readSession(req);
    if (!code) {
      res.status(400).send(layout("OAuth error", `<p class="err">Missing code</p>`));
      return;
    }
    if (!session.oauthState || state !== session.oauthState) {
      res
        .status(400)
        .send(layout("OAuth error", `<p class="err">Invalid OAuth state</p>`));
      return;
    }
    const tokens = await exchangeCode(cfg, code);
    const profile = await fetchGoogleUser(tokens.accessToken);
    await store.upsertUser(profile.id, profile, tokens);
    writeSession(req, { tokens, userId: profile.id });
    res.redirect("/pick");
  } catch (err) {
    next(err);
  }
});

app.get("/logout", (req, res) => {
  req.session = null;
  res.redirect("/");
});

app.get("/pick", async (req, res, next) => {
  try {
    const session = readSession(req);
    if (!session.tokens) {
      res.redirect("/auth/login");
      return;
    }
    const pickerSession = await createSession(session.tokens.accessToken);
    const pickerUri = `${pickerSession.pickerUri}/autoclose`;
    const pollMs = durationToMs(pickerSession.pollingConfig?.pollInterval, 2000);

    res.type("html").send(
      layout(
        "Pick photos & videos",
        `
        <p>
          <a class="button secondary" href="/">Home</a>
          <a class="button secondary" href="/link">Link Roku</a>
        </p>
        <div class="card">
          <p>Select items in Google Photos. When you finish, they are saved as your Roku playlist.</p>
          <p><a class="button" href="${pickerUri}" target="_blank" rel="noopener">Open Google Photos picker</a></p>
          <p class="muted">Session: <code>${pickerSession.id}</code></p>
          <p id="status">Waiting for selection…</p>
        </div>
        <script>
          const sessionId = ${JSON.stringify(pickerSession.id)};
          const pollMs = ${JSON.stringify(pollMs)};
          async function tick() {
            const res = await fetch('/api/sessions/' + encodeURIComponent(sessionId));
            const data = await res.json();
            if (!res.ok) {
              document.getElementById('status').textContent = data.error || 'Poll failed';
              return;
            }
            if (data.mediaItemsSet) {
              document.getElementById('status').textContent = 'Selection complete. Saving…';
              window.location = '/results/' + encodeURIComponent(sessionId);
              return;
            }
            document.getElementById('status').textContent = 'Still waiting… (poll every ' + (pollMs/1000) + 's)';
            setTimeout(tick, pollMs);
          }
          setTimeout(tick, pollMs);
        </script>
        `,
      ),
    );
  } catch (err) {
    next(err);
  }
});

app.get("/api/sessions/:sessionId", async (req, res) => {
  try {
    const session = readSession(req);
    if (!session.tokens) {
      res.status(401).json({ error: "Not signed in" });
      return;
    }
    const pickerSession = await getSession(
      session.tokens.accessToken,
      req.params.sessionId,
    );
    res.json({
      id: pickerSession.id,
      mediaItemsSet: Boolean(pickerSession.mediaItemsSet),
      pollingConfig: pickerSession.pollingConfig,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

function browserMediaProxyPath(item: PickedMediaItem): string | null {
  const baseUrl = item.mediaFile?.baseUrl;
  if (!baseUrl) {
    return null;
  }
  const mime = item.mediaFile?.mimeType ?? "";
  const isVideo = item.type === "VIDEO" || mime.startsWith("video/");
  const suffix = isVideo ? "=dv" : "=w1600-h1200";
  return `/media?u=${encodeURIComponent(baseUrl + suffix)}`;
}

app.get("/results/:sessionId", async (req, res, next) => {
  try {
    const session = readSession(req);
    if (!session.tokens || !session.userId) {
      res.redirect("/auth/login");
      return;
    }
    const items = await listMediaItems(
      session.tokens.accessToken,
      req.params.sessionId,
    );
    const playlistItems = items.map(toPlaylistItem);
    await store.savePlaylist(session.userId, req.params.sessionId, playlistItems);

    const cards = items
      .map((item) => {
        const proxy = browserMediaProxyPath(item);
        const mime = item.mediaFile?.mimeType ?? "unknown";
        const name = item.mediaFile?.filename ?? item.id;
        const isVideo = item.type === "VIDEO" || mime.startsWith("video/");
        if (!proxy) {
          return `<figure><figcaption>${name} (no baseUrl)</figcaption></figure>`;
        }
        const media = isVideo
          ? `<video controls src="${proxy}"></video>`
          : `<img alt="${name}" src="${proxy}" />`;
        return `<figure>${media}<figcaption>${name}<br/>${mime}</figcaption></figure>`;
      })
      .join("");

    res.type("html").send(
      layout(
        `Playlist saved (${items.length})`,
        `
        <p class="ok">Saved to Firestore for your linked Roku devices.</p>
        <p>
          <a class="button" href="/link">Link a Roku</a>
          <a class="button secondary" href="/pick">Pick again</a>
          <a class="button secondary" href="/">Home</a>
        </p>
        <div class="grid">${cards || "<p>No items selected.</p>"}</div>
        `,
      ),
    );
  } catch (err) {
    next(err);
  }
});

app.get("/link", (req, res) => {
  if (!readSession(req).tokens) {
    res.redirect("/auth/login");
    return;
  }
  res.type("html").send(
    layout(
      "Link Roku",
      `
      <p>
        <a class="button" href="/pick">Pick media</a>
        <a class="button secondary" href="/">Home</a>
      </p>
      <div class="card">
        <p>On the Roku app, start pairing to show a 6-character code. Enter it here.</p>
        <form id="claim">
          <p><input name="code" maxlength="8" placeholder="ABC123" required /></p>
          <p><button type="submit">Link device</button></p>
          <p id="msg" class="muted"></p>
        </form>
      </div>
      <script>
        document.getElementById('claim').addEventListener('submit', async (e) => {
          e.preventDefault();
          const code = new FormData(e.target).get('code');
          const res = await fetch('/api/pair/claim', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code }),
          });
          const data = await res.json();
          const msg = document.getElementById('msg');
          if (!res.ok) {
            msg.className = 'err';
            msg.textContent = data.error || 'Claim failed';
            return;
          }
          msg.className = 'ok';
          msg.innerHTML = 'Linked. <a href="/pick">Pick media for the slideshow</a> or press <strong>Replay</strong> on the Roku to reload the playlist.';
        });
      </script>
      `,
    ),
  );
});

app.post("/api/pair/start", async (_req, res) => {
  try {
    const { code, expiresAt } = await store.startPairing();
    res.json({
      code,
      expiresAt: expiresAt.toISOString(),
      pollUrl: `/api/pair/status?code=${encodeURIComponent(code)}`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

app.get("/api/pair/status", async (req, res) => {
  try {
    const code = String(req.query.code ?? "");
    if (!code) {
      res.status(400).json({ error: "code required" });
      return;
    }
    const pairing = await store.getPairing(code);
    if (!pairing) {
      res.status(404).json({ error: "Unknown code" });
      return;
    }
    if (pairing.status === "linked" && pairing.deviceToken) {
      res.json({
        status: "linked",
        deviceToken: pairing.deviceToken,
        playlistUrl: "/api/playlist",
      });
      return;
    }
    res.json({
      status: pairing.status,
      expiresAt: pairing.expiresAt.toDate().toISOString(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

app.post("/api/pair/claim", async (req, res) => {
  try {
    const session = readSession(req);
    if (!session.tokens || !session.userId) {
      res.status(401).json({ error: "Not signed in" });
      return;
    }
    const code = String(req.body?.code ?? "");
    if (!code) {
      res.status(400).json({ error: "code required" });
      return;
    }
    const result = await store.claimPairing(code, session.userId);
    res.json({ ok: true, deviceToken: result.deviceToken });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message });
  }
});

async function freshUserToken(userId: string, user: UserRecord): Promise<string> {
  const tokens = await ensureFreshToken(cfg, {
    accessToken: user.accessToken,
    refreshToken: user.refreshToken,
    expiresAt: user.expiresAt,
  });
  if (tokens.accessToken !== user.accessToken) {
    await store.upsertUser(userId, { email: user.email, name: user.name }, tokens);
  }
  return tokens.accessToken;
}

function cachedMedia(
  userId: string,
  pickerSessionId: string,
  accessToken: string,
  minFetchedAt = 0,
) {
  return mediaCache.get(
    `${userId}:${pickerSessionId}`,
    () => listMediaItems(accessToken, pickerSessionId),
    minFetchedAt,
  );
}

/** Start listing media as soon as the TV asks for its playlist. */
async function warmMedia(userId: string, pickerSessionId: string): Promise<void> {
  const user = await store.getUser(userId);
  if (user) {
    await cachedMedia(userId, pickerSessionId, await freshUserToken(userId, user));
  }
}

app.get("/api/playlist", async (req, res) => {
  try {
    const deviceToken = deviceTokenFrom(req);
    if (!deviceToken) {
      res.status(401).json({ error: "device token required" });
      return;
    }
    const device = await store.getDevice(deviceToken);
    if (!device) {
      res.status(401).json({ error: "invalid device token" });
      return;
    }
    const playlist = await store.getPlaylist(device.userId);
    if (!playlist || playlist.items.length === 0) {
      res.status(404).json({ error: "No playlist yet. Pick media on the web companion." });
      return;
    }

    warmMedia(device.userId, playlist.pickerSessionId).catch((err) =>
      console.error("Media list warm-up failed", err),
    );

    const publicBase = requestPublicBase(req);
    const items = playlist.items.map((item) => ({
      id: item.id,
      type: item.type,
      mime: item.mime,
      filename: item.filename,
      url: `${publicBase}/api/media/${encodeURIComponent(item.id)}?token=${encodeURIComponent(deviceToken)}`,
    }));

    res.json({
      updatedAt: playlist.updatedAt.toDate().toISOString(),
      pickerSessionId: playlist.pickerSessionId,
      // Not user-editable yet, so playlists saved earlier follow the current defaults.
      config: DEFAULT_CONFIG,
      items,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: message });
  }
});

app.get("/api/media/:itemId", async (req, res, next) => {
  try {
    const deviceToken = deviceTokenFrom(req);
    if (!deviceToken) {
      res.status(401).send("device token required");
      return;
    }
    const device = await store.getDevice(deviceToken);
    if (!device) {
      res.status(401).send("invalid device token");
      return;
    }

    const user = await store.getUser(device.userId);
    const playlist = await store.getPlaylist(device.userId);
    if (!user || !playlist) {
      res.status(404).send("No playlist");
      return;
    }
    const meta = playlist.items.find((i) => i.id === req.params.itemId);
    if (!meta) {
      res.status(404).send("Unknown item");
      return;
    }

    const accessToken = await freshUserToken(device.userId, user);
    // Roku plays larger MP4s with range requests and rejects a full response to one.
    const rangeHeader = meta.type === "video" ? req.headers.range : undefined;
    const fetchMedia = (url: string) =>
      fetch(url + (meta.type === "video" ? "=dv" : "=w1920-h1080"), {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
      });

    let media = await cachedMedia(device.userId, playlist.pickerSessionId, accessToken);
    let live = media.items.get(req.params.itemId);
    const videoPending =
      meta.type === "video" &&
      (live?.mediaFile?.mediaFileMetadata?.video?.status ?? "READY") !== "READY";
    if (videoPending && Date.now() - media.fetchedAt > 60_000) {
      media = await cachedMedia(
        device.userId,
        playlist.pickerSessionId,
        accessToken,
        media.fetchedAt + 1,
      );
      live = media.items.get(req.params.itemId);
    }
    const baseUrl = live?.mediaFile?.baseUrl;
    if (!baseUrl) {
      res
        .status(410)
        .send("Media URL unavailable. Re-run the picker on the web companion.");
      return;
    }

    if (meta.type === "video") {
      const videoStatus =
        live?.mediaFile?.mediaFileMetadata?.video?.status ?? "READY";
      if (videoStatus !== "READY") {
        res
          .status(503)
          .send(`Video still processing in Google Photos (${videoStatus}). Try again shortly.`);
        return;
      }
    }

    let upstream = await fetchMedia(baseUrl);
    if (upstream.status === 401 || upstream.status === 403) {
      // The cached URL may have expired early; list again and retry once.
      await upstream.body?.cancel();
      media = await cachedMedia(
        device.userId,
        playlist.pickerSessionId,
        accessToken,
        media.fetchedAt + 1,
      );
      upstream = await fetchMedia(
        media.items.get(req.params.itemId)?.mediaFile?.baseUrl ?? baseUrl,
      );
    }
    if (upstream.status === 416) {
      await upstream.body?.cancel();
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) {
        res.setHeader("Content-Range", contentRange);
      }
      res.status(416).end();
      return;
    }
    if (!upstream.ok) {
      res
        .status(upstream.status)
        .send(`Upstream media fetch failed: ${await upstream.text()}`);
      return;
    }

    let contentLength = upstream.headers.get("content-length");
    let slice: ByteRange | undefined;
    res.status(200);
    if (upstream.status === 206) {
      res.status(206);
      res.setHeader("Content-Range", upstream.headers.get("content-range") ?? "");
    } else if (rangeHeader && contentLength) {
      // Google ignored the range, so cut it out of the full response here.
      const total = Number(contentLength);
      const range = parseRange(rangeHeader, total);
      if (range === null) {
        await upstream.body?.cancel();
        res.status(416).setHeader("Content-Range", `bytes */${total}`).end();
        return;
      }
      if (range) {
        slice = range;
        contentLength = String(range.end - range.start + 1);
        res.status(206);
        res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
      }
    }
    if (meta.type === "video") {
      res.setHeader("Accept-Ranges", "bytes");
    }
    const contentType =
      meta.type === "video"
        ? "video/mp4"
        : (upstream.headers.get("content-type") ?? meta.mime);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "private, max-age=120");
    if (contentLength && Number(contentLength) <= MAX_DECLARED_LENGTH) {
      res.setHeader("Content-Length", contentLength);
    }

    if (!upstream.body) {
      res.end();
      return;
    }

    const source = Readable.fromWeb(
      upstream.body as import("node:stream/web").ReadableStream,
    );
    await (slice ? pipeline(source, sliceStream(slice), res) : pipeline(source, res));
  } catch (err) {
    if (res.headersSent) {
      // Usually the Roku closing a partial download early.
      res.destroy();
      return;
    }
    next(err);
  }
});

app.get("/media", async (req, res, next) => {
  try {
    const session = readSession(req);
    if (!session.tokens) {
      res.status(401).send("Not signed in");
      return;
    }
    const target = String(req.query.u ?? "");
    if (!isAllowedMediaUpstream(target)) {
      res.status(400).send("Invalid media URL");
      return;
    }

    const upstream = await fetch(target, {
      headers: {
        Authorization: `Bearer ${session.tokens.accessToken}`,
      },
    });
    if (!upstream.ok) {
      res
        .status(upstream.status)
        .send(`Upstream media fetch failed: ${await upstream.text()}`);
      return;
    }

    const contentType = upstream.headers.get("content-type");
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }
    res.setHeader("Cache-Control", "private, max-age=300");
    res.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    next(err);
  }
});

app.get("/healthz", (_req, res) => {
  res.json({ ok: true });
});

app.use(
  (
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
  ) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(err);
    res
      .status(500)
      .type("html")
      .send(layout("Error", `<p class="err">${message}</p><p><a href="/">Home</a></p>`));
  },
);

app.listen(cfg.port, "0.0.0.0", () => {
  console.log(`Companion API listening on ${cfg.baseUrl} (port ${cfg.port}, bound 0.0.0.0)`);
});
