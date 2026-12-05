// Shown immediately while a page's data loads, so navigating never looks frozen.
export default function Loading() {
  return (
    <main
      className="workspace-page mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6"
      aria-busy="true"
    >
      <p role="status" className="sr-only">
        Loading…
      </p>
      <div className="animate-pulse space-y-6" aria-hidden="true">
        <div className="h-8 w-56 rounded-lg bg-slate-200/70" />
        <div className="h-4 w-80 max-w-full rounded bg-slate-200/60" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-32 rounded-2xl bg-slate-200/60" />
          ))}
        </div>
      </div>
    </main>
  );
}
