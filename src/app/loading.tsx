import { WorkspaceHeaderSkeleton } from "@/components/ui/workspace-skeleton";

export default function Loading() {
  return (
    <main className="workspace-page" aria-busy="true">
      <p role="status" className="sr-only">Loading your workspace…</p>
      <WorkspaceHeaderSkeleton />
      <div className="mb-6 space-y-2" aria-hidden="true">
        <div className="skeleton h-8 w-56 max-w-full" />
        <div className="skeleton h-4 w-72 max-w-full" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="workspace-skeleton-card space-y-3">
            <div className="skeleton h-3 w-24" />
            <div className="skeleton h-8 w-16" />
            <div className="skeleton h-3 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)]" aria-hidden="true">
        <section className="workspace-skeleton-card space-y-5">
          <div className="skeleton h-5 w-40" />
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center gap-4 border-t border-[color:var(--line)] pt-4">
              <div className="skeleton size-10 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="skeleton h-4 w-2/3" />
                <div className="skeleton h-3 w-1/2" />
              </div>
            </div>
          ))}
        </section>
        <section className="workspace-skeleton-card space-y-5">
          <div className="skeleton h-5 w-36" />
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="space-y-2 border-t border-[color:var(--line)] pt-4">
              <div className="skeleton h-4 w-4/5" />
              <div className="skeleton h-3 w-full" />
              <div className="skeleton h-3 w-1/3" />
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}
