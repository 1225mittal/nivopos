import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Html5QrcodeShim } from 'html5-qrcode/esm/code-decoder';
import { BaseLoggger } from 'html5-qrcode/esm/core';
import {
  AlertCircle,
  Barcode,
  Camera,
  Flashlight,
  FlashlightOff,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';

export interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  title?: string;
  subtitle?: string;
}

const ZXING_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
];

const NATIVE_DETECTOR_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
];

const playScanBeep = () => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480, ctx.currentTime);
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.085);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 200);
  } catch {
    // Ignore audio context errors on restricted devices
  }
};

/**
 * Reusable, cross-browser camera barcode scanner modal for iPhone Safari, iOS Chrome, and Android Chrome.
 * Combines native `window.BarcodeDetector` with automatic `html5-qrcode` XZing canvas fallback on a
 * single `<video playsInline muted autoPlay>` element, with camera switching, continuous autofocus, and torch.
 */
export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
  title = 'Scan Product Barcode',
  subtitle = 'Supports EAN-13, EAN-8, UPC, Code-128, Code-39, ITF & QR',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const hasDetectedRef = useRef(false);
  const lastAcceptedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const zxingDecoderRef = useRef<Html5QrcodeShim | null>(null);

  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;

  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decoderEngineLabel, setDecoderEngineLabel] = useState<string>('Hybrid Scanner Ready');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceIndex, setActiveDeviceIndex] = useState<number>(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [manualBarcode, setManualBarcode] = useState('');

  const stopCameraResources = useCallback(() => {
    if (loopTimerRef.current !== null) {
      window.clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }

    const track = trackRef.current;
    trackRef.current = null;
    if (track) {
      try {
        void track.applyConstraints({ advanced: [{ torch: false } as any] }).catch(() => {});
      } catch {
        // Ignore torch cleanup error
      }
      try {
        track.stop();
      } catch {
        // Ignore
      }
    }

    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
    }

    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      } catch {
        // Ignore
      }
    }

    setTorchEnabled(false);
    setTorchSupported(false);
  }, []);

  const handleClose = useCallback(() => {
    stopCameraResources();
    onCloseRef.current();
  }, [stopCameraResources]);

  const emitScanResult = useCallback(
    (rawText: string) => {
      const cleaned = rawText.trim();
      const now = Date.now();
      if (!cleaned || hasDetectedRef.current) return;
      if (lastAcceptedRef.current.code === cleaned && now - lastAcceptedRef.current.at < 1200) {
        return;
      }

      hasDetectedRef.current = true;
      lastAcceptedRef.current = { code: cleaned, at: now };

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(100);
        } catch {
          // Ignore unsupported vibrate
        }
      }
      playScanBeep();

      stopCameraResources();
      onCloseRef.current();
      onDetectedRef.current(cleaned);
    },
    [stopCameraResources]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCameraResources();
      setSelectedDeviceId(null);
      setActiveDeviceIndex(0);
      setVideoDevices([]);
      return;
    }

    let cancelled = false;
    hasDetectedRef.current = false;
    setCameraError(null);
    setManualBarcode('');
    setIsStarting(true);

    if (!zxingDecoderRef.current) {
      zxingDecoderRef.current = new Html5QrcodeShim(
        ZXING_FORMATS,
        false,
        false,
        new BaseLoggger(false)
      );
    }

    const startCameraAndScan = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access requires HTTPS or a supported mobile browser.');
        setIsStarting(false);
        return;
      }

      try {
        const videoConstraint: MediaTrackConstraints = selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const primaryTrack = stream.getVideoTracks()[0] || null;
        trackRef.current = primaryTrack;

        // Inspect capabilities: apply continuous autofocus & detect torch support
        if (primaryTrack) {
          try {
            const caps =
              typeof primaryTrack.getCapabilities === 'function'
                ? (primaryTrack.getCapabilities() as any)
                : {};
            if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
              await primaryTrack
                .applyConstraints({ advanced: [{ focusMode: 'continuous' } as any] })
                .catch(() => {});
            }
            if (caps.torch) {
              setTorchSupported(true);
            }
          } catch {
            // Capability introspection unavailable
          }
        }

        // Enumerate cameras after permission grant so device labels are visible for lens switching
        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const cams = allDevices.filter((d) => d.kind === 'videoinput');
          if (!cancelled && cams.length > 0) {
            setVideoDevices(cams);
            const activeTrackDeviceId = primaryTrack?.getSettings?.()?.deviceId;
            if (activeTrackDeviceId) {
              const foundIdx = cams.findIndex((c) => c.deviceId === activeTrackDeviceId);
              if (foundIdx >= 0) setActiveDeviceIndex(foundIdx);
            }
          }
        } catch {
          // Ignore device enumeration issues
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          setIsStarting(false);
          return;
        }

        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});

        // Wait cleanly until video.readyState >= 2 and videoWidth > 0 before running decoders
        await new Promise<void>((resolve) => {
          if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            resolve();
            return;
          }
          let resolved = false;
          const finish = () => {
            if (resolved) return;
            if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
              resolved = true;
              videoEl.removeEventListener('loadeddata', finish);
              videoEl.removeEventListener('canplay', finish);
              resolve();
            }
          };
          videoEl.addEventListener('loadeddata', finish);
          videoEl.addEventListener('canplay', finish);
          const pollReady = window.setInterval(() => {
            if (cancelled) {
              window.clearInterval(pollReady);
              resolve();
              return;
            }
            if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
              window.clearInterval(pollReady);
              finish();
            }
          }, 50);
          window.setTimeout(() => {
            window.clearInterval(pollReady);
            if (!resolved) {
              resolved = true;
              videoEl.removeEventListener('loadeddata', finish);
              videoEl.removeEventListener('canplay', finish);
              resolve();
            }
          }, 3000);
        });

        if (cancelled) return;
        setIsStarting(false);

        // Configure Native BarcodeDetector if supported
        let nativeDetector: any = null;
        const DetectorCtor = (window as any).BarcodeDetector;
        if (DetectorCtor) {
          try {
            let formatsToUse = NATIVE_DETECTOR_FORMATS;
            if (typeof DetectorCtor.getSupportedFormats === 'function') {
              const supported: string[] = await DetectorCtor.getSupportedFormats();
              const filtered = NATIVE_DETECTOR_FORMATS.filter((f) => supported.includes(f));
              if (filtered.length > 0) formatsToUse = filtered;
            }
            nativeDetector = new DetectorCtor({ formats: formatsToUse });
            setDecoderEngineLabel('Native + XZing Hybrid Active');
          } catch {
            nativeDetector = null;
            setDecoderEngineLabel('XZing Cross-Browser Active');
          }
        } else {
          setDecoderEngineLabel('XZing iOS/Safari Active');
        }

        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }

        let frameTick = 0;

        const runScanLoop = async () => {
          if (cancelled || hasDetectedRef.current) return;
          const currentVideo = videoRef.current;

          if (
            currentVideo &&
            currentVideo.readyState >= 2 &&
            currentVideo.videoWidth > 0 &&
            currentVideo.videoHeight > 0
          ) {
            frameTick += 1;

            // 1. Try native BarcodeDetector first when supported
            if (nativeDetector) {
              try {
                const results = await nativeDetector.detect(currentVideo);
                if (results && results.length > 0 && results[0]?.rawValue) {
                  emitScanResult(String(results[0].rawValue));
                  return;
                }
              } catch {
                // Fall through to XZing fallback
              }
            }

            // 2. Run Html5QrcodeShim (XZing) fallback automatically (every frame when no native detector, or every 3rd frame alongside native)
            const shouldRunZxing = !nativeDetector || frameTick % 3 === 0;
            if (shouldRunZxing && zxingDecoderRef.current && canvasRef.current) {
              try {
                const vw = currentVideo.videoWidth;
                const vh = currentVideo.videoHeight;
                const canvas = canvasRef.current;

                // Focus central 82% x 60% rectangular region for 1D retail & carton speed, alternating full frame every 4th decode
                const useFullFrame = frameTick % 4 === 0;
                const sx = useFullFrame ? 0 : Math.floor(vw * 0.09);
                const sy = useFullFrame ? 0 : Math.floor(vh * 0.2);
                const sw = useFullFrame ? vw : Math.max(200, Math.floor(vw * 0.82));
                const sh = useFullFrame ? vh : Math.max(140, Math.floor(vh * 0.6));

                const maxW = 720;
                const scale = sw > maxW ? maxW / sw : 1;
                canvas.width = Math.max(1, Math.floor(sw * scale));
                canvas.height = Math.max(1, Math.floor(sh * scale));

                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(currentVideo, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
                  const decoded = await zxingDecoderRef.current.decodeRobustlyAsync(canvas);
                  if (decoded?.text) {
                    emitScanResult(decoded.text);
                    return;
                  }
                }
              } catch {
                // Expected NotFoundException when frame has no barcode yet
              }
            }
          }

          if (!cancelled && !hasDetectedRef.current) {
            loopTimerRef.current = window.setTimeout(
              runScanLoop,
              nativeDetector ? 110 : 140
            );
          }
        };

        loopTimerRef.current = window.setTimeout(runScanLoop, 80);
      } catch (err: any) {
        if (!cancelled) {
          const msg = String(err?.message || err || '');
          if (
            msg.toLowerCase().includes('permission') ||
            msg.toLowerCase().includes('notallowed')
          ) {
            setCameraError(
              'Camera permission denied. Allow camera access or type the barcode below.'
            );
          } else if (msg.toLowerCase().includes('notfound')) {
            setCameraError('No camera detected on this device. Enter barcode manually below.');
          } else {
            setCameraError(msg || 'Unable to start camera. Enter barcode manually below.');
          }
          setIsStarting(false);
        }
        stopCameraResources();
      }
    };

    void startCameraAndScan();

    return () => {
      cancelled = true;
      stopCameraResources();
    };
  }, [isOpen, selectedDeviceId, emitScanResult, stopCameraResources]);

  const handleToggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    const nextTorch = !torchEnabled;
    try {
      await track.applyConstraints({ advanced: [{ torch: nextTorch } as any] });
      setTorchEnabled(nextTorch);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleSwitchCamera = () => {
    if (videoDevices.length <= 1) return;
    const nextIdx = (activeDeviceIndex + 1) % videoDevices.length;
    setActiveDeviceIndex(nextIdx);
    const nextCam = videoDevices[nextIdx];
    if (nextCam?.deviceId) {
      stopCameraResources();
      setSelectedDeviceId(nextCam.deviceId);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualBarcode.trim();
    if (!cleaned) return;
    emitScanResult(cleaned);
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[110] bg-slate-800/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-md max-h-[90dvh] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#F4F6F9] border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-[#4338CA] shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#0F172A] truncate">{title}</h3>
              <p className="text-[11px] text-[#64748B] truncate">{subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] hover:bg-slate-50 transition-colors shrink-0"
            aria-label="Close barcode scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera Toolbar (Switch Camera + Torch) */}
        <div className="px-4 py-2 bg-white border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <span className="font-mono font-semibold text-[#0D9488] truncate">
            {decoderEngineLabel}
          </span>

          <div className="flex items-center gap-1.5">
            {videoDevices.length > 1 && (
              <button
                type="button"
                onClick={handleSwitchCamera}
                className="px-2.5 py-1 rounded-lg bg-[#F4F6F9] hover:bg-slate-200 border border-[#E2E8F0] text-[#1E293B] font-bold flex items-center gap-1 transition-colors"
                title="Switch camera lens (e.g. from ultra-wide to primary rear)"
              >
                <RefreshCw className="w-3 h-3 text-[#4338CA]" />
                <span>Switch Camera</span>
              </button>
            )}

            {torchSupported && (
              <button
                type="button"
                onClick={() => void handleToggleTorch()}
                className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 transition-colors ${
                  torchEnabled
                    ? 'bg-amber-50 border-amber-300 text-amber-800'
                    : 'bg-[#F4F6F9] border-[#E2E8F0] text-[#1E293B] hover:bg-slate-200'
                }`}
                title={torchEnabled ? 'Turn off flashlight' : 'Turn on flashlight'}
              >
                {torchEnabled ? (
                  <FlashlightOff className="w-3 h-3 text-amber-600" />
                ) : (
                  <Flashlight className="w-3 h-3 text-[#4338CA]" />
                )}
                <span>{torchEnabled ? 'Flash On' : 'Flash'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Body: Video Viewfinder + Wide Reticle + Manual Fallback */}
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="relative w-full aspect-[4/3] rounded-2xl border border-[#E2E8F0] bg-slate-800 overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />

            {/* Wide 1D Retail Scan Box Guide */}
            {!cameraError && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-[260px] h-[140px] max-w-[85%] max-h-[65%] rounded-xl border-2 border-[#0D9488] shadow-[0_0_0_9999px_rgba(15,23,42,0.35)] flex items-center justify-center">
                  <div className="w-11/12 h-[1px] bg-[#0D9488]/70" />
                </div>
              </div>
            )}

            {isStarting && (
              <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center gap-2 text-xs font-semibold text-[#1E293B]">
                <Loader2 className="w-6 h-6 animate-spin text-[#4338CA]" />
                <span>Starting rear camera &amp; autofocus...</span>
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

          <p className="text-[11px] text-[#64748B] text-center">
            Hold barcode ~15 cm away inside the teal guide box
          </p>

          {/* Compact Manual Barcode Fallback */}
          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-[#E2E8F0] space-y-1.5">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
              Sticker damaged? Type barcode
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Barcode className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={manualBarcode}
                  onChange={(e) => setManualBarcode(e.target.value)}
                  placeholder="Type barcode digits..."
                  className="w-full bg-[#F4F6F9] border border-[#E2E8F0] rounded-xl pl-8 pr-3 py-2 text-xs font-mono text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#4338CA]"
                />
              </div>
              <button
                type="submit"
                disabled={!manualBarcode.trim()}
                className="px-4 py-2 rounded-xl bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0"
              >
                Apply
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#F4F6F9] border-t border-[#E2E8F0] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={handleClose}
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
