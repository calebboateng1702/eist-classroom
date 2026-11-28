import "dotenv/config";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured.");
}

function getBootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const firstName = process.env.BOOTSTRAP_ADMIN_FIRST_NAME?.trim();
  const lastName = process.env.BOOTSTRAP_ADMIN_LAST_NAME?.trim();

  if (
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !password ||
    password.length < 12 ||
    password.length > 128 ||
    !firstName ||
    !lastName
  ) {
    throw new Error(
      "Set a valid BOOTSTRAP_ADMIN_EMAIL, a 12-128 character BOOTSTRAP_ADMIN_PASSWORD, and both administrator names.",
    );
  }

  return { email, password, firstName, lastName };
}

const { email, password, firstName, lastName } = getBootstrapAdmin();

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

async function main() {
  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existingUser) {
    throw new Error(
      "An account with BOOTSTRAP_ADMIN_EMAIL already exists; refusing to change it.",
    );
  }

  const passwordHash = await hashPassword(password);
  const userId = randomUUID();

  await prisma.$transaction(async (transaction) => {
    const adminRole = await transaction.role.findUnique({
      where: { name: "ADMINISTRATOR" },
      select: {
        id: true,
        permissions: {
          select: {
            permission: {
              select: { name: true },
            },
          },
        },
      },
    });

    if (!adminRole?.permissions.some(({ permission }) => permission.name === "users.manage")) {
      throw new Error(
        "Administrator permissions are not seeded; run npm run db:seed first.",
      );
    }

    await transaction.user.create({
      data: {
        id: userId,
        email,
        firstName,
        lastName,
        emailVerified: true,
        status: "ACTIVE",
        userRoles: {
          create: {
            roleId: adminRole.id,
          },
        },
        accounts: {
          create: {
            id: randomUUID(),
            accountId: userId,
            providerId: "credential",
            password: passwordHash,
          },
        },
      },
      select: { id: true },
    });
  });

  console.log("Initial administrator account created.");
}

main().finally(async () => {
  await prisma.$disconnect();
});
