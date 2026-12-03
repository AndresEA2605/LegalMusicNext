import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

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

  const { data, error } = await supabase.auth.getClaims();
  if (error) throw error;
  const claims = data?.claims;
  const isAccessPage = request.nextUrl.pathname.startsWith("/access");
  const isUsernameLoginRoute = request.nextUrl.pathname === "/api/auth/username-login";
  const isAudioSharePage = request.nextUrl.pathname === "/listen";
  const isAudioShareRoute = request.nextUrl.pathname === "/api/audio-share/session"
    || request.nextUrl.pathname === "/api/audio-share/audio";
  if (!claims && !isAccessPage && !isUsernameLoginRoute && !isAudioSharePage && !isAudioShareRoute) {
    const target = request.nextUrl.clone();
    target.pathname = "/access";
    return NextResponse.redirect(target);
  }
  if (claims && isAccessPage) {
    const target = request.nextUrl.clone();
    target.pathname = "/";
    return NextResponse.redirect(target);
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"] };
