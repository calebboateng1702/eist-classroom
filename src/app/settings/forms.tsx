"use client";

import { useActionState } from "react";
import { ChangePasswordForm } from "@/app/admin/users/forms";
import { updateProfile } from "@/app/settings/actions";

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

export function ProfileForm({
  firstName,
  lastName,
  phone,
}: {
  firstName: string;
  lastName: string;
  phone: string | null;
}) {
  const [state, formAction, isPending] = useActionState(updateProfile, {});
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="font-semibold">Profile information</h2>
      <p className="mt-1 text-sm text-slate-500">
        Your email address and academic identity are managed by an administrator.
      </p>
      <form action={formAction} className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          First name
          <input
            name="firstName"
            autoComplete="given-name"
            required
            maxLength={80}
            defaultValue={firstName}
            className={fieldClassName}
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Last name
          <input
            name="lastName"
            autoComplete="family-name"
            required
            maxLength={80}
            defaultValue={lastName}
            className={fieldClassName}
          />
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Phone (optional)
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={30}
            defaultValue={phone ?? ""}
            className={fieldClassName}
            placeholder="+233 20 123 4567"
          />
        </label>
        {state.error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">
            {state.error}
          </p>
        ) : null}
        {state.success ? (
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 sm:col-span-2">
            {state.success}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="w-fit rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60 sm:col-span-2"
        >
          {isPending ? "Saving..." : "Save profile"}
        </button>
      </form>
    </section>
  );
}

export function PasswordSettingsForm() {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="font-semibold">Change password</h2>
      <p className="mt-1 text-sm text-slate-500">
        Use your current password to set a new one. Other sessions are revoked.
      </p>
      <ChangePasswordForm />
    </section>
  );
}
