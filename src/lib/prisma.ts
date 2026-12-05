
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
    : 3;

function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString,
    // Three connections per server instance by default so independent queries
    // can overlap (the pooler on port 6543 handles this comfortably). Set
    // DATABASE_POOL_MAX=1 to restore the previous behaviour.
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
