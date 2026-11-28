"use server";

import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import {
  createWorkspaceNotifications,
  emailWorkspaceNotification,
} from "@/lib/notification-delivery";
import {
  deletePrivateDocument,
  uploadPrivateDocument,
  validateDocumentFile,
} from "@/lib/private-file-storage";

export type MaterialActionState = {
  error?: string;
  success?: string;
};

class MaterialActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MaterialActionError";
  }
}

const uuidSchema = z.string().uuid();
const materialSchema = z.object({
  courseOfferingId: uuidSchema,
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000),
  externalUrl: z
    .string()
    .trim()
    .max(2048)
    .url("Enter a valid HTTPS link.")
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === "https:" &&
          !url.username &&
          !url.password &&
          url.hostname.includes(".")
        );
      } catch {
        return false;
      }
    }, "Materials must use an HTTPS URL without embedded credentials.")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function validationMessage(error: z.ZodError) {
  return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
}

async function getMaterialManager(courseOfferingId: string) {
  const user = await getCurrentUser();
  if (!user) {
    throw new MaterialActionError("Your session has expired. Sign in again.");
  }
  if (user.permissions.includes("materials.manage")) {
    return user;
  }
  if (!user.permissions.includes("materials.manage.assigned")) {
    throw new MaterialActionError("You do not have permission to publish materials.");
  }

  const assignment = await prisma.courseStaff.findUnique({
    where: {
      courseOfferingId_userId: {
        courseOfferingId,
        userId: user.id,
      },
    },
    select: { id: true },
  });
  if (!assignment) {
    throw new MaterialActionError(
      "You can only publish materials for your assigned course offerings.",
    );
  }
  return user;
}

function actionError(error: unknown): MaterialActionState {
  if (error instanceof MaterialActionError) {
    return { error: error.message };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2003" || error.code === "P2025") {
      return { error: "The course offering is unavailable. Refresh and try again." };
    }
  }
  console.error("Learning material action failed:", error);
  return { error: "We could not publish the material. Please try again." };
}

export async function publishLearningMaterial(
  _previousState: MaterialActionState,
  formData: FormData,
): Promise<MaterialActionState> {
  const parsed = materialSchema.safeParse({
    courseOfferingId: readString(formData, "courseOfferingId"),
    title: readString(formData, "title"),
    description: readString(formData, "description"),
    externalUrl: readString(formData, "externalUrl"),
  });

  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  let uploadedDocument: Awaited<ReturnType<typeof uploadPrivateDocument>> | null = null;
  let materialPublished = false;
  try {
    const actor = await getMaterialManager(parsed.data.courseOfferingId);
    const uploadLimit = await checkRateLimit("learning-material-upload", actor.id, {
      limit: 20,
      windowSeconds: 10 * 60,
    });
    if (!uploadLimit.allowed) {
      throw new MaterialActionError(rateLimitMessage(uploadLimit.retryAfterSeconds));
    }

    let file: File | null = null;
    let contentType: string | null = null;
    try {
      const validatedFile = await validateDocumentFile(formData.get("file"));
      file = validatedFile?.file ?? null;
      contentType = validatedFile?.contentType ?? null;
    } catch (error) {
      throw new MaterialActionError(
        error instanceof Error ? error.message : "The selected file is invalid.",
      );
    }
    if (Boolean(parsed.data.externalUrl) === Boolean(file)) {
      throw new MaterialActionError("Provide either an HTTPS link or one document upload.");
    }

    if (file && contentType) {
      try {
        uploadedDocument = await uploadPrivateDocument(
          `materials/${parsed.data.courseOfferingId}/${actor.id}`,
          file,
          contentType,
        );
      } catch (error) {
        throw new MaterialActionError(
          error instanceof Error ? error.message : "The document upload failed.",
        );
      }
    }

    const url = parsed.data.externalUrl
      ? new URL(parsed.data.externalUrl)
      : null;
    const notificationRecipients = await prisma.$transaction(async (transaction) => {
      const offering = await transaction.courseOffering.findFirst({
        where: {
          id: parsed.data.courseOfferingId,
          course: { isActive: true },
          academicClass: { isActive: true },
          ...(actor.permissions.includes("materials.manage")
            ? {}
            : { staff: { some: { userId: actor.id } } }),
        },
        select: {
          id: true,
          classId: true,
          academicYearId: true,
          course: { select: { code: true, title: true } },
        },
      });
      if (!offering) {
        throw new MaterialActionError(
          "Choose an active course offering assigned to you.",
        );
      }

      const material = await transaction.learningMaterial.create({
        data: {
          courseOfferingId: offering.id,
          uploadedById: actor.id,
          title: parsed.data.title,
          description: parsed.data.description || null,
          type: uploadedDocument
            ? uploadedDocument.contentType.includes("presentation")
              ? "PRESENTATION"
              : "DOCUMENT"
            : "LINK",
          externalUrl: url?.toString() ?? null,
          fileUrl: uploadedDocument?.key ?? null,
          fileName: uploadedDocument?.fileName ?? null,
          fileSize: uploadedDocument ? BigInt(uploadedDocument.fileSize) : null,
        },
        select: { id: true },
      });

      const recipients = await transaction.classEnrollment.findMany({
        where: {
          classId: offering.classId,
          academicYearId: offering.academicYearId,
          isActive: true,
          student: {
            user: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
            },
          },
        },
        select: {
          student: {
            select: {
              user: {
                select: { id: true, email: true, firstName: true, lastName: true },
              },
            },
          },
        },
      }).then((enrollments) => enrollments.map(({ student }) => student.user));
      await createWorkspaceNotifications(transaction, recipients, {
        type: "GENERAL",
        title: `New course material: ${parsed.data.title}`,
        message: `New learning material was published for ${offering.course.code} ${offering.course.title}.`,
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "LEARNING_MATERIAL_PUBLISHED",
          entityType: "LearningMaterial",
          entityId: material.id,
          metadata: {
            courseOfferingId: offering.id,
            classId: offering.classId,
            academicYearId: offering.academicYearId,
            title: parsed.data.title,
            host: url?.hostname ?? null,
            fileName: uploadedDocument?.fileName ?? null,
            fileSize: uploadedDocument?.fileSize ?? null,
          },
        },
      });

      return recipients;
    });
    materialPublished = true;

    await emailWorkspaceNotification(
      notificationRecipients,
      {
        type: "GENERAL",
        title: `New course material: ${parsed.data.title}`,
        message: "New learning material has been published for your course.",
      },
      "/materials",
    );

    revalidatePath("/materials");
    revalidatePath("/");
    return { success: "Learning material published." };
  } catch (error) {
    if (uploadedDocument && !materialPublished) {
      try {
        await deletePrivateDocument(uploadedDocument.key);
      } catch (cleanupError) {
        console.error("Could not clean up an incomplete learning-material upload:", cleanupError);
      }
    }
    if (
      !(error instanceof MaterialActionError) &&
      error instanceof Error &&
      error.message.startsWith("Private file storage")
    ) {
      throw error;
    }
    return actionError(error);
  }
}
