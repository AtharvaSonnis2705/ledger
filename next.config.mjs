// Plain JavaScript on purpose: with next.config.ts, "next start" needs TypeScript installed.
/** @type {import("next").NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Lets the end-to-end test server build into its own folder next to a running dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  devIndicators: false,
  serverExternalPackages: ["better-sqlite3-multiple-ciphers", "node-notifier", "node-cron", "yahoo-finance2"],
  experimental: {
    // The demo takes small imports only.
    serverActions: { bodySizeLimit: process.env.LEDGER_MODE === "demo" ? "1mb" : "10mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
