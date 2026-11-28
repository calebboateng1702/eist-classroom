import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ProfileForm, PasswordSettingsForm } from "@/app/settings/forms";
import { getCurrentUser } from "@/lib/current-user";
import { WorkspaceHeader } from "@/app/workspace-header";

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsLoading />}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return (
    <main className="workspace-page mx-auto min-h-screen max-w-3xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Account settings" />
      <section className="mt-7">
        <h1 className="text-xl font-semibold">Your account</h1>
        <p className="mt-1 text-sm text-slate-500">
          Signed in as {user.email}. Email changes require administrator support.
        </p>
        <div className="mt-5 space-y-5">
          <ProfileForm
            firstName={user.firstName}
            lastName={user.lastName}
            phone={user.phone}
          />
          <PasswordSettingsForm />
        </div>
      </section>
    </main>
  );
}

function SettingsLoading() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-64 animate-pulse rounded-xl bg-slate-100" />
    </main>
  );
}
