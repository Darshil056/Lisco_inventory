"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Barcode, Camera, CameraOff, CheckCircle2, Search } from "lucide-react";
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
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [flashCode, setFlashCode] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const reactId = useId();
  const scannerRegionId = `lisco-cam-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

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

  useEffect(() => {
    if (!cameraOpen) return;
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
          { facingMode: "environment" },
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
        const msg =
          err instanceof Error
            ? err.message
            : "Camera permission denied or unavailable — use USB scanner or manual input.";
        setCameraError(msg);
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
  }, [cameraOpen, continuous]);

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    triggerScan(code, false);
  }

  return (
    <div className="space-y-2.5">
      <form
        onSubmit={handleFormSubmit}
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="relative flex-1">
          <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={placeholder}
            aria-label="Box Barcode Input"
            className={`min-h-11 w-full rounded-md border bg-white pl-9 pr-3 font-mono text-base uppercase text-zinc-950 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20 transition ${
              flashCode ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-zinc-300"
            }`}
          />
        </div>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={loading || !code.trim()}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 sm:flex-none"
          >
            <Search className="h-4 w-4" />
            {loading ? "Scanning..." : buttonLabel}
          </button>

          <button
            type="button"
            onClick={() => setCameraOpen((v) => !v)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-3.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
          >
            {cameraOpen ? (
              <>
                <CameraOff className="h-4 w-4 text-rose-600" />
                <span>Close Cam</span>
              </>
            ) : (
              <>
                <Camera className="h-4 w-4 text-blue-700" />
                <span>{continuous ? "Multi-Cam" : "Camera"}</span>
              </>
            )}
          </button>
        </div>
      </form>

      {flashCode && (
        <div className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Scanned <span className="font-mono font-semibold">{flashCode}</span>
        </div>
      )}

      {cameraOpen && (
        <div className="rounded-lg border border-zinc-200 bg-zinc-950 p-3 text-white">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-300">
            <span>
              {continuous
                ? "Continuous Multi-Box Camera Mode Active"
                : "Single-Scan Camera Mode"}
            </span>
          </div>
          <div id={scannerRegionId} className="mx-auto max-w-sm overflow-hidden rounded" />
          {cameraError && (
            <p className="mt-2 text-xs text-amber-300">
              {cameraError} — Enter barcode manually above or use a USB/Bluetooth scanner.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
