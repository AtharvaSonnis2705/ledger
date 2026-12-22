// First line of defence, for the local app and the public demo:
//  1. Host allowlist: blocks DNS-rebinding (a malicious site pointing its domain at 127.0.0.1).
//  2. Origin check on writes: blocks cross-site form posts.
//  3. Strict Content-Security-Policy with a per-request nonce: no third-party code can run.
//  (Session checks happen on the server, in every page, action and route.)
import { NextResponse, type NextRequest } from "next/server";

const DEMO = process.env.LEDGER_MODE === "demo";
// 4777 = the app, 4778 = design testing, 4779 = end-to-end tests
const LOCAL_HOSTS = ["4777", "4778", "4779"].flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`]);
const PUBLIC_HOSTS = (process.env.LEDGER_PUBLIC_HOST ?? process.env.RAILWAY_PUBLIC_DOMAIN ?? "").split(",").map((h) => h.trim()).filter(Boolean);
// The public demo answers only to its own host names; the local app only to loopback.
const ALLOWED_HOSTS = new Set(DEMO ? PUBLIC_HOSTS : LOCAL_HOSTS);

export function middleware(req: NextRequest) {
  // Hosting platforms probe this with their own Host header. It returns a constant "ok".
  if (req.nextUrl.pathname === "/api/health") return NextResponse.next();

  const host = req.headers.get("host") ?? "";
  if (!ALLOWED_HOSTS.has(host)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    let originHost = "";
    try {
      originHost = origin ? new URL(origin).host : "";
    } catch {
      originHost = "";
    }
    if (!ALLOWED_HOSTS.has(originHost)) return new NextResponse("Forbidden", { status: 403 });
  }

  // Locked / no session: each page's server-side check (pageLedger) redirects to /unlock. It's not done here because Next rewrites middleware redirects from 127.0.0.1 to
  // localhost, a different cookie origin.

  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== "production";
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self'`,
    `connect-src 'self'${dev ? " ws://127.0.0.1:* ws://localhost:*" : ""}`,
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("Cache-Control", "no-store");
  if (DEMO) res.headers.set("Strict-Transport-Security", "max-age=31536000");
  return res;
}

export const config = {
  runtime: "nodejs", // reads the allowed hosts when the server starts, not when it is built
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|demo/).*)" }],
};
