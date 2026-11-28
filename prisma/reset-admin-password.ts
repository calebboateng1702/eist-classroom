import "dotenv/config";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured.");
}

function getResetCredentials() {
  const email = process.env.RESET_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.RESET_ADMIN_PASSWORD;

  if (
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !password ||
    password.length < 12 ||
    password.length > 128
  ) {
    throw new Error(
      "Set a valid RESET_ADMIN_EMAIL and a 12-128 character RESET_ADMIN_PASSWORD.",
    );
  }

  return { email, password };
}

const { email, password } = getResetCredentials();

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main() {
  const user = await prisma.user.findFirst({
    where: {
      email,
      status: "ACTIVE",
      userRoles: { some: { role: { name: "ADMINISTRATOR" } } },
    },
    select: { id: true },
  });

  if (!user) {
    throw new Error("No active administrator account exists for that email.");
  }

  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (transaction) => {
    const credential = await transaction.account.findUnique({
      where: {
        providerId_accountId: {
          providerId: "credential",
          accountId: user.id,
        },
      },
      select: { id: true },
    });

    if (credential) {
      await transaction.account.update({
        where: { id: credential.id },
        data: { password: passwordHash },
      });
    } else {
      await transaction.account.create({
        data: {
          id: randomUUID(),
          accountId: user.id,
          providerId: "credential",
          userId: user.id,
          password: passwordHash,
        },
      });
    }

    await transaction.session.deleteMany({
      where: { userId: user.id },
    });

    await transaction.auditLog.create({
      data: {
        actorId: user.id,
        action: "ADMIN_PASSWORD_RESET",
        entityType: "User",
        entityId: user.id,
      },
    });
  });

  console.log("Administrator password reset. Existing sessions were revoked.");
}

main()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "Administrator password reset failed.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
