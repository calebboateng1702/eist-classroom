-- CreateEnum
CREATE TYPE "PresentationMode" AS ENUM ('INDIVIDUAL', 'GROUP');

-- CreateEnum
CREATE TYPE "PresentationAssessmentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PresentationEntryStatus" AS ENUM ('PLANNED', 'SCHEDULED', 'SUBMITTED', 'PRESENTED', 'GRADED');

-- CreateTable
CREATE TABLE "PresentationAssessment" (
    "id" UUID NOT NULL,
    "courseOfferingId" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "mode" "PresentationMode" NOT NULL,
    "status" "PresentationAssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "resultsPublishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PresentationAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PresentationEntry" (
    "id" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "durationMinutes" INTEGER,
    "location" TEXT,
    "status" "PresentationEntryStatus" NOT NULL DEFAULT 'PLANNED',
    "submissionText" TEXT,
    "fileUrl" TEXT,
    "fileName" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PresentationEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PresentationParticipant" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PresentationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PresentationRubricCriterion" (
    "id" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "weight" DOUBLE PRECISION NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PresentationRubricCriterion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PresentationGrade" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "gradedById" UUID NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "comments" TEXT,
    "gradedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PresentationGrade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PresentationCriterionScore" (
    "id" UUID NOT NULL,
    "gradeId" UUID NOT NULL,
    "criterionId" UUID NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "comments" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PresentationCriterionScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PresentationAssessment_courseOfferingId_status_idx" ON "PresentationAssessment"("courseOfferingId", "status");

-- CreateIndex
CREATE INDEX "PresentationAssessment_createdById_idx" ON "PresentationAssessment"("createdById");

-- CreateIndex
CREATE INDEX "PresentationEntry_assessmentId_scheduledAt_idx" ON "PresentationEntry"("assessmentId", "scheduledAt");

-- CreateIndex
CREATE INDEX "PresentationEntry_status_idx" ON "PresentationEntry"("status");

-- CreateIndex
CREATE INDEX "PresentationParticipant_studentId_idx" ON "PresentationParticipant"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "PresentationParticipant_entryId_studentId_key" ON "PresentationParticipant"("entryId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "PresentationRubricCriterion_assessmentId_position_key" ON "PresentationRubricCriterion"("assessmentId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "PresentationGrade_entryId_key" ON "PresentationGrade"("entryId");

-- CreateIndex
CREATE UNIQUE INDEX "PresentationCriterionScore_gradeId_criterionId_key" ON "PresentationCriterionScore"("gradeId", "criterionId");

-- AddForeignKey
ALTER TABLE "PresentationAssessment" ADD CONSTRAINT "PresentationAssessment_courseOfferingId_fkey" FOREIGN KEY ("courseOfferingId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationAssessment" ADD CONSTRAINT "PresentationAssessment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationEntry" ADD CONSTRAINT "PresentationEntry_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "PresentationAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationParticipant" ADD CONSTRAINT "PresentationParticipant_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "PresentationEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationParticipant" ADD CONSTRAINT "PresentationParticipant_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationRubricCriterion" ADD CONSTRAINT "PresentationRubricCriterion_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "PresentationAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationGrade" ADD CONSTRAINT "PresentationGrade_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "PresentationEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationGrade" ADD CONSTRAINT "PresentationGrade_gradedById_fkey" FOREIGN KEY ("gradedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationCriterionScore" ADD CONSTRAINT "PresentationCriterionScore_gradeId_fkey" FOREIGN KEY ("gradeId") REFERENCES "PresentationGrade"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresentationCriterionScore" ADD CONSTRAINT "PresentationCriterionScore_criterionId_fkey" FOREIGN KEY ("criterionId") REFERENCES "PresentationRubricCriterion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
