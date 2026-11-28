import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function getCurrentUser({
  allowPasswordChange = false,
}: {
  allowPasswordChange?: boolean;
} = {}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      status: true,
      mustChangePassword: true,
      userRoles: {
        select: {
          role: {
            select: {
              name: true,
              permissions: {
                select: {
                  permission: {
                    select: { name: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!user || user.status !== "ACTIVE") {
    return null;
  }
  if (user.mustChangePassword && !allowPasswordChange) {
    redirect("/change-password");
  }

  const roles = user.userRoles.map(({ role }) => role.name);
  const permissions = [
    ...new Set(
      user.userRoles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) => permission.name),
      ),
    ),
  ];

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    mustChangePassword: user.mustChangePassword,
    roles,
    permissions,
  };
}
