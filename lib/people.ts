// The two people a ledger tracks. Their names are editable in Settings.
import type { Owner, OwnerFilter } from "./types";

export type Names = Record<Owner, string>;
export const DEFAULT_NAMES: Names = { me: "Me", partner: "Partner" };
export const MAX_NAME = 12;

export function cleanName(v: unknown, fallback: string): string {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : "";
  return s || fallback;
}

export function label(names: Names, o: OwnerFilter): string {
  return o === "family" ? "Family" : names[o];
}

/** "Me" → "Your", "Asha" → "Asha's". */
export function possessive(name: string): string {
  return name.toLowerCase() === "me" ? "Your" : `${name}'s`;
}
