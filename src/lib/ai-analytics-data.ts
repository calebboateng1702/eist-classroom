export const AI_ANALYTICS_MIN_SAMPLE_SIZE = 10;

export function isSafeAggregateSample(count: number) {
  return Number.isInteger(count) && count >= AI_ANALYTICS_MIN_SAMPLE_SIZE;
}

export function redactQuestionExcerpt(prompt: string) {
  return prompt
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[redacted]")
    .replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[redacted]")
    .replace(/\b(?:student|learner|candidate|classmate|mr\.?|mrs\.?|ms\.?|miss|dr\.?)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/gi, "[redacted]")
    .replace(/\b[A-Z0-9._%+-]{5,}\b/g, "[redacted]")
    .replace(/\s+/g, " ")
    .slice(0, 220);
}
