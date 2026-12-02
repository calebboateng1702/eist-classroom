ALTER TYPE "NotificationType" ADD VALUE 'FORUM';

ALTER TABLE "Notification" ADD COLUMN "link" TEXT;

CREATE TABLE "CourseForumReadState" (
    "userId" UUID NOT NULL,
    "courseOfferingId" UUID NOT NULL,
    "lastReadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseForumReadState_pkey" PRIMARY KEY ("userId", "courseOfferingId")
);

CREATE INDEX "CourseForumReadState_courseOfferingId_lastReadAt_idx"
    ON "CourseForumReadState"("courseOfferingId", "lastReadAt");

ALTER TABLE "CourseForumReadState" ADD CONSTRAINT "CourseForumReadState_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseForumReadState" ADD CONSTRAINT "CourseForumReadState_courseOfferingId_fkey"
    FOREIGN KEY ("courseOfferingId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;
