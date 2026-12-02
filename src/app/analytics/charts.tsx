import type {
  AttendanceStatusCount,
  PercentageSummary,
  StudentPerformanceStatus,
} from "@/lib/academic-analytics";

export type AnalyticsChartMetric = {
  label: string;
  summary: PercentageSummary;
  color: string;
};

export type CoursePerformanceRow = {
  id: string;
  label: string;
  detail: string;
  metrics: AnalyticsChartMetric[];
};

const attendanceColors: Record<string, string> = {
  PRESENT: "#006b3f",
  LATE: "#d6ad2b",
  ABSENT: "#b42318",
  EXCUSED: "#2563eb",
  PENDING_VERIFICATION: "#8b5cf6",
  MANUAL_OVERRIDE: "#64748b",
};

const performanceStatusLabels: Record<StudentPerformanceStatus, string> = {
  on_track: "On track",
  needs_attention: "Needs attention",
  insufficient_data: "Insufficient data",
  review_data: "Review data",
};

const performanceStatusColors: Record<StudentPerformanceStatus, string> = {
  on_track: "#006b3f",
  needs_attention: "#b42318",
  insufficient_data: "#64748b",
  review_data: "#d6ad2b",
};

export function StudentPerformanceDistributionChart({
  counts,
  threshold,
}: {
  counts: { status: StudentPerformanceStatus; count: number }[];
  threshold: number;
}) {
  const total = counts.reduce((sum, item) => sum + item.count, 0);

  return (
    <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <figcaption>
        <h2 className="font-semibold text-slate-900">Student performance overview</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          On track means an average of {threshold}% or higher across valid recorded assessment scores.
        </p>
      </figcaption>
      {total ? (
        <>
          <div
            className="mt-5 flex h-5 overflow-hidden rounded-full bg-slate-100"
            role="img"
            aria-label={`${counts.map(({ status, count }) => `${performanceStatusLabels[status]}: ${count}`).join(", ")} across ${total} active students`}
          >
            {counts.filter(({ count }) => count > 0).map(({ status, count }) => (
              <span
                key={status}
                className="h-full"
                style={{
                  width: `${(count / total) * 100}%`,
                  backgroundColor: performanceStatusColors[status],
                }}
              />
            ))}
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {counts.map(({ status, count }) => (
              <li key={status} className="flex items-center gap-2 text-sm">
                <span
                  className="h-3 w-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: performanceStatusColors[status] }}
                  aria-hidden="true"
                />
                <span className="flex-1 text-slate-600">
                  {performanceStatusLabels[status]}
                </span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {count}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-slate-500">{total} active students in scope</p>
        </>
      ) : (
        <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          No active students are enrolled in the selected course offerings.
        </p>
      )}
    </figure>
  );
}

export function StudentScoreDistributionChart({ scores }: { scores: number[] }) {
  const bands = [
    { label: "0–49%", minimum: 0, maximum: 50 },
    { label: "50–59%", minimum: 50, maximum: 60 },
    { label: "60–69%", minimum: 60, maximum: 70 },
    { label: "70–79%", minimum: 70, maximum: 80 },
    { label: "80–89%", minimum: 80, maximum: 90 },
    { label: "90–100%", minimum: 90, maximum: 101 },
  ].map((band) => ({
    ...band,
    count: scores.filter(
      (score) => score >= band.minimum && score < band.maximum,
    ).length,
  }));
  const maxCount = Math.max(1, ...bands.map(({ count }) => count));
  const total = bands.reduce((sum, band) => sum + band.count, 0);

  return (
    <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <figcaption>
        <h2 className="font-semibold text-slate-900">Student score distribution</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Students grouped by their average of valid recorded assessment scores.
        </p>
      </figcaption>
      {total ? (
        <div
          className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-6"
          role="img"
          aria-label={`Score distribution across ${total} students: ${bands.map(({ label, count }) => `${label}, ${count}`).join("; ")}`}
        >
          {bands.map(({ label, count }) => (
            <div key={label} className="min-w-0 text-center">
              <div className="flex h-32 items-end justify-center border-b border-l border-slate-200 px-2">
                <div
                  className="w-full max-w-8 rounded-t-md bg-gradient-to-t from-blue-700 to-cyan-400 transition-[height]"
                  style={{ height: `${Math.max(count ? 6 : 0, (count / maxCount) * 100)}%` }}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2 text-[11px] font-medium text-slate-600">{label}</p>
              <p className="text-sm font-bold tabular-nums text-slate-900">{count}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          A complete score sample is not currently available.
        </p>
      )}
    </figure>
  );
}

export function AssessmentAverageChart({
  metrics,
}: {
  metrics: AnalyticsChartMetric[];
}) {
  return (
    <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <figcaption>
        <h2 className="font-semibold text-slate-900">Assessment averages</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Valid recorded scores only. Counts show the number of scores in each average.
        </p>
      </figcaption>
      <div className="mt-5 space-y-4">
        {metrics.map((metric) => (
          <div key={metric.label}>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-slate-700">{metric.label}</span>
              <span className="tabular-nums text-slate-600">
                {formatAverage(metric.summary)}{" "}
                <span className="text-xs text-slate-400">
                  · {metric.summary.count} scores
                </span>
              </span>
            </div>
            {metric.summary.average === null ? (
              <div className="h-2.5 rounded-full bg-slate-100" aria-hidden="true" />
            ) : (
              <div
                className="h-2.5 overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-label={`${metric.label} average`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={metric.summary.average}
                aria-valuetext={`${metric.summary.average.toFixed(1)} percent`}
              >
                <div
                  className="h-full rounded-full transition-[width]"
                  style={{
                    width: `${clampPercentage(metric.summary.average)}%`,
                    backgroundColor: metric.color,
                  }}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </figure>
  );
}

export function AttendanceDistributionChart({
  statuses,
}: {
  statuses: AttendanceStatusCount[];
}) {
  const total = statuses.reduce((sum, item) => sum + item.count, 0);

  return (
    <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <figcaption>
        <h2 className="font-semibold text-slate-900">Attendance distribution</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Recorded marks only; unmarked sessions are not treated as absences.
        </p>
      </figcaption>
      {total ? (
        <>
          <div
            className="mt-5 flex h-4 overflow-hidden rounded-full bg-slate-100"
            role="img"
            aria-label={`Distribution of ${total} recorded attendance marks`}
          >
            {statuses.map(({ status, count }) => (
              <span
                key={status}
                className="h-full"
                style={{
                  width: `${(count / total) * 100}%`,
                  backgroundColor: attendanceColors[status] ?? "#94a3b8",
                }}
              />
            ))}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {statuses.map(({ status, count }) => (
              <li key={status} className="flex items-center gap-2 text-xs">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{
                    backgroundColor: attendanceColors[status] ?? "#94a3b8",
                  }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-slate-600">
                  {formatLabel(status)}
                </span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {count}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-slate-500">{total} recorded marks</p>
        </>
      ) : (
        <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          No attendance marks are recorded yet.
        </p>
      )}
    </figure>
  );
}

export function CoursePerformanceChart({
  rows,
}: {
  rows: CoursePerformanceRow[];
}) {
  return (
    <section
      className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      aria-labelledby="course-performance-heading"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="course-performance-heading" className="font-semibold text-slate-900">
            Course performance comparison
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Each bar is a score average out of 100; the sample count is shown beside it.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          {rows[0]?.metrics.map((metric) => (
            <span key={metric.label} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: metric.color }}
                aria-hidden="true"
              />
              {metric.label}
            </span>
          ))}
        </div>
      </div>
      {rows.length ? (
        <ul className="mt-5 divide-y divide-slate-100">
          {rows.map((row) => (
            <li
              key={row.id}
              className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(12rem,0.8fr)_minmax(0,1.5fr)] md:items-center md:gap-6"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">
                  {row.label}
                </p>
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  {row.detail}
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
                {row.metrics.map((metric) => (
                  <div key={metric.label} className="min-w-0">
                    <div className="mb-1 flex justify-between gap-2 text-[11px] text-slate-500 sm:hidden">
                      <span>{metric.label}</span>
                      <span className="tabular-nums">
                        {formatAverage(metric.summary)}
                        {metric.summary.count ? ` (${metric.summary.count})` : ""}
                      </span>
                    </div>
                    <div className="hidden justify-between gap-2 text-[11px] text-slate-500 sm:flex">
                      <span className="truncate">{metric.label}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatAverage(metric.summary)}
                        {metric.summary.count ? ` (${metric.summary.count})` : ""}
                      </span>
                    </div>
                    <div
                      className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"
                      role="img"
                      aria-label={`${metric.label}: ${formatAverage(metric.summary)}, ${metric.summary.count} scores`}
                    >
                      {metric.summary.average !== null ? (
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${clampPercentage(metric.summary.average)}%`,
                            backgroundColor: metric.color,
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          No course data is available to compare.
        </p>
      )}
    </section>
  );
}

export function RecentScoresChart({
  results,
}: {
  results: {
    id: string;
    label: string;
    courseCode: string;
    percentage: number;
  }[];
}) {
  const visibleResults = results.slice(0, 8);

  return (
    <figure className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <figcaption>
        <h2 className="font-semibold text-slate-900">Recent visible results</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Latest 8 published or otherwise visible scores, shown as percentages.
        </p>
      </figcaption>
      {visibleResults.length ? (
        <ul className="mt-5 space-y-3">
          {visibleResults.map((result) => (
            <li key={result.id} className="grid grid-cols-[minmax(0,1fr)_3.25rem] items-center gap-3">
              <div className="min-w-0">
                <div className="mb-1 flex min-w-0 justify-between gap-3 text-xs">
                  <span className="truncate font-medium text-slate-700" title={result.label}>
                    {result.label}
                  </span>
                  <span className="shrink-0 text-slate-500">{result.courseCode}</span>
                </div>
                <div
                  className="h-2 overflow-hidden rounded-full bg-slate-100"
                  role="img"
                  aria-label={`${result.label}, ${result.courseCode}: ${result.percentage.toFixed(1)} percent`}
                >
                  <div
                    className="h-full rounded-full bg-[#006b3f]"
                    style={{ width: `${clampPercentage(result.percentage)}%` }}
                  />
                </div>
              </div>
              <span className="text-right text-sm font-semibold tabular-nums text-slate-800">
                {result.percentage.toFixed(1)}%
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
          No results are currently visible to you.
        </p>
      )}
    </figure>
  );
}

function clampPercentage(value: number) {
  return Math.min(100, Math.max(0, value));
}

function formatAverage(summary: PercentageSummary) {
  return summary.average === null ? "—" : `${summary.average.toFixed(1)}%`;
}

function formatLabel(value: string) {
  return value
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
}
