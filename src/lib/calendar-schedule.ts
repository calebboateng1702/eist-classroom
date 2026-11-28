export type WeeklySchedule = {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  semesterStartsAt: Date;
  semesterEndsAt: Date;
};

export type MeetingOccurrence = {
  startsAt: Date;
  endsAt: Date;
  dateId: string;
};

export function expandWeeklySchedule(
  schedule: WeeklySchedule,
  from: Date,
  until: Date,
): MeetingOccurrence[] {
  const firstDate = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()),
  );
  if (firstDate < schedule.semesterStartsAt) {
    firstDate.setTime(
      Date.UTC(
        schedule.semesterStartsAt.getUTCFullYear(),
        schedule.semesterStartsAt.getUTCMonth(),
        schedule.semesterStartsAt.getUTCDate(),
      ),
    );
  }
  const lastDate = new Date(until);
  if (lastDate >= schedule.semesterEndsAt) {
    lastDate.setTime(
      Date.UTC(
        schedule.semesterEndsAt.getUTCFullYear(),
        schedule.semesterEndsAt.getUTCMonth(),
        schedule.semesterEndsAt.getUTCDate(),
      ),
    );
  }

  const occurrences: MeetingOccurrence[] = [];
  for (
    const occurrenceDate = new Date(firstDate);
    occurrenceDate < lastDate;
    occurrenceDate.setUTCDate(occurrenceDate.getUTCDate() + 1)
  ) {
    const dayOfWeek = occurrenceDate.getUTCDay() || 7;
    if (dayOfWeek !== schedule.dayOfWeek) continue;

    const startsAt = new Date(
      occurrenceDate.getTime() + schedule.startMinute * 60 * 1000,
    );
    if (startsAt < from || startsAt >= until) continue;
    occurrences.push({
      startsAt,
      endsAt: new Date(
        occurrenceDate.getTime() + schedule.endMinute * 60 * 1000,
      ),
      dateId: occurrenceDate.toISOString().slice(0, 10),
    });
  }
  return occurrences;
}
