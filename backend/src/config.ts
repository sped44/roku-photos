export type AppConfig = {
  port: number;
  baseUrl: string;
  projectId: string;
  oauthClientId: string;
  oauthClientSecret: string;
  sessionSigningKey: string;
  oauthScopes: string;
};

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value || value === "REPLACE_ME") {
    throw new Error(
      `Missing or placeholder env ${name}. Set it in .env (local) or Secret Manager (Cloud Run).`,
    );
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.PORT ?? "8080");
  const baseUrl = (env.BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, "");

  return {
    port,
    baseUrl,
    projectId: env.GCP_PROJECT_ID?.trim() || "roku-502821",
    oauthClientId: required(env, "OAUTH_CLIENT_ID"),
    oauthClientSecret: required(env, "OAUTH_CLIENT_SECRET"),
    sessionSigningKey: required(env, "SESSION_SIGNING_KEY"),
    oauthScopes: [
      "https://www.googleapis.com/auth/photospicker.mediaitems.readonly",
      "openid",
      "email",
      "profile",
    ].join(" "),
  };
}
