import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { captureServerException } from "../../../../lib/observability/error-capture";
import { logServerEvent } from "../../../../lib/observability/logger";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../lib/security/http";
import { enforceRateLimit, getClientIp } from "../../../../lib/security/rate-limit";
import { validateUsernameLoginInput } from "../../../../lib/security/validators";

const WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS_PER_IP = 30;
const MAX_ATTEMPTS_PER_USER_IP = 10;

export async function POST(request: NextRequest) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const ip = getClientIp(request);
  const ipLimited = await enforceRateLimit(request, {
    keyPrefix: "username-login:ip",
    limit: MAX_ATTEMPTS_PER_IP,
    windowMs: WINDOW_MS,
    identifier: ip,
    message: "Se hicieron demasiados intentos. Espera unos minutos y vuelve a intentarlo.",
  });
  if (ipLimited) return ipLimited;

  const bodyResult = await parseJsonBody(request, { maxBytes: 4_096 });
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validateUsernameLoginInput(bodyResult.data);
  if (!validated.ok) {
    return jsonError("El usuario o la contraseña no coinciden.", 401);
  }
  const { username, password } = validated;

  const userLimited = await enforceRateLimit(request, {
    keyPrefix: "username-login:user",
    limit: MAX_ATTEMPTS_PER_USER_IP,
    windowMs: WINDOW_MS,
    identifier: `${ip}:${username}`,
    message: "Se hicieron demasiados intentos. Espera unos minutos y vuelve a intentarlo.",
  });
  if (userLimited) return userLimited;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !publishableKey || !serviceRoleKey) {
    logServerEvent({
      level: "error",
      route: "/api/auth/username-login",
      action: "missing_service_role_key",
      statusCode: 503,
    });
    return jsonError(
      "Falta configurar SUPABASE_SERVICE_ROLE_KEY como secreto del servidor. Después de configurarla, reinicia la aplicación; mientras tanto, puedes entrar con tu correo.",
      503,
    );
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("user_profiles")
    .select("user_id")
    .eq("username", username)
    .maybeSingle();
  if (profileError) {
    await captureServerException(profileError, {
      route: "/api/auth/username-login",
      action: "profile_lookup_failed",
      digest: profileError.code,
    });
    return jsonError("No se pudo completar el inicio de sesión.", 500);
  }

  let accountEmail: string | null = null;
  if (profile) {
    const { data, error } = await admin.auth.admin.getUserById(profile.user_id);
    if (error) {
      await captureServerException(error, {
        route: "/api/auth/username-login",
        action: "account_lookup_failed",
        userId: profile.user_id,
      });
      return jsonError("No se pudo completar el inicio de sesión.", 500);
    }
    accountEmail = data.user.email ?? null;
  }

  const response = NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } },
  );
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: accountEmail ?? `${username}@username.invalid`,
    password,
  });
  if (signInError) {
    logServerEvent({
      level: "warn",
      route: "/api/auth/username-login",
      action: "login_failed",
      statusCode: 401,
    });
    return jsonError("El usuario o la contraseña no coinciden.", 401);
  }

  logServerEvent({
    level: "info",
    route: "/api/auth/username-login",
    action: "login_succeeded",
    userId: profile?.user_id,
    statusCode: 200,
  });
  return response;
}
