"use client";
// Shown on every page of the public demo: what this is, and when it disappears.
import { useEffect, useState } from "react";

export function DemoBanner({ expiresAt }: { expiresAt: number }) {
  // Starts empty so the server and the first client render match.
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const ms = expiresAt - Date.now();
      if (ms <= 0) window.location.href = "/unlock";
      else setLeft(Math.ceil(ms / 60_000));
    };
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return (
    <div data-demo-banner className="border-b border-rule bg-surface-2 px-4 py-2 text-[12px] leading-snug text-ink-2 md:px-8 xl:px-10">
      <span className="font-medium text-ink">Demo with made-up numbers.</span> Please don&apos;t enter real financial data.{" "}
      <span className="num whitespace-nowrap text-muted">{left === null ? "Deleted within the hour." : `Deleted in ${left} min.`}</span>
    </div>
  );
}
