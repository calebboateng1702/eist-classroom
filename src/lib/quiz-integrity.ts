import { z } from "zod";

/** Browser-side integrity signals recorded as QuizEvent rows. */
export const INTEGRITY_EVENT_TYPES = [
  "MONITOR_STARTED",
  "FULLSCREEN_EXITED",
  "TAB_HIDDEN",
  "WINDOW_BLURRED",
  "DEVTOOLS_DETECTED",
  "COPY_ATTEMPT",
  "PASTE_ATTEMPT",
  "CUT_ATTEMPT",
  "SECOND_MONITOR_DETECTED",
  "WEBCAM_DISABLED",
] as const;

export type IntegrityEventType = (typeof INTEGRITY_EVENT_TYPES)[number];

export const integrityEventSchema = z.object({
  type: z.enum(INTEGRITY_EVENT_TYPES),
});

/** Per-session cap so a noisy client cannot flood the table. */
export const MAX_INTEGRITY_EVENTS_PER_SESSION = 300;

export type IntegrityTier = "NO_ISSUES" | "SOME_ISSUES" | "MAJOR_ISSUES";

export type IntegritySummary = {
  tier: IntegrityTier;
  fullscreenExits: number;
  tabSwitches: number;
  devtools: number;
  clipboardAttempts: number;
  secondMonitor: number;
  webcamDisabled: number;
  flaggedSnapshots: number;
  reasons: string[];
};

export const TIER_LABELS: Record<IntegrityTier, string> = {
  NO_ISSUES: "No issues",
  SOME_ISSUES: "Some issues",
  MAJOR_ISSUES: "Major issues",
};

// Thresholds are advisory review aids, never automatic penalties.
const FREQUENT_EXITS = 5;
const FREQUENT_TAB_SWITCHES = 5;
const FREQUENT_DEVTOOLS = 3;
const FREQUENT_CLIPBOARD = 5;
const MULTIPLE_FLAGGED_SNAPSHOTS = 2;

export function summarizeIntegrity(input: {
  eventTypes: string[];
  flaggedSnapshots: number;
}): IntegritySummary {
  const count = (...types: IntegrityEventType[]) =>
    input.eventTypes.filter((type) =>
      (types as string[]).includes(type),
    ).length;

  const fullscreenExits = count("FULLSCREEN_EXITED");
  const tabSwitches = count("TAB_HIDDEN", "WINDOW_BLURRED");
  const devtools = count("DEVTOOLS_DETECTED");
  const clipboardAttempts = count("COPY_ATTEMPT", "PASTE_ATTEMPT", "CUT_ATTEMPT");
  const secondMonitor = count("SECOND_MONITOR_DETECTED");
  const webcamDisabled = count("WEBCAM_DISABLED");
  const flaggedSnapshots = input.flaggedSnapshots;

  const major: string[] = [];
  if (fullscreenExits >= FREQUENT_EXITS) {
    major.push(`${fullscreenExits} full-screen exits`);
  }
  if (tabSwitches >= FREQUENT_TAB_SWITCHES) {
    major.push(`${tabSwitches} tab or window switches`);
  }
  if (devtools >= FREQUENT_DEVTOOLS) {
    major.push(`developer tools detected ${devtools} times`);
  }
  if (clipboardAttempts >= FREQUENT_CLIPBOARD) {
    major.push(`${clipboardAttempts} copy/paste attempts`);
  }
  if (webcamDisabled > 0) major.push("webcam disabled during the quiz");
  if (secondMonitor > 0) major.push("second monitor connected during the quiz");
  if (flaggedSnapshots >= MULTIPLE_FLAGGED_SNAPSHOTS) {
    major.push(`${flaggedSnapshots} webcam snapshots flagged`);
  }

  const minor: string[] = [];
  if (fullscreenExits > 0 && fullscreenExits < FREQUENT_EXITS) {
    minor.push(`${fullscreenExits} full-screen exit${fullscreenExits === 1 ? "" : "s"}`);
  }
  if (tabSwitches > 0 && tabSwitches < FREQUENT_TAB_SWITCHES) {
    minor.push(`${tabSwitches} tab or window switch${tabSwitches === 1 ? "" : "es"}`);
  }
  if (devtools > 0 && devtools < FREQUENT_DEVTOOLS) {
    minor.push("developer tools detected");
  }
  if (clipboardAttempts > 0 && clipboardAttempts < FREQUENT_CLIPBOARD) {
    minor.push(`${clipboardAttempts} copy/paste attempt${clipboardAttempts === 1 ? "" : "s"}`);
  }
  if (flaggedSnapshots === 1) minor.push("1 webcam snapshot flagged");

  const tier: IntegrityTier = major.length
    ? "MAJOR_ISSUES"
    : minor.length
      ? "SOME_ISSUES"
      : "NO_ISSUES";

  return {
    tier,
    fullscreenExits,
    tabSwitches,
    devtools,
    clipboardAttempts,
    secondMonitor,
    webcamDisabled,
    flaggedSnapshots,
    reasons: [...major, ...minor],
  };
}
