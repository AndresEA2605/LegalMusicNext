import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "../../../lib/supabase/server";

function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/?welcome=1";
  }
  return rawNext;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const nextPath = sanitizeNextPath(searchParams.get("next"));

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        if (type === "recovery") {
          return NextResponse.redirect(new URL("/access?mode=recovery", request.nextUrl.origin));
        }
        return NextResponse.redirect(new URL(nextPath, request.nextUrl.origin));
      }
    } catch (error) {
      console.error("Auth code exchange failed:", error);
    }
  } else if (tokenHash && type) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (!error) {
        if (type === "recovery") {
          return NextResponse.redirect(new URL("/access?mode=recovery", request.nextUrl.origin));
        }
        return NextResponse.redirect(new URL(nextPath, request.nextUrl.origin));
      }
    } catch (error) {
      console.error("Auth OTP verification failed:", error);
    }
  }

  return NextResponse.redirect(new URL("/access?auth_error=confirmation_failed", request.nextUrl.origin));
}
