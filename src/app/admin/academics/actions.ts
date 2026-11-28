"use server";

import { Prisma } from "../../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthorizationError, requirePermission } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";

export type ActionState = {
  error?: string;
  success?: string;
};

class AcademicActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AcademicActionError";
  }
}

const codeSchema = z
  .string()
  .trim()
  .min(2, "Enter a code with at least 2 characters.")
  .max(24, "Codes must be 24 characters or fewer.")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, "Use letters, numbers, dots, slashes, or hyphens.")
  .transform((value) => value.toUpperCase());

const nameSchema = z
  .string()
  .trim()
  .min(2, "Enter at least 2 characters.")
  .max(120, "Use 120 characters or fewer.");

const dateSchema = z
  .string()
  .refine((value) => {
    const parsedDate = new Date(`${value}T00:00:00.000Z`);
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === value
    );
  }, "Enter a valid calendar date.")
  .transform((value) => new Date(`${value}T00:00:00.000Z`));

const academicYearSchema = z
  .object({
    name: nameSchema,
    code: codeSchema,
    startsAt: dateSchema,
    endsAt: dateSchema,
    isCurrent: z.boolean(),
  })
  .refine((year) => year.startsAt < year.endsAt, {
    message: "The end date must be after the start date.",
    path: ["endsAt"],
  });

const semesterSchema = z
  .object({
    academicYearId: z.string().uuid("Choose an academic year."),
    name: nameSchema,
    number: z.number().int().min(1).max(20),
    startsAt: dateSchema,
    endsAt: dateSchema,
  })
  .refine((semester) => semester.startsAt < semester.endsAt, {
    message: "The end date must be after the start date.",
    path: ["endsAt"],
  });

const programmeSchema = z.object({
  code: codeSchema,
  name: nameSchema,
  description: z.string().trim().max(1000).optional(),
});

const classSchema = z.object({
  programmeId: z.string().uuid("Choose a programme."),
  code: codeSchema,
  name: nameSchema,
  level: z.number().int().min(1).max(20),
  description: z.string().trim().max(1000).optional(),
});

const courseSchema = z.object({
  programmeId: z.string().uuid().optional(),
  code: codeSchema,
  title: nameSchema,
  description: z.string().trim().max(1000).optional(),
  creditHours: z.number().int().min(1).max(60),
});

const offeringSchema = z.object({
  courseId: z.string().uuid("Choose a course."),
  classId: z.string().uuid("Choose a class."),
  academicYearId: z.string().uuid("Choose an academic year."),
  semesterId: z.string().uuid("Choose a semester."),
});

const meetingSlotSchema = z
  .object({
    courseOfferingId: z.string().uuid("Choose a course offering."),
    dayOfWeek: z.number().int().min(1).max(7),
    startsAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a valid start time."),
    endsAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a valid end time."),
    location: z.string().trim().max(100, "Location must be 100 characters or fewer.").optional(),
  })
  .refine((slot) => slot.endsAt > slot.startsAt, {
    message: "The end time must be after the start time.",
    path: ["endsAt"],
  });

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function readOptionalText(formData: FormData, key: string) {
  return readText(formData, key).trim() || undefined;
}

function uniqueKeys<T extends string>(keys: readonly T[]) {
  return [...new Set(keys)];
}

function validationError(error: z.ZodError) {
  return uniqueKeys(error.issues.map((issue) => issue.message)).join(" ");
}

async function runAction(
  permission: "academic.manage" | "courses.manage",
  success: string,
  operation: (actorId: string) => Promise<void>,
): Promise<ActionState> {
  try {
    const actor = await requirePermission(permission);
    await operation(actor.id);
    revalidatePath("/admin/academics");
    revalidatePath("/timetable");
    revalidatePath("/");
    return { success };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return {
        error:
          error.status === 401
            ? "Your session has expired. Sign in again."
            : "You do not have permission to change academic records.",
      };
    }

    if (error instanceof AcademicActionError) {
      return { error: error.message };
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2034") {
        return {
          error: "The timetable changed while saving. Refresh and try again.",
        };
      }

      if (error.code === "P2002") {
        return { error: "That code or academic offering already exists." };
      }

      if (error.code === "P2003" || error.code === "P2025") {
        return {
          error: "A selected record is no longer available. Refresh and try again.",
        };
      }
    }

    console.error("Academic management action failed:", error);
    return { error: "We could not save the academic record. Please try again." };
  }
}

