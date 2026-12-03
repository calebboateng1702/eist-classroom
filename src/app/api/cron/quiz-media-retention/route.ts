import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { deletePrivateDocument } from "@/lib/private-file-storage";
import { prisma } from "@/lib/prisma";

export const maxDuration = 60;

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || !supplied) return false;
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json(
      { error: "Quiz media retention is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const now = new Date();
  const [expiredSnapshots, expiredVideos] = await Promise.all([
    prisma.quizProctoringSnapshot.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true, storageKey: true },
      orderBy: { expiresAt: "asc" },
      take: 100,
    }),
    prisma.quizQuestionAttempt.findMany({
      where: {
        videoExpiresAt: { lte: now },
        videoStorageKey: { not: null },
      },
      select: { id: true, videoStorageKey: true },
      orderBy: { videoExpiresAt: "asc" },
      take: 100,
    }),
  ]);

  let deletedSnapshots = 0;
  let deletedVideos = 0;
  let failed = 0;
  for (const snapshot of expiredSnapshots) {
    try {
      await deletePrivateDocument(snapshot.storageKey);
      await prisma.quizProctoringSnapshot.delete({ where: { id: snapshot.id } });
      deletedSnapshots += 1;
    } catch (error) {
      failed += 1;
      console.error("Expired proctoring image could not be deleted:", error);
    }
  }
  for (const video of expiredVideos) {
    if (!video.videoStorageKey) continue;
    try {
      await deletePrivateDocument(video.videoStorageKey);
      await prisma.quizQuestionAttempt.updateMany({
        where: { id: video.id, videoStorageKey: video.videoStorageKey },
        data: {
          videoStorageKey: null,
          videoFileName: null,
          videoContentType: null,
          videoSizeBytes: null,
          videoUploadedAt: null,
          videoExpiresAt: null,
        },
      });
      deletedVideos += 1;
    } catch (error) {
      failed += 1;
      console.error("Expired quiz video could not be deleted:", error);
    }
  }

  const result = { deletedSnapshots, deletedVideos, failed };
  return NextResponse.json(result, {
    status: failed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
