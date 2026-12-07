"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

const CHANNEL_NAME = "eist-classroom-active-tab";
const STATUS_POLL_MS = 20 * 1000;

type ClaimMessage = { type: "claim"; tabId: string; userId: string };

/**
 * Keeps one active tab per signed-in account:
 *  - in the same browser, the newest tab claims the account and older tabs
 *    are covered until the user chooses to use them again;
 *  - on other browsers/devices, signing in revokes the old session, which this
 *    guard notices within seconds and answers with a sign-out notice.
 */
export function SingleTabGuard() {
  const { data: session, isPending } = authClient.useSession();
  const router = useRouter();
  const tabIdRef = useRef<string>("");
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [blocked, setBlocked] = useState(false);
  const userId = session?.user?.id ?? null;

  const claim = useCallback(() => {
    if (!userId || !channelRef.current) return;
    setBlocked(false);
    const message: ClaimMessage = {
      type: "claim",
      tabId: tabIdRef.current,
      userId,
    };
    channelRef.current.postMessage(message);
  }, [userId]);

  useEffect(() => {
    if (isPending || !userId) return;
    if (typeof BroadcastChannel === "undefined") return;

    tabIdRef.current = crypto.randomUUID();
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;

    channel.onmessage = (event: MessageEvent<ClaimMessage>) => {
      const message = event.data;
      if (
        message?.type === "claim" &&
        message.userId === userId &&
        message.tabId !== tabIdRef.current
      ) {
        setBlocked(true);
      }
    };

    claim();

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [isPending, userId, claim]);

  useEffect(() => {
    if (isPending || !userId) return;

    let cancelled = false;

    async function check() {
      try {
        const response = await fetch("/api/session/status", {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!cancelled && response.status === 401) {
          router.replace("/login?reason=session-ended");
          router.refresh();
        }
      } catch {
        // Offline or transient: try again at the next interval.
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, STATUS_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isPending, userId, router]);

  if (!blocked || !userId) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/90 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="single-tab-title"
    >
      <section className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
        <h2 id="single-tab-title" className="text-xl font-bold">
          EIST CLASSROOM is open in another tab
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Only one tab can use your account at a time. Close this tab, or use
          it here instead. The other tab will pause.
        </p>
        <button
          type="button"
          onClick={claim}
          className="mt-5 w-full rounded-xl bg-[#006b3f] px-4 py-3 text-sm font-bold text-white hover:bg-[#005531]"
        >
          Use EIST CLASSROOM in this tab
        </button>
      </section>
    </div>
  );
}
