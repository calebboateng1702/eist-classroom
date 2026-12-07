import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  const roles = await prisma.role.findMany({
    select: {
      name: true,
      description: true,
    },
    orderBy: { name: "asc" },
  });

  console.table(roles);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
