import { randomUUID } from "node:crypto";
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
 * existing `RateLimit` table under an `action:` key prefix, and the row is
 * locked while deciding so concurrent requests are counted correctly across
 * serverless instances.
 */
export async function checkRateLimit(
  name: string,
  subject: string,
  rule: RateLimitRule,
) {
  const key = `action:${name}:${subject}`;

  return prisma.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      INSERT INTO "RateLimit" ("id", "key", "count", "lastRequest")
      VALUES (${randomUUID()}, ${key}, 0, 0)
      ON CONFLICT ("key") DO NOTHING
    `;

    const rows = await transaction.$queryRaw<
      { count: number; lastRequest: bigint }[]
    >`
      SELECT "count", "lastRequest" FROM "RateLimit"
      WHERE "key" = ${key}
      FOR UPDATE
    `;

    const row = rows[0];
    const decision = evaluateWindow(
      row ? { count: row.count, windowStart: Number(row.lastRequest) } : null,
      Date.now(),
      rule,
    );

    if (decision.allowed) {
      await transaction.$executeRaw`
        UPDATE "RateLimit"
        SET "count" = ${decision.next.count},
            "lastRequest" = ${BigInt(decision.next.windowStart)}
        WHERE "key" = ${key}
      `;
    }

    return {
      allowed: decision.allowed,
      retryAfterSeconds: decision.retryAfterSeconds,
    };
  });
}