export async function createProgramme(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = programmeSchema.safeParse({
    code: readText(formData, "code"),
    name: readText(formData, "name"),
    description: readOptionalText(formData, "description"),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction("academic.manage", "Programme created.", async () => {
    await prisma.programme.create({ data: parsed.data });
  });
}

export async function createAcademicYear(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = academicYearSchema.safeParse({
    name: readText(formData, "name"),
    code: readText(formData, "code"),
    startsAt: readText(formData, "startsAt"),
    endsAt: readText(formData, "endsAt"),
    isCurrent: formData.get("isCurrent") === "on",
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction(
    "academic.manage",
    "Academic year created.",
    async () => {
      await prisma.$transaction(async (transaction) => {
        const academicYear = await transaction.academicYear.create({
          data: {
            ...parsed.data,
            isCurrent: false,
          },
        });

        if (parsed.data.isCurrent) {
          await transaction.academicYear.updateMany({
            where: { isCurrent: true },
            data: { isCurrent: false },
          });
          await transaction.academicYear.update({
            where: { id: academicYear.id },
            data: { isCurrent: true },
          });
        }
      });
    },
  );
}

export async function createSemester(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = semesterSchema.safeParse({
    academicYearId: readText(formData, "academicYearId"),
    name: readText(formData, "name"),
    number: Number(readText(formData, "number")),
    startsAt: readText(formData, "startsAt"),
    endsAt: readText(formData, "endsAt"),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction("academic.manage", "Semester created.", async () => {
    await prisma.semester.create({ data: parsed.data });
  });
}

export async function createAcademicClass(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = classSchema.safeParse({
    programmeId: readText(formData, "programmeId"),
    code: readText(formData, "code"),
    name: readText(formData, "name"),
    level: Number(readText(formData, "level")),
    description: readOptionalText(formData, "description"),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction("academic.manage", "Class created.", async () => {
    const programme = await prisma.programme.findFirst({
      where: { id: parsed.data.programmeId, isActive: true },
      select: { id: true },
    });

    if (!programme) {
      throw new Error("The selected programme is not active.");
    }

    await prisma.academicClass.create({ data: parsed.data });
  });
}

export async function createCourse(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = courseSchema.safeParse({
    programmeId: readOptionalText(formData, "programmeId"),
    code: readText(formData, "code"),
    title: readText(formData, "title"),
    description: readOptionalText(formData, "description"),
    creditHours: Number(readText(formData, "creditHours")),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction("courses.manage", "Course created.", async () => {
    await prisma.course.create({ data: parsed.data });
  });
}

export async function createCourseOffering(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = offeringSchema.safeParse({
    courseId: readText(formData, "courseId"),
    classId: readText(formData, "classId"),
    academicYearId: readText(formData, "academicYearId"),
    semesterId: readText(formData, "semesterId"),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction("courses.manage", "Course offering created.", async () => {
    const [course, academicClass, semester] = await Promise.all([
      prisma.course.findFirst({
        where: { id: parsed.data.courseId, isActive: true },
        select: { id: true, programmeId: true },
      }),
      prisma.academicClass.findFirst({
        where: { id: parsed.data.classId, isActive: true },
        select: { id: true, programmeId: true },
      }),
      prisma.semester.findUnique({
        where: { id: parsed.data.semesterId },
        select: { id: true, academicYearId: true },
      }),
    ]);

    if (!course || !academicClass || !semester) {
      throw new Error("The selected course, class, or semester is not available.");
    }

    if (
      semester.academicYearId !== parsed.data.academicYearId ||
      (course.programmeId !== null &&
        course.programmeId !== academicClass.programmeId)
    ) {
      throw new Error("The course, class, and academic period do not match.");
    }

    await prisma.courseOffering.create({ data: parsed.data });
  });
}

const enrollmentSchema = z.object({
  studentId: z.string().uuid("Choose a student."),
  classId: z.string().uuid("Choose a class."),
  academicYearId: z.string().uuid("Choose an academic year."),
});

export async function enrollStudent(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = enrollmentSchema.safeParse({
    studentId: readText(formData, "studentId"),
    classId: readText(formData, "classId"),
    academicYearId: readText(formData, "academicYearId"),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction(
    "academic.manage",
    "Enrollment saved.",
    async (actorId) => {
      await prisma.$transaction(async (transaction) => {
        const [student, academicClass, academicYear] = await Promise.all([
          transaction.student.findFirst({
            where: {
              id: parsed.data.studentId,
              user: {
                status: "ACTIVE",
                userRoles: {
                  some: { role: { name: "STUDENT" } },
                },
              },
            },
            select: { id: true, programmeId: true, userId: true },
          }),
          transaction.academicClass.findFirst({
            where: { id: parsed.data.classId, isActive: true },
            select: { id: true, programmeId: true },
          }),
          transaction.academicYear.findUnique({
            where: { id: parsed.data.academicYearId },
            select: { id: true, code: true },
          }),
        ]);

        if (!student || !academicClass || !academicYear) {
          throw new AcademicActionError(
            "Choose an active student, class, and academic year.",
          );
        }

        if (student.programmeId !== academicClass.programmeId) {
          throw new AcademicActionError(
            "The student's programme does not match the selected class.",
          );
        }

        const existingEnrollment =
          await transaction.classEnrollment.findUnique({
            where: {
              studentId_academicYearId: {
                studentId: student.id,
                academicYearId: academicYear.id,
              },
            },
            select: { id: true, classId: true, isActive: true },
          });

        if (existingEnrollment?.isActive) {
          throw new AcademicActionError(
            existingEnrollment.classId === academicClass.id
              ? "This student is already enrolled in the selected class for that year."
              : "This student is enrolled in another class for that year. Deactivate the existing enrolment before transferring them.",
          );
        }

        if (
          existingEnrollment &&
          existingEnrollment.classId !== academicClass.id
        ) {
          throw new AcademicActionError(
            "This student has a previous enrolment in another class for that year. Deactivate or correct the historical enrolment before changing classes.",
          );
        }

        const enrollment = existingEnrollment
          ? await transaction.classEnrollment.update({
              where: { id: existingEnrollment.id },
              data: {
                isActive: true,
              },
              select: { id: true },
            })
          : await transaction.classEnrollment.create({
              data: {
                studentId: student.id,
                classId: academicClass.id,
                academicYearId: academicYear.id,
              },
              select: { id: true },
            });

        await transaction.auditLog.create({
          data: {
            actorId,
            action: existingEnrollment ? "STUDENT_ENROLLMENT_REACTIVATED" : "STUDENT_ENROLLED",
            entityType: "ClassEnrollment",
            entityId: enrollment.id,
            metadata: {
              studentId: student.id,
              userId: student.userId,
              classId: academicClass.id,
              academicYearId: academicYear.id,
              academicYearCode: academicYear.code,
            },
          },
        });
      });
    },
  );
}

const staffAssignmentSchema = z.object({
  userId: z.string().uuid("Choose a staff member."),
  courseOfferingId: z.string().uuid("Choose a course offering."),
});

export async function assignStaffToCourse(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = staffAssignmentSchema.safeParse({
    userId: readText(formData, "userId"),
    courseOfferingId: readText(formData, "courseOfferingId"),
  });

  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  return runAction(
    "courses.manage",
    "Staff member assigned to the course offering.",
    async (actorId) => {
      await prisma.$transaction(async (transaction) => {
        const [staffUser, offering] = await Promise.all([
          transaction.user.findFirst({
            where: {
              id: parsed.data.userId,
              status: "ACTIVE",
              staffProfile: { isNot: null },
              userRoles: {
                some: {
                  role: { name: { in: ["LECTURER", "TEACHING_ASSISTANT"] } },
                },
              },
            },
            select: {
              id: true,
              userRoles: {
                where: {
                  role: { name: { in: ["LECTURER", "TEACHING_ASSISTANT"] } },
                },
                select: { role: { select: { name: true } } },
              },
            },
          }),
          transaction.courseOffering.findFirst({
            where: {
              id: parsed.data.courseOfferingId,
              course: { isActive: true },
              academicClass: { isActive: true },
            },
            select: {
              id: true,
              course: { select: { code: true } },
            },
          }),
        ]);

        if (!staffUser || !offering) {
          throw new AcademicActionError(
            "Choose an active staff member and course offering.",
          );
        }


        const existingAssignment = await transaction.courseStaff.findUnique({
          where: {
            courseOfferingId_userId: {
              courseOfferingId: offering.id,
              userId: staffUser.id,
            },
          },
          select: { id: true },
        });

        if (existingAssignment) {
          throw new AcademicActionError(
            "This staff member is already assigned to the selected course.",
          );
        }

        const assignment = await transaction.courseStaff.create({
          data: {
            courseOfferingId: offering.id,
            userId: staffUser.id,
          },
          select: { id: true },
        });

        await transaction.auditLog.create({
          data: {
            actorId,
            action: "STAFF_ASSIGNED_TO_COURSE",
            entityType: "CourseStaff",
            entityId: assignment.id,
            metadata: {
              userId: staffUser.id,
              courseOfferingId: offering.id,
              courseCode: offering.course.code,
              roles: staffUser.userRoles.map(({ role }) => role.name),
            },
          },
        });
      });
    },
  );
}

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export async function createCourseMeetingSlot(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = meetingSlotSchema.safeParse({
    courseOfferingId: readText(formData, "courseOfferingId"),
    dayOfWeek: Number(readText(formData, "dayOfWeek")),
    startsAt: readText(formData, "startsAt"),
    endsAt: readText(formData, "endsAt"),
    location: readOptionalText(formData, "location"),
  });
  if (!parsed.success) {
    return { error: validationError(parsed.error) };
  }

  const startMinute = timeToMinutes(parsed.data.startsAt);
  const endMinute = timeToMinutes(parsed.data.endsAt);
  const location = parsed.data.location;

  return runAction(
    "academic.manage",
    "Weekly course meeting added.",
    async (actorId) => {
      await prisma.$transaction(
        async (transaction) => {
          const offering = await transaction.courseOffering.findFirst({
            where: {
              id: parsed.data.courseOfferingId,
              course: { isActive: true },
              academicClass: { isActive: true },
            },
            select: {
              id: true,
              classId: true,
              course: { select: { code: true } },
              semester: { select: { startsAt: true, endsAt: true } },
              staff: { select: { userId: true } },
            },
          });
          if (!offering) {
            throw new AcademicActionError("Choose an active course offering.");
          }

          const relevantOfferingScopes = [
            { classId: offering.classId },
            ...(offering.staff.length
              ? [{
                  staff: {
                    some: {
                      userId: {
                        in: offering.staff.map(({ userId }) => userId),
                      },
                    },
                  },
                }]
              : []),
          ];
          const overlap = {
            dayOfWeek: parsed.data.dayOfWeek,
            startMinute: { lt: endMinute },
            endMinute: { gt: startMinute },
            courseOffering: {
              semester: {
                startsAt: { lt: offering.semester.endsAt },
                endsAt: { gt: offering.semester.startsAt },
              },
            },
          };
          const [classOrStaffConflict, roomConflict] = await Promise.all([
            transaction.courseMeetingSlot.findFirst({
              where: {
                ...overlap,
                courseOffering: {
                  ...overlap.courseOffering,
                  OR: relevantOfferingScopes,
                },
              },
              select: { id: true },
            }),
            location
              ? transaction.courseMeetingSlot.findFirst({
                  where: {
                    ...overlap,
                    location: { equals: location, mode: "insensitive" },
                  },
                  select: { id: true },
                })
              : Promise.resolve(null),
          ]);

          if (classOrStaffConflict) {
            throw new AcademicActionError(
              "That time overlaps another meeting for this class or an assigned staff member.",
            );
          }
          if (roomConflict) {
            throw new AcademicActionError(
              "That location is already booked for an overlapping meeting.",
            );
          }

          const slot = await transaction.courseMeetingSlot.create({
            data: {
              courseOfferingId: offering.id,
              dayOfWeek: parsed.data.dayOfWeek,
              startMinute,
              endMinute,
              location,
            },
            select: { id: true },
          });
          await transaction.auditLog.create({
            data: {
              actorId,
              action: "COURSE_MEETING_SLOT_CREATED",
              entityType: "CourseMeetingSlot",
              entityId: slot.id,
              metadata: {
                courseOfferingId: offering.id,
                courseCode: offering.course.code,
                dayOfWeek: parsed.data.dayOfWeek,
                startMinute,
                endMinute,
                location: location ?? null,
              },
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    },
  );
}

export async function deleteCourseMeetingSlot(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const id = z.string().uuid().safeParse(readText(formData, "id"));
  if (!id.success) {
    return { error: "Choose a valid course meeting." };
  }

  return runAction(
    "academic.manage",
    "Weekly course meeting removed.",
    async (actorId) => {
      await prisma.$transaction(async (transaction) => {
        const slot = await transaction.courseMeetingSlot.findUnique({
          where: { id: id.data },
          select: {
            id: true,
            courseOfferingId: true,
            dayOfWeek: true,
            startMinute: true,
            endMinute: true,
            location: true,
          },
        });
        if (!slot) {
          throw new AcademicActionError("This course meeting no longer exists.");
        }
        await transaction.courseMeetingSlot.delete({ where: { id: slot.id } });
        await transaction.auditLog.create({
          data: {
            actorId,
            action: "COURSE_MEETING_SLOT_DELETED",
            entityType: "CourseMeetingSlot",
            entityId: slot.id,
            metadata: {
              courseOfferingId: slot.courseOfferingId,
              dayOfWeek: slot.dayOfWeek,
              startMinute: slot.startMinute,
              endMinute: slot.endMinute,
              location: slot.location,
            },
          },
        });
      });
    },
  );
}
