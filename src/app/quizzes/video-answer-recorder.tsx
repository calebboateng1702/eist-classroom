"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_VIDEO_ANSWER_BYTES,
  MAX_VIDEO_ANSWER_SECONDS,
} from "@/lib/quiz-media-constants";
import {
  VIDEO_MIN_RECORDING_SECONDS,
  VIDEO_STOP_MARGIN_SECONDS,
  VIDEO_UPLOAD_GRACE_SECONDS,
} from "@/lib/quiz-answer-policy";

export type VideoAnswerState =
  | "empty"
  | "recording"
  | "uploading"
  | "ready"
  | "error";

type Props = {
  sessionId: string;
  questionIndex: number;
  maxDurationSeconds: number;
  /** Server-adjusted clock and the question's server deadline. */
  getServerNow: () => number;
  deadlineAtMs: number;
  onStatusChange: (status: VideoAnswerState) => void;
};

const UPLOAD_ATTEMPTS = 3;

function chooseRecordingType() {
  const candidates = [
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
  ];

  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function putWithProgress(
  url: string,
  blob: Blob,
  contentType: string,
  upsert: boolean,
  onProgress: (percent: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();

    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);
    request.setRequestHeader("x-upsert", upsert ? "true" : "false");

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`Upload failed (${request.status}).`));

    request.onerror = () =>
      reject(new Error("The connection dropped during the upload."));

    request.ontimeout = () => reject(new Error("The upload timed out."));

    request.timeout = (VIDEO_UPLOAD_GRACE_SECONDS + 60) * 1000;
    request.send(blob);
  });
}

