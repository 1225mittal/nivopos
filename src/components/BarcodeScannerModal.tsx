import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode';
import type { BooleanCameraCapability } from 'html5-qrcode/esm/camera/core';
import {
  AlertCircle,
  Barcode,
  Camera,
  Flashlight,
  FlashlightOff,
  Loader2,
  X,
} from 'lucide-react';

export interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  title?: string;
  subtitle?: string;
}

const RETAIL_1D_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
];

/**
 * Reusable mobile-friendly camera barcode scanner modal powered by `html5-qrcode`.
 * Configured for rear camera (`facingMode: "environment"`), a wide 260x140 retail 1D scan box,
 * torch control when supported, haptic feedback on read, and guaranteed stream teardown.
 */
export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
  title = 'Scan Product Barcode',
  subtitle = 'Point rear camera at EAN-13, EAN-8, UPC, or Code-128 barcode',
}) => {
  const uniqueId = useId().replace(/:/g, '');
  const regionId = `nivo-barcode-reader-${uniqueId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const torchCapRef = useRef<BooleanCameraCapability | null>(null);
  const hasDetectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;

  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [manualBarcode, setManualBarcode] = useState('');

  const stopAndClearScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    const torchCap = torchCapRef.current;
    torchCapRef.current = null;

    if (torchCap) {
      try {
        if (torchCap.value()) {
          await torchCap.apply(false);
        }
      } catch {
        // Ignore torch reset errors when stopping stream
      }
    }

    if (!scanner) return;

    try {
      const state = scanner.getState();
      if (
        state === Html5QrcodeScannerState.SCANNING ||
        state === Html5QrcodeScannerState.PAUSED
      ) {
        await scanner.stop();
      }
    } catch {
      // Ignore if already stopped or stream lost
    }

    try {
      scanner.clear();
    } catch {
      // Ignore DOM cleanup errors
    }
  }, []);

  const handleClose = useCallback(async () => {
    await stopAndClearScanner();
    setTorchEnabled(false);
    setTorchSupported(false);
    onCloseRef.current();
  }, [stopAndClearScanner]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    hasDetectedRef.current = false;
    setCameraError(null);
    setTorchEnabled(false);
    setTorchSupported(false);
    setManualBarcode('');
    setIsStarting(true);

    const startTimer = window.setTimeout(async () => {
      if (cancelled) return;
      const mountEl = document.getElementById(regionId);
      if (!mountEl) {
        setIsStarting(false);
        setCameraError('Scanner viewfinder container failed to mount.');
        return;
      }

      try {
        const scanner = new Html5Qrcode(regionId, {
          formatsToSupport: RETAIL_1D_FORMATS,
          useBarCodeDetectorIfSupported: true,
          verbose: false,
        });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
              width: Math.min(260, Math.max(180, Math.floor(viewfinderWidth - 20))),
              height: Math.min(140, Math.max(100, Math.floor(viewfinderHeight - 20))),
            }),
            aspectRatio: 1.5,
          },
          (decodedText) => {
            const cleaned = decodedText.trim();
            if (!cleaned || hasDetectedRef.current || cancelled) return;
            hasDetectedRef.current = true;

            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              try {
                navigator.vibrate(100);
              } catch {
                // Ignore vibration failures on unsupported devices
              }
            }

            void (async () => {
              await stopAndClearScanner();
              setTorchEnabled(false);
              setTorchSupported(false);
              if (!cancelled) {
                onCloseRef.current();
                onDetectedRef.current(cleaned);
              }
            })();
          },
          () => {
            // Frame scan miss - normal while aiming camera
          }
        );

        if (cancelled) {
          await stopAndClearScanner();
          return;
        }

        try {
          const cameraCaps = scanner.getRunningTrackCameraCapabilities();
          const torchFeature = cameraCaps?.torchFeature?.();
          if (torchFeature && torchFeature.isSupported()) {
            torchCapRef.current = torchFeature;
            setTorchSupported(true);
          }
        } catch {
          // Torch capabilities not available on this device
        }
      } catch (err: any) {
        if (!cancelled) {
          const msg = String(err?.message || err || '');
          if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
            setCameraError('Camera permission denied. Please allow camera access or enter barcode manually below.');
          } else if (msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('device')) {
            setCameraError('No rear camera detected on this device. Enter barcode manually below.');
          } else {
            setCameraError(msg || 'Unable to start camera scanner. Enter barcode manually below.');
          }
        }
        await stopAndClearScanner();
      } finally {
        if (!cancelled) {
          setIsStarting(false);
        }
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      void stopAndClearScanner();
    };
  }, [isOpen, regionId, stopAndClearScanner]);

  const handleToggleTorch = async () => {
    const torchCap = torchCapRef.current;
    if (!torchCap) return;
    const nextValue = !torchEnabled;
    try {
      await torchCap.apply(nextValue);
      setTorchEnabled(nextValue);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualBarcode.trim();
    if (!cleaned) return;
    hasDetectedRef.current = true;
    await stopAndClearScanner();
    onCloseRef.current();
    onDetectedRef.current(cleaned);
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[110] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-md max-h-[90dvh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#F4F6F9] border-b border-[#E2E8F0] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-[#4338CA] shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#0F172A] truncate">{title}</h3>
              <p className="text-[11px] text-[#64748B] truncate">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {torchSupported && (
              <button
                type="button"
                onClick={handleToggleTorch}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition-colors ${
                  torchEnabled
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-white border-[#E2E8F0] text-[#1E293B] hover:bg-slate-50'
                }`}
                title={torchEnabled ? 'Turn off flashlight' : 'Turn on flashlight'}
              >
                {torchEnabled ? (
                  <FlashlightOff className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <Flashlight className="w-3.5 h-3.5 text-[#4338CA]" />
                )}
                <span>{torchEnabled ? 'Torch On' : 'Torch'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleClose()}
              className="p-2 rounded-xl bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] hover:bg-slate-50 transition-colors"
              aria-label="Close barcode scanner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="relative rounded-2xl border border-[#E2E8F0] bg-[#F4F6F9] overflow-hidden min-h-[240px] flex items-center justify-center">
            <div id={regionId} className="w-full" />

            {isStarting && (
              <div className="absolute inset-0 bg-white/90 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-[#1E293B]">
                <Loader2 className="w-6 h-6 animate-spin text-[#4338CA]" />
                <span>Starting rear camera scanner...</span>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 bg-white p-5 flex flex-col items-center justify-center text-center gap-2">
                <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-[#E11D48]">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-[#0F172A]">Camera Unavailable</p>
                <p className="text-[11px] text-[#64748B] max-w-xs">{cameraError}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#64748B]">
            <span className="font-medium">Formats: EAN-13, EAN-8, UPC-A/E, Code-128</span>
            <span className="font-mono text-[#0D9488] font-semibold">260×140 1D Box</span>
          </div>

          {/* Manual Barcode Entry Fallback */}
          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-[#E2E8F0] space-y-1.5">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
              Or Type / USB-Scan Barcode Manually
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Barcode className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={manualBarcode}
                  onChange={(e) => setManualBarcode(e.target.value)}
                  placeholder="Enter barcode number..."
                  className="w-full bg-white border border-[#E2E8F0] rounded-xl pl-8 pr-3 py-2 text-xs font-mono text-[#0F172A] focus:outline-none focus:border-[#4338CA]"
                />
              </div>
              <button
                type="submit"
                disabled={!manualBarcode.trim()}
                className="px-3.5 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0"
              >
                Lookup
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#F4F6F9] border-t border-[#E2E8F0] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={() => void handleClose()}
            className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-xs font-bold text-[#1E293B] transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default BarcodeScannerModal;
