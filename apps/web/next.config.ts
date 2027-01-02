import type { NextConfig } from "next";

function buildContentSecurityPolicy(): string {
  const isProduction = process.env.NODE_ENV === "production";
  let supabaseOrigin = "";
  let supabaseWsOrigin = "";
  const rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (rawSupabaseUrl) {
    try {
      const parsed = new URL(rawSupabaseUrl);
      supabaseOrigin = parsed.origin;
      supabaseWsOrigin = `${parsed.protocol === "https:" ? "wss:" : "ws:"}//${parsed.host}`;
    } catch {
      // Ignore malformed build-time placeholder URLs.
    }
  }

  const connectSources = [
    "'self'",
    "https://*.supabase.co",
    "wss://*.supabase.co",
    ...(supabaseOrigin ? [supabaseOrigin, supabaseWsOrigin] : []),
  ].join(" ");

  const mediaAndImgSources = [
    "'self'",
    "data:",
    "blob:",
    "https://*.supabase.co",
    ...(supabaseOrigin ? [supabaseOrigin] : []),
  ].join(" ");

  const scriptSrc = isProduction ? "'self' 'unsafe-inline'" : "'self' 'unsafe-inline' 'unsafe-eval'";

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${mediaAndImgSources}`,
    `media-src ${mediaAndImgSources}`,
    "font-src 'self' data:",
    `connect-src ${connectSources}`,
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://auth.mercadopago.com https://accounts.google.com",
    "object-src 'none'",
    ...(isProduction ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Content-Security-Policy", value: buildContentSecurityPolicy() },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["@legalmusic/design", "@legalmusic/domain"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
