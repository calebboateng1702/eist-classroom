import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  GraduationCap,
  Layers3,
  Users,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  createAcademicClass,
  createAcademicYear,
  createCourse,
  createCourseMeetingSlot,
  createCourseOffering,
  createProgramme,
  createSemester,
  assignStaffToCourse,
  enrollStudent,
  deleteCourseMeetingSlot,
} from "@/app/admin/academics/actions";
import {
  AcademicForm,
  DateRangeFields,
  DeleteMeetingSlot,
  Field,
} from "@/app/admin/academics/forms";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function AcademicManagementPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AcademicManagementContent />
    </Suspense>
  );
}

async function AcademicManagementContent() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  if (!user.permissions.includes("academic.manage")) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <h1 className="text-xl font-semibold">Access unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          You do not have permission to manage academic records. Ask an
          administrator if you need access.
        </p>
        <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-blue-800">
          Return to overview
        </Link>
      </main>
    );
  }

  const [
    programmes,
    academicYears,
    semesters,
    classes,
    courses,
    offerings,
    students,
    staffMembers,
    enrollments,
    meetingSlots,
  ] = await Promise.all([
      prisma.programme.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.academicYear.findMany({
        select: { id: true, code: true, name: true, startsAt: true, endsAt: true, isCurrent: true },
        orderBy: { startsAt: "desc" },
      }),
      prisma.semester.findMany({
        select: { id: true, academicYearId: true, number: true, name: true, academicYear: { select: { code: true } } },
        orderBy: [{ academicYear: { startsAt: "desc" } }, { number: "asc" }],
      }),
      prisma.academicClass.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, level: true, programme: { select: { code: true } } },
        orderBy: [{ programme: { code: "asc" } }, { level: "asc" }],
      }),
      prisma.course.findMany({
        where: { isActive: true },
        select: { id: true, code: true, title: true, creditHours: true, programme: { select: { code: true } } },
        orderBy: { code: "asc" },
      }),
      prisma.courseOffering.findMany({
        select: {
          id: true,
          course: { select: { code: true, title: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
          semester: { select: { name: true } },
          staff: {
            select: {
              user: {
                select: {
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
        orderBy: [
          { academicYear: { startsAt: "desc" } },
          { course: { code: "asc" } },
        ],
      }),
      prisma.student.findMany({
        where: {
          user: {
            status: "ACTIVE",
            userRoles: { some: { role: { name: "STUDENT" } } },
          },
        },
        select: {
          id: true,
          studentNumber: true,
          programme: { select: { code: true } },
          user: { select: { firstName: true, lastName: true, email: true } },
        },
        orderBy: [{ user: { lastName: "asc" } }, { studentNumber: "asc" }],
      }),
      prisma.user.findMany({
        where: {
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
          firstName: true,
          lastName: true,
          email: true,
          staffProfile: { select: { staffNumber: true, designation: true } },
          userRoles: {
            where: {
              role: { name: { in: ["LECTURER", "TEACHING_ASSISTANT"] } },
            },
            select: { role: { select: { name: true } } },
          },
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      }),
      prisma.classEnrollment.findMany({
        where: { isActive: true },
        select: {
          id: true,
          student: {
            select: {
              studentNumber: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
        },
        orderBy: [
          { academicYear: { startsAt: "desc" } },
          { student: { user: { lastName: "asc" } } },
        ],
        take: 100,
      }),
      prisma.courseMeetingSlot.findMany({
        select: {
          id: true,
          dayOfWeek: true,
          startMinute: true,
          endMinute: true,
          location: true,
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
        take: 500,
      }),
    ]);

  return (
    <main className="min-h-screen bg-[#f5f7fa] px-5 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Overview
        </Link>
        <div className="mt-6 flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#102a43] text-white">
            <GraduationCap size={24} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-800">
              Administrator workspace
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              Academic management
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Set up programmes, academic periods, classes, courses, and the
              offerings that connect them.
            </p>
          </div>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <SummaryCard icon={GraduationCap} label="Programmes" count={programmes.length} />
          <SummaryCard icon={CalendarDays} label="Academic years" count={academicYears.length} />
          <SummaryCard icon={Layers3} label="Active classes" count={classes.length} />
          <SummaryCard icon={Users} label="Active students" count={students.length} />
          <SummaryCard icon={BookOpen} label="Course offerings" count={offerings.length} />
        </div>

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <AcademicForm
            title="Create programme"
            description="Add a programme to group academic classes and courses."
            action={createProgramme}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Programme code" name="code" />
              <Field label="Programme name" name="name" />
            </div>
            <Field label="Description" name="description" required={false} />
          </AcademicForm>

          <AcademicForm
            title="Create academic year"
            description="Define the academic year. Setting it as current makes it the only current year."
            action={createAcademicYear}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Year code" name="code" />
              <Field label="Year name" name="name" />
            </div>
            <DateRangeFields />
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input name="isCurrent" type="checkbox" className="size-4 accent-blue-800" />
              Set as current academic year
            </label>
          </AcademicForm>

          <AcademicForm
            title="Create semester"
            description="A semester belongs to one academic year and uses a unique period number within it."
            action={createSemester}
          >
            <Field label="Academic year" name="academicYearId">
              {academicYears.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name} ({year.code})
                </option>
              ))}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Semester name" name="name" />
              <Field label="Semester number" name="number" type="number" min={1} max={20} />
            </div>
            <DateRangeFields />
          </AcademicForm>

          <AcademicForm
            title="Create class"
            description="Add a configurable academic level within an active programme."
            action={createAcademicClass}
          >
            <Field label="Programme" name="programmeId">
              {programmes.map((programme) => (
                <option key={programme.id} value={programme.id}>
                  {programme.name} ({programme.code})
                </option>
              ))}
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Class code" name="code" />
              <Field label="Class name" name="name" />
              <Field label="Level" name="level" type="number" min={1} max={20} />
            </div>
            <Field label="Description" name="description" required={false} />
          </AcademicForm>

          <AcademicForm
            title="Create course"
            description="Add a catalogue course, optionally scoped to a programme."
            action={createCourse}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Course code" name="code" />
              <Field label="Course title" name="title" />
            </div>
            <Field label="Programme (optional)" name="programmeId" required={false}>
              {programmes.map((programme) => (
                <option key={programme.id} value={programme.id}>
                  {programme.name} ({programme.code})
                </option>
              ))}
            </Field>
            <Field label="Credit hours" name="creditHours" type="number" min={1} max={60} />
            <Field label="Description" name="description" required={false} />
          </AcademicForm>

          <AcademicForm
            title="Offer course to a class"
            description="Connect a course to a class, academic year, and semester."
            action={createCourseOffering}
          >
            <Field label="Course" name="courseId">
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} — {course.title}
                </option>
              ))}
            </Field>
            <Field label="Class" name="classId">
              {classes.map((academicClass) => (
                <option key={academicClass.id} value={academicClass.id}>
                  {academicClass.code} — {academicClass.name} ({academicClass.programme.code})
                </option>
              ))}
            </Field>
            <Field label="Academic year" name="academicYearId">
              {academicYears.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name} ({year.code})
                </option>
              ))}
            </Field>
            <Field label="Semester" name="semesterId">
              {semesters.map((semester) => (
                <option key={semester.id} value={semester.id}>
                  {semester.name} — {semester.academicYear.code}
                </option>
              ))}
            </Field>
          </AcademicForm>

          <AcademicForm
            title="Enrol a student"
            description="Enrol an active student profile in one matching programme class for the selected academic year."
            action={enrollStudent}
          >
            <Field label="Student" name="studentId">
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.studentNumber} — {student.user.firstName} {student.user.lastName} ({student.programme.code})
                </option>
              ))}
            </Field>
            <Field label="Class" name="classId">
              {classes.map((academicClass) => (
                <option key={academicClass.id} value={academicClass.id}>
                  {academicClass.code} — {academicClass.name} ({academicClass.programme.code})
                </option>
              ))}
            </Field>
            <Field label="Academic year" name="academicYearId">
              {academicYears.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name} ({year.code})
                </option>
              ))}
            </Field>
          </AcademicForm>

          <AcademicForm
            title="Assign staff to a course"
            description="Assign an active lecturer or teaching assistant with an existing staff profile."
            action={assignStaffToCourse}
          >
            <Field label="Staff member" name="userId">
              {staffMembers.map((staffMember) => (
                <option key={staffMember.id} value={staffMember.id}>
                  {staffMember.firstName} {staffMember.lastName} — {staffMember.userRoles.map(({ role }) => role.name.replaceAll("_", " ")).join(", ")} ({staffMember.email})
                </option>
              ))}
            </Field>
            <Field label="Course offering" name="courseOfferingId">
              {offerings.map((offering) => (
                <option key={offering.id} value={offering.id}>
                  {offering.course.code} — {offering.academicClass.code}, {offering.academicYear.code}, {offering.semester.name}
                </option>
              ))}
            </Field>
          </AcademicForm>

          <AcademicForm
            title="Schedule a weekly course meeting"
            description="Meetings repeat weekly within the offering's semester. Times use Ghana time (GMT)."
            action={createCourseMeetingSlot}
          >
            <Field label="Course offering" name="courseOfferingId">
              {offerings.map((offering) => (
                <option key={offering.id} value={offering.id}>
                  {offering.course.code} — {offering.academicClass.code}, {offering.academicYear.code}, {offering.semester.name}
                </option>
              ))}
            </Field>
            <Field label="Day of week" name="dayOfWeek">
              <option value="1">Monday</option>
              <option value="2">Tuesday</option>
              <option value="3">Wednesday</option>
              <option value="4">Thursday</option>
              <option value="5">Friday</option>
              <option value="6">Saturday</option>
              <option value="7">Sunday</option>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts" name="startsAt" type="time" />
              <Field label="Ends" name="endsAt" type="time" />
            </div>
            <Field label="Room or location" name="location" required={false} />
          </AcademicForm>
        </div>

        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="font-semibold">Weekly course timetable</h2>
            <p className="mt-1 text-sm text-slate-500">
              Recurring meetings run during the semester for each course offering.
              Times are Ghana time (GMT).
            </p>
          </div>
          {meetingSlots.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th scope="col" className="pb-3 pr-4 font-medium">Day</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Time</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Course and class</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Academic period</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Location</th>
                    <th scope="col" className="pb-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {meetingSlots.map((slot) => (
                    <tr key={slot.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-3 pr-4">{weekdayName(slot.dayOfWeek)}</td>
                      <td className="py-3 pr-4">
                        {formatMeetingTime(slot.startMinute)}–{formatMeetingTime(slot.endMinute)}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="font-medium">{slot.courseOffering.course.code}</span>
                        <span className="ml-2 text-slate-500">{slot.courseOffering.academicClass.code}</span>
                      </td>
                      <td className="py-3 pr-4">
                        {slot.courseOffering.academicYear.code}, {slot.courseOffering.semester.name}
                      </td>
                      <td className="py-3 pr-4">{slot.location ?? "—"}</td>
                      <td className="py-3">
                        <DeleteMeetingSlot slotId={slot.id} action={deleteCourseMeetingSlot} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 px-4 py-5 text-sm text-slate-500">
              No recurring course meetings have been scheduled.
            </p>
          )}
          {meetingSlots.length === 500 ? (
            <p className="mt-3 text-xs text-slate-500">
              Showing the first 500 meeting slots.
            </p>
          ) : null}
        </section>

        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="font-semibold">Course offerings</h2>
            <p className="mt-1 text-sm text-slate-500">
              Courses currently connected to classes and academic periods.
            </p>
          </div>
          {offerings.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th scope="col" className="pb-3 pr-4 font-medium">Course</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Class</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Academic year</th>
                    <th scope="col" className="pb-3 font-medium">Semester</th>
                    <th scope="col" className="pb-3 pl-4 font-medium">Assigned staff</th>
                  </tr>
                </thead>
                <tbody>
                  {offerings.map((offering) => (
                    <tr key={offering.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-3 pr-4">
                        <span className="font-medium">{offering.course.code}</span>
                        <span className="ml-2 text-slate-500">{offering.course.title}</span>
                      </td>
                      <td className="py-3 pr-4">{offering.academicClass.code}</td>
                      <td className="py-3 pr-4">{offering.academicYear.code}</td>
                      <td className="py-3">{offering.semester.name}</td>
                      <td className="py-3 pl-4">
                        {offering.staff.length
                          ? offering.staff
                              .map(({ user: staffUser }) => `${staffUser.firstName} ${staffUser.lastName}`)
                              .join(", ")
                          : <span className="text-slate-400">Unassigned</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 px-4 py-5 text-sm text-slate-500">
              No course offerings yet. Create the academic structure above, then
              offer a course to a class.
            </p>
          )}
        </section>

        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="font-semibold">Active class enrolments</h2>
            <p className="mt-1 text-sm text-slate-500">
              Showing the latest 100 active enrolments.
            </p>
          </div>
          {enrollments.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th scope="col" className="pb-3 pr-4 font-medium">Student</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Student number</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Class</th>
                    <th scope="col" className="pb-3 font-medium">Academic year</th>
                  </tr>
                </thead>
                <tbody>
                  {enrollments.map((enrollment) => (
                    <tr key={enrollment.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-3 pr-4">
                        {enrollment.student.user.firstName} {enrollment.student.user.lastName}
                      </td>
                      <td className="py-3 pr-4">{enrollment.student.studentNumber}</td>
                      <td className="py-3 pr-4">{enrollment.academicClass.code}</td>
                      <td className="py-3">{enrollment.academicYear.code}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 px-4 py-5 text-sm text-slate-500">
              No active student enrolments yet.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  count,
}: {
  icon: typeof GraduationCap;
  label: string;
  count: number;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-blue-800">
        <Icon size={19} aria-hidden="true" />
      </span>
      <div>
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-lg font-semibold">{count}</p>
      </div>
    </div>
  );
}

function weekdayName(dayOfWeek: number) {
  return [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ][dayOfWeek - 1] ?? "Unknown day";
}

function formatMeetingTime(minute: number) {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function PageLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5">
      <p className="text-sm text-slate-500">Loading academic records...</p>
    </main>
  );
}
