"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_PROCTORING_IMAGE_BYTES,
  PROCTORING_CAPTURE_INTERVAL_MS,
} from "@/lib/quiz-media-constants";

type Props = { sessionId: string; enabled: boolean };
type CaptureState = "starting" | "ready" | "unavailable";

function webcamFailureReason(error: unknown) {
  if (!(error instanceof DOMException)) return "camera_error";
  if (error.name === "NotAllowedError" || error.name === "SecurityError") {
    return "permission_denied";
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return "no_camera";
  }
  if (error.name === "NotSupportedError") return "unsupported";
  return "camera_error";
}

export function ProctoringCapture({ sessionId, enabled }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const eventReportedRef = useRef(false);
  const inFlightRef = useRef(false);
  const [captureState, setCaptureState] = useState<CaptureState>(
    enabled ? "starting" : "unavailable",
  );
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number | undefined;

    async function reportUnavailable(reason: string) {
      if (eventReportedRef.current) return;
      eventReportedRef.current = true;
      try {
        const response = await fetch(
          `/api/quizzes/attempt/${sessionId}/proctoring`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason }),
          },
        );
        if (!response.ok) {
          setMessage(
            "The webcam is unavailable. This will not affect your score, but the availability event could not be logged.",
          );
        }
      } catch {
        setMessage(
          "The webcam is unavailable. This will not affect your score, but the availability event could not be logged.",
        );
      }
    }

    async function captureSnapshot() {
      const video = videoRef.current;
      if (
        !active ||
        inFlightRef.current ||
        !video ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        video.videoWidth === 0 ||
        video.videoHeight === 0
      ) {
        return;
      }
      inFlightRef.current = true;
      try {
        const scale = Math.min(1, 640 / video.videoWidth, 480 / video.videoHeight);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Image capture is unavailable.");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.62),
        );
        canvas.width = 0;
        canvas.height = 0;
        if (!image || image.size === 0 || image.size > MAX_PROCTORING_IMAGE_BYTES) {
          throw new Error("The webcam image could not be prepared.");
        }
        const formData = new FormData();
        formData.set("snapshot", image, "snapshot.jpg");
        const response = await fetch(
          `/api/quizzes/attempt/${sessionId}/proctoring/snapshots`,
          { method: "POST", body: formData },
        );
        if (!response.ok) {
          const result = await response.json().catch(() => null);
          throw new Error(
            typeof result?.error === "string"
              ? result.error
              : "The webcam snapshot could not be securely sent.",
          );
        }
        setMessage("");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "The webcam snapshot could not be securely sent.";
        setMessage(`${message} This will not affect your score.`);
        if (active) void reportUnavailable("capture_error");
      } finally {
        inFlightRef.current = false;
      }
    }

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCaptureState("unavailable");
          setMessage(
            "This browser does not support webcam snapshots. This will not affect your score.",
          );
          await reportUnavailable("unsupported");
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener("ended", () => {
            if (active) window.dispatchEvent(new Event("eist:webcam-lost"));
          });
        });
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        setCaptureState("ready");
        await captureSnapshot();
        timer = window.setInterval(
          () => void captureSnapshot(),
          PROCTORING_CAPTURE_INTERVAL_MS,
        );
      } catch (error) {
        if (!active) return;
        window.dispatchEvent(new Event("eist:webcam-lost"));
        setCaptureState("unavailable");
        setMessage(
          "The webcam is unavailable. You can continue the quiz; this will not affect your score.",
        );
        await reportUnavailable(webcamFailureReason(error));
      }
    }

    void startCamera();
    return () => {
      active = false;
      if (timer !== undefined) window.clearInterval(timer);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [enabled, sessionId]);

  if (!enabled) return null;
  return (
    <aside className="mb-5 rounded-2xl border border-white/15 bg-white/10 p-4 text-sm text-white/85">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <video
          ref={videoRef}
          muted
          autoPlay
          playsInline
          aria-label="Your local webcam preview"
          className="aspect-video w-full max-w-36 rounded-lg bg-black object-cover"
        />
        <div>
          <p className="font-semibold">
            {captureState === "starting"
              ? "Starting optional webcam snapshots…"
              : captureState === "ready"
                ? "Webcam snapshots are enabled"
                : "Webcam snapshots are unavailable"}
          </p>
          <p className="mt-1 text-xs leading-5 text-white/70">
            Only still images are captured every 15 seconds. There is no audio
            or continuous video monitoring. AI flags require human review and
            never change your score automatically.
          </p>
          {message ? (
            <p role="status" className="mt-2 text-xs leading-5 text-amber-100">
              {message}
            </p>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
