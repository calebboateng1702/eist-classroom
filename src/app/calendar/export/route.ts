import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import {
  canAccessCalendar,
  resolveCalendarRange,
  getCalendarEvents,
  type CalendarAccess,
} from "@/lib/calendar-events";
import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response("Authentication required.", { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      status: true,
      mustChangePassword: true,
      userRoles: {
        select: {
          role: {
            select: {
              name: true,
              permissions: {
                select: { permission: { select: { name: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!user || user.status !== "ACTIVE") {
    return new Response("Authentication required.", { status: 401 });
  }
  if (user.mustChangePassword) {
    return new Response("Change your temporary password before exporting the calendar.", {
      status: 403,
    });
  }

  const access: CalendarAccess = {
    id: session.user.id,
    roles: user.userRoles.map(({ role }) => role.name),
    permissions: [
      ...new Set(
        user.userRoles.flatMap(({ role }) =>
          role.permissions.map(({ permission }) => permission.name),
        ),
      ),
    ],
  };
  if (!canAccessCalendar(access)) {
    return new Response("Calendar permission required.", { status: 403 });
  }

  const now = new Date();
  const range = resolveCalendarRange(new URL(request.url).searchParams.get("range"));
  const events = await getCalendarEvents(
    access,
    now,
    new Date(now.getTime() + range.days * DAY_MS),
  );
  const calendar = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EIST CLASSROOM//Academic Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:EIST CLASSROOM",
    "X-WR-TIMEZONE:Africa/Accra",
    ...events.flatMap((event) => {
      const end =
        event.endsAt && event.endsAt > event.startsAt
          ? event.endsAt
          : new Date(event.startsAt.getTime() + 60 * 1000);
      return [
        "BEGIN:VEVENT",
        `UID:${escapeIcsText(`${event.id}@eist-classroom`)}`,
        `DTSTAMP:${formatUtc(now)}`,
        `DTSTART:${formatUtc(event.startsAt)}`,
        `DTEND:${formatUtc(end)}`,
        `SUMMARY:${escapeIcsText(event.title)}`,
        `DESCRIPTION:${escapeIcsText(`${event.course} - ${event.description}`)}`,
        `CATEGORIES:${event.kind.toUpperCase()}`,
        ...(event.kind === "assignment" || event.kind === "announcement"
          ? ["TRANSP:TRANSPARENT"]
          : []),
        "END:VEVENT",
      ];
    }),
    "END:VCALENDAR",
  ].flatMap(foldIcsLine).join("\r\n") + "\r\n";

  return new Response(calendar, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="eist-classroom-calendar.ics"',
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function formatUtc(value: Date) {
  return value
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(value: string) {
  return value
    .replaceAll("\\", "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

const textEncoder = new TextEncoder();

function foldIcsLine(line: string) {
  const folded: string[] = [];
  let current = "";
  let byteLength = 0;
  for (const character of line) {
    const characterLength = textEncoder.encode(character).length;
    if (byteLength + characterLength > 75) {
      folded.push(current);
      current = ` ${character}`;
      byteLength = 1 + characterLength;
    } else {
      current += character;
      byteLength += characterLength;
    }
  }
  folded.push(current);
  return folded;
}
