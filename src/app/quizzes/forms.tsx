"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, LoaderCircle, Sparkles } from "lucide-react";
import {
  createQuiz,
  generateQuizQuestions,
  gradeShortAnswer,
  publishQuiz,
  reviewProctoringSnapshot,
  startQuiz,
  submitQuizAnswer,
  type QuizActionState,
  type QuizQuestionDraft,
} from "@/app/quizzes/actions";
import {
  parseQuizQuestionsFromText,
  type ImportedQuizQuestion,
} from "@/lib/quiz-pdf-import";
import { MAX_VIDEO_ANSWER_SECONDS } from "@/lib/quiz-media-constants";
import { VideoAnswerRecorder } from "@/app/quizzes/video-answer-recorder";

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};
type MaterialOption = {
  id: string;
  title: string;
  fileName: string | null;
  courseOfferingId: string;
};

type DraftOption = { text: string; isCorrect: boolean };
type DraftQuestion = {
  prompt: string;
  type:
    | "MULTIPLE_CHOICE"
    | "TRUE_FALSE"
    | "MULTIPLE_SELECT"
    | "SHORT_ANSWER"
    | "VIDEO_ANSWER";
  points: number;
  timeLimitSeconds: number;
  answerGuide: string;
  options: DraftOption[];
};

function newQuestion(): DraftQuestion {
  return {
    prompt: "",
    type: "MULTIPLE_CHOICE",
    points: 1,
    timeLimitSeconds: 60,
    answerGuide: "",
    options: [
      { text: "", isCorrect: false },
      { text: "", isCorrect: false },
    ],
  };
}