export function VideoAnswerRecorder({
  sessionId,
  questionIndex,
  maxDurationSeconds,
  getServerNow,
  deadlineAtMs,
  onStatusChange,
}: Props) {
  const [state, setState] = useState<VideoAnswerState>("empty");
  const [message, setMessage] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [uploadPercent, setUploadPercent] = useState(0);

  const previewRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const durationTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);

  const mountedRef = useRef(true);
  const discardRecordingRef = useRef(false);
  const startingRef = useRef(false);

  function setAnswerState(next: VideoAnswerState) {
    if (!mountedRef.current) return;

    setState(next);
    onStatusChange(next);
  }

  function stopTracks() {
    if (durationTimerRef.current !== null) {
      window.clearTimeout(durationTimerRef.current);
      durationTimerRef.current = null;
    }

    if (clockTimerRef.current !== null) {
      window.clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (previewRef.current) {
      previewRef.current.srcObject = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    const previewElement = previewRef.current;

    return () => {
      mountedRef.current = false;
      discardRecordingRef.current = true;

      if (durationTimerRef.current !== null) {
        window.clearTimeout(durationTimerRef.current);
        durationTimerRef.current = null;
      }

      if (clockTimerRef.current !== null) {
        window.clearInterval(clockTimerRef.current);
        clockTimerRef.current = null;
      }

      const recorder = recorderRef.current;

      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      if (previewElement) {
        previewElement.srcObject = null;
      }
    };
  }, []);

  async function postJson(path: string, body: unknown) {
    const response = await fetch(`/api/quizzes/attempt/${sessionId}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });

    const payload = await response.json().catch(() => null);

    return { response, payload };
  }

  async function uploadRecording(blob: Blob, contentType: string) {
    if (!blob.size || blob.size > MAX_VIDEO_ANSWER_BYTES) {
      throw new Error(
        "The video must be 10 MB or smaller. Please record a shorter answer.",
      );
    }

    // The server stamps this request. It proves the recording was
    // handed over before the deadline.
    const prepared = await postJson("video-upload", {
      questionIndex,
      contentType,
    });

    if (
      !prepared.response.ok ||
      typeof prepared.payload?.signedUrl !== "string"
    ) {
      throw new Error(
        typeof prepared.payload?.error === "string"
          ? prepared.payload.error
          : "A secure video upload could not be prepared.",
      );
    }

    if (typeof prepared.payload.contentType !== "string") {
      throw new Error(
        "The secure upload did not return a supported video format.",
      );
    }

    const cutoffMs = deadlineAtMs + VIDEO_UPLOAD_GRACE_SECONDS * 1000;

    let lastError: Error = new Error("The video could not be uploaded.");

    for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt += 1) {
      if (getServerNow() > cutoffMs) break;

      try {
        if (!mountedRef.current) {
          throw new Error("The recording component is no longer active.");
        }

        setUploadPercent(0);

        await putWithProgress(
          prepared.payload.signedUrl,
          blob,
          prepared.payload.contentType,
          attempt > 1,
          (percent) => {
            if (mountedRef.current) {
              setUploadPercent(percent);
            }
          },
        );

        if (getServerNow() > cutoffMs) {
          throw new Error("The video upload grace period has expired.");
        }

        const confirmed = await postJson("video-confirm", {
          questionIndex,
        });

        if (confirmed.response.ok && confirmed.payload?.uploaded === true) {
          return;
        }

        // A rejected confirmation, such as an expired deadline,
        // is final and should not be retried.
        if (
          confirmed.response.status === 409 ||
          confirmed.response.status === 400
        ) {
          throw Object.assign(
            new Error(
              typeof confirmed.payload?.error === "string"
                ? confirmed.payload.error
                : "The uploaded video could not be verified.",
            ),
            { final: true },
          );
        }

        lastError = new Error("The uploaded video could not be verified yet.");
      } catch (error) {
        if (error instanceof Error && "final" in error) {
          throw error;
        }

        lastError = error instanceof Error ? error : lastError;
      }

      if (attempt < UPLOAD_ATTEMPTS) {
        if (getServerNow() >= cutoffMs) break;

        if (mountedRef.current) {
          setMessage(
            `Upload interrupted. Retrying (${attempt + 1} of ${UPLOAD_ATTEMPTS})…`,
          );
        }

        await new Promise((resolve) =>
          window.setTimeout(resolve, 1000 * attempt),
        );
      }
    }

    throw lastError;
  }

  async function startRecording() {
    if (!mountedRef.current || startingRef.current) return;

    setMessage("");
    setElapsedSeconds(0);
    setUploadPercent(0);
    setAnswerState("empty");

    const remainingSeconds = Math.floor((deadlineAtMs - getServerNow()) / 1000);

    const usableSeconds = remainingSeconds - VIDEO_STOP_MARGIN_SECONDS;

    if (usableSeconds < VIDEO_MIN_RECORDING_SECONDS) {
      setMessage(
        "There is not enough time left to record and upload a video answer.",
      );
      setAnswerState("error");
      return;
    }

    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMessage("This browser does not support video-answer recording.");
      setAnswerState("error");
      return;
    }

    const mimeType = chooseRecordingType();

    if (!mimeType) {
      setMessage("This browser cannot record a supported video format.");
      setAnswerState("error");
      return;
    }

    startingRef.current = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: true,
      });

      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const remainingAfterPermission = Math.floor(
        (deadlineAtMs - getServerNow()) / 1000,
      );

      if (
        remainingAfterPermission - VIDEO_STOP_MARGIN_SECONDS <
        VIDEO_MIN_RECORDING_SECONDS
      ) {
        stream.getTracks().forEach((track) => track.stop());

        setMessage("There is not enough time left to record a video answer.");
        setAnswerState("error");
        return;
      }

      streamRef.current = stream;

      if (previewRef.current) {
        previewRef.current.srcObject = stream;

        await previewRef.current.play();

        if (!mountedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        const remainingAfterPreview = Math.floor(
          (deadlineAtMs - getServerNow()) / 1000,
        );

        if (
          remainingAfterPreview - VIDEO_STOP_MARGIN_SECONDS <
          VIDEO_MIN_RECORDING_SECONDS
        ) {
          stopTracks();

          setMessage("There is not enough time left to record a video answer.");
          setAnswerState("error");
          return;
        }
      }

      if (!mountedRef.current) {
        stopTracks();
        return;
      }

      let recorder: MediaRecorder;

      try {
        recorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: 350_000,
          audioBitsPerSecond: 64_000,
        });
      } catch {
        recorder = new MediaRecorder(stream, { mimeType });
      }

      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        if (!mountedRef.current) return;

        setMessage("The video recording failed. Please try again.");
        setAnswerState("error");
        stopTracks();
      };

      recorder.onstop = () => {
        if (discardRecordingRef.current || !mountedRef.current) {
          chunksRef.current = [];
          return;
        }

        const recording = new Blob(chunksRef.current, {
          type: recorder.mimeType || mimeType,
        });

        const recordingType = recording.type || mimeType;

        chunksRef.current = [];
        stopTracks();

        if (!recording.size) {
          setMessage("No video was recorded. Please try again.");
          setAnswerState("error");
          return;
        }

        setMessage("Uploading your video answer…");
        setAnswerState("uploading");

        void uploadRecording(recording, recordingType)
          .then(() => {
            if (!mountedRef.current) return;

            setMessage(
              "Your video answer is securely uploaded and ready to submit.",
            );
            setAnswerState("ready");
          })
          .catch((error: unknown) => {
            if (!mountedRef.current) return;

            setMessage(
              error instanceof Error
                ? error.message
                : "The video could not be securely uploaded.",
            );
            setAnswerState("error");
          });
      };

      // Recalculate the available recording duration immediately
      // before starting the recorder.
      const stopAfterSeconds = Math.min(
        maxDurationSeconds,
        MAX_VIDEO_ANSWER_SECONDS,
        Math.floor((deadlineAtMs - getServerNow()) / 1000) -
          VIDEO_STOP_MARGIN_SECONDS,
      );

      if (stopAfterSeconds < VIDEO_MIN_RECORDING_SECONDS) {
        stopTracks();

        setMessage("There is not enough time left to record a video answer.");
        setAnswerState("error");
        return;
      }

      discardRecordingRef.current = false;

      // Start the recorder exactly once.
      recorder.start(1000);
      setAnswerState("recording");

      // Recording ends before the deadline so the upload
      // can start in time.
      const startedAt = Date.now();

      clockTimerRef.current = window.setInterval(() => {
        if (!mountedRef.current) return;

        setElapsedSeconds(
          Math.min(
            stopAfterSeconds,
            Math.floor((Date.now() - startedAt) / 1000),
          ),
        );
      }, 250);

      durationTimerRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") {
          recorder.stop();
        }
      }, stopAfterSeconds * 1000);
    } catch (error) {
      if (!mountedRef.current) return;

      stopTracks();

      setMessage(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Camera or microphone access was denied. Allow access to record this answer."
          : "The camera or microphone could not be started.",
      );

      setAnswerState("error");
    } finally {
      startingRef.current = false;
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;

    if (
      recorder?.state === "recording" &&
      elapsedSeconds >= VIDEO_MIN_RECORDING_SECONDS
    ) {
      recorder.stop();
    }
  }

  const maxDuration = Math.min(maxDurationSeconds, MAX_VIDEO_ANSWER_SECONDS);

  return (
    <section className="space-y-3 rounded-xl border border-white/15 bg-white/10 p-4">
      <p className="text-sm font-semibold text-white">
        Record your video answer
      </p>

      <p className="text-xs leading-5 text-white/75">
        Camera and microphone are used only while recording this answer. Your
        clip is private to authorized course staff and is retained for 30 days
        after it is graded. Maximum recording time: {maxDuration} seconds; file
        limit: 10 MB. Recording stops {VIDEO_STOP_MARGIN_SECONDS} seconds before
        the timer ends so your video can upload; an upload that has started in
        time may finish for up to {VIDEO_UPLOAD_GRACE_SECONDS} seconds after the
        timer reaches zero. Nothing can be recorded or changed after the timer
        ends.
      </p>

      <video
        ref={previewRef}
        muted
        autoPlay
        playsInline
        aria-label="Your local video-answer preview"
        className="aspect-video w-full max-w-sm rounded-lg bg-black object-cover"
      />

      {state === "recording" ? (
        <p role="status" className="text-sm font-semibold text-amber-100">
          Recording: {elapsedSeconds}s
        </p>
      ) : null}

      {state === "uploading" ? (
        <div role="status" className="space-y-1">
          <div className="h-2 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-[#d6ad2b] transition-[width]"
              style={{ width: `${uploadPercent}%` }}
            />
          </div>

          <p className="text-xs text-white/80">Uploading… {uploadPercent}%</p>
        </div>
      ) : null}

      {message ? (
        <p
          role={state === "error" ? "alert" : "status"}
          className="text-sm text-amber-100"
        >
          {message}
        </p>
      ) : null}

      {state === "recording" ? (
        <div className="space-y-2">
          <p className="text-xs text-white/75">
            {elapsedSeconds < VIDEO_MIN_RECORDING_SECONDS
              ? `You can stop recording in ${
                  VIDEO_MIN_RECORDING_SECONDS - elapsedSeconds
                } seconds.`
              : "You can now stop and save your video."}
          </p>

          <button
            type="button"
            onClick={stopRecording}
            disabled={elapsedSeconds < VIDEO_MIN_RECORDING_SECONDS}
            className="rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Stop and save video
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void startRecording()}
          disabled={state === "uploading"}
          className="rounded-lg bg-white px-4 py-2.5 text-sm font-bold text-[#142044] hover:bg-blue-50 disabled:opacity-60"
        >
          {state === "uploading"
            ? "Uploading video…"
            : state === "ready"
              ? "Record again"
              : "Start recording (camera and microphone)"}
        </button>
      )}
    </section>
  );
}
