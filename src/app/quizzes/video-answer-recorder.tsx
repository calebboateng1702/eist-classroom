"use client";

import { useRef, useState } from "react";
import {
  MAX_VIDEO_ANSWER_BYTES,
  MAX_VIDEO_ANSWER_SECONDS,
} from "@/lib/quiz-media-constants";

type VideoAnswerState = "empty" | "recording" | "uploading" | "ready" | "error";
type Props = {
  sessionId: string;
  questionIndex: number;
  maxDurationSeconds: number;
  onReadyChange: (ready: boolean) => void;
};

function chooseRecordingType() {
  const candidates = [
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function VideoAnswerRecorder({
  sessionId,
  questionIndex,
  maxDurationSeconds,
  onReadyChange,
}: Props) {
  const [state, setState] = useState<VideoAnswerState>("empty");
  const [message, setMessage] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const previewRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const durationTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);

  function setAnswerState(next: VideoAnswerState) {
    setState(next);
    onReadyChange(next === "ready");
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
    if (previewRef.current) previewRef.current.srcObject = null;
  }

  async function uploadRecording(blob: Blob, contentType: string) {
    if (!blob.size || blob.size > MAX_VIDEO_ANSWER_BYTES) {
      throw new Error("The video must be 10 MB or smaller. Please record a shorter answer.");
    }
    const uploadUrlResponse = await fetch(
      `/api/quizzes/attempt/${sessionId}/video-upload`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionIndex, contentType }),
      },
    );
    const uploadUrlPayload = await uploadUrlResponse.json().catch(() => null);
    if (!uploadUrlResponse.ok || typeof uploadUrlPayload?.signedUrl !== "string") {
      throw new Error(
        typeof uploadUrlPayload?.error === "string"
          ? uploadUrlPayload.error
          : "A secure video upload could not be prepared.",
      );
    }
    if (typeof uploadUrlPayload.contentType !== "string") {
      throw new Error("The secure upload did not return a supported video format.");
    }
    const uploadResponse = await fetch(uploadUrlPayload.signedUrl, {
      method: "PUT",
      headers: {
        "Content-Type": uploadUrlPayload.contentType,
        "x-upsert": "false",
      },
      body: blob,
    });
    if (!uploadResponse.ok) {
      throw new Error("The video could not be uploaded securely. Please try recording again.");
    }
    const confirmResponse = await fetch(
      `/api/quizzes/attempt/${sessionId}/video-confirm`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionIndex }),
      },
    );
    const confirmPayload = await confirmResponse.json().catch(() => null);
    if (!confirmResponse.ok || confirmPayload?.uploaded !== true) {
      throw new Error(
        typeof confirmPayload?.error === "string"
          ? confirmPayload.error
          : "The uploaded video could not be verified.",
      );
    }
  }

  async function startRecording() {
    setMessage("");
    setElapsedSeconds(0);
    setAnswerState("empty");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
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

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: true,
      });
      streamRef.current = stream;
      if (previewRef.current) {
        previewRef.current.srcObject = stream;
        await previewRef.current.play();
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
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setMessage("The video recording failed. Please try again.");
        setAnswerState("error");
        stopTracks();
      };
      recorder.onstop = () => {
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
        setAnswerState("uploading");
        void uploadRecording(recording, recordingType)
          .then(() => {
            setMessage("Your video answer is securely uploaded and ready to submit.");
            setAnswerState("ready");
          })
          .catch((error: unknown) => {
            setMessage(
              error instanceof Error
                ? error.message
                : "The video could not be securely uploaded.",
            );
            setAnswerState("error");
          });
      };
      recorder.start(1000);
      setAnswerState("recording");
      const maxDuration = Math.min(maxDurationSeconds, MAX_VIDEO_ANSWER_SECONDS);
      const startedAt = Date.now();
      clockTimerRef.current = window.setInterval(
        () => setElapsedSeconds(Math.min(maxDuration, Math.floor((Date.now() - startedAt) / 1000))),
        250,
      );
      durationTimerRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, maxDuration * 1000);
    } catch (error) {
      stopTracks();
      setMessage(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Camera or microphone access was denied. Allow access to record this answer."
          : "The camera or microphone could not be started.",
      );
      setAnswerState("error");
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      recorder.stop();
      setAnswerState("uploading");
    }
  }

  const maxDuration = Math.min(maxDurationSeconds, MAX_VIDEO_ANSWER_SECONDS);
  return (
    <section className="space-y-3 rounded-xl border border-white/15 bg-white/10 p-4">
      <p className="text-sm font-semibold text-white">Record your video answer</p>
      <p className="text-xs leading-5 text-white/75">
        Camera and microphone are used only while recording this answer. Your
        clip is private to authorized course staff and is retained for 30 days
        after it is graded. Maximum recording time: {maxDuration} seconds; file
        limit: 10 MB.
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
          Recording: {elapsedSeconds}s / {maxDuration}s
        </p>
      ) : null}
      {message ? (
        <p role={state === "error" ? "alert" : "status"} className="text-sm text-amber-100">
          {message}
        </p>
      ) : null}
      {state === "recording" ? (
        <button
          type="button"
          onClick={stopRecording}
          className="rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
        >
          Stop and save video
        </button>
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
