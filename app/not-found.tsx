import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="text-center">
        <p className="num text-[13px] font-medium text-muted">404</p>
        <h1 className="mt-2 text-[22px] font-semibold tracking-[-0.02em]">Nothing at this address</h1>
        <p className="mt-2 text-[14px] text-muted">It may have moved. Your data hasn&apos;t.</p>
        <Link href="/" className="mt-6 inline-flex h-9 items-center rounded-[9px] border border-rule-strong bg-surface px-3.5 text-[14px] font-medium hover:bg-surface-2">
          Back to overview
        </Link>
      </div>
    </main>
  );
}
