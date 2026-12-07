import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  const roles = await prisma.role.findMany({
    where: { name: "ADMINISTRATOR" },
    include: {
      permissions: {
        include: {
          permission: {
            select: { name: true },
          },
        },
      },
    },
  });

  for (const role of roles) {
    console.log("ROLE:", role.name);
    console.table(
      role.permissions.map(({ permission }) => ({
        permission: permission.name,
      }))
    );
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
