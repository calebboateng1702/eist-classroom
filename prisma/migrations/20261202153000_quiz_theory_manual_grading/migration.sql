ALTER TYPE "QuestionType" ADD VALUE 'SHORT_ANSWER';

ALTER TABLE "QuizQuestion"
ADD COLUMN "answerGuide" TEXT;

ALTER TABLE "QuizQuestionAttempt"
ADD COLUMN "manualFeedback" TEXT,
ADD COLUMN "gradedAt" TIMESTAMP(3);

ALTER TABLE "QuizResult"
ADD COLUMN "manualReviewCount" INTEGER NOT NULL DEFAULT 0;
