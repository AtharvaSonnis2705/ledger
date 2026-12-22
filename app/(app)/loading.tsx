// Shown while a page loads: the same shape as the real content, so nothing jumps.
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-[fade-up_200ms_ease-out_120ms_both]">
      <div className="skeleton h-4 w-32" />
      <div className="skeleton mt-4 h-12 w-72 max-w-full" />
      <div className="skeleton mt-4 h-4 w-48" />
      <div className="skeleton mt-8 h-[96px] w-full md:h-[132px]" />
      <div className="mt-14 grid gap-4 md:grid-cols-2">
        <div className="skeleton h-48" />
        <div className="skeleton h-48" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
