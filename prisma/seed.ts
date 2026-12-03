
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured.");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

const roles = [
  {
    name: "ADMINISTRATOR",
    description: "Manages the EIST CLASSROOM platform and departmental operations.",
  },
  {
    name: "LECTURER",
    description: "Manages courses, teaching materials, assessments and student performance.",
  },
  {
    name: "TEACHING_ASSISTANT",
    description: "Supports lecturers with classes, attendance and academic activities.",
  },
  {
    name: "STUDENT",
    description: "Accesses courses, learning materials, assignments and assessments.",
  },
];

const permissions = [
  { name: "users.manage", description: "Manage platform user accounts." },
  { name: "academic.manage", description: "Manage academic structure and enrolments." },
  { name: "courses.manage", description: "Manage courses and course offerings." },
  { name: "courses.view.assigned", description: "View courses assigned to the user." },
  { name: "courses.view.enrolled", description: "View courses the student is enrolled in." },
  { name: "attendance.manage", description: "Manage attendance for all classes." },
  { name: "attendance.record", description: "Record attendance for assigned classes." },
  { name: "attendance.view.all", description: "View attendance across the institution." },
  { name: "attendance.view.assigned", description: "View attendance for assigned classes." },
  { name: "attendance.view.own", description: "View personal attendance." },
  { name: "assignments.manage", description: "Manage assignments across the institution." },
  { name: "assignments.manage.assigned", description: "Manage assignments for assigned courses." },
  { name: "assignments.submit.own", description: "Submit personal assignment work." },
  { name: "materials.manage", description: "Manage learning materials across the institution." },
  { name: "materials.manage.assigned", description: "Manage materials for assigned courses." },
  { name: "materials.view.assigned", description: "View materials for assigned courses." },
  { name: "materials.view.enrolled", description: "View materials for enrolled courses." },
  { name: "quizzes.manage", description: "Manage quizzes across the institution." },
  { name: "quizzes.manage.assigned", description: "Manage quizzes for assigned courses." },
  { name: "quizzes.take.own", description: "Take available quizzes." },
  { name: "quizzes.results.all", description: "View quiz results across the institution." },
  { name: "quizzes.results.assigned", description: "View quiz results for assigned courses." },
  { name: "quizzes.results.own", description: "View personal quiz results." },
  { name: "announcements.manage", description: "Manage announcements across the institution." },
  { name: "announcements.manage.assigned", description: "Manage announcements for assigned courses." },
  { name: "announcements.view.targeted", description: "View announcements targeted to the user." },
  { name: "reports.view.all", description: "View institution-wide reports." },
  { name: "reports.view.assigned", description: "View reports for assigned classes and courses." },

    // Fix existing student reports permission
  { name: "reports.view.own", description: "View personal academic progress reports." },

  // Presentation assessments
  { name: "presentations.manage", description: "Manage all presentation assessments." },
  { name: "presentations.manage.assigned", description: "Manage presentations for assigned courses." },
  { name: "presentations.view.assigned", description: "View presentations for assigned courses." },
  { name: "presentations.view.enrolled", description: "View presentations for enrolled courses." },
  { name: "presentations.submit.own", description: "Submit personal or assigned group presentation materials." },
  { name: "presentations.grade.assigned", description: "Grade presentations for assigned courses." },
  { name: "presentations.results.own", description: "View personal published presentation results." },

  // Analytics
  { name: "analytics.view.all", description: "View department-wide academic analytics." },
  { name: "analytics.view.assigned", description: "View analytics for assigned courses." },
  { name: "analytics.view.own", description: "View personal academic analytics." },

  // Feedback
  { name: "feedback.manage", description: "Manage feedback across the department." },
  { name: "feedback.manage.assigned", description: "Manage feedback for assigned courses." },
  { name: "feedback.submit.own", description: "Submit personal feedback." },
  { name: "feedback.view.assigned", description: "View feedback for assigned courses." },
  { name: "feedback.view.own", description: "View personal feedback and responses." },
];

const permissionsByRole: Record<string, string[]> = {
  ADMINISTRATOR: permissions.map(({ name }) => name),

  LECTURER: [
    "courses.view.assigned",
    "attendance.record",
    "attendance.view.assigned",
    "assignments.manage.assigned",
    "materials.manage.assigned",
    "materials.view.assigned",
    "quizzes.manage.assigned",
    "quizzes.results.assigned",
    "announcements.manage.assigned",
    "reports.view.assigned",

    "presentations.manage.assigned",
    "presentations.grade.assigned",
    "presentations.view.assigned",

    "analytics.view.assigned",

    "feedback.submit.own",
    "feedback.manage.assigned",
    "feedback.view.assigned",
  ],

  TEACHING_ASSISTANT: [
    "courses.view.assigned",
    "attendance.record",
    "attendance.view.assigned",
    "materials.view.assigned",
    "announcements.view.targeted",
    "reports.view.assigned",

    "presentations.view.assigned",
    "analytics.view.assigned",
    "feedback.submit.own",
  ],

  STUDENT: [
    "courses.view.enrolled",
    "attendance.view.own",
    "assignments.submit.own",
    "materials.view.enrolled",
    "quizzes.take.own",
    "quizzes.results.own",
    "announcements.view.targeted",
    "reports.view.own",

    "presentations.view.enrolled",
    "presentations.submit.own",
    "presentations.results.own",

    "analytics.view.own",

    "feedback.submit.own",
    "feedback.view.own",
  ],
};

async function main() {
  console.log("Seeding EIST CLASSROOM roles...");

  await prisma.$transaction(async (transaction) => {
    for (const role of roles) {
      const savedRole = await transaction.role.upsert({
        where: { name: role.name },
        update: { description: role.description },
        create: role,
      });

      console.log(`Created or updated role: ${role.name}`);

      const permissionIds: string[] = [];

      for (const permissionName of permissionsByRole[role.name]) {
        const permission = permissions.find(({ name }) => name === permissionName);

        if (!permission) {
          throw new Error(`Unknown permission configured for role ${role.name}.`);
        }

        const savedPermission = await transaction.permission.upsert({
          where: { name: permission.name },
          update: { description: permission.description },
          create: permission,
        });

        permissionIds.push(savedPermission.id);
      }

      await transaction.rolePermission.deleteMany({
        where: { roleId: savedRole.id },
      });

      await transaction.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({
          roleId: savedRole.id,
          permissionId,
        })),
      });
    }
  }, {
    maxWait: 10000,
    timeout: 30000,
  });
  console.log("Role and permission seeding completed successfully.");
}

main()
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
