"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Barcode,
  Camera,
  CameraOff,
  CheckCircle2,
  ImageUp,
  RotateCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { extractBoxBarcode } from "@/lib/utils";

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 1046.5;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
    setTimeout(() => {
      void ctx.close();
    }, 150);
  } catch {
    // Ignore audio context blocks
  }
}

function describeCameraError(err: unknown): string {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";
  const raw = err instanceof Error ? err.message : String(err || "");

  if (
    typeof window !== "undefined" &&
    !window.isSecureContext &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1"
  ) {
    return "Live camera needs HTTPS on phones. Use the 'Photo Scan' button below to take a picture of the QR/barcode directly over HTTP.";
  }
  if (name === "NotAllowedError" || /permission|denied/i.test(raw)) {
    return "Camera permission was blocked. Allow camera access in your browser site settings, then tap Retry — or use 'Photo Scan' below.";
  }
  if (name === "NotFoundError" || /not found|no camera/i.test(raw)) {
    return "No camera was found on this device. Use 'Photo Scan' or type the box ID manually.";
  }
  if (name === "NotReadableError" || /in use|busy|could not start/i.test(raw)) {
    return "Camera is currently in use by another app. Close it and tap Retry — or use 'Photo Scan' below.";
  }
  return (
    raw ||
    "Could not start live camera. Use 'Photo Scan' below or enter the barcode manually."
  );
}

