import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

type LoginBody = {
  username?: unknown;
  password?: unknown;
};

const WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS_PER_IP = 30;
const MAX_ATTEMPTS_PER_USER_IP = 10;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function consumeAttempt(key: string, limit: number): boolean {
  const now = Date.now();
  if (loginAttempts.size > 2000) {
    for (const [entryKey, entry] of loginAttempts) {
      if (entry.resetAt <= now) loginAttempts.delete(entryKey);
    }
    while (loginAttempts.size > 2000) {
      const oldest = loginAttempts.keys().next().value;
      if (!oldest) break;
      loginAttempts.delete(oldest);
    }
  }
  const existing = loginAttempts.get(key);
  if (!existing || existing.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 403 });
  }

  let body: LoginBody;
  try {
    body = await request.json() as LoginBody;
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username) || password.length < 1 || password.length > 256) {
    return NextResponse.json({ error: "El usuario o la contraseña no coinciden." }, { status: 401 });
  }

  const ip = getClientIp(request);
  if (!consumeAttempt(`ip:${ip}`, MAX_ATTEMPTS_PER_IP) || !consumeAttempt(`user:${ip}:${username}`, MAX_ATTEMPTS_PER_USER_IP)) {
    return NextResponse.json(
      { error: "Se hicieron demasiados intentos. Espera unos minutos y vuelve a intentarlo." },
      { status: 429 },
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !publishableKey || !serviceRoleKey) {
    console.error("Username sign-in requires server-side Supabase service-role configuration.");
    return NextResponse.json({
      error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY como secreto del servidor. Después de configurarla, reinicia la aplicación; mientras tanto, puedes entrar con tu correo.",
    }, { status: 503 });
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
    console.error("Username sign-in profile lookup failed:", profileError.message);
    return NextResponse.json({ error: "No se pudo completar el inicio de sesión." }, { status: 500 });
  }

  let accountEmail: string | null = null;
  if (profile) {
    const { data, error } = await admin.auth.admin.getUserById(profile.user_id);
    if (error) {
      console.error("Username sign-in account lookup failed:", error.message);
      return NextResponse.json({ error: "No se pudo completar el inicio de sesión." }, { status: 500 });
    }
    accountEmail = data.user.email ?? null;
  }

  const response = NextResponse.json({ success: true });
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
    return NextResponse.json({ error: "El usuario o la contraseña no coinciden." }, { status: 401 });
  }

  return response;
}
