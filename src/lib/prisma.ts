
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured.");
}

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

const configuredPool = Number.parseInt(process.env.DATABASE_POOL_MAX ?? "", 10);
const poolSize =
  Number.isInteger(configuredPool) && configuredPool >= 1 && configuredPool <= 10
    ? configuredPool
    : 1;

function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString,
    // One connection per serverless instance by default. Raise it (for example
    // to 3) when the database pooler allows, so parallel queries can overlap.
    max: poolSize,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
  });

  return new PrismaClient({
    adapter,
    transactionOptions: {
      maxWait: 10_000,
      timeout: 20_000,
    },
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