export function BarcodeScanner({
  onScan,
  placeholder = "Scan or type Box ID (e.g. BX-2026-00001)",
  autoFocus = true,
  loading = false,
  continuous = false,
  buttonLabel = "Lookup Box",
}: {
  onScan: (barcode: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  loading?: boolean;
  continuous?: boolean;
  buttonLabel?: string;
}) {
  const [code, setCode] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [flashCode, setFlashCode] = useState<string | null>(null);
  const [decodingFile, setDecodingFile] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const reactId = useId();
  const scannerRegionId = `lisco-cam-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const hiddenFileRegionId = `lisco-file-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  function triggerScan(raw: string, fromCamera = false) {
    const normalized = extractBoxBarcode(raw);
    if (!normalized) return;
    const now = Date.now();
    if (
      lastScanRef.current.code === normalized &&
      now - lastScanRef.current.at < 1200
    ) {
      toast.info(`Already scanned ${normalized}`);
      return;
    }
    lastScanRef.current = { code: normalized, at: now };
    setCode(continuous && fromCamera ? "" : normalized);
    setFlashCode(normalized);
    playScanBeep();
    setTimeout(() => setFlashCode(null), 900);
    onScan(normalized);
  }

  // Trigger camera permission directly inside the user click gesture so
  // mobile browsers (iOS Safari / Android Chrome) always show the prompt.
  async function handleToggleCamera() {
    if (cameraOpen) {
      setCameraOpen(false);
      setCameraError(null);
      return;
    }

    setCameraError(null);

    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (!window.isSecureContext && !isLocalhost) {
      setCameraOpen(true);
      setCameraError(
        "Live camera needs HTTPS on phones. Tap 'Photo Scan' below to open your phone camera and scan the QR/barcode directly."
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraOpen(true);
      setCameraError(
        "This browser does not support live camera streaming here. Tap 'Photo Scan' below to take a picture of the QR/barcode."
      );
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      // Immediately release the probe track so html5-qrcode can claim it cleanly.
      stream.getTracks().forEach((t) => t.stop());
      setCameraOpen(true);
      setCameraAttempt((n) => n + 1);
    } catch (err) {
      setCameraOpen(true);
      setCameraError(describeCameraError(err));
    } finally {
      setCameraStarting(false);
    }
  }

  useEffect(() => {
    if (!cameraOpen || cameraAttempt === 0) return;
    let cancelled = false;
    let scannerInstance: { stop: () => Promise<void>; clear: () => void } | null =
      null;

    async function startCamera() {
      setCameraError(null);
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const qr = new Html5Qrcode(scannerRegionId);
        scannerInstance = qr;
        await qr.start(
          { facingMode: { ideal: "environment" } },
          { fps: 10, qrbox: { width: 220, height: 140 } },
          (decodedText) => {
            triggerScan(decodedText, true);
            if (!continuous) {
              setCameraOpen(false);
            }
          },
          () => {
            // ignore frame decode misses
          }
        );
      } catch (err) {
        if (!cancelled) {
          setCameraError(describeCameraError(err));
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (scannerInstance) {
        scannerInstance
          .stop()
          .then(() => scannerInstance?.clear())
          .catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOpen, cameraAttempt, continuous]);

  async function handlePhotoScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setDecodingFile(true);
    setCameraError(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const qr = new Html5Qrcode(hiddenFileRegionId);
      const decodedText = await qr.scanFile(file, false);
      qr.clear();
      triggerScan(decodedText, true);
      setCameraOpen(false);
    } catch {
      toast.error(
        "Could not read a QR or barcode from that photo. Hold the label straight and well-lit, then try again."
      );
    } finally {
      setDecodingFile(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    triggerScan(code, false);
  }

  return (
    <div className="space-y-2.5">
      <form
        onSubmit={handleFormSubmit}
        className="flex flex-col gap-2.5"
      >
        <div className="relative w-full min-w-0">
          <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={placeholder}
            aria-label="Box Barcode Input"
            className={`min-h-11 w-full rounded-md border bg-white pl-9 pr-3 font-mono text-base uppercase text-zinc-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 transition ${
              flashCode
                ? "border-emerald-500 ring-2 ring-emerald-500/30"
                : "border-zinc-300"
            }`}
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="submit"
            disabled={loading || !code.trim()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-blue-700 px-3 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="truncate">{loading ? "Scanning..." : buttonLabel}</span>
          </button>

          <button
            type="button"
            disabled={cameraStarting}
            onClick={() => void handleToggleCamera()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
          >
            {cameraOpen ? (
              <>
                <CameraOff className="h-4 w-4 shrink-0 text-rose-600" />
                <span className="truncate">Close Cam</span>
              </>
            ) : (
              <>
                <Camera className="h-4 w-4 shrink-0 text-blue-700" />
                <span className="truncate">
                  {cameraStarting
                    ? "Allowing..."
                    : continuous
                    ? "Multi-Cam"
                    : "Camera"}
                </span>
              </>
            )}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handlePhotoScan(e)}
            className="hidden"
            aria-label="Photo Scan QR or Barcode"
          />
          <button
            type="button"
            disabled={decodingFile}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 text-sm font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50"
            title="Opens phone camera directly — works on HTTP and HTTPS"
          >
            <ImageUp className="h-4 w-4 shrink-0" />
            <span className="truncate">{decodingFile ? "Reading..." : "Photo Scan"}</span>
          </button>
        </div>
      </form>

      {/* Hidden region used by Html5Qrcode.scanFile */}
      <div id={hiddenFileRegionId} className="hidden" />

      {flashCode && (
        <div className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Scanned <span className="font-mono font-semibold">{flashCode}</span>
        </div>
      )}

      {cameraOpen && (
        <div className="rounded-lg border border-zinc-200 bg-zinc-950 p-3 text-white space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-300">
            <span>
              {continuous
                ? "Continuous Multi-Box Camera Mode Active"
                : "Live Camera Scanner"}
            </span>
          </div>
          {!cameraError && (
            <div
              id={scannerRegionId}
              className="mx-auto max-w-sm overflow-hidden rounded"
            />
          )}
          {cameraError && (
            <div className="space-y-2 rounded-md border border-amber-400/40 bg-amber-950/60 p-3 text-xs text-amber-100">
              <p>{cameraError}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded bg-blue-600 px-3 font-medium text-white hover:bg-blue-700"
                >
                  <ImageUp className="h-3.5 w-3.5" />
                  Open Photo Scan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCameraOpen(false);
                    setTimeout(() => void handleToggleCamera(), 100);
                  }}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded border border-amber-300/50 px-3 font-medium text-amber-100 hover:bg-amber-900/50"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Retry Live Camera
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
