import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, BookOpenCheck, GraduationCap, ShieldCheck } from "lucide-react";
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
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_top_left,_rgba(219,234,254,0.72),_transparent_44%),#f4f7fb] px-4 py-8 sm:px-6 lg:py-12">
      <div className="grid w-full max-w-6xl overflow-hidden rounded-[2rem] border border-white/80 bg-white/80 shadow-[0_32px_100px_-44px_rgba(16,42,67,0.42)] backdrop-blur-xl lg:min-h-[690px] lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#102a43] via-[#174a7e] to-[#0d2642] p-12 text-white lg:flex">
          <div
            aria-hidden="true"
            className="absolute -right-32 -top-32 size-[30rem] rounded-full border-[64px] border-white/[0.05]"
          />
          <div
            aria-hidden="true"
            className="absolute -bottom-40 -left-32 size-[28rem] rounded-full bg-blue-400/10 blur-3xl"
          />
          <div className="relative z-10 flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-white/15 bg-white/10 shadow-inner">
              <GraduationCap size={27} aria-hidden="true" />
            </span>
            <span>
              <span className="block text-sm font-bold tracking-[0.16em]">EIST</span>
              <span className="block text-[11px] tracking-[0.2em] text-blue-200">
                CLASSROOM
              </span>
            </span>
          </div>
          <div className="relative z-10 max-w-lg">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-blue-200">
              Learn, teach, grow
            </p>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
              Your classroom,
              <br />
              connected.
            </h1>
            <p className="mt-5 max-w-md text-base leading-7 text-blue-100/90">
              A shared space for courses, assessments, attendance, and the
              people who make learning happen.
            </p>
            <div className="mt-10 space-y-4">
              <div className="flex items-center gap-3 text-sm text-blue-50">
                <span className="flex size-9 items-center justify-center rounded-xl bg-white/10">
                  <BookOpenCheck size={18} aria-hidden="true" />
                </span>
                One workspace for your course activities
              </div>
              <div className="flex items-center gap-3 text-sm text-blue-50">
                <span className="flex size-9 items-center justify-center rounded-xl bg-white/10">
                  <ShieldCheck size={18} aria-hidden="true" />
                </span>
                Secure access managed by your department
              </div>
            </div>
          </div>
          <p className="relative z-10 text-xs leading-5 text-blue-200/80">
            Department of Educational Innovations in Science and Technology
          </p>
        </section>

        <section className="flex items-center justify-center px-6 py-10 sm:px-10 lg:px-14">
          <div className="w-full max-w-md">
            <div className="mb-9 flex items-center gap-3 lg:hidden">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#174a7e] to-[#102a43] text-white shadow-lg shadow-blue-950/15">
                <GraduationCap size={24} aria-hidden="true" />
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
            <div className="mb-8">
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#174a7e]">
                Welcome back
              </p>
              <h2 className="text-3xl font-semibold tracking-tight text-slate-900">
                Sign in to continue
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-500">
                Use the account details provided by your EIST administrator.
              </p>
            </div>
            <LoginForm />
            <div className="mt-8 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
              <p className="flex items-start gap-2 text-xs leading-5 text-slate-500">
                <ArrowRight
                  size={15}
                  className="mt-0.5 shrink-0 text-[#174a7e]"
                  aria-hidden="true"
                />
                New accounts are provisioned by an administrator. Public
                self-registration is disabled.
              </p>
            </div>
            <p className="mt-8 text-center text-xs text-slate-400 lg:hidden">
              Department of Educational Innovations in Science and Technology
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
