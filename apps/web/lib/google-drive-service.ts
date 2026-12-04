import "server-only";

import { createSign } from "node:crypto";

type DriveServiceAccount = { client_email?: string; private_key?: string };
let cachedToken: { value: string; expiresAt: number } | null = null;
let pendingToken: Promise<string> | null = null;

function serviceAccount() {
  const encoded = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64;
  if (!encoded) throw new Error("Falta GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64.");
  let account: DriveServiceAccount;
  try {
    account = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as DriveServiceAccount;
  } catch {
    throw new Error("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64 no contiene una cuenta de servicio válida.");
  }
  if (!account.client_email || !account.private_key) throw new Error("La cuenta de servicio de Drive necesita client_email y private_key.");
  return { email: account.client_email, privateKey: account.private_key };
}

function base64url(value: string) {
  return Buffer.from(value).toString("base64url");
}

async function requestAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  if (pendingToken) return pendingToken;
  pendingToken = (async () => {
    const account = serviceAccount();
    const issuedAt = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64url(JSON.stringify({
      iss: account.email,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: issuedAt,
      exp: issuedAt + 3600,
    }));
    const unsigned = `${header}.${claims}`;
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(account.privateKey).toString("base64url")}`;
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json() as { access_token?: string; expires_in?: number };
    if (!response.ok || !body.access_token) throw new Error("Google no aceptó las credenciales de la cuenta técnica de Drive.");
    cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  })();
  try {
    return await pendingToken;
  } finally {
    pendingToken = null;
  }
}

function errorResponse(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow, noarchive" },
  });
}

export async function streamPrivateDriveAudio(fileId: string, range: string | null) {
  let token: string;
  try {
    token = await requestAccessToken();
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo autorizar Google Drive.";
    return errorResponse(message, 503);
  }

  let upstream: Response;
  try {
    const headers = new Headers({ Authorization: `Bearer ${token}` });
    if (range) headers.set("Range", range);
    upstream = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return errorResponse("No se pudo conectar con Google Drive. Inténtalo de nuevo.", 502);
  }

  if (upstream.status !== 200 && upstream.status !== 206) {
    await upstream.body?.cancel();
    return errorResponse(
      upstream.status === 401 || upstream.status === 403
        ? "La cuenta técnica no puede leer este audio. Comparte su carpeta con el correo de la cuenta técnica como Lector."
        : "Google Drive no pudo entregar el archivo de audio.",
      upstream.status === 401 || upstream.status === 403 ? 403 : 502,
    );
  }

  const contentType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!contentType.startsWith("audio/")) {
    await upstream.body?.cancel();
    return errorResponse("El elemento de Drive no es un archivo de audio compatible.", 415);
  }

  const headers = new Headers({
    "Accept-Ranges": upstream.headers.get("accept-ranges") ?? "bytes",
    "Cache-Control": "private, no-store",
    "Content-Disposition": "inline",
    "Content-Type": contentType,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
  });
  for (const name of ["content-length", "content-range"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
