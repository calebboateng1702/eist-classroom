import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ChangePasswordForm } from "@/app/admin/users/forms";
import { getCurrentUser } from "@/lib/current-user";

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={<PasswordPageLoading />}>
      <ChangePasswordContent />
    </Suspense>
  );
}

async function ChangePasswordContent() {
  const user = await getCurrentUser({ allowPasswordChange: true });
  if (!user) {
    redirect("/login");
  }
  if (!user.mustChangePassword) {
    redirect("/");
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">
          Account security
        </p>
        <h1 className="mt-2 text-2xl font-semibold">Set your password</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          This account uses a temporary password. Create a private password
          before continuing to the classroom.
        </p>
        <ChangePasswordForm isTemporary />
      </section>
    </main>
  );
}

function PasswordPageLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
      <p className="text-sm text-slate-500">Loading account security...</p>
    </main>
  );
}