function QuizPdfImport({
  onImport,
}: {
  onImport: (questions: ImportedQuizQuestion[]) => number;
}) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function importPdf(file: File) {
    setError("");
    setStatus("");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Choose a PDF file.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("This PDF is larger than 20 MB. Choose a smaller file.");
      return;
    }

    setIsProcessing(true);
    let destroyPdf: (() => Promise<void>) | undefined;
    let terminateOcr: (() => Promise<unknown>) | undefined;
    try {
      setStatus("Opening PDF…");
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc =
        `/ocr-assets/pdfjs/${pdfjs.version}/pdf.worker.min.mjs`;
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
      });
      destroyPdf = () => loadingTask.destroy();
      const pdf = await loadingTask.promise;
      if (pdf.numPages > 50) {
        throw new Error("This PDF has more than 50 pages. Split it into smaller files first.");
      }

      const pageTexts: string[] = [];
      const scannedPages: Array<{ pageNumber: number; canvas: HTMLCanvasElement }> = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        setStatus(`Reading PDF page ${pageNumber} of ${pdf.numPages}…`);
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const items = content.items.flatMap((item) =>
          "str" in item && item.str.trim()
            ? [{ text: item.str, x: item.transform[4], y: item.transform[5] }]
            : [],
        );
        const lines: Array<{ y: number; segments: Array<{ x: number; text: string }> }> = [];
        for (const item of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
          let line = lines.find(({ y }) => Math.abs(y - item.y) < 2);
          if (!line) {
            line = { y: item.y, segments: [] };
            lines.push(line);
          }
          line.segments.push({ x: item.x, text: item.text });
        }
        const text = lines
          .sort((a, b) => b.y - a.y)
          .map(({ segments }) =>
            segments
              .sort((a, b) => a.x - b.x)
              .map(({ text: segment }) => segment)
              .join(" "),
          )
          .join("\n");
        pageTexts.push(text);

        if (text.replace(/\s/g, "").length < 100) {
          const baseViewport = page.getViewport({ scale: 1 });
          const scale = Math.min(
            1.5,
            2048 / Math.max(baseViewport.width, baseViewport.height),
          );
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Your browser could not prepare a page for OCR.");
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          scannedPages.push({ pageNumber, canvas });
        }
      }

      if (scannedPages.length) {
        setStatus(`Preparing OCR for ${scannedPages.length} scanned page(s)…`);
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker("eng", undefined, {
          workerPath: "/ocr-assets/tesseract/7.0.0/worker.min.js",
          langPath: "/ocr-assets/tesseract/1.0.0/4.0.0_best_int",
          corePath: "/ocr-assets/tesseract/7.0.0/core",
          gzip: true,
          logger: ({ status: workerStatus, progress }) => {
            const progressText = workerStatus.toLowerCase().includes("recogn")
              ? ` (${Math.round(progress * 100)}%)`
              : "";
            setStatus(`Reading scanned pages with OCR${progressText}…`);
          },
        });
        terminateOcr = () => worker.terminate();
        for (const [index, scannedPage] of scannedPages.entries()) {
          setStatus(
            `Recognizing scanned page ${index + 1} of ${scannedPages.length}…`,
          );
          const result = await worker.recognize(scannedPage.canvas);
          pageTexts[scannedPage.pageNumber - 1] = result.data.text;
          scannedPage.canvas.width = 0;
          scannedPage.canvas.height = 0;
        }
      }

      const result = parseQuizQuestionsFromText(pageTexts.join("\n"));
      if (!result.questions.length) {
        throw new Error(
          "No questions were recognized. Use numbered questions with A–H options, then try again.",
        );
      }
      const addedCount = onImport(result.questions);
      if (addedCount === 0) {
        throw new Error("The quiz already has 30 questions. Remove some before importing more.");
      }
      const skippedMessage = result.skippedQuestionCount
        ? ` ${result.skippedQuestionCount} incomplete question(s) were skipped.`
        : "";
      const answerMessage = result.unansweredQuestionCount
        ? ` Check the correct answer for ${result.unansweredQuestionCount} question(s).`
        : " Review the detected correct answers.";
      const limitMessage =
        addedCount < result.questions.length
          ? ` ${result.questions.length - addedCount} question(s) were not added because a quiz supports up to 30.`
          : "";
      setStatus(
        `Added ${addedCount} question(s) to the editor.${skippedMessage}${limitMessage}${answerMessage}`,
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The PDF could not be read. Check the file and try again.",
      );
      setStatus("");
    } finally {
      await terminateOcr?.();
      await destroyPdf?.();
      setIsProcessing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-[#006b3f] shadow-sm">
          <FileUp size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900">Import questions from PDF</h3>
          <p className="mt-1 text-xs leading-5 text-slate-600">
            Read selectable text and use in-browser OCR for scanned pages. Supports numbered
            questions with A–H answer options and inline correct-answer marks such as *, ✓, or
            “correct”.
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Your PDF stays in this browser; it is not uploaded. OCR downloads its English model
            from a CDN. Review and correct every imported question before saving.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              aria-label="Choose a quiz PDF"
              disabled={isProcessing}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importPdf(file);
              }}
              className="block w-full max-w-sm text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#006b3f] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-[#005531] disabled:opacity-60"
            />
            {isProcessing ? (
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#006b3f]" aria-live="polite">
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                {status}
              </span>
            ) : null}
          </div>
          {status && !isProcessing ? (
            <p role="status" className="mt-3 text-xs font-medium text-emerald-800">
              {status}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mt-3 text-xs font-medium text-red-700">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function CreateQuizForm({
  offerings,
  materials,
}: {
  offerings: OfferingOption[];
  materials: MaterialOption[];
}) {
  const [state, formAction, isPending] = useActionState(createQuiz, {});
  const [questions, setQuestions] = useState<DraftQuestion[]>([newQuestion()]);
  const questionsRef = useRef(questions);
  const [selectedOfferingId, setSelectedOfferingId] = useState("");
  const [topic, setTopic] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [questionCount, setQuestionCount] = useState(5);
  const [difficulty, setDifficulty] = useState("intermediate");
  const [includeTheory, setIncludeTheory] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [generationStatus, setGenerationStatus] = useState("");
  const [hasAiGeneratedQuestions, setHasAiGeneratedQuestions] = useState(false);
  const [reviewedAiQuestions, setReviewedAiQuestions] = useState(false);

  useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);

  function addImportedQuestions(imported: ImportedQuizQuestion[]) {
    return addQuestions(imported.map((item) => ({ ...item, answerGuide: "" })));
  }

  function addQuestions(additionsFromSource: DraftQuestion[]) {
    const currentQuestions = questionsRef.current;
    const hasOnlyEmptyQuestion =
      currentQuestions.length === 1 &&
      !currentQuestions[0].prompt.trim() &&
      currentQuestions[0].options.every((option) => !option.text.trim());
    const existing = hasOnlyEmptyQuestion ? [] : currentQuestions;
    const additions = additionsFromSource.slice(0, Math.max(0, 30 - existing.length));
    const nextQuestions = [...existing, ...additions];
    questionsRef.current = nextQuestions;
    setQuestions(nextQuestions);
    if (hasAiGeneratedQuestions) setReviewedAiQuestions(false);
    return additions.length;
  }

  function updateQuestion(
    index: number,
    update: (question: DraftQuestion) => DraftQuestion,
  ) {
    if (hasAiGeneratedQuestions) setReviewedAiQuestions(false);
    setQuestions((current) =>
      current.map((question, currentIndex) =>
        currentIndex === index ? update(question) : question,
      ),
    );
  }

  async function generateQuestions() {
    setGenerationError("");
    setGenerationStatus("");
    setIsGenerating(true);
    try {
      const formData = new FormData();
      formData.set("courseOfferingId", selectedOfferingId);
      formData.set("topic", topic);
      formData.set("sourceText", sourceText);
      formData.set("materialId", materialId);
      formData.set("questionCount", String(questionCount));
      formData.set("difficulty", difficulty);
      if (includeTheory) formData.set("includeTheory", "on");
      const result = await generateQuizQuestions(formData);
      if (result.error || !result.questions?.length) {
        setGenerationError(result.error ?? "No questions were generated.");
        return;
      }

      const mapped: DraftQuestion[] = result.questions.map((question: QuizQuestionDraft) => ({
        ...question,
      }));
      const addedCount = addQuestions(mapped);
      if (!addedCount) {
        setGenerationError("This quiz already has 30 questions. Remove some before generating more.");
        return;
      }
      setHasAiGeneratedQuestions(true);
      setReviewedAiQuestions(false);
      const source = result.sourceTitle ? ` from ${result.sourceTitle}` : "";
      setGenerationStatus(
        `Added ${addedCount} AI-generated question(s)${source}. Review every question, answer key, and marking guide before saving.`,
      );
    } catch (error) {
      console.error("Quiz question generation failed:", error);
      setGenerationError("Question generation failed. Please try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  function updateOption(
    questionIndex: number,
    optionIndex: number,
    update: (option: DraftOption) => DraftOption,
  ) {
    updateQuestion(questionIndex, (question) => ({
      ...question,
      options: question.options.map((option, currentIndex) =>
        currentIndex === optionIndex ? update(option) : option,
      ),
    }));
  }

  const questionPayload = questions.map((question) => ({
    ...question,
    options: question.options.filter((option) => option.text.trim()),
  }));

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-5">
        <h2 className="font-semibold">Create a sequential quiz</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          Students see one timed question at a time. Choice answers are scored
          automatically; written and video answers are graded by a lecturer.
          Correct options and marking guides are never sent during an attempt.
        </p>
      </div>
      {offerings.length ? (
        <form action={formAction} className="space-y-5">
          <label className="block text-sm font-medium text-slate-700">
            Course offering
            <select
              name="courseOfferingId"
              required
              value={selectedOfferingId}
              onChange={(event) => {
                setSelectedOfferingId(event.target.value);
                setMaterialId("");
              }}
              className={fieldClassName}
            >
              <option value="" disabled>
                Select a course offering
              </option>
              {offerings.map((offering) => (
                <option key={offering.id} value={offering.id}>
                  {offering.course.code} — {offering.academicClass.code},{" "}
                  {offering.academicYear.code}, {offering.semester.name}
                </option>
              ))}
            </select>
          </label>
          <section className="space-y-4 rounded-xl border border-violet-200 bg-violet-50/60 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-violet-700 shadow-sm">
                <Sparkles size={19} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Generate a quiz draft with AI</h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Google Gemini receives your topic, notes, and/or selected course-material excerpts.
                  Do not include personal student information. Generated questions are drafts and must
                  be checked by you before saving.
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700">
                Topic
                <input
                  value={topic}
                  onChange={(event) => setTopic(event.target.value)}
                  maxLength={500}
                  placeholder="e.g. Cell structure"
                  className={fieldClassName}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Uploaded course material
                <select
                  value={materialId}
                  onChange={(event) => setMaterialId(event.target.value)}
                  className={fieldClassName}
                >
                  <option value="">No uploaded material</option>
                  {materials
                    .filter((material) => material.courseOfferingId === selectedOfferingId)
                    .map((material) => (
                      <option key={material.id} value={material.id}>
                        {material.title} ({material.fileName})
                      </option>
                    ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
                Lecturer notes (optional)
                <textarea
                  value={sourceText}
                  onChange={(event) => setSourceText(event.target.value)}
                  maxLength={10000}
                  rows={3}
                  placeholder="Paste relevant notes to guide the questions"
                  className={fieldClassName}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Number of questions
                <select
                  value={questionCount}
                  onChange={(event) => setQuestionCount(Number(event.target.value))}
                  className={fieldClassName}
                >
                  {[3, 5, 8, 10, 15].map((count) => (
                    <option key={count} value={count}>{count}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Difficulty
                <select
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value)}
                  className={fieldClassName}
                >
                  <option value="introductory">Introductory</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="challenging">Challenging</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={includeTheory}
                  onChange={(event) => setIncludeTheory(event.target.checked)}
                  className="accent-violet-700"
                />
                Include theory questions for manual lecturer grading
              </label>
            </div>
            <button
              type="button"
              onClick={() => void generateQuestions()}
              disabled={isGenerating || isPending || !selectedOfferingId}
              className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isGenerating ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
              {isGenerating ? "Generating..." : "Generate draft questions"}
            </button>
            {generationError ? <p role="alert" className="text-sm text-red-700">{generationError}</p> : null}
            {generationStatus ? <p role="status" className="text-sm text-emerald-800">{generationStatus}</p> : null}
          </section>
          <label className="block text-sm font-medium text-slate-700">
            Quiz title
            <input
              name="title"
              required
              minLength={2}
              maxLength={160}
              className={fieldClassName}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Instructions
            <textarea name="instructions" maxLength={5000} rows={3} className={fieldClassName} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Opens (Ghana time, GMT)
              <input name="availableFrom" type="datetime-local" className={fieldClassName} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Closes (Ghana time, GMT)
              <input name="availableUntil" type="datetime-local" className={fieldClassName} />
            </label>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="randomiseQuestions"
                className="accent-[#006b3f]"
              />
              Randomise question order
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="showFinalScore"
                defaultChecked
                className="accent-[#006b3f]"
              />
              Show final score to students
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="publishNow"
                className="accent-[#006b3f]"
              />
              Publish immediately
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="webcamProctoringEnabled"
                className="accent-[#006b3f]"
              />
              Offer optional webcam snapshots
            </label>
          </div>
          <p className="text-xs leading-5 text-slate-500">
            When enabled, students choose whether to consent. If they do, still
            images are sent to Google Gemini every 15 seconds and retained for
            30 days after the attempt is completed. Only authorized course
            staff can review them; flags are advisory and never affect grades
            automatically.
          </p>

          <QuizPdfImport onImport={addImportedQuestions} />

          <input
            type="hidden"
            name="questions"
            value={JSON.stringify(questionPayload)}
          />
          {hasAiGeneratedQuestions ? (
            <input type="hidden" name="containsAiGeneratedQuestions" value="on" />
          ) : null}
          {hasAiGeneratedQuestions && reviewedAiQuestions ? (
            <input type="hidden" name="reviewedAiQuestions" value="on" />
          ) : null}

          <div className="space-y-4">
            {questions.map((question, questionIndex) => (
              <fieldset
                key={questionIndex}
                className="rounded-xl border border-slate-200 p-4 sm:p-5"
              >
                <legend className="px-2 text-sm font-semibold">
                  Question {questionIndex + 1}
                </legend>
                <div className="space-y-4">
                  <label className="block text-sm font-medium text-slate-700">
                    Prompt
                    <textarea
                      required
                      minLength={3}
                      maxLength={3000}
                      rows={3}
                      value={question.prompt}
                      onChange={(event) =>
                        updateQuestion(questionIndex, (current) => ({
                          ...current,
                          prompt: event.target.value,
                        }))
                      }
                      className={fieldClassName}
                    />
                  </label>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className="block text-sm font-medium text-slate-700">
                      Answer type
                      <select
                        value={question.type}
                        onChange={(event) => {
                          const type = event.target.value as DraftQuestion["type"];
                          updateQuestion(questionIndex, (current) => ({
                            ...current,
                            type,
                            options:
                              type === "SHORT_ANSWER" || type === "VIDEO_ANSWER"
                                ? []
                                : type === "TRUE_FALSE"
                                ? [
                                    { text: "True", isCorrect: false },
                                    { text: "False", isCorrect: false },
                                  ]
                                : current.options.length
                                  ? current.options
                                  : [{ text: "", isCorrect: false }, { text: "", isCorrect: false }],
                            timeLimitSeconds:
                              type === "VIDEO_ANSWER"
                                ? Math.min(current.timeLimitSeconds, MAX_VIDEO_ANSWER_SECONDS)
                                : current.timeLimitSeconds,
                          }));
                        }}
                        className={fieldClassName}
                      >
                        <option value="MULTIPLE_CHOICE">Single answer</option>
                        <option value="MULTIPLE_SELECT">Select all that apply</option>
                        <option value="TRUE_FALSE">True / false</option>
                        <option value="SHORT_ANSWER">Theory / short answer</option>
                        <option value="VIDEO_ANSWER">Recorded video answer</option>
                      </select>
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      Points
                      <input
                        type="number"
                        min="0.01"
                        max="1000"
                        step="0.01"
                        value={question.points}
                        onChange={(event) =>
                          updateQuestion(questionIndex, (current) => ({
                            ...current,
                            points: Number(event.target.value),
                          }))
                        }
                        className={fieldClassName}
                      />
                    </label>
                    <label className="block text-sm font-medium text-slate-700">
                      {question.type === "VIDEO_ANSWER"
                        ? "Recording limit (seconds)"
                        : "Time limit (seconds)"}
                      <input
                        type="number"
                        min="15"
                        max={
                          question.type === "VIDEO_ANSWER"
                            ? MAX_VIDEO_ANSWER_SECONDS
                            : 900
                        }
                        step="1"
                        value={question.timeLimitSeconds}
                        onChange={(event) =>
                          updateQuestion(questionIndex, (current) => ({
                            ...current,
                            timeLimitSeconds: Number(event.target.value),
                          }))
                        }
                        className={fieldClassName}
                      />
                    </label>
                  </div>

                  {question.type === "SHORT_ANSWER" ||
                  question.type === "VIDEO_ANSWER" ? (
                    <label className="block text-sm font-medium text-slate-700">
                      {question.type === "VIDEO_ANSWER"
                        ? "Video marking guide"
                        : "Suggested answer or marking guide"}
                      <textarea
                        required
                        maxLength={8000}
                        rows={4}
                        value={question.answerGuide}
                        onChange={(event) =>
                          updateQuestion(questionIndex, (current) => ({
                            ...current,
                            answerGuide: event.target.value,
                          }))
                        }
                        className={fieldClassName}
                      />
                    </label>
                  ) : <div className="space-y-2">
                    <p className="text-sm font-medium text-slate-700">
                      Options{" "}
                      <span className="font-normal text-slate-500">
                        (select correct answer{question.type === "MULTIPLE_SELECT" ? "s" : ""})
                      </span>
                    </p>
                    {question.options.map((option, optionIndex) => (
                      <div
                        key={optionIndex}
                        className="flex items-center gap-2"
                      >
                        <input
                          type={question.type === "MULTIPLE_SELECT" ? "checkbox" : "radio"}
                          name={`correct-${questionIndex}`}
                          checked={option.isCorrect}
                          onChange={(event) => {
                            if (question.type === "MULTIPLE_SELECT") {
                              updateOption(questionIndex, optionIndex, (current) => ({
                                ...current,
                                isCorrect: event.target.checked,
                              }));
                            } else {
                              updateQuestion(questionIndex, (current) => ({
                                ...current,
                                options: current.options.map((currentOption, index) => ({
                                  ...currentOption,
                                  isCorrect: index === optionIndex,
                                })),
                              }));
                            }
                          }}
                          aria-label={`Mark option ${optionIndex + 1} correct`}
                          className="size-4 shrink-0 accent-[#006b3f]"
                        />
                        <input
                          value={option.text}
                          onChange={(event) =>
                            updateOption(questionIndex, optionIndex, (current) => ({
                              ...current,
                              text: event.target.value,
                            }))
                          }
                          required
                          maxLength={500}
                          aria-label={`Question ${questionIndex + 1} option ${optionIndex + 1}`}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-700"
                        />
                        {question.options.length > 2 && question.type !== "TRUE_FALSE" ? (
                          <button
                            type="button"
                            onClick={() =>
                              updateQuestion(questionIndex, (current) => ({
                                ...current,
                                options: current.options.filter(
                                  (_, index) => index !== optionIndex,
                                ),
                              }))
                            }
                            className="shrink-0 rounded px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {question.options.length < 8 && question.type !== "TRUE_FALSE" ? (
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(questionIndex, (current) => ({
                            ...current,
                            options: [
                              ...current.options,
                              { text: "", isCorrect: false },
                            ],
                          }))
                        }
                        className="text-sm font-semibold text-blue-800 underline"
                      >
                        Add option
                      </button>
                    ) : null}
                  </div>}
                  {questions.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        {
                          if (hasAiGeneratedQuestions) setReviewedAiQuestions(false);
                          setQuestions((current) => current.filter((_, index) => index !== questionIndex));
                        }
                      }
                      className="text-sm font-semibold text-red-700 underline"
                    >
                      Remove question
                    </button>
                  ) : null}
                </div>
              </fieldset>
            ))}
            {questions.length < 30 ? (
              <button
                type="button"
                onClick={() => {
                  if (hasAiGeneratedQuestions) setReviewedAiQuestions(false);
                  setQuestions((current) => [...current, newQuestion()]);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Add question
              </button>
            ) : null}
          </div>
          {hasAiGeneratedQuestions ? (
            <label className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
              <input
                type="checkbox"
                checked={reviewedAiQuestions}
                onChange={(event) => setReviewedAiQuestions(event.target.checked)}
                className="mt-1 size-4 shrink-0 accent-[#006b3f]"
              />
              <span>
                I reviewed every AI-generated question, correct answer, and marking guide, and
                corrected any issues before saving this quiz.
              </span>
            </label>
          ) : null}
          <ActionMessage state={state} />
          <button
            type="submit"
            disabled={isPending || (hasAiGeneratedQuestions && !reviewedAiQuestions)}
            className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Save quiz"}
          </button>
        </form>
      ) : (
        <p className="rounded-lg bg-slate-50 px-4 py-4 text-sm text-slate-500">
          No eligible course offerings are available. Create an offering first,
          or ask an administrator to assign you to one.
        </p>
      )}
    </section>
  );
}

export function PublishQuizButton({ quizId }: { quizId: string }) {
  const [state, formAction, isPending] = useActionState(publishQuiz, {});
  return (
    <div className="mt-3">
      <form action={formAction}>
        <input type="hidden" name="quizId" value={quizId} />
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#006b3f] px-3 py-2 text-sm font-semibold text-white hover:bg-[#005531] disabled:opacity-60"
        >
          {isPending ? "Publishing..." : "Publish quiz"}
        </button>
      </form>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </div>
  );
}

export function GradeShortAnswerForm({
  quizSessionId,
  questionId,
  prompt,
  answer,
  points,
  answerGuide,
  currentScore,
  currentFeedback,
  isGraded,
  answerType = "written",
}: {
  quizSessionId: string;
  questionId: string;
  prompt: string;
  answer: string;
  points: number;
  answerGuide: string | null;
  currentScore: number;
  currentFeedback: string;
  isGraded: boolean;
  answerType?: "written" | "video";
}) {
  const [state, formAction, isPending] = useActionState(gradeShortAnswer, {});
  const router = useRouter();
  const formId = `grade-answer-${questionId}`;

  useEffect(() => {
    if (!state.success) return;
    router.refresh();
  }, [router, state.success]);

  return (
    <section className="rounded-lg border border-violet-200 bg-violet-50/50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            {answerType === "video" ? "Video answer" : "Written answer"} ·{" "}
            {points} point{points === 1 ? "" : "s"}
          </h4>
          <p className="mt-1 text-sm font-medium text-slate-700">{prompt}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
          isGraded ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"
        }`}>
          {isGraded ? "Graded" : "Awaiting review"}
        </span>
      </div>
      <blockquote className="mt-3 whitespace-pre-wrap rounded-lg border-l-4 border-violet-300 bg-white p-3 text-sm leading-6 text-slate-700">
        {answer}
      </blockquote>
      {answerGuide ? (
        <details className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-slate-700">
          <summary className="cursor-pointer font-medium">Marking guide</summary>
          <p className="mt-2 whitespace-pre-wrap leading-6">{answerGuide}</p>
        </details>
      ) : null}
      <form id={formId} action={formAction} className="mt-3 grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
        <input type="hidden" name="quizSessionId" value={quizSessionId} />
        <input type="hidden" name="questionId" value={questionId} />
        <label className="block text-sm font-medium text-slate-700">
          Score (max {points})
          <input
            type="number"
            name="score"
            min="0"
            max={points}
            step="0.01"
            defaultValue={currentScore}
            required
            className={fieldClassName}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Feedback for student
          <textarea
            name="feedback"
            maxLength={3000}
            rows={2}
            defaultValue={currentFeedback}
            className={fieldClassName}
          />
        </label>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60"
        >
          {isPending ? "Saving..." : isGraded ? "Update grade" : "Save grade"}
        </button>
      </form>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </section>
  );
}

export function ProctoringSnapshotReviewForm({
  snapshotId,
  outcome,
  note,
}: {
  snapshotId: string;
  outcome: "NO_CONCERN" | "NEEDS_FOLLOW_UP" | "INCONCLUSIVE" | null;
  note: string;
}) {
  const [state, formAction, isPending] = useActionState(reviewProctoringSnapshot, {});

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="snapshotId" value={snapshotId} />
        <label className="block text-sm font-medium text-slate-700">
          Human review outcome
          <select
            name="outcome"
            defaultValue={outcome ?? "INCONCLUSIVE"}
            className={fieldClassName}
          >
            <option value="NO_CONCERN">No concern after review</option>
            <option value="NEEDS_FOLLOW_UP">Needs follow-up</option>
            <option value="INCONCLUSIVE">Inconclusive</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Review note (optional)
          <textarea
            name="note"
            maxLength={1000}
            rows={2}
            defaultValue={note}
            className={fieldClassName}
          />
        </label>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-60"
        >
          {isPending ? "Saving review…" : "Save human review"}
        </button>
      </form>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </div>
  );
}

export function StartQuizButton({
  quizId,
  webcamProctoringEnabled = false,
  defaultWebcamConsent = false,
}: {
  quizId: string;
  webcamProctoringEnabled?: boolean;
  defaultWebcamConsent?: boolean;
}) {
  const [state, formAction, isPending] = useActionState(startQuiz, {});
  const router = useRouter();
  const navigatedSession = useRef<string | null>(null);

  useEffect(() => {
    if (state.sessionId && navigatedSession.current !== state.sessionId) {
      navigatedSession.current = state.sessionId;
      router.push(`/quizzes/attempt/${state.sessionId}`);
    }
  }, [router, state.sessionId]);

  return (
    <div className="mt-4">
      <form action={formAction}>
        <input type="hidden" name="quizId" value={quizId} />
        {webcamProctoringEnabled ? (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-slate-800">
            <p className="text-sm font-semibold">Optional webcam snapshots</p>
            <p className="mt-1 text-xs leading-5">
              If you consent, this quiz captures still images every 15 seconds
              and sends them to Google Gemini to look for visible review
              signals. No face recognition, audio, or continuous video is used.
              Only authorized course staff can review the images; they are
              retained for 30 days after quiz completion. Flags are not proof
              and never affect your grade automatically. You may continue
              without camera access, and declining or having a camera failure
              will not affect your score. Video-answer questions are recorded
              separately only when you choose to start recording.
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm font-medium">
              <input
                type="checkbox"
                name="webcamConsent"
                defaultChecked={defaultWebcamConsent}
                className="mt-0.5 accent-[#006b3f]"
              />
              I consent to the optional webcam snapshots described above.
            </label>
          </div>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:opacity-60"
        >
          {isPending ? "Opening..." : "Start / resume quiz"}
        </button>
      </form>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </div>
  );
}

export function QuizAnswerForm({
  sessionId,
  questionIndex,
  question,
  deadline,
  durationSeconds,
}: {
  sessionId: string;
  questionIndex: number;
  question: {
    prompt: string;
    type: string;
    options: Array<{ id: string; text: string }>;
  };
  deadline: string;
  durationSeconds: number;
}) {
  const [state, formAction, isPending] = useActionState(submitQuizAnswer, {});
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [answerText, setAnswerText] = useState("");
  const [videoReady, setVideoReady] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const expirySubmitted = useRef(false);
  const onVideoReadyChange = useCallback((ready: boolean) => {
    setVideoReady(ready);
  }, []);

  const [remainingSeconds, setRemainingSeconds] = useState(durationSeconds);

  useEffect(() => {
    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(deadline).getTime() - Date.now()) / 1000),
      );

      setRemainingSeconds(remaining);

      if (
        remaining === 0 &&
        !expirySubmitted.current &&
        !state.success &&
        !isPending
      ) {
        expirySubmitted.current = true;
        formRef.current?.requestSubmit();
      }
    };

    // Calculate the actual time after the component mounts.
    updateCountdown();

    const timer = window.setInterval(updateCountdown, 250);

    return () => window.clearInterval(timer);
  }, [deadline, isPending, state.success]);

  useEffect(() => {
    if (!state.success) return;

    const refresh = window.setTimeout(() => router.refresh(), 1000);

    return () => window.clearTimeout(refresh);
  }, [router, state.success]);


  return (
    <form ref={formRef} action={formAction} className="mt-7 space-y-6">
      <input type="hidden" name="sessionId" value={sessionId} />
      <input type="hidden" name="questionIndex" value={questionIndex} />
      <input type="hidden" name="optionIds" value={JSON.stringify(selectedIds)} />
      <input type="hidden" name="answerText" value={answerText} />
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-medium text-white/75">
          {question.type === "SHORT_ANSWER"
            ? "Write your answer"
            : question.type === "VIDEO_ANSWER"
              ? "Record your answer"
              : "Choose your answer"}
        </p>
        <p
          aria-live="off"
          className={`rounded-full border px-4 py-2 text-sm font-bold tabular-nums ${
            remainingSeconds <= 10
              ? "border-rose-300/50 bg-rose-400/15 text-rose-100"
              : "border-white/15 bg-white/10 text-white"
          }`}
        >
          {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, "0")}
        </p>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-white/15"
        role="progressbar"
        aria-label="Time remaining"
        aria-valuemin={0}
        aria-valuemax={durationSeconds}
        aria-valuenow={Math.min(remainingSeconds, durationSeconds)}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${
            remainingSeconds <= 10 ? "bg-rose-400" : "bg-[#d6ad2b]"
          }`}
          style={{
            width: `${Math.min(100, (remainingSeconds / durationSeconds) * 100)}%`,
          }}
        />
      </div>
      {question.type === "VIDEO_ANSWER" ? (
        <VideoAnswerRecorder
          sessionId={sessionId}
          questionIndex={questionIndex}
          maxDurationSeconds={durationSeconds}
          onReadyChange={onVideoReadyChange}
        />
      ) : (
        <fieldset
          disabled={isPending || Boolean(state.success)}
          className={question.type === "SHORT_ANSWER" ? "space-y-3" : "grid gap-3 sm:grid-cols-2"}
        >
          <legend className="sr-only">
            {question.type === "SHORT_ANSWER" ? "Write your answer" : "Answer options"}
          </legend>
          {question.type === "SHORT_ANSWER" ? (
            <>
              <label htmlFor={`theory-answer-${questionIndex}`} className="block text-sm font-medium text-white/85">
                Write your answer. Your lecturer will review and grade it.
              </label>
              <textarea
                id={`theory-answer-${questionIndex}`}
                value={answerText}
                onChange={(event) => setAnswerText(event.target.value)}
                maxLength={5000}
                rows={6}
                aria-required="true"
                placeholder="Enter your answer..."
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:ring-4 focus:ring-white/40"
              />
            </>
          ) : question.options.map((option, index) => {
              const colors = [
                "from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500",
                "from-[#006b3f] to-[#004b2b] hover:from-[#005531] hover:to-[#00381f]",
                "from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400",
                "from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500",
              ];
              const selected = selectedIds.includes(option.id);
              return (
                <label
                  key={option.id}
                  className={`group relative flex min-h-24 cursor-pointer items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-br p-5 text-left text-white shadow-lg transition duration-200 hover:-translate-y-0.5 hover:shadow-xl focus-within:ring-4 focus-within:ring-white/60 ${
                    colors[index % colors.length]
                  } ${selected ? "ring-4 ring-white ring-offset-2 ring-offset-[#00381f]" : ""} ${
                    state.success ? "cursor-default opacity-70" : ""
                  }`}
                >
                  <input
                    type={question.type === "MULTIPLE_SELECT" ? "checkbox" : "radio"}
                    name={`answer-${questionIndex}`}
                    checked={selectedIds.includes(option.id)}
                    onChange={(event) => {
                      if (question.type === "MULTIPLE_SELECT") {
                        setSelectedIds((ids) =>
                          event.target.checked
                            ? [...ids, option.id]
                            : ids.filter((id) => id !== option.id),
                        );
                      } else {
                        setSelectedIds([option.id]);
                      }
                    }}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-black/15 text-sm font-black"
                  >
                    {String.fromCharCode(65 + index)}
                  </span>
                  <span className="text-base font-bold leading-6 sm:text-lg">
                    {option.text}
                  </span>
                </label>
              );
            })}
        </fieldset>
      )}
      {state.success ? (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-2xl border px-5 py-4 text-center ${
            state.timedOut
              ? "border-amber-200/30 bg-amber-300/10 text-amber-100"
              : "border-white/15 bg-white/10 text-white"
          }`}
        >
          <p className="text-lg font-extrabold">
            {state.timedOut
              ? "Time is up."
              : "Answer locked."}
          </p>
          <p className="mt-1 text-sm">
            {state.isComplete
              ? "Your quiz is complete. Loading your results…"
              : "Moving to the next question…"}
          </p>
        </div>
      ) : (
        <>
          <ActionMessage state={state} />
          <button
            type="submit"
            disabled={
              isPending ||
              remainingSeconds === 0 ||
              (question.type === "VIDEO_ANSWER" && !videoReady)
            }
            className="w-full rounded-xl bg-white px-5 py-4 text-base font-extrabold text-[#142044] shadow-lg transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-48"
          >
            {isPending
              ? "Submitting..."
              : question.type === "SHORT_ANSWER"
                ? "Submit answer"
                : question.type === "VIDEO_ANSWER"
                  ? "Submit video answer"
                  : "Lock in answer"}
          </button>
        </>
      )}
    </form>
  );
}

function ActionMessage({ state }: { state: QuizActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  if (state.success) {
    return (
      <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        {state.success}
      </p>
    );
  }
  return null;
}
