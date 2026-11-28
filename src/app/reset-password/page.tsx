import Link from "next/link";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/app/reset-password/reset-password-form";

type ResetPasswordPageProps = {
  searchParams: Promise<{ token?: string | string[] }>;
};

export default function ResetPasswordPage(props: ResetPasswordPageProps) {
  return (
    <Suspense fallback={<ResetPasswordLoading />}>
      <ResetPasswordContent {...props} />
    </Suspense>
  );
}

async function ResetPasswordContent({
  searchParams,
}: ResetPasswordPageProps) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5 py-12">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Choose a new password
          </h1>
          <p className="mb-7 mt-2 text-sm leading-6 text-slate-500">
            Use at least 12 characters. Resetting your password signs out your
            other active sessions.
          </p>
          <ResetPasswordForm token={token} />
        </div>
        <p className="mt-6 text-center text-xs text-slate-400">
          <Link href="/login" className="hover:text-slate-600">
            EIST CLASSROOM
          </Link>
        </p>
      </div>
    </main>
  );
}

function ResetPasswordLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5 py-12">
      <p className="text-sm text-slate-500">Loading password reset...</p>
    </main>
  );
}
