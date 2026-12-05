"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { IntegrityEventType } from "@/lib/quiz-integrity";

type Blocker = "fullscreen" | "second-monitor" | null;

// Heuristic only: docked developer tools change the gap between the outer and
// inner window size. Treated as an advisory signal, never as proof.
const DEVTOOLS_GAP_PX = 200;

type ExtendedScreen = Screen &
  EventTarget & {
    isExtended?: boolean;
  };

export function IntegrityMonitor({ sessionId }: { sessionId: string }) {
  const [blocker, setBlocker] = useState<Blocker>("fullscreen");
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const [fullscreenWaived, setFullscreenWaived] = useState(false);
  const lastDevtoolsRef = useRef(false);

  const report = useCallback(
    (type: IntegrityEventType) => {
      void fetch(`/api/quizzes/attempt/${sessionId}/integrity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        keepalive: true,
        body: JSON.stringify({ type }),
      }).catch(() => {
        // Monitoring must never interrupt the quiz.
      });
    },
    [sessionId],
  );

  const requestFullscreen = useCallback(async () => {
    try {
      await document.documentElement.requestFullscreen();
      setBlocker((current) => (current === "fullscreen" ? null : current));
    } catch {
      // Some browsers (for example iPhone Safari) cannot enter full screen.
      setFullscreenFailed(true);
    }
  }, []);

  const continueWithoutFullscreen = useCallback(() => {
    setFullscreenWaived(true);
    setBlocker((current) => (current === "fullscreen" ? null : current));
    report("FULLSCREEN_EXITED");
  }, [report]);

  useEffect(() => {
    report("MONITOR_STARTED");

    const canFullscreen = Boolean(document.documentElement.requestFullscreen);
    const onFullscreenChange = () => {
      if (document.fullscreenElement) {
        setBlocker((current) => (current === "fullscreen" ? null : current));
      } else if (canFullscreen) {
        report("FULLSCREEN_EXITED");
        setBlocker((current) => current ?? "fullscreen");
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") report("TAB_HIDDEN");
    };
    // Blur without a hidden tab covers switching to another window.
    const onBlur = () => {
      if (document.visibilityState === "visible") report("WINDOW_BLURRED");
    };

    const block = (type: IntegrityEventType) => (event: Event) => {
      event.preventDefault();
      report(type);
    };
    const onCopy = block("COPY_ATTEMPT");
    const onPaste = block("PASTE_ATTEMPT");
    const onCut = block("CUT_ATTEMPT");
    const onContextMenu = (event: Event) => event.preventDefault();

    const checkDevtools = () => {
      const gap =
        Math.max(
          window.outerWidth - window.innerWidth,
          window.outerHeight - window.innerHeight,
        ) > DEVTOOLS_GAP_PX;
      if (gap && !lastDevtoolsRef.current) report("DEVTOOLS_DETECTED");
      lastDevtoolsRef.current = gap;
    };
    const devtoolsTimer = window.setInterval(checkDevtools, 2000);

    const extendedScreen = window.screen as ExtendedScreen;
    const checkMonitors = () => {
      if (extendedScreen.isExtended) {
        report("SECOND_MONITOR_DETECTED");
        setBlocker("second-monitor");
      } else {
        setBlocker((current) => (current === "second-monitor" ? null : current));
      }
    };
    checkMonitors();
    extendedScreen.addEventListener?.("change", checkMonitors);

    const onWebcamLost = () => report("WEBCAM_DISABLED");

    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopy);
    document.addEventListener("paste", onPaste);
    document.addEventListener("cut", onCut);
    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("eist:webcam-lost", onWebcamLost);

    return () => {
      window.clearInterval(devtoolsTimer);
      extendedScreen.removeEventListener?.("change", checkMonitors);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("eist:webcam-lost", onWebcamLost);
    };
  }, [report]);

  if (!blocker) {
    return (
      <p className="mb-4 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/75">
        This quiz records full-screen exits, tab switching, copy/paste attempts,
        developer tools use, your network location, and display changes for
        instructor review. These are review signals, not automatic penalties.
      </p>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#00381f] p-4 text-white"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="integrity-title"
    >
      <section className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
        {blocker === "fullscreen" ? (
          <>
            <h2 id="integrity-title" className="text-xl font-bold">
              Return to full screen to continue
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              The question is hidden while this quiz is not in full screen. The
              timer keeps running.
            </p>
            <button
              type="button"
              onClick={() => void requestFullscreen()}
              className="mt-5 w-full rounded-xl bg-[#006b3f] px-4 py-3 text-sm font-bold text-white hover:bg-[#005531]"
            >
              Enter full screen
            </button>
            {fullscreenFailed && !fullscreenWaived ? (
              <button
                type="button"
                onClick={continueWithoutFullscreen}
                className="mt-3 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                My browser cannot use full screen: continue (this is logged)
              </button>
            ) : null}
          </>
        ) : (
          <>
            <h2 id="integrity-title" className="text-xl font-bold">
              Disconnect the extra display
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              A second monitor was detected. Your progress is paused until you
              disconnect it. The timer keeps running.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
