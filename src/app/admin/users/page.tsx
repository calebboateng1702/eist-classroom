import { ArrowLeft, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  BulkProvisionStudentsForm,
  ProvisionUserForm,
  UserStatusForm,
} from "@/app/admin/users/forms";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function UserManagementPage() {
  return (
    <Suspense fallback={<UserManagementLoading />}>
      <UserManagementContent />
    </Suspense>
  );
}

async function UserManagementContent() {
  const actor = await getCurrentUser();
  if (!actor) {
    redirect("/login");
  }
  if (!actor.permissions.includes("users.manage")) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <h1 className="text-xl font-semibold">Access unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          You do not have permission to provision accounts.
        </p>
        <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-blue-800">
          Return to overview
        </Link>
      </main>
    );
  }

  const [programmes, users] = await Promise.all([
    prisma.programme.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
        mustChangePassword: true,
        createdAt: true,
        userRoles: {
          select: { role: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  return (
    <main className="min-h-screen bg-[#f5f7fa] px-5 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Overview
        </Link>
        <div className="mt-6 flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#102a43] text-white">
            <Users size={24} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-800">
              Administrator workspace
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              Account provisioning
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Create student, lecturer, and teaching-assistant accounts with
              their initial profiles. Verify identity before provisioning and
              deliver temporary credentials securely out of band.
            </p>
          </div>
        </div>

        <div className="mt-7">
          <ProvisionUserForm programmes={programmes} />
        </div>

        <div className="mt-7">
          <BulkProvisionStudentsForm programmes={programmes} />
        </div>

        <section className="mt-8">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h2 className="text-lg font-semibold">Recent accounts</h2>
              <p className="mt-1 text-sm text-slate-500">
                Temporary-password accounts must change their password before
                accessing any other workspace feature.
              </p>
            </div>
          </div>
          {users.length ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">User</th>
                      <th className="px-4 py-3 font-semibold">Role</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Provisioned</th>
                      <th className="px-4 py-3 font-semibold">Account access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((account) => (
                      <tr key={account.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium">
                            {account.firstName} {account.lastName}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">{account.email}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {account.userRoles.length
                            ? account.userRoles
                                .map(({ role }) => role.name.replaceAll("_", " "))
                                .join(", ")
                            : "No role"}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                            {account.mustChangePassword
                              ? "Password change required"
                              : account.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {formatDate(account.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          {account.userRoles.some(
                            ({ role }) => role.name === "ADMINISTRATOR",
                          ) ? (
                            <span className="text-xs text-slate-400">
                              Protected administrator
                            </span>
                          ) : (
                            <UserStatusForm
                              userId={account.id}
                              status={account.status}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {users.length === 100 ? (
                <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
                  Showing the 100 most recently created accounts.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
              No user accounts are available.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function UserManagementLoading() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-64 animate-pulse rounded-xl bg-slate-100" />
    </main>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}
