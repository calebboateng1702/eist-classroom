import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { createPrivateDocumentDownloadUrl } from "@/lib/private-file-storage";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ kind: string; id: string }> };

function notFound() {
  return NextResponse.json(
    { error: "The requested document is unavailable." },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to download this document." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { kind, id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return notFound();

  try {
    if (kind === "material") {
      const material = await prisma.learningMaterial.findUnique({
        where: { id },
        select: {
          fileUrl: true,
          fileName: true,
          courseOffering: {
            select: {
              id: true,
              classId: true,
              academicYearId: true,
              course: { select: { isActive: true } },
              academicClass: { select: { isActive: true } },
            },
          },
        },
      });
      if (!material?.fileUrl || !material.fileName) return notFound();

      const offering = material.courseOffering;
      const canManageAll = user.permissions.includes("materials.manage");
      const canViewAssigned =
        user.permissions.includes("materials.view.assigned") ||
        user.permissions.includes("materials.manage.assigned");
      const canViewEnrolled = user.permissions.includes("materials.view.enrolled");
      let authorized = canManageAll;

      if (!authorized && canViewAssigned) {
        authorized = Boolean(
          await prisma.courseStaff.findUnique({
            where: {
              courseOfferingId_userId: {
                courseOfferingId: offering.id,
                userId: user.id,
              },
            },
            select: { id: true },
          }),
        );
      }

      if (!authorized && canViewEnrolled) {
        const student = await prisma.student.findFirst({
          where: {
            userId: user.id,
            user: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
            },
          },
          select: { id: true },
        });
        if (student) {
          authorized = Boolean(
            await prisma.classEnrollment.findFirst({
              where: {
                studentId: student.id,
                classId: offering.classId,
                academicYearId: offering.academicYearId,
                isActive: true,
              },
              select: { id: true },
            }),
          );
        }
      }

      if (
        !authorized ||
        !offering.course.isActive ||
        !offering.academicClass.isActive
      ) {
        return notFound();
      }

      const downloadUrl = await createPrivateDocumentDownloadUrl(
        material.fileUrl,
        material.fileName,
      );
      return NextResponse.redirect(downloadUrl, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    if (kind === "submission") {
      const submission = await prisma.assignmentSubmission.findUnique({
        where: { id },
        select: {
          fileUrl: true,
          fileName: true,
          student: { select: { id: true, userId: true } },
          assignment: {
            select: {
              courseOffering: {
                select: {
                  classId: true,
                  academicYearId: true,
                  staff: { select: { userId: true } },
                },
              },
            },
          },
        },
      });
      if (!submission?.fileUrl || !submission.fileName) return notFound();

      const offering = submission.assignment.courseOffering;
      const canManageAll = user.permissions.includes("assignments.manage");
      let authorized =
        canManageAll ||
        (user.permissions.includes("assignments.manage.assigned") &&
          offering.staff.some((member) => member.userId === user.id));

      if (!authorized && user.permissions.includes("assignments.submit.own")) {
        const enrollment = await prisma.classEnrollment.findFirst({
          where: {
            studentId: submission.student.id,
            classId: offering.classId,
            academicYearId: offering.academicYearId,
            isActive: true,
          },
          select: { id: true },
        });
        authorized = submission.student.userId === user.id && Boolean(enrollment);
      }
      if (!authorized) return notFound();

      const downloadUrl = await createPrivateDocumentDownloadUrl(
        submission.fileUrl,
        submission.fileName,
      );
      return NextResponse.redirect(downloadUrl, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
  } catch (error) {
    console.error("Private document download failed:", error);
    return NextResponse.json(
      { error: "A secure document download could not be created." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  return notFound();
}
