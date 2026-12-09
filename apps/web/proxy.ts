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
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return NextResponse.next({ request }); // Local preview until a project is connected.

  let response = NextResponse.next({ request });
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

  let claims = null;
  let clearAuthCookies = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error) {
      clearAuthCookies = true;
    } else {
      claims = data?.claims ?? null;
    }
  } catch {
    clearAuthCookies = true;
  }

  if (clearAuthCookies) {
    clearSupabaseCookies(request, response);
  }

  const isAccessPage = request.nextUrl.pathname.startsWith("/access");
  const isPlatformAdminAccessPage = request.nextUrl.pathname === "/admin-access";
  const isPlatformAdminPage = request.nextUrl.pathname === "/admin" || request.nextUrl.pathname.startsWith("/admin/");
  const isUsernameLoginRoute = request.nextUrl.pathname === "/api/auth/username-login";
  const isAudioSharePage = request.nextUrl.pathname === "/listen";
  const isAudioShareRoute = request.nextUrl.pathname === "/api/audio-share/session"
    || request.nextUrl.pathname === "/api/audio-share/audio";

  if (!claims && !isAccessPage && !isPlatformAdminAccessPage && !isUsernameLoginRoute && !isAudioSharePage && !isAudioShareRoute) {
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

  if (claims && isAccessPage) {
    const target = request.nextUrl.clone();
    target.pathname = "/";
    const redirect = NextResponse.redirect(target);
    for (const cookie of response.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    return redirect;
  }

  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"] };
