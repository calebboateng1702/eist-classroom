import { randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  evaluateWindow,
  type RateLimitRule,
} from "@/lib/rate-limit-window";

export type { RateLimitRule };

export function rateLimitMessage(retryAfterSeconds: number) {
  return `Too many attempts. Try again in ${retryAfterSeconds} second${
    retryAfterSeconds === 1 ? "" : "s"
  }.`;
}

/**
 * Database-backed fixed-window limiter for server actions. Better Auth's own
 * limiter only covers /api/auth/*, so actions need this. Rows live in the
 * existing `RateLimit` table under an `action:` key prefix.
 *
 * The whole check-and-increment is ONE atomic SQL statement (one database
 * round trip, no transaction), so concurrent requests are still counted
 * correctly across serverless instances. A rejected request updates nothing,
 * so it neither extends the window nor raises the count.
 */
export async function checkRateLimit(
  name: string,
  subject: string,
  rule: RateLimitRule,
) {
  const key = `action:${name}:${subject}`;
  const nowMs = BigInt(Date.now());
  const windowMs = BigInt(rule.windowSeconds * 1000);
  const windowClosed = Prisma.sql`("RateLimit"."lastRequest" <= 0 OR ${nowMs}::bigint < "RateLimit"."lastRequest" OR ${nowMs}::bigint - "RateLimit"."lastRequest" >= ${windowMs}::bigint)`;

  const updated = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("id", "key", "count", "lastRequest")
    VALUES (${randomUUID()}, ${key}, 1, ${nowMs}::bigint)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN ${windowClosed} THEN 1 ELSE "RateLimit"."count" + 1 END,
      "lastRequest" = CASE WHEN ${windowClosed} THEN ${nowMs}::bigint ELSE "RateLimit"."lastRequest" END
    WHERE ${windowClosed} OR "RateLimit"."count" < ${rule.limit}::int
    RETURNING "count"
  `;

  if (updated.length > 0) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  // Rejected (rare): read the window only to tell the caller how long to wait.
  const rows = await prisma.$queryRaw<{ count: number; lastRequest: bigint }[]>`
    SELECT "count", "lastRequest" FROM "RateLimit" WHERE "key" = ${key}
  `;
  const row = rows[0];
  const decision = evaluateWindow(
    row ? { count: row.count, windowStart: Number(row.lastRequest) } : null,
    Date.now(),
    rule,
  );
  return {
    allowed: decision.allowed,
    retryAfterSeconds: decision.retryAfterSeconds,
  };
}
