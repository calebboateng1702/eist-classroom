import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BookOpen, CalendarCheck, ClipboardCheck, GraduationCap } from "lucide-react";
import { LoginForm } from "@/app/login/login-form";
import { getCurrentUser } from "@/lib/current-user";

type LoginPageProps = {
  searchParams: Promise<{ reason?: string | string[] }>;
};

export default function LoginPage(props: LoginPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f3f5f2] px-5">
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
    <main className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="hidden flex-col justify-between bg-[#0e2a1c] p-12 text-white lg:flex xl:p-16">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-[#d6ad2b] text-[#3d3005]">
            <GraduationCap size={22} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="text-lg font-bold tracking-tight">EIST Classroom</span>
        </div>

        <div className="max-w-md">
          <h1 className="text-4xl font-bold leading-[1.15] tracking-tight xl:text-[2.6rem]">
            Everything for your classes, in one place.
          </h1>
          <ul className="mt-9 space-y-5 text-[0.95rem] leading-6 text-[#c4d6ca]">
            <li className="flex gap-4">
              <BookOpen size={20} className="mt-0.5 shrink-0 text-[#d6ad2b]" aria-hidden="true" />
              <span>
                <strong className="block font-semibold text-white">Courses and materials</strong>
                Notes, readings and discussions for every course you take or teach.
              </span>
            </li>
            <li className="flex gap-4">
              <ClipboardCheck size={20} className="mt-0.5 shrink-0 text-[#d6ad2b]" aria-hidden="true" />
              <span>
                <strong className="block font-semibold text-white">Assignments and assessments</strong>
                Timed quizzes, presentations and grading with clear deadlines.
              </span>
            </li>
            <li className="flex gap-4">
              <CalendarCheck size={20} className="mt-0.5 shrink-0 text-[#d6ad2b]" aria-hidden="true" />
              <span>
                <strong className="block font-semibold text-white">Attendance and timetable</strong>
                Your weekly schedule, check-ins and announcements together.
              </span>
            </li>
          </ul>
        </div>

        <p className="text-sm text-[#86a091]">
          EIST, KNUST
        </p>
      </section>

      <section className="flex items-center justify-center bg-[#f3f5f2] px-6 py-12 lg:bg-white">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex size-10 items-center justify-center rounded-lg bg-[#0e2a1c] text-[#d6ad2b]">
              <GraduationCap size={22} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="text-lg font-bold tracking-tight text-[#0e2a1c]">EIST Classroom</span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#14211a]">Sign in</h2>
          <p className="mt-1.5 text-sm text-[#5a6860]">
            Use the account your administrator created for you.
          </p>
          {notice ? (
            <p
              role="status"
              className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900"
            >
              {notice}
            </p>
          ) : null}
          <div className="mt-6">
            <LoginForm />
          </div>
          <p className="mt-8 text-xs leading-5 text-[#5a6860]">
            Public registration is unavailable. If you cannot sign in, contact your
            EIST administrator.
          </p>
        </div>
      </section>
    </main>
  );
}
