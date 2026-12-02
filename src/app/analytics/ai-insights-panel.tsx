"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import {
  generateAcademicInsights,
  type AiAnalyticsResult,
} from "@/app/analytics/actions";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
};

export function AiInsightsPanel({ offerings }: { offerings: OfferingOption[] }) {
  const [courseOfferingId, setCourseOfferingId] = useState("");
  const [result, setResult] = useState<AiAnalyticsResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  async function generate() {
    setResult(null);
    setIsLoading(true);
    const formData = new FormData();
    formData.set("courseOfferingId", courseOfferingId);
    try {
      setResult(await generateAcademicInsights(formData));
    } catch (error) {
      console.error("AI analytics request failed:", error);
      setResult({ error: "AI insights could not be generated. Please try again." });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section className="mt-7 rounded-2xl border border-violet-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
          <Sparkles size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">AI academic insights</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Get a descriptive summary of cohort performance, attendance patterns, and difficult
            quiz questions. Google Gemini receives only aggregated data and question excerpts for
            courses with at least 10 active learners; student names, IDs, answers, and individual
            scores are not sent.
          </p>
        </div>
      </div>
      {offerings.length ? (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <label className="sr-only" htmlFor="ai-analytics-offering">Course offering</label>
          <select
            id="ai-analytics-offering"
            value={courseOfferingId}
            onChange={(event) => {
              setCourseOfferingId(event.target.value);
              setResult(null);
            }}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
          >
            <option value="">Select a course offering</option>
            {offerings.map((offering) => (
              <option key={offering.id} value={offering.id}>
                {offering.course.code} — {offering.course.title} ({offering.academicClass.code})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={!courseOfferingId || isLoading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Sparkles size={16} aria-hidden="true" />
            {isLoading ? "Analyzing..." : "Generate insights"}
          </button>
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-500">No course offerings are available in your analytics scope.</p>
      )}
      {result?.error ? (
        <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {result.error}
        </p>
      ) : null}
      {result?.overview ? (
        <div role="status" className="mt-5 space-y-4">
          <div className="rounded-xl bg-violet-50 p-4">
            <h3 className="text-sm font-semibold text-violet-950">Cohort overview</h3>
            <p className="mt-1 text-sm leading-6 text-violet-950">{result.overview}</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {result.insights?.map((insight, index) => (
              <article key={`${index}-${insight.title}`} className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">{insight.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-700">{insight.finding}</p>
                <p className="mt-2 text-xs leading-5 text-slate-500">
                  <span className="font-semibold">Evidence: </span>{insight.evidence}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  <span className="font-semibold">Possible lecturer review: </span>{insight.suggestion}
                </p>
              </article>
            ))}
          </div>
          <p className="text-xs leading-5 text-slate-500">
            AI-generated, descriptive suggestions only. Review against the underlying charts and
            records; do not use as an automated grading or student decision.
          </p>
        </div>
      ) : null}
    </section>
  );
}
