import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";

// Content Security Policy, the same for every route.
//
// Trade-off: this is a static policy, so script-src and style-src need 'unsafe-inline' (Next.js
// inlines its hydration data and React/Tailwind/video.js set inline styles). That still blocks
// scripts, frames, plugins and form posts from hosts not listed here, but it does NOT stop an
// injected inline <script>. The stricter option is a per-request nonce with 'strict-dynamic', set
// in src/proxy.ts (node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md); it
// forces every page to render dynamically and must wrap the Auth.js proxy, so it is left as a
// follow-up.
const contentSecurityPolicy = [
  "default-src 'self'",
  // YouTube: the iframe_api loader and the widget script it pulls in (www.youtube.com/s/player,
  // historically s.ytimg.com). Vimeo's player SDK is bundled, so it needs no script host.
  // Development only: React uses eval for debugging and Turbopack for hot reloading.
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"} https://www.youtube.com https://s.ytimg.com`,
  "style-src 'self' 'unsafe-inline'",
  // Video posters and thumbnails.
  "img-src 'self' data: blob: https://i.ytimg.com https://i.vimeocdn.com",
  // video.js embeds its icon font as a data: URI.
  "font-src 'self' data:",
  // @vimeo/player looks the video up through vimeo.com/api/oembed.json. Development: HMR socket.
  `connect-src 'self' https://vimeo.com${isProduction ? "" : " ws: wss:"}`,
  // Local lessons play /videos/* or any https URL an admin entered; video.js may use blob: URLs.
  "media-src 'self' blob: data: https:",
  "worker-src 'self' blob:",
  "frame-src https://player.vimeo.com https://www.youtube.com https://www.youtube-nocookie.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Nobody may frame the app (X-Frame-Options below says the same to older browsers).
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // The app uses no device features. Fullscreen and picture-in-picture stay available to the
  // embedded players, which request them through the iframe's own `allow` attribute.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  // Production only, and browsers ignore it over plain http (local `next start`, the smoke test).
  // No includeSubDomains or preload: this host should not decide that for other sites.
  ...(isProduction ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
];

const nextConfig: NextConfig = {
  // The Docker image (Dockerfile) builds with NEXT_OUTPUT=standalone: a self-contained
  // server.js with only the node_modules it needs. Local builds keep `next start`.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // The e2e server (e2e/serve.sh) builds into .next-e2e, beside the dev server's .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Development only: let the dev server answer pages opened at 127.0.0.1 too (Next blocks its
  // dev resources for origins other than localhost, which leaves those pages without JavaScript).
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
