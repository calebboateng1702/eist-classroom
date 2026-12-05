import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BookOpenCheck, GraduationCap } from "lucide-react";
import { LoginForm } from "@/app/login/login-form";
import { getCurrentUser } from "@/lib/current-user";

type LoginPageProps = {
  searchParams: Promise<{ reason?: string | string[] }>;
};

export default function LoginPage(props: LoginPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#fbfaf5] px-5">
          <p className="text-sm text-slate-500">Loading sign in...</p>
        </main>
      }
    >
      <LoginPageContent {...props} />
    </Suspense>
  );
}

async function LoginPageContent({ searchParams }: LoginPageProps) {
  const { reason } = await searchParams;
  const notice =
    reason === "idle"
      ? "You were signed out after a period of inactivity. Sign in to continue."
      : reason === "session-ended"
        ? "You were signed out because this account was signed in elsewhere, or your session ended."
        : null;
  if (await getCurrentUser()) {
    redirect("/");
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_76%_10%,_rgba(244,231,184,0.4),_transparent_42%),#fbfaf5] px-4 py-8 sm:px-6 lg:py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-55 [background-image:radial-gradient(circle,_#e7e3d6_1.5px,_transparent_1.7px)] [background-size:27px_27px] [mask-image:linear-gradient(110deg,#000,transparent_43%,transparent_68%,#000)]"
      />
      <div className="relative grid w-full max-w-6xl overflow-hidden rounded-[1.25rem] border border-[#e7e2d4] bg-white shadow-[0_24px_70px_-38px_rgba(0,66,38,0.3)] md:min-h-[600px] md:grid-cols-2">
        <section className="relative flex min-h-[250px] flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#006b3f] to-[#004b2b] px-7 py-9 text-center sm:px-12 md:min-h-0 md:px-14">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(circle,_#e8c85b_1.3px,_transparent_1.6px)] [background-position:0_0] [background-size:24px_24px] [mask-image:linear-gradient(145deg,#000,transparent_70%)]"
          />
          <div className="relative z-10 flex size-[76px] items-center justify-center rounded-[1.6rem] border border-[#f2d879]/70 bg-[#fffdf5] text-[#006b3f] shadow-[0_12px_30px_-18px_rgba(0,35,20,0.55)]">
            <GraduationCap size={42} strokeWidth={1.7} aria-hidden="true" />
          </div>
          <div className="relative z-10 mt-6">
            <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#f2d879]">
              EIST
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-[1.7rem]">
              EIST Classroom
            </h1>
            <p className="mx-auto mt-4 max-w-md text-sm leading-6 text-emerald-50 sm:text-base sm:leading-7">
              A shared space for courses, assessments, attendance, and the
              people who make learning happen.
            </p>
          </div>
          <div className="relative z-10 mt-6 hidden items-center gap-2 text-xs font-medium text-[#f2d879] sm:flex md:mt-10">
            <BookOpenCheck size={15} aria-hidden="true" className="text-[#f2d879]" />
            Learn, teach, grow
          </div>
        </section>

        <section className="flex items-center justify-center px-6 py-10 sm:px-10 md:px-12 lg:px-14">
          <div className="w-full max-w-md">
            <div className="mb-8 text-center">
              <p className="mb-2 text-[1.35rem] font-bold tracking-tight text-[#006b3f]">
                Welcome back
              </p>
              <h2 className="text-sm font-normal text-slate-500 sm:text-base">
                Sign in to continue to your classroom
              </h2>
            </div>
            {notice ? (
              <p
                role="status"
                className="mb-5 rounded-lg bg-amber-50 px-3.5 py-3 text-sm text-amber-900"
              >
                {notice}
              </p>
            ) : null}
            <LoginForm />
            <p className="mt-8 text-center text-xs leading-5 text-slate-500">
              Accounts are provided by your EIST administrator. Public
              registration is unavailable.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
