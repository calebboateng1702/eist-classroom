import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AiCourseAssistant } from "@/app/assistant/assistant-client";
import { WorkspaceHeader } from "@/app/workspace-header";
import { getAiAccessibleOfferings } from "@/lib/ai-course-access";
import { isAiSupportedMaterial } from "@/lib/course-material-ai";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

type AssistantPageProps = {
  searchParams: Promise<{ course?: string }>;
};

export default function AssistantPage({ searchParams }: AssistantPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
          <p className="text-sm text-slate-500">Loading AI academic assistant...</p>
        </main>
      }
    >
      <AssistantContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AssistantContent({ searchParams }: AssistantPageProps) {
  const actor = await getCurrentUser();
  if (!actor) redirect("/login");

  const offerings = await getAiAccessibleOfferings(actor);
  if (!offerings.length) {
    return (
      <main className="workspace-page mx-auto min-h-screen max-w-5xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
        <WorkspaceHeader subtitle="AI Academic Assistant" />
        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="text-xl font-semibold">No accessible courses yet</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            The assistant is available for courses where you are actively enrolled or assigned.
          </p>
          <Link href="/courses" className="mt-4 inline-flex text-sm font-semibold text-[#006b3f] hover:underline">
            View courses
          </Link>
        </section>
      </main>
    );
  }

  const requestedCourseId = (await searchParams).course;
  const selected = offerings.find(({ id }) => id === requestedCourseId) ?? offerings[0];
  const materials = await prisma.learningMaterial.findMany({
    where: {
      courseOfferingId: selected.id,
      fileUrl: { not: null },
      fileName: { not: null },
    },
    select: { id: true, title: true, fileName: true },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  const readableMaterials = materials.filter(
    (material) => material.fileName && isAiSupportedMaterial(material.fileName),
  );

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-7xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="AI Academic Assistant" />
      <header className="mt-7">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#006b3f]">
          Grounded in course resources
        </p>
        <h1 className="mt-1 text-2xl font-semibold">EIST AI Academic Assistant</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          Ask questions about your course and get answers linked to uploaded learning materials.
          It is a study aid, not a replacement for your lecturer or official course instructions.
        </p>
      </header>
      <AiCourseAssistant
        key={selected.id}
        courses={offerings}
        selectedCourseOfferingId={selected.id}
        materials={readableMaterials.map(({ id, title, fileName }) => ({
          id,
          title,
          fileName: fileName!,
        }))}
      />
    </main>
  );
}
