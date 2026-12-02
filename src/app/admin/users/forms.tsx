"use client";

import { useActionState } from "react";
import {
  provisionUser,
  updateUserStatus,
} from "@/app/admin/users/actions";
import { bulkProvisionStudents } from "@/app/admin/users/bulk-actions";
import { changePassword } from "@/app/admin/users/password-actions";

type ProgrammeOption = { id: string; code: string; name: string };
const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

export function ProvisionUserForm({
  programmes,
}: {
  programmes: ProgrammeOption[];
}) {
  const [state, formAction, isPending] = useActionState(provisionUser, {});
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="font-semibold">Provision an account</h2>
      <p className="mt-1 text-sm leading-5 text-slate-500">
        Verify the person’s identity and email address out of band before creating their active
        account. A random temporary password is shown once and must be changed
        at first sign-in.
      </p>
      <form action={formAction} className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          Email
          <input name="email" type="email" autoComplete="email" required maxLength={254} className={fieldClassName} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Role
          <select name="role" required defaultValue="STUDENT" className={fieldClassName}>
            <option value="STUDENT">Student</option>
            <option value="LECTURER">Lecturer</option>
            <option value="TEACHING_ASSISTANT">Teaching assistant</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          First name
          <input name="firstName" required maxLength={80} className={fieldClassName} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Last name
          <input name="lastName" required maxLength={80} className={fieldClassName} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Student number (required for students)
          <input name="studentNumber" maxLength={40} className={fieldClassName} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Programme (required for students)
          <select name="programmeId" defaultValue="" className={fieldClassName}>
            <option value="">Select a programme</option>
            {programmes.map((programme) => (
              <option key={programme.id} value={programme.id}>
                {programme.code} — {programme.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Staff number (optional)
          <input name="staffNumber" maxLength={40} className={fieldClassName} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Department (optional)
          <input name="department" maxLength={120} className={fieldClassName} />
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Designation (optional)
          <input name="designation" maxLength={120} className={fieldClassName} />
        </label>
        {state.error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">
            {state.error}
          </p>
        ) : null}
        {state.success ? (
          <div role="status" className="rounded-lg bg-emerald-50 px-3 py-3 text-sm text-emerald-900 sm:col-span-2">
            <p>{state.success}</p>
            {state.temporaryPassword ? (
              <p className="mt-2 break-all rounded bg-white px-3 py-2 font-mono text-sm select-all">
                {state.temporaryPassword}
              </p>
            ) : null}
          </div>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="w-fit rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60 sm:col-span-2"
        >
          {isPending ? "Creating account..." : "Create account"}
        </button>
      </form>
    </section>
  );
}

// Spreadsheet apps run cells that start with these characters as formulas.
function csvCell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, rows: string[][]) {
  const body = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function BulkProvisionStudentsForm({
  programmes,
}: {
  programmes: ProgrammeOption[];
}) {
  const [state, formAction, isPending] = useActionState(bulkProvisionStudents, {});
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="font-semibold">Import students from a CSV file</h2>
      <p className="mt-1 text-sm leading-5 text-slate-500">
        Create up to 100 student accounts at once. The file needs the columns email, firstName,
        lastName and studentNumber. If any row has a problem, nothing is imported. Verify each
        email address out of band first, as with single accounts.
      </p>
      <button
        type="button"
        onClick={() =>
          downloadCsv("student-import-template.csv", [
            ["email", "firstName", "lastName", "studentNumber"],
            ["ama.mensah@example.com", "Ama", "Mensah", "1234567"],
          ])
        }
        className="mt-3 text-sm font-semibold text-blue-800 hover:underline"
      >
        Download template
      </button>
      <form action={formAction} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          CSV file
          <input
            name="file"
            type="file"
            accept=".csv,text/csv"
            required
            className={fieldClassName}
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Programme (applies to every student in the file)
          <select name="programmeId" required defaultValue="" className={fieldClassName}>
            <option value="">Select a programme</option>
            {programmes.map((programme) => (
              <option key={programme.id} value={programme.id}>
                {programme.code} — {programme.name}
              </option>
            ))}
          </select>
        </label>
        {state.error ? (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">
            <p>{state.error}</p>
            {state.errors?.length ? (
              <ul className="mt-2 list-disc space-y-0.5 pl-5">
                {state.errors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {state.success && state.credentials ? (
          <div role="status" className="rounded-lg bg-emerald-50 px-3 py-3 text-sm text-emerald-900 sm:col-span-2">
            <p>{state.success}</p>
            <button
              type="button"
              onClick={() => {
                const credentials = state.credentials ?? [];
                downloadCsv("student-credentials.csv", [
                  ["email", "firstName", "lastName", "studentNumber", "temporaryPassword"],
                  ...credentials.map((row) => [
                    row.email,
                    row.firstName,
                    row.lastName,
                    row.studentNumber,
                    row.temporaryPassword,
                  ]),
                ]);
              }}
              className="mt-3 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white hover:bg-emerald-800"
            >
              Download credentials CSV
            </button>
            <p className="mt-2 text-xs">
              Deliver each password securely, then delete the file. Students must change their
              password at first sign-in.
            </p>
          </div>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="w-fit rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60 sm:col-span-2"
        >
          {isPending ? "Importing students..." : "Import students"}
        </button>
      </form>
    </section>
  );
}

export function ChangePasswordForm({
  isTemporary = false,
}: {
  isTemporary?: boolean;
}) {
  const [state, formAction, isPending] = useActionState(changePassword, {});
  return (
    <form action={formAction} className="mt-6 space-y-4">
      <label className="block text-sm font-medium text-slate-700">
        {isTemporary ? "Temporary password" : "Current password"}
        <input name="currentPassword" type="password" autoComplete="current-password" required className={fieldClassName} />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        New password
        <input name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required className={fieldClassName} />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Confirm new password
        <input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required className={fieldClassName} />
      </label>
      {state.error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      ) : null}
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
      >
        {isPending ? "Updating password..." : "Change password"}
      </button>
    </form>
  );
}

export function UserStatusForm({
  userId,
  status,
}: {
  userId: string;
  status: string;
}) {
  const [state, formAction, isPending] = useActionState(updateUserStatus, {});
  const nextStatus = status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
  return (
    <form action={formAction} className="flex flex-col items-start gap-1">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="status" value={nextStatus} />
      {state.error ? (
        <p role="alert" className="max-w-56 text-xs text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={isPending}
        className={`rounded-lg px-3 py-1.5 text-xs font-semibold disabled:cursor-wait disabled:opacity-60 ${
          nextStatus === "ACTIVE"
            ? "border border-emerald-300 text-emerald-800 hover:bg-emerald-50"
            : "border border-amber-300 text-amber-800 hover:bg-amber-50"
        }`}
      >
        {isPending
          ? "Updating..."
          : nextStatus === "ACTIVE"
            ? "Reactivate"
            : "Suspend"}
      </button>
    </form>
  );
}
