import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/app/login/login-form";
import { getCurrentUser } from "@/lib/current-user";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5">
          <p className="text-sm text-slate-500">Loading sign in...</p>
        </main>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}

async function LoginPageContent() {
  if (await getCurrentUser()) {
    redirect("/");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-[#102a43] text-lg font-bold text-white">
            E
          </span>
          <span>
            <span className="block text-sm font-bold tracking-wide text-slate-900">
              EIST
            </span>
            <span className="block text-xs tracking-wide text-slate-500">
              CLASSROOM
            </span>
          </span>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-7">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Sign in to your account
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Use the account details provided by your EIST administrator.
            </p>
          </div>
          <LoginForm />
          <p className="mt-6 border-t border-slate-100 pt-5 text-xs leading-5 text-slate-500">
            New accounts are provisioned by an administrator. Public
            self-registration is disabled.
          </p>
        </div>
        <p className="mt-6 text-center text-xs text-slate-400">
          Department of Educational Innovations in Science and Technology
        </p>
      </div>
    </main>
  );
}
