function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

export function WorkspaceHeaderSkeleton() {
  return (
    <div className="mb-8 flex h-10 items-center justify-between" aria-hidden="true">
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-lg" />
        <Skeleton className="h-4 w-36" />
      </div>
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-full" />
        <Skeleton className="size-9 rounded-full" />
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <main className="workspace-page" aria-busy="true">
      <p role="status" className="sr-only">Loading dashboard…</p>
      <WorkspaceHeaderSkeleton />
      <div className="mb-6 space-y-2" aria-hidden="true">
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="workspace-skeleton-card space-y-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-3 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)]" aria-hidden="true">
        <section className="workspace-skeleton-card space-y-5">
          <Skeleton className="h-5 w-40" />
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center gap-4 border-t border-[color:var(--line)] pt-4">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ))}
        </section>
        <section className="workspace-skeleton-card space-y-5">
          <Skeleton className="h-5 w-36" />
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="space-y-2 border-t border-[color:var(--line)] pt-4">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </section>
      </div>
    </main>
  );
}

export function PageSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <main className="workspace-page" aria-busy="true">
      <p role="status" className="sr-only">Loading page…</p>
      <WorkspaceHeaderSkeleton />
      <div className="mb-6 space-y-2" aria-hidden="true">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <section className="workspace-skeleton-card space-y-4" aria-hidden="true">
        <Skeleton className="h-5 w-40" />
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 border-t border-[color:var(--line)] pt-4">
            <Skeleton className="size-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        ))}
      </section>
    </main>
  );
}
