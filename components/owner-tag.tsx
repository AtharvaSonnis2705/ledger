"use client";
import { label } from "@/lib/people";
import type { OwnerFilter } from "@/lib/types";
import { useNames } from "./display";

export function OwnerTag({ owner, className = "" }: { owner: OwnerFilter; className?: string }) {
  const names = useNames();
  const tone = owner === "partner" ? "border-rule-strong bg-surface-2 text-ink-2" : "border-rule bg-transparent text-muted";
  return <span className={`inline-flex h-[20px] shrink-0 items-center whitespace-nowrap rounded-[5px] border px-1.5 text-[11px] font-medium leading-none ${tone} ${className}`}>{label(names, owner)}</span>;
}
