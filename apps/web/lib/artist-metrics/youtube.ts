import "server-only";

import { createCipheriv, createDecipheriv, createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

const oauthCookie = "lm_youtube_oauth_state";
const scopes = ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/yt-analytics.readonly"];

function secretKey() {
  const secret = process.env.ARTIST_METRICS_ENCRYPTION_KEY;
  if (!secret) throw new Error("Falta ARTIST_METRICS_ENCRYPTION_KEY.");
  const key = /^[0-9a-f]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : Buffer.from(secret, "base64");
  if (key.length !== 32) throw new Error("ARTIST_METRICS_ENCRYPTION_KEY debe representar 32 bytes en hexadecimal o base64.");
  return key;
}

function oauthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.YOUTUBE_ANALYTICS_REDIRECT_URI
    ?? (process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/artist-metrics/youtube/callback` : undefined);
  if (!clientId || !clientSecret || !redirectUri) throw new Error("Falta configurar GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y YOUTUBE_ANALYTICS_REDIRECT_URI.");
  return { clientId, clientSecret, redirectUri };
}

export function isYoutubeConfigured() {
  try {
    secretKey();
    oauthConfig();
    return true;
  } catch {
    return false;
  }
}

export function youtubeOAuthUrl(input: { studioId: string; personId: string; userId: string; nonce: string }) {
  const { clientId, redirectUri } = oauthConfig();
  const payload = Buffer.from(JSON.stringify({ ...input, exp: Date.now() + 10 * 60_000 })).toString("base64url");
  const signature = createHmac("sha256", secretKey()).update(payload).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: `${payload}.${signature}`,
  }).toString();
  return url.toString();
}

export function verifyYoutubeOAuthState(state: string, nonce: string) {
  const [payload, signature, extra] = state.split(".");
  if (!payload || !signature || extra) throw new Error("invalid_state");
  const expected = createHmac("sha256", secretKey()).update(payload).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw new Error("invalid_state");
  const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
    studioId: string; personId: string; userId: string; nonce: string; exp: number;
  };
  if (decoded.exp < Date.now() || decoded.nonce !== nonce) throw new Error("expired_state");
  return decoded;
}

export function youtubeOAuthCookieName() { return oauthCookie; }

export function encryptGoogleToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptGoogleToken(value: string) {
  const [version, iv, tag, ciphertext] = value.split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Token de Google inválido.");
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

export async function exchangeGoogleCode(code: string) {
  const config = oauthConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: "authorization_code" }),
    cache: "no-store",
  });
  const body = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!response.ok || !body.access_token) throw new Error("google_code_exchange_failed");
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString(), scope: body.scope ?? "" };
}

export async function refreshGoogleToken(refreshToken: string) {
  const config = oauthConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
    cache: "no-store",
  });
  const body = await response.json() as { access_token?: string; expires_in?: number };
  if (!response.ok || !body.access_token) throw new Error("google_token_refresh_failed");
  return { accessToken: body.access_token, expiresAt: new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString() };
}

export async function getYoutubeChannel(accessToken: string) {
  const response = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  const body = await response.json() as { items?: { id: string; snippet?: { title?: string } }[] };
  if (!response.ok || !body.items?.[0]) throw new Error("youtube_channel_unavailable");
  return { channelId: body.items[0].id, channelName: body.items[0].snippet?.title ?? "Canal de YouTube" };
}

type YoutubeAnalyticsMetrics = { startDate: string; endDate: string; views: number; watchMinutes: number; subscribersGained: number; likes: number; shares: number };
const analyticsCache = new Map<string, { expiresAt: number; result?: YoutubeAnalyticsMetrics; pending?: Promise<YoutubeAnalyticsMetrics> }>();
const analyticsCacheTtlMs = 30 * 60_000;

export async function getYoutubeAnalytics(accessToken: string, cacheKey?: string): Promise<YoutubeAnalyticsMetrics> {
  const key = cacheKey ?? createHash("sha256").update(accessToken).digest("hex");
  const cached = analyticsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.result) return cached.result;
    if (cached.pending) return cached.pending;
  }

  const pending = fetchYoutubeAnalytics(accessToken);
  analyticsCache.set(key, { expiresAt: Date.now() + analyticsCacheTtlMs, pending });
  try {
    const result = await pending;
    analyticsCache.set(key, { expiresAt: Date.now() + analyticsCacheTtlMs, result });
    if (analyticsCache.size > 256) {
      const now = Date.now();
      for (const [cacheKey, entry] of analyticsCache) if (entry.expiresAt <= now) analyticsCache.delete(cacheKey);
      while (analyticsCache.size > 256) {
        const oldestKey = analyticsCache.keys().next().value;
        if (!oldestKey) break;
        analyticsCache.delete(oldestKey);
      }
    }
    return result;
  } catch (error) {
    analyticsCache.delete(key);
    throw error;
  }
}

async function fetchYoutubeAnalytics(accessToken: string): Promise<YoutubeAnalyticsMetrics> {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 2);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 27);
  const toDate = (date: Date) => date.toISOString().slice(0, 10);
  const startDate = toDate(start);
  const endDate = toDate(end);
  const params = new URLSearchParams({ ids: "channel==MINE", startDate, endDate, metrics: "views,estimatedMinutesWatched,subscribersGained,likes,shares", dimensions: "day", sort: "day" });
  const response = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${params}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  const body = await response.json() as { columnHeaders?: { name: string }[]; rows?: (string | number)[][]; error?: { message?: string } };
  if (!response.ok) throw new Error(body.error?.message ?? "youtube_analytics_unavailable");
  const metricValues = (body.rows ?? []).reduce<Record<string, number>>((totals, row) => {
    for (const [index, column] of (body.columnHeaders ?? []).entries()) {
      if (column.name !== "day") totals[column.name] = (totals[column.name] ?? 0) + Number(row[index] ?? 0);
    }
    return totals;
  }, {});
  return { startDate, endDate, views: metricValues.views ?? 0, watchMinutes: metricValues.estimatedMinutesWatched ?? 0, subscribersGained: metricValues.subscribersGained ?? 0, likes: metricValues.likes ?? 0, shares: metricValues.shares ?? 0 };
}
