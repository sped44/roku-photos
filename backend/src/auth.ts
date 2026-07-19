import type { AppConfig } from "./config.js";

export type TokenSet = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
};

export type GoogleUser = {
  id: string;
  email?: string;
  name?: string;
};

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO = "https://www.googleapis.com/oauth2/v3/userinfo";

export function authUrl(cfg: AppConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: cfg.oauthClientId,
    redirect_uri: `${cfg.baseUrl}/oauth/callback`,
    response_type: "code",
    scope: cfg.oauthScopes,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${GOOGLE_AUTH}?${params.toString()}`;
}

export async function exchangeCode(
  cfg: AppConfig,
  code: string,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    code,
    client_id: cfg.oauthClientId,
    client_secret: cfg.oauthClientSecret,
    redirect_uri: `${cfg.baseUrl}/oauth/callback`,
    grant_type: "authorization_code",
  });

  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
}

export async function refreshAccessToken(
  cfg: AppConfig,
  refreshToken: string,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: cfg.oauthClientId,
    client_secret: cfg.oauthClientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  return {
    accessToken: json.access_token,
    refreshToken,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
}

export async function ensureFreshToken(
  cfg: AppConfig,
  tokens: TokenSet,
): Promise<TokenSet> {
  if (tokens.expiresAt > Date.now() + 60_000) {
    return tokens;
  }
  if (!tokens.refreshToken) {
    throw new Error("Access token expired and no refresh token is stored.");
  }
  return refreshAccessToken(cfg, tokens.refreshToken);
}

export async function fetchGoogleUser(accessToken: string): Promise<GoogleUser> {
  const res = await fetch(GOOGLE_USERINFO, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`userinfo failed: ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as {
    sub: string;
    email?: string;
    name?: string;
  };
  return { id: json.sub, email: json.email, name: json.name };
}
