import Link from "next/link";
import { ForgotPasswordForm } from "@/app/login/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5 py-12">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Reset your password
          </h1>
          <p className="mb-7 mt-2 text-sm leading-6 text-slate-500">
            Enter the email address associated with your account. We’ll send a
            secure reset link if the account is eligible.
          </p>
          <ForgotPasswordForm />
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
