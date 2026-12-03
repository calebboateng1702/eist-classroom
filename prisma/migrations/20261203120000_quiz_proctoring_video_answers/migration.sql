ALTER TYPE "QuestionType" ADD VALUE 'VIDEO_ANSWER';

CREATE TYPE "ProctoringAnalysisStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');
CREATE TYPE "ProctoringReviewOutcome" AS ENUM ('NO_CONCERN', 'NEEDS_FOLLOW_UP', 'INCONCLUSIVE');

ALTER TABLE "Quiz"
ADD COLUMN "webcamProctoringEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "QuizSession"
ADD COLUMN "webcamConsentGiven" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "webcamConsentAt" TIMESTAMP(3);

ALTER TABLE "QuizQuestionAttempt"
ADD COLUMN "videoStorageKey" TEXT,
ADD COLUMN "videoFileName" TEXT,
ADD COLUMN "videoContentType" TEXT,
ADD COLUMN "videoSizeBytes" INTEGER,
ADD COLUMN "videoUploadedAt" TIMESTAMP(3),
ADD COLUMN "videoExpiresAt" TIMESTAMP(3);

CREATE INDEX "QuizQuestionAttempt_videoExpiresAt_idx"
ON "QuizQuestionAttempt"("videoExpiresAt");

CREATE TABLE "QuizProctoringSnapshot" (
    "id" UUID NOT NULL,
    "quizSessionId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "captureSlot" INTEGER NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "analysisStatus" "ProctoringAnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "flags" JSONB,
    "hasFlags" BOOLEAN NOT NULL DEFAULT false,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "reviewOutcome" "ProctoringReviewOutcome",
    "reviewNote" TEXT,

    CONSTRAINT "QuizProctoringSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "QuizProctoringSnapshot_quizSessionId_captureSlot_key"
ON "QuizProctoringSnapshot"("quizSessionId", "captureSlot");
CREATE INDEX "QuizProctoringSnapshot_quizSessionId_capturedAt_idx"
ON "QuizProctoringSnapshot"("quizSessionId", "capturedAt");
CREATE INDEX "QuizProctoringSnapshot_expiresAt_idx"
ON "QuizProctoringSnapshot"("expiresAt");
CREATE INDEX "QuizProctoringSnapshot_hasFlags_capturedAt_idx"
ON "QuizProctoringSnapshot"("hasFlags", "capturedAt");

ALTER TABLE "QuizProctoringSnapshot"
ADD CONSTRAINT "QuizProctoringSnapshot_quizSessionId_fkey"
FOREIGN KEY ("quizSessionId") REFERENCES "QuizSession"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "QuizProctoringSnapshot"
ADD CONSTRAINT "QuizProctoringSnapshot_reviewedById_fkey"
FOREIGN KEY ("reviewedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
