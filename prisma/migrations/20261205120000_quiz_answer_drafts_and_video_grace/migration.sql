-- AlterTable
ALTER TABLE "QuizQuestionAttempt" ADD COLUMN     "draftResponse" JSONB,
ADD COLUMN     "draftSavedAt" TIMESTAMP(3),
ADD COLUMN     "videoUploadStartedAt" TIMESTAMP(3);
