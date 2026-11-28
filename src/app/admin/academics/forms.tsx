"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionState } from "@/app/admin/academics/actions";

type AcademicAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

type AcademicFormProps = {
  title: string;
  description: string;
  action: AcademicAction;
  children: ReactNode;
};

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

export function AcademicForm({
  title,
  description,
  action,
  children,
}: AcademicFormProps) {
  const [state, formAction, isPending] = useActionState(action, {});

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-5">
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>
      </div>
      <form action={formAction} className="space-y-4">
        {children}
        {state.error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        ) : null}
        {state.success ? (
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            {state.success}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#174a7e] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#103b68] focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
      </form>
    </section>
  );
}

export function Field({
  label,
  name,
  type = "text",
  required = true,
  min,
  max,
  step,
  children,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  children?: ReactNode;
}) {
  const id = `academic-${name}`;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children ? (
        <select
          id={id}
          name={name}
          required={required}
          className={fieldClassName}
          defaultValue=""
        >
          <option value="" disabled>
            Select {label.toLowerCase()}
          </option>
          {children}
        </select>
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          required={required}
          min={min}
          max={max}
          step={step}
          className={fieldClassName}
        />
      )}
    </div>
  );
}

export function DateRangeFields() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Starts" name="startsAt" type="date" />
      <Field label="Ends" name="endsAt" type="date" />
    </div>
  );
}

export function DeleteMeetingSlot({
  slotId,
  action,
}: {
  slotId: string;
  action: AcademicAction;
}) {
  const [state, formAction, isPending] = useActionState(action, {});

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm("Remove this recurring course meeting?")) {
          event.preventDefault();
        }
      }}
      className="flex items-center gap-2"
    >
      <input type="hidden" name="id" value={slotId} />
      {state.error ? (
        <span role="alert" className="text-xs text-red-700">{state.error}</span>
      ) : null}
      {state.success ? (
        <span role="status" className="text-xs text-emerald-700">{state.success}</span>
      ) : (
        <button
          type="submit"
          disabled={isPending}
          className="rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
        >
          {isPending ? "Removing..." : "Remove"}
        </button>
      )}
    </form>
  );
}
