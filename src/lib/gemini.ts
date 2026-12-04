export class GeminiServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiServiceError";
  }
}

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

type GeminiGenerationOptions = {
  systemInstruction: string;
  prompt: string;
  maxOutputTokens: number;
  responseMimeType?: "application/json";
};

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
};

function getGeminiModel() {
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(model)) {
    throw new GeminiServiceError("The configured Gemini model name is invalid.");
  }
  return model;
}

async function fetchGeminiWithRetry(url: string, init: RequestInit) {
  const request = () =>
    fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });

  const response = await request();
  if (response.status !== 503) {
    return response;
  }

  await new Promise((resolve) => setTimeout(resolve, 500 + Math.random() * 500));
  return request();
}

export async function generateGeminiText({
  systemInstruction,
  prompt,
  maxOutputTokens,
  responseMimeType,
}: GeminiGenerationOptions): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      "AI features are not configured. Set GEMINI_API_KEY on the server.",
    );
  }

  const model = getGeminiModel();
  if (systemInstruction.length > 4000 || prompt.length > 30000) {
    throw new GeminiServiceError("The AI request exceeds the supported size.");
  }

  let response: Response;
  try {
    response = await fetchGeminiWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens,
            ...(responseMimeType ? { responseMimeType } : {}),
          },
        }),
      },
    );
  } catch (error) {
    console.error(
      "Gemini request failed before receiving a response:",
      error instanceof Error ? error.name : "UnknownError",
    );
    throw new GeminiServiceError(
      "The AI service could not be reached. Please try again.",
    );
  }

  if (!response.ok) {
    console.error("Gemini request was rejected with status:", response.status);
    if (response.status === 429) {
      throw new GeminiServiceError(
        "The AI service is busy. Please wait a moment and try again.",
      );
    }
    if (response.status === 503) {
      throw new GeminiServiceError(
        "The AI service is temporarily unavailable. Please wait a moment and try again.",
      );
    }
    throw new GeminiServiceError(
      "The AI service could not complete this request. Please try again.",
    );
  }

  let payload: GeminiResponse;
  try {
    payload = (await response.json()) as GeminiResponse;
  } catch {
    throw new GeminiServiceError("The AI service returned an invalid response.");
  }

  const candidate = payload.candidates?.[0];
  if (!candidate || candidate.finishReason === "SAFETY") {
    throw new GeminiServiceError(
      "The AI service could not safely answer this request.",
    );
  }

  const text = candidate.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!text) {
    throw new GeminiServiceError("The AI service returned no answer.");
  }

  return text;
}

export async function generateGeminiImageAnalysis({
  prompt,
  image,
  mimeType,
}: {
  prompt: string;
  image: Uint8Array;
  mimeType: "image/jpeg";
}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      "AI features are not configured. Set GEMINI_API_KEY on the server.",
    );
  }
  if (image.byteLength === 0 || image.byteLength > 512 * 1024 || prompt.length > 4000) {
    throw new GeminiServiceError("The image-analysis request exceeds the supported size.");
  }

  let response: Response;
  try {
    response = await fetchGeminiWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${getGeminiModel()}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: Buffer.from(image).toString("base64"),
                },
              },
            ],
          }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 256,
            responseMimeType: "application/json",
          },
        }),
      },
    );
  } catch (error) {
    console.error(
      "Gemini image analysis failed before receiving a response:",
      error instanceof Error ? error.name : "UnknownError",
    );
    throw new GeminiServiceError("The AI service could not be reached. Please try again.");
  }

  if (!response.ok) {
    console.error("Gemini image analysis was rejected with status:", response.status);
    if (response.status === 503) {
      throw new GeminiServiceError(
        "The AI service is temporarily unavailable. Please try the image analysis again later.",
      );
    }
    throw new GeminiServiceError(
      response.status === 429
        ? "The AI service is busy. Please wait a moment and try again."
        : "The AI service could not complete this image analysis.",
    );
  }

  let payload: GeminiResponse;
  try {
    payload = (await response.json()) as GeminiResponse;
  } catch {
    throw new GeminiServiceError("The AI service returned an invalid response.");
  }
  const candidate = payload.candidates?.[0];
  if (!candidate || candidate.finishReason === "SAFETY") {
    throw new GeminiServiceError("The AI service could not safely analyze this image.");
  }
  const text = candidate.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!text) {
    throw new GeminiServiceError("The AI service returned no image-analysis result.");
  }
  return text;
}
