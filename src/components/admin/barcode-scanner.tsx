"use client";

import { useEffect, useRef, useState } from "react";
import {
  Barcode,
  CheckCircle2,
  Plus,
  QrCode,
  RotateCw,
  ShieldAlert,
  X,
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

function isInsecureLanContext(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return (
    !window.isSecureContext && host !== "localhost" && host !== "127.0.0.1"
  );
}

function describeCameraError(err: unknown): string {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";
  const raw = err instanceof Error ? err.message : String(err || "");

  if (isInsecureLanContext()) {
    return "Live QR scanning on phones requires HTTPS. Run `npm run dev:https` and open https://<your-ip>:3001 so your browser asks for camera permission.";
  }
  if (name === "NotAllowedError" || /permission|denied/i.test(raw)) {
    return "Camera permission was blocked. Allow camera access in your browser site settings, then tap Retry.";
  }
  if (name === "NotFoundError" || /not found|no camera/i.test(raw)) {
    return "No camera found on this device. Use the search bar above or Browse Available Stock below.";
  }
  if (name === "NotReadableError" || /in use|busy|could not start/i.test(raw)) {
    return "Camera is currently in use by another app. Close it and tap Retry.";
  }
  return raw || "Could not start the camera. Tap Retry or pick from the stock list below.";
}

export function BarcodeScanner({
  onScan,
  placeholder = "Scan or type Box ID (e.g. BX-2026-00001)",
  autoFocus = true,
  loading = false,
  continuous = false,
  buttonLabel = "Add",
  showManualInput = true,
}: {
  onScan: (barcode: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  loading?: boolean;
  continuous?: boolean;
  buttonLabel?: string;
  showManualInput?: boolean;
}) {
  const [code, setCode] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [flashCode, setFlashCode] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const scannerRef = useRef<{
    isScanning?: boolean;
    stop: () => Promise<void>;
    clear: () => void;
  } | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  function stopScannerSafely() {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (!inst) return;
    try {
      const p = inst.stop();
      if (p && typeof p.then === "function") {
        p.catch(() => {}).finally(() => {
          try {
            inst.clear();
          } catch {
            // ignore DOM cleanup mismatch
          }
        });
      }
    } catch {
      try {
        inst.clear();
      } catch {
        // ignore DOM cleanup mismatch
      }
    }
  }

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
    onScanRef.current(normalized);
  }

  function handleCloseModal() {
    stopScannerSafely();
    setQrOpen(false);
  }

  function openQrScanner() {
    setCameraError(null);

    if (isInsecureLanContext()) {
      setQrOpen(false);
      setCameraError(
        "Live QR scanning on phones requires HTTPS. Run `npm run dev:https` and open https://<your-ip>:3001 so your browser asks for camera permission."
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setQrOpen(false);
      setCameraError(
        "This browser does not support live camera scanning. Use the search bar above or Browse Available Stock below."
      );
      return;
    }

    // Open modal immediately so the camera starts inside a dedicated isolated DOM node
    setQrOpen(true);
  }

  useEffect(() => {
    if (!qrOpen) return;
    const hostEl = mountRef.current;
    if (!hostEl) return;

    let cancelled = false;
    // Give html5-qrcode a dedicated imperatively-created child div so it
    // NEVER mutates React-managed DOM nodes (prevents removeChild crashes).
    const childId = `lisco-qr-node-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const childDiv = document.createElement("div");
    childDiv.id = childId;
    hostEl.innerHTML = "";
    hostEl.appendChild(childDiv);

    setCameraStarting(true);
    setCameraError(null);

    async function startQrCamera() {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );
        if (cancelled) return;

        const qr = new Html5Qrcode(childId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_128,
          ],
          verbose: false,
        });
        scannerRef.current = qr;

        await qr.start(
          { facingMode: "environment" },
          {
            fps: 12,
            qrbox: (vw, vh) => {
              const size = Math.max(160, Math.round(Math.min(vw, vh) * 0.7));
              return { width: size, height: size };
            },
          },
          (decodedText) => {
            if (cancelled) return;
            cancelled = true;
            triggerScan(decodedText, true);
            stopScannerSafely();
            setQrOpen(false);
          },
          () => {
            // ignore frame decode misses
          }
        );

        if (cancelled) {
          stopScannerSafely();
        }
      } catch (err) {
        if (!cancelled) {
          stopScannerSafely();
          setQrOpen(false);
          setCameraError(describeCameraError(err));
        }
      } finally {
        if (!cancelled) {
          setCameraStarting(false);
        }
      }
    }

    void startQrCamera();

    return () => {
      cancelled = true;
      setCameraStarting(false);
      stopScannerSafely();
      try {
        hostEl.innerHTML = "";
      } catch {
        // ignore cleanup error
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrOpen]);

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    triggerScan(code, false);
  }

  return (
    <div className="space-y-2.5">
      {/* Option 1: Search / Box ID Bar + Add */}
      {showManualInput && (
      <form onSubmit={handleFormSubmit} className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={placeholder}
            aria-label="Box Barcode Input"
            className={`min-h-11 w-full rounded-lg border bg-white pl-9 pr-3 font-mono text-sm uppercase text-zinc-950 outline-none transition focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 ${
              flashCode
                ? "border-emerald-500 ring-2 ring-emerald-500/30"
                : "border-zinc-300"
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={loading || !code.trim()}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{loading ? "..." : buttonLabel}</span>
        </button>
      </form>
      )}

      {/* Option 2: Standard Full-Width Live Scan QR Button */}
      <button
        type="button"
        disabled={cameraStarting && !qrOpen}
        onClick={openQrScanner}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 text-sm font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
      >
        <QrCode className="h-4 w-4 shrink-0" />
        <span>Scan Barcode / QR</span>
      </button>

      {flashCode && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            Added <span className="font-mono font-bold">{flashCode}</span> — set quantity below
          </span>
        </div>
      )}

      {/* Clean light amber notice if permission denied / HTTP */}
      {cameraError && (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">{cameraError}</p>
          </div>
          <button
            type="button"
            onClick={openQrScanner}
            className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            Retry Camera
          </button>
        </div>
      )}

      {/* Standard Live QR Scanner Modal Overlay */}
      {qrOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Scan QR Code"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <div className="w-full max-w-sm space-y-3 overflow-hidden rounded-2xl bg-zinc-950 p-4 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-blue-400" />
                <p className="text-sm font-semibold">Scan Box QR Code</p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close QR scanner"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cameraStarting && (
              <p className="py-6 text-center text-xs text-zinc-300">
                Starting camera...
              </p>
            )}

            {/* Isolated container: React never manages children inside mountRef */}
            <div
              ref={mountRef}
              className="mx-auto w-full overflow-hidden rounded-xl bg-black"
            />

            <p className="text-center text-xs text-zinc-400">
              Center the QR code inside the frame. It will automatically add the box so you can set quantity.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
