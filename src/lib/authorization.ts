import { getCurrentUser } from "@/lib/current-user";

export class AuthorizationError extends Error {
  constructor(public readonly status: 401 | 403) {
    super(status === 401 ? "Authentication is required." : "Permission denied.");
    this.name = "AuthorizationError";
  }
}

export async function requirePermission(permission: string) {
  const user = await getCurrentUser();

  if (!user) {
    throw new AuthorizationError(401);
  }

  if (!user.permissions.includes(permission)) {
    throw new AuthorizationError(403);
  }

  return user;
}
