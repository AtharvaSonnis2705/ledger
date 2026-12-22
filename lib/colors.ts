const CLASS_COLOR: Record<string, string> = {
  fd: "var(--chart-1)",
  in_stock: "var(--chart-2)",
  mf: "var(--chart-5)",
  us: "var(--chart-4)",
  gold: "var(--chart-3)",
  cash: "var(--chart-6)",
};

export function classColor(k: string) {
  return CLASS_COLOR[k] ?? "var(--chart-6)";
}
