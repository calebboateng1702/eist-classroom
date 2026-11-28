"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { submitQrAttendance } from "@/app/attendance/actions";

export function QrCheckIn() {
  const scannerElementId = "attendance-qr-reader";
  const scannerRef = useRef<{ stop: () => Promise<void> } | null>(null);
  const scanHandledRef = useRef(false);
  const [token, setToken] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      const scanner = scannerRef.current;
      if (scanner) {
        void scanner.stop().catch((stopError: unknown) => {
          console.error("Could not stop the attendance QR scanner:", stopError);
        });
      }
    };
  }, []);

  async function stopScanner() {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    setIsScanning(false);
    if (scanner) {
      try {
        await scanner.stop();
      } catch (stopError) {
        console.error("Could not stop the attendance QR scanner:", stopError);
      }
    }
  }

  async function startScanner() {
    setMessage(null);
    setError(null);
    scanHandledRef.current = false;
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode(scannerElementId);
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          if (scanHandledRef.current) {
            return;
          }
          scanHandledRef.current = true;
          void stopScanner();
          setToken(decodedText);
          void submitToken(decodedText);
        },
        () => {},
      );
      if (scannerRef.current === scanner) {
        setIsScanning(true);
      }
    } catch (scanError) {
      scannerRef.current = null;
      setIsScanning(false);
      setError(
        scanError instanceof Error
          ? `Camera could not start: ${scanError.message}`
          : "Camera could not start. Check camera permissions or enter the code manually.",
      );
    }
  }

  async function submitToken(value: string) {
    setIsSubmitting(true);
    setMessage(null);
    setError(null);
    try {
      const result = await submitQrAttendance(value.trim());
      if (result.error) {
        setError(result.error);
      } else {
        setMessage(result.success ?? "Attendance recorded.");
        setToken("");
      }
    } catch (submitError) {
      console.error("Attendance QR check-in failed:", submitError);
      setError("Check-in failed unexpectedly. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitToken(token);
  }

  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <div
          id={scannerElementId}
          className="min-h-12 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
        />
        <button
          type="button"
          onClick={() => void (isScanning ? stopScanner() : startScanner())}
          disabled={isSubmitting}
          className="mt-3 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {isScanning ? "Stop camera" : "Start camera scanner"}
        </button>
      </div>
      <form onSubmit={handleSubmit}>
        <label className="block text-sm font-medium text-slate-700">
          Enter QR code manually
          <input
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
            placeholder="Paste the code from your instructor"
          />
        </label>
        <button
          type="submit"
          disabled={isSubmitting || !token.trim()}
          className="mt-3 rounded-lg bg-[#174a7e] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103b68] disabled:cursor-wait disabled:opacity-60"
        >
          {isSubmitting ? "Checking in..." : "Check in"}
        </button>
      </form>
      {message || error ? (
        <p
          role={error ? "alert" : "status"}
          className={`md:col-span-full rounded-lg px-3 py-2 text-sm ${
            error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"
          }`}
        >
          {error ?? message}
        </p>
      ) : null}
    </div>
  );
}
