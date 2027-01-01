import { readFileSync } from "node:fs";
/** @type {import('next').NextConfig} */

// Content Security Policy. Notes:
// - 'unsafe-inline' for scripts is required by Next.js itself.
// - style-src allows 'unsafe-inline' because the app uses inline styles.
// - connect-src allows Supabase, Stripe, and the geocoding lookup used by
//   the Locations page. img-src allows Supabase storage (signed photo URLs)
//   and data: thumbnails.
// - No 'unsafe-eval': the app does not need runtime code compilation.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://js.stripe.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://*.supabase.co",
  // Private shift-video signed URLs are cross-origin media resources.
  // Without media-src, default-src 'self' blocks every Supabase recording.
  // blob: permits safe in-browser previews of newly recorded video.
  "media-src 'self' blob: https://*.supabase.co",
  "connect-src 'self' https://*.supabase.co https://api.stripe.com https://js.stripe.com https://nominatim.openstreetmap.org",
  "font-src 'self' data:",
  "frame-src https://js.stripe.com https://hooks.stripe.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
];

// Same-origin stamped static namespace. Unlike deploymentId, assetPrefix
// does not introduce a new framework mismatch-triggered hard navigation.
// Host retention/skew behavior is still a separate release gate.
const stamp = JSON.parse(readFileSync(new URL("./generated/wt-build.json", import.meta.url), "utf8"));
if (process.env.NODE_ENV === "production" && !/^wt-[A-Za-z0-9_-]+-[a-f0-9-]{36}$/.test(stamp.build || "")) {
  throw new Error("Run npm run build to produce the stamped WorkTeams artifact.");
}
const prefix = stamp.build ? `/_wt/${stamp.build}` : "";
const noStore = [
  { key: "Cache-Control", value: "private, no-store, no-cache, max-age=0, must-revalidate" },
  { key: "CDN-Cache-Control", value: "no-store" },
  { key: "Vercel-CDN-Cache-Control", value: "no-store" },
];

const nextConfig = {
  reactStrictMode: true,
  ...(prefix ? { assetPrefix: prefix } : {}),
  async rewrites() {
    // Serve only this artifact's own stamped static path. A host must
    // retain/routably serve older immutable assets for still-open tabs.
    return prefix ? { beforeFiles: [
      { source: `${prefix}/_next/static/:path*`, destination: "/_next/static/:path*" },
    ], afterFiles: [], fallback: [] } : [];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/", headers: noStore },
      { source: "/version.json", headers: noStore },
      { source: "/sw.js", headers: noStore },
    ];
  },
};

export default nextConfig;
