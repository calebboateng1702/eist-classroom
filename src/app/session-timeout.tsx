
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

const IDLE_LIMIT_MS = 15 * 60 * 1000;
const WARNING_PERIOD_MS = 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 60 * 1000;

export function SessionTimeout() {
  const { data: session, isPending } = authClient.useSession();
  const userId = session?.user?.id;
  const pathname = usePathname();
  const router = useRouter();

  const lastActivityRef = useRef(0);
  const lastHeartbeatRef = useRef(0);
  const heartbeatInFlightRef = useRef(false);
  const signingOutRef = useRef(false);

  const [remainingMs, setRemainingMs] = useState(IDLE_LIMIT_MS);
  const [signOutError, setSignOutError] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const quizMatch = pathname.match(
    /^\/quizzes\/attempt\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i,
  );
  const quizSessionId = quizMatch?.[1] ?? null;
  const isQuizAttempt = Boolean(quizSessionId);

  const signOut = useCallback(async (reason: "idle" | "manual" = "manual") => {
    if (signingOutRef.current) return;

    signingOutRef.current = true;
    setIsSigningOut(true);
    setSignOutError(false);

    try {
      const result = await authClient.signOut();

      if (result.error) {
        signingOutRef.current = false;
        setIsSigningOut(false);
        setSignOutError(true);
        return;
      }

      router.replace(reason === "idle" ? "/login?reason=idle" : "/login");
      router.refresh();
    } catch {
      signingOutRef.current = false;
      setIsSigningOut(false);
      setSignOutError(true);
    }
  }, [router]);

const sendHeartbeat = useCallback(
  async (activeQuizSessionId: string | null, force = false) => {
    if (signingOutRef.current || heartbeatInFlightRef.current) {
      return false;
    }

    const now = Date.now();

    if (
      !force &&
      now - lastHeartbeatRef.current < HEARTBEAT_INTERVAL_MS
    ) {
      return true;
    }

    // Lock immediately, before starting the network request.
    heartbeatInFlightRef.current = true;
    lastHeartbeatRef.current = now;

    try {
      const response = await fetch("/api/session/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify(
          activeQuizSessionId
            ? { quizSessionId: activeQuizSessionId }
            : {},
        ),
      });

      if (response.status === 401) {
        void signOut("idle");
        return false;
      }

      return response.ok;
    } catch {
      return false;
    } finally {
      heartbeatInFlightRef.current = false;
    }
  },
  [signOut],
);

  const staySignedIn = useCallback(async () => {
    setSignOutError(false);

    const confirmed = await sendHeartbeat(null, true);

    if (!confirmed) {
      setSignOutError(true);
      return;
    }

   lastActivityRef.current = Date.now();
  }, [sendHeartbeat]);

  useEffect(() => {
  if (isPending || !userId) return;

    if (isQuizAttempt && quizSessionId) {
      const heartbeat = () => {
        if (Date.now() - lastHeartbeatRef.current < HEARTBEAT_INTERVAL_MS) {
          return;
        }

        void sendHeartbeat(quizSessionId);
      };

      heartbeat();

      const interval = window.setInterval(
        heartbeat,
        HEARTBEAT_INTERVAL_MS,
      );

      return () => window.clearInterval(interval);
    }

    lastActivityRef.current = Date.now();
   

    const recordActivity = () => {
      if (signingOutRef.current) return;

      lastActivityRef.current = Date.now();

      if (Date.now() - lastHeartbeatRef.current >= HEARTBEAT_INTERVAL_MS) {
        void sendHeartbeat(null);
      }
    };

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "pointermove",
      "keydown",
      "scroll",
      "touchstart",
      "click",
    ];

    events.forEach((event) =>
      window.addEventListener(event, recordActivity, { passive: true }),
    );

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = Math.max(0, IDLE_LIMIT_MS - elapsed);

      setRemainingMs(remaining);

      if (remaining <= 0) {
        void signOut("idle");
      }
    }, 1000);

    return () => {
      events.forEach((event) =>
        window.removeEventListener(event, recordActivity),
      );
      window.clearInterval(interval);
    };
  },[
  isPending,
  userId,
  isQuizAttempt,
  quizSessionId,
  pathname,
  sendHeartbeat,
  signOut,
]);

  if (
    isPending ||
    !session?.user ||
    isQuizAttempt ||
    remainingMs > WARNING_PERIOD_MS
  ) {
    return null;
  }

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-timeout-title"
      aria-describedby="session-timeout-description"
    >
      <section className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <span className="text-xl font-bold">!</span>
        </div>

        <h2 id="session-timeout-title" className="text-xl font-bold">
          Are you still there?
        </h2>

        <p
          id="session-timeout-description"
          className="mt-2 text-sm leading-6 text-slate-600"
        >
          You have been inactive. For your account security, you will be
          signed out when the countdown reaches zero.
        </p>

        <div className="my-5 rounded-xl bg-amber-50 px-4 py-3 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Automatic sign-out in
          </p>
          <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-amber-900">
            {minutes}:{String(seconds).padStart(2, "0")}
          </p>
        </div>

        {signOutError ? (
          <p role="alert" className="mb-3 text-sm text-red-700">
            We could not confirm your session. Please try again.
          </p>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => void staySignedIn()}
            disabled={isSigningOut}
            className="flex-1 rounded-xl bg-[#006b3f] px-4 py-3 text-sm font-bold text-white hover:bg-[#005531] disabled:opacity-60"
          >
            Stay signed in
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            disabled={isSigningOut}
            className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {isSigningOut ? "Signing out..." : "Sign out now"}
          </button>
        </div>
      </section>
    </div>
  );
}
