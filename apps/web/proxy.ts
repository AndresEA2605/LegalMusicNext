import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function clearSupabaseCookies(request: NextRequest, target: NextResponse) {
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      target.cookies.delete(cookie.name);
    }
  }
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isAccessPage = pathname === "/access" || pathname.startsWith("/access/");
  const isAuthCallbackRoute = pathname.startsWith("/auth/callback");
  const isPlatformAdminAccessPage = pathname === "/admin-access";
  const isPlatformAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isApiRoute = pathname.startsWith("/api/");
  const isAudioSharePage = pathname === "/listen";
  const isPublicRoute =
    isAccessPage
    || isAuthCallbackRoute
    || isPlatformAdminAccessPage
    || isAudioSharePage
    || isApiRoute;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Supabase no está configurado en este entorno." },
        { status: 503 },
      );
    }
    if (!isPublicRoute) {
      const target = request.nextUrl.clone();
      target.pathname = isPlatformAdminPage ? "/admin-access" : "/access";
      return NextResponse.redirect(target);
    }
    return NextResponse.next({ request });
  }

  const hasSupabaseCookies = request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"));
  let response = NextResponse.next({ request });

  if (!hasSupabaseCookies) {
    if (!isPublicRoute) {
      const target = request.nextUrl.clone();
      target.pathname = isPlatformAdminPage ? "/admin-access" : "/access";
      return NextResponse.redirect(target);
    }
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  let user = null;
  let clearAuthCookies = false;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      clearAuthCookies = true;
    } else {
      user = data.user;
    }
  } catch {
    clearAuthCookies = true;
  }

  if (clearAuthCookies) {
    clearSupabaseCookies(request, response);
  }

  if (!user && !isPublicRoute) {
    const target = request.nextUrl.clone();
    target.pathname = isPlatformAdminPage ? "/admin-access" : "/access";
    const redirect = NextResponse.redirect(target);
    for (const cookie of response.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    if (clearAuthCookies) {
      clearSupabaseCookies(request, redirect);
    }
    return redirect;
  }

  const isRecoveryOrAuthCallback =
    request.nextUrl.searchParams.get("mode") === "recovery"
    || request.nextUrl.searchParams.get("type") === "recovery"
    || request.nextUrl.searchParams.has("code")
    || request.nextUrl.searchParams.has("token_hash");

  if (user && isAccessPage && !isRecoveryOrAuthCallback) {
    const target = request.nextUrl.clone();
    target.pathname = "/";
    target.search = request.nextUrl.searchParams.get("welcome") === "1" ? "?welcome=1" : "";
    const redirect = NextResponse.redirect(target);
    for (const cookie of response.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    return redirect;
  }

  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"] };
