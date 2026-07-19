export type AppConfig = {
  port: number;
  baseUrl: string;
  projectId: string;
  oauthClientId: string;
  oauthClientSecret: string;
  sessionSigningKey: string;
  oauthScopes: string;
};

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || value === "REPLACE_ME") {
    throw new Error(
      `Missing or placeholder env ${name}. Set it in .env (local) or Secret Manager (Cloud Run).`,
    );
  }
  return value;
}

export function loadConfig(): AppConfig {
  const port = Number(process.env.PORT ?? "8080");
  const baseUrl = (process.env.BASE_URL ?? `http://localhost:${port}`).replace(
    /\/$/,
    "",
  );

  return {
    port,
    baseUrl,
    projectId: process.env.GCP_PROJECT_ID?.trim() || "roku-502821",
    oauthClientId: required("OAUTH_CLIENT_ID"),
    oauthClientSecret: required("OAUTH_CLIENT_SECRET"),
    sessionSigningKey: required("SESSION_SIGNING_KEY"),
    oauthScopes: [
      "https://www.googleapis.com/auth/photospicker.mediaitems.readonly",
      "openid",
      "email",
      "profile",
    ].join(" "),
  };
}
