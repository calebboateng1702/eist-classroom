ALTER TYPE "NotificationType" ADD VALUE 'PRESENTATION';
ALTER TYPE "NotificationType" ADD VALUE 'FEEDBACK';

CREATE TYPE "CourseFeedbackStatus" AS ENUM ('OPEN', 'RESPONDED', 'CLOSED');

CREATE TABLE "CourseFeedback" (
    "id" UUID NOT NULL,
    "courseOfferingId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "recipientUserId" UUID,
    "message" TEXT NOT NULL,
    "response" TEXT,
    "status" "CourseFeedbackStatus" NOT NULL DEFAULT 'OPEN',
    "respondedById" UUID,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseFeedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CourseFeedback_courseOfferingId_createdAt_idx" ON "CourseFeedback"("courseOfferingId", "createdAt");
CREATE INDEX "CourseFeedback_studentId_createdAt_idx" ON "CourseFeedback"("studentId", "createdAt");
CREATE INDEX "CourseFeedback_recipientUserId_status_createdAt_idx" ON "CourseFeedback"("recipientUserId", "status", "createdAt");

ALTER TABLE "CourseFeedback" ADD CONSTRAINT "CourseFeedback_courseOfferingId_fkey" FOREIGN KEY ("courseOfferingId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseFeedback" ADD CONSTRAINT "CourseFeedback_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseFeedback" ADD CONSTRAINT "CourseFeedback_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CourseFeedback" ADD CONSTRAINT "CourseFeedback_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
