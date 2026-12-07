"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, QrCode } from "lucide-react";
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
    <div className="grid gap-5 xl:grid-cols-2">
      <div className="min-w-0">
        <div className="relative">
          <div
            id={scannerElementId}
            className="min-h-[15rem] overflow-hidden rounded-xl border border-[var(--line)] bg-[#f8faf7]"
          />
          {!isScanning ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-[#f8faf7] px-5 text-center">
              <span className="flex size-12 items-center justify-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand)]">
                <QrCode size={25} aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-semibold text-[var(--ink)]">Camera scanner ready</p>
              <p className="mt-1 max-w-xs text-xs leading-5 text-[var(--muted)]">
                Start the scanner and allow camera access to scan your instructor&apos;s QR code
              </p>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void (isScanning ? stopScanner() : startScanner())}
          disabled={isSubmitting}
          className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[var(--line-strong)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--brand-deep)] hover:bg-[#f8faf7] disabled:opacity-60"
        >
          <Camera size={16} aria-hidden="true" />
          {isScanning ? "Stop camera" : "Start camera scanner"}
        </button>
      </div>
      <form onSubmit={handleSubmit} className="flex min-w-0 flex-col">
        <label className="block text-sm font-medium text-slate-700">
          Enter QR code manually
          <input
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 outline-none focus:border-[#006b3f] focus:ring-2 focus:ring-emerald-100"
            placeholder="Paste the code from your instructor"
          />
        </label>
        <button
          type="submit"
          disabled={isSubmitting || !token.trim()}
          className="mt-3 w-fit rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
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
