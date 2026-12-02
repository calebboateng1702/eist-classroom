"use client";

import { BookOpen, LoaderCircle, Send, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  askCourseAssistant,
  type CourseAssistantCitation,
} from "@/app/assistant/actions";

type AssistantMessage = {
  role: "user" | "assistant";
  text: string;
  citations?: CourseAssistantCitation[];
};

type AssistantCourse = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};

type AssistantMaterial = {
  id: string;
  title: string;
  fileName: string;
};

export function AiCourseAssistant({
  courses,
  selectedCourseOfferingId,
  materials,
}: {
  courses: AssistantCourse[];
  selectedCourseOfferingId: string;
  materials: AssistantMaterial[];
}) {
  const router = useRouter();
  const [history, setHistory] = useState<AssistantMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const endOfMessagesRef = useRef<HTMLDivElement>(null);
  const selectedCourse = courses.find(({ id }) => id === selectedCourseOfferingId);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history, isPending]);

  if (!selectedCourse) return null;

  function submitQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (text.length < 5 || isPending || !materials.length) return;

    setError("");
    setQuestion("");
    setHistory((current) => [...current, { role: "user", text }]);
    const formData = new FormData();
    formData.set("courseOfferingId", selectedCourseOfferingId);
    formData.set("materialId", materialId);
    formData.set("question", text);
    formData.set(
      "history",
      JSON.stringify(
        history.slice(-6).map(({ role, text: message }) => ({ role, text: message })),
      ),
    );

    startTransition(() => {
      void (async () => {
        const result = await askCourseAssistant(formData);
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.answer) {
          setHistory((current) => [
            ...current,
            {
              role: "assistant",
              text: result.answer!,
              citations: result.citations ?? [],
            },
          ]);
        }
      })();
    });
  }

  return (
    <section className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="flex min-h-[34rem] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#f8faf7] px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#dcfce7] text-[#006b3f]">
              <Sparkles size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold text-slate-900">EIST AI Academic Assistant</h2>
              <p className="truncate text-xs text-slate-500">
                {selectedCourse.course.code} · {selectedCourse.course.title}
              </p>
            </div>
          </div>
          <label className="sr-only" htmlFor="assistant-course">Choose course</label>
          <select
            id="assistant-course"
            value={selectedCourseOfferingId}
            onChange={(event) =>
              router.push(`/assistant?course=${encodeURIComponent(event.target.value)}`)
            }
            className="max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.course.code} · {course.academicClass.code}
              </option>
            ))}
          </select>
        </header>

        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#f8faf7] px-4 py-5 sm:px-6"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label="Assistant conversation"
        >
          {!history.length ? (
            <div className="mx-auto mt-8 max-w-lg rounded-2xl border border-emerald-100 bg-white p-6 text-center shadow-sm">
              <BookOpen className="mx-auto text-[#006b3f]" size={28} aria-hidden="true" />
              <h3 className="mt-3 font-semibold text-slate-900">
                Ask about your course materials
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Answers are grounded in the uploaded course resources and include citations.
                If the material does not contain an answer, the assistant will say so.
              </p>
            </div>
          ) : null}
          {history.map((message, index) => (
            <article
              key={`${message.role}-${index}`}
              className={`max-w-[90%] rounded-2xl px-4 py-3 shadow-sm sm:max-w-[80%] ${
                message.role === "user"
                  ? "ml-auto bg-[#dcf8c6] text-slate-900"
                  : "mr-auto border border-slate-200 bg-white text-slate-800"
              }`}
            >
              <p className="whitespace-pre-wrap text-sm leading-6">{message.text}</p>
              {message.citations?.length ? (
                <div className="mt-3 border-t border-slate-200/80 pt-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Course sources
                  </p>
                  <ul className="mt-1 space-y-1">
                    {message.citations.map((citation, citationIndex) => (
                      <li
                        key={`${citation.title}-${citation.location}-${citationIndex}`}
                        className="text-xs text-[#006b3f]"
                      >
                        {citation.title} · {citation.location}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </article>
          ))}
          {isPending ? (
            <p className="mr-auto inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
              <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              Checking course materials…
            </p>
          ) : null}
          <div ref={endOfMessagesRef} />
        </div>

        <form onSubmit={submitQuestion} className="border-t border-slate-200 bg-white p-3 sm:p-4">
          {materials.length ? (
            <label className="mb-2 block text-xs font-medium text-slate-600">
              Reference material
              <select
                value={materialId}
                onChange={(event) => {
                  setMaterialId(event.target.value);
                  setHistory([]);
                  setError("");
                }}
                className="ml-2 max-w-[75%] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="">Search recent course resources</option>
                {materials.map((material) => (
                  <option key={material.id} value={material.id}>
                    {material.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="mb-2 text-sm text-amber-800">
              No readable uploads are available for this course.{" "}
              <Link href="/materials" className="font-semibold underline">
                Open learning materials
              </Link>
            </p>
          )}
          <div className="flex items-end gap-2">
            <label className="sr-only" htmlFor="assistant-question">Ask a course question</label>
            <textarea
              id="assistant-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              maxLength={2000}
              rows={2}
              placeholder="Ask a question about your course..."
              disabled={!materials.length || isPending}
              className="min-h-12 flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#006b3f] focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={!materials.length || isPending || question.trim().length < 5}
              aria-label="Ask the assistant"
              className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#006b3f] text-white transition hover:bg-[#005531] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPending ? (
                <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <Send size={18} aria-hidden="true" />
              )}
            </button>
          </div>
          {error ? <p role="alert" className="mt-2 text-sm text-red-700">{error}</p> : null}
          <p className="mt-2 text-[11px] leading-5 text-slate-500">
            Relevant excerpts, your question, and recent chat turns are sent to Google Gemini.
            Do not include personal or sensitive student information.
          </p>
        </form>
      </div>

      <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Course context</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {selectedCourse.academicClass.code} · {selectedCourse.academicYear.code} ·{" "}
          {selectedCourse.semester.name}
        </p>
        <p className="mt-4 text-xs leading-5 text-slate-500">
          Only uploaded PDF, TXT, Word, and PowerPoint materials are used. External links,
          spreadsheets, and content from other courses are excluded. Review important answers
          with your lecturer.
        </p>
      </aside>
    </section>
  );
}
