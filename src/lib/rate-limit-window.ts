export type RateLimitRule = {
  /** Maximum allowed requests inside one window. */
  limit: number;
  windowSeconds: number;
};

export type RateLimitRow = {
  count: number;
  /** Start of the current window, in epoch milliseconds (stored in `RateLimit.lastRequest`). */
  windowStart: number;
};

export type RateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds: number;
  next: RateLimitRow;
};

/**
 * Fixed-window decision. Pure so it can be unit tested without a database.
 * Rejected requests do not extend the window or increase the count.
 */
export function evaluateWindow(
  existing: RateLimitRow | null,
  nowMs: number,
  rule: RateLimitRule,
): RateLimitDecision {
  const windowMs = rule.windowSeconds * 1000;
  const windowOpen =
    existing !== null &&
    existing.windowStart > 0 &&
    nowMs >= existing.windowStart &&
    nowMs - existing.windowStart < windowMs;

  if (!windowOpen || existing === null) {
    return {
      allowed: true,
      retryAfterSeconds: 0,
      next: { count: 1, windowStart: nowMs },
    };
  }

  if (existing.count >= rule.limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.windowStart + windowMs - nowMs) / 1000),
      ),
      next: existing,
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    next: { count: existing.count + 1, windowStart: existing.windowStart },
  };
}
