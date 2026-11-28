CREATE TABLE "CourseMeetingSlot" (
    "id" UUID NOT NULL,
    "courseOfferingId" UUID NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "location" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseMeetingSlot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CourseMeetingSlot_dayOfWeek_check" CHECK ("dayOfWeek" BETWEEN 1 AND 7),
    CONSTRAINT "CourseMeetingSlot_startMinute_check" CHECK ("startMinute" BETWEEN 0 AND 1439),
    CONSTRAINT "CourseMeetingSlot_endMinute_check" CHECK ("endMinute" BETWEEN 1 AND 1440),
    CONSTRAINT "CourseMeetingSlot_duration_check" CHECK ("endMinute" > "startMinute")
);

CREATE INDEX "CourseMeetingSlot_courseOfferingId_dayOfWeek_startMinute_idx"
    ON "CourseMeetingSlot"("courseOfferingId", "dayOfWeek", "startMinute");

ALTER TABLE "CourseMeetingSlot"
    ADD CONSTRAINT "CourseMeetingSlot_courseOfferingId_fkey"
    FOREIGN KEY ("courseOfferingId") REFERENCES "CourseOffering"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
