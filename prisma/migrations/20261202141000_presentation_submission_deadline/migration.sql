ALTER TABLE "PresentationEntry" ADD COLUMN "submissionDueAt" TIMESTAMP(3);

CREATE INDEX "PresentationEntry_submissionDueAt_idx" ON "PresentationEntry"("submissionDueAt");
