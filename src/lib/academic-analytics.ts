export type AttendanceStatusCount = {
  status: string;
  count: number;
};

export type PercentageSummary = {
  count: number;
  average: number | null;
  invalidCount: number;
};

export type StudentPerformanceStatus =
  | "on_track"
  | "needs_attention"
  | "insufficient_data"
  | "review_data";

export function classifyStudentPerformance(
  average: number | null,
  threshold = 50,
): Exclude<StudentPerformanceStatus, "review_data"> {
  if (average === null) return "insufficient_data";
  return average >= threshold ? "on_track" : "needs_attention";
}

export function summarizePercentages(values: readonly number[]): PercentageSummary {
  const valid: number[] = [];
  let invalidCount = 0;
  for (const value of values) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      invalidCount++;
    } else {
      valid.push(value);
    }
  }
  return {
    count: valid.length,
    average:
      valid.length === 0
        ? null
        : Math.round(
            (valid.reduce((sum, value) => sum + value, 0) / valid.length) * 100,
          ) / 100,
    invalidCount,
  };
}

export function countAttendanceStatuses(
  statuses: readonly string[],
): AttendanceStatusCount[] {
  const counts = new Map<string, number>();
  for (const status of statuses) {
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((left, right) => left.status.localeCompare(right.status));
}

export function mergeAttendanceStatusCounts(
  groups: readonly (readonly AttendanceStatusCount[])[],
): AttendanceStatusCount[] {
  const counts = new Map<string, number>();
  for (const group of groups) {
    for (const { status, count } of group) {
      counts.set(status, (counts.get(status) ?? 0) + count);
    }
  }
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((left, right) => left.status.localeCompare(right.status));
}

export function averageSummaries(
  summaries: readonly PercentageSummary[],
): PercentageSummary {
  const count = summaries.reduce((total, item) => total + item.count, 0);
  const scoredTotal = summaries.reduce(
    (total, item) =>
      total + (item.average === null ? 0 : item.average * item.count),
    0,
  );
  return {
    count,
    average:
      count === 0
        ? null
        : Math.round((scoredTotal / count) * 100) / 100,
    invalidCount: summaries.reduce((total, item) => total + item.invalidCount, 0),
  };
}
