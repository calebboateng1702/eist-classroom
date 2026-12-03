import { z } from "zod";
import { generateGeminiImageAnalysis } from "@/lib/gemini";

export {
  MAX_PROCTORING_IMAGE_BYTES,
  MAX_VIDEO_ANSWER_BYTES,
  MAX_VIDEO_ANSWER_SECONDS,
  PROCTORING_CAPTURE_INTERVAL_MS,
  QUIZ_MEDIA_RETENTION_DAYS,
} from "@/lib/quiz-media-constants";
import { QUIZ_MEDIA_RETENTION_DAYS } from "@/lib/quiz-media-constants";

const proctoringFlagsSchema = z.object({
  extraPerson: z.boolean(),
  secondDevice: z.boolean(),
  cameraBlocked: z.boolean(),
  notInFrame: z.boolean(),
}).strict();

export type ProctoringFlags = z.infer<typeof proctoringFlagsSchema>;

export function readProctoringFlags(value: unknown): ProctoringFlags | null {
  const parsed = proctoringFlagsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseProctoringFlags(response: string): ProctoringFlags {
  let value: unknown;
  try {
    value = JSON.parse(response);
  } catch {
    throw new Error("The AI service returned invalid proctoring data.");
  }
  const parsed = readProctoringFlags(value);
  if (!parsed) {
    throw new Error("The AI service returned invalid proctoring data.");
  }
  return parsed;
}

export async function analyzeQuizProctoringSnapshot(
  image: Uint8Array,
): Promise<ProctoringFlags> {
  const response = await generateGeminiImageAnalysis({
    image,
    mimeType: "image/jpeg",
    prompt: [
      "Review this webcam still for the following visible conditions only:",
      "extraPerson: more than one person is clearly visible;",
      "secondDevice: a phone or tablet is clearly being actively used;",
      "cameraBlocked: the lens appears covered, the image is almost entirely black, or the image is clearly not a live camera view;",
      "notInFrame: no person is visible.",
      "Be conservative: set a flag to true only when the visual evidence is clear; use false when uncertain.",
      "Do not identify anyone, use facial recognition, infer identity, infer intent, or decide whether cheating occurred.",
      "These are advisory review signals, not proof.",
      'Return JSON only with exactly these four boolean fields: {"extraPerson":false,"secondDevice":false,"cameraBlocked":false,"notInFrame":false}.',
    ].join(" "),
  });
  return parseProctoringFlags(response);
}

export function isSupportedVideoContentType(contentType: string) {
  return ["video/webm", "video/mp4", "video/quicktime"].includes(
    contentType.split(";")[0].trim().toLowerCase(),
  );
}

export function hasSupportedVideoSignature(
  contentType: string,
  header: Uint8Array,
) {
  const normalizedType = contentType.split(";")[0].trim().toLowerCase();
  if (normalizedType === "video/webm") {
    return header.length >= 4 &&
      header[0] === 0x1a &&
      header[1] === 0x45 &&
      header[2] === 0xdf &&
      header[3] === 0xa3;
  }
  if (normalizedType === "video/mp4" || normalizedType === "video/quicktime") {
    return header.length >= 8 &&
      header[4] === 0x66 &&
      header[5] === 0x74 &&
      header[6] === 0x79 &&
      header[7] === 0x70;
  }
  return false;
}

export function addQuizMediaRetentionDays(date: Date, days = QUIZ_MEDIA_RETENTION_DAYS) {
  const expiresAt = new Date(date);
  expiresAt.setUTCDate(expiresAt.getUTCDate() + days);
  return expiresAt;
}
