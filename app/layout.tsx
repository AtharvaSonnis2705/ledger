import type { Metadata, Viewport } from "next";
import { Geist, IBM_Plex_Mono } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

// next/font downloads these at build time and serves them from this app: no runtime calls to Google.
const sans = Geist({ variable: "--font-sans-face", subsets: ["latin"], display: "swap" });
const mono = IBM_Plex_Mono({ variable: "--font-mono-face", subsets: ["latin"], weight: ["400", "500"], display: "swap" });

export const metadata: Metadata = {
  title: "Ledger",
  description: "A private, encrypted investment tracker for two people.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf7" },
    { media: "(prefers-color-scheme: dark)", color: "#111110" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const hide = (await cookies()).get("ledger_hide")?.value === "1";
  return (
    <html lang="en-IN" className={`${sans.variable} ${mono.variable} ${hide ? "hide-amounts" : ""}`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
