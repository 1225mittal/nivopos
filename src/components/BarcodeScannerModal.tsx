import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  AlertCircle,
  Barcode,
  Camera,
  Flashlight,
  FlashlightOff,
  Loader2,
  RefreshCw,
  ScanLine,
  X,
} from 'lucide-react';

export interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  title?: string;
  subtitle?: string;
}

const RETAIL_ZXING_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.QR_CODE,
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

type ContrastMode = 'normal' | 'high-contrast' | 'bright-glare-adjusted';

const createConfiguredZxingReader = (): BrowserMultiFormatReader => {
  const hints = new Map<DecodeHintType, any>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, RETAIL_ZXING_FORMATS);
  return new BrowserMultiFormatReader(hints);
};

/**
 * Pixel-level grayscale + contrast thresholding via ImageData (never relies on ctx.filter,
 * which iOS Safari ignores) to keep EAN-13 bars sharp black and suppress wrapper glare.
 */
const processCanvasContrast = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: ContrastMode
) => {
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const pixelCount = data.length / 4;
  if (pixelCount <= 0) return;

  // Compute average luminance across frame so threshold adapts to store lighting
  let totalLum = 0;
  for (let i = 0; i < data.length; i += 4) {
    totalLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const avgLum = totalLum / pixelCount;

  if (mode === 'normal') {
    // Crisp grayscale + mild contrast stretch
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const stretched = Math.min(255, Math.max(0, (lum - avgLum) * 1.45 + 128));
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
    }
  } else if (mode === 'high-contrast') {
    // Sharp binary thresholding around adaptive midpoint for crisp dark barcode bars
    const threshold = Math.min(185, Math.max(70, avgLum * 0.94));
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const val = lum < threshold ? 0 : 255;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
    }
  } else {
    // bright-glare-adjusted: suppress glossy highlights and raise threshold to recover washed-out bars
    const glareThreshold = Math.min(215, Math.max(95, avgLum * 1.08));
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const val = lum < glareThreshold ? 0 : 255;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
    }
  }

  ctx.putImageData(imgData, 0, 0);
};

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
    // Ignore audio context failures
  }
};

/**
 * Reusable cross-browser camera barcode scanner modal powered by a direct cropped-canvas loop
 * using `@zxing/browser` (`BrowserMultiFormatReader` with `TRY_HARDER`) and parallel native
 * `window.BarcodeDetector` when supported. Works reliably on iPhone Safari, iOS Chrome, and Android Chrome.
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
  const loopCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stillCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const nativeDetectorRef = useRef<any>(null);
  const intervalIdRef = useRef<number | null>(null);
  const isDecodingRef = useRef(false);
  const hasDetectedRef = useRef(false);
  const lastAcceptedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const stillToastTimerRef = useRef<number | null>(null);

  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;

  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [frameCount, setFrameCount] = useState(0);
  const [isCapturingStill, setIsCapturingStill] = useState(false);
  const [stillNotice, setStillNotice] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceIndex, setActiveDeviceIndex] = useState<number>(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [manualBarcode, setManualBarcode] = useState('');

  const showStillNotice = useCallback((msg: string) => {
    if (stillToastTimerRef.current) {
      window.clearTimeout(stillToastTimerRef.current);
    }
    setStillNotice(msg);
    stillToastTimerRef.current = window.setTimeout(() => {
      setStillNotice(null);
    }, 3000);
  }, []);

  const stopCameraResources = useCallback(() => {
    if (intervalIdRef.current !== null) {
      window.clearInterval(intervalIdRef.current);
      intervalIdRef.current = null;
    }
    isDecodingRef.current = false;

    const track = trackRef.current;
    trackRef.current = null;
    if (track) {
      try {
        void track.applyConstraints({ advanced: [{ torch: false } as any] }).catch(() => {});
      } catch {
        // Ignore torch reset error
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
          // Ignore vibrate error on unsupported devices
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
    return () => {
      if (stillToastTimerRef.current) {
        window.clearTimeout(stillToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCameraResources();
      setSelectedDeviceId(null);
      setActiveDeviceIndex(0);
      setVideoDevices([]);
      setFrameCount(0);
      setStillNotice(null);
      return;
    }

    let cancelled = false;
    hasDetectedRef.current = false;
    isDecodingRef.current = false;
    setCameraError(null);
    setFrameCount(0);
    setStillNotice(null);
    setManualBarcode('');
    setIsStarting(true);

    if (!readerRef.current) {
      readerRef.current = createConfiguredZxingReader();
    }

    const startCameraAndLoop = async () => {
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

        // Continuous autofocus & torch detection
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

        // Enumerate cameras for Switch Camera cycling
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const cams = devices.filter((d) => d.kind === 'videoinput');
          if (!cancelled && cams.length > 0) {
            setVideoDevices(cams);
            const activeTrackDeviceId = primaryTrack?.getSettings?.()?.deviceId;
            if (activeTrackDeviceId) {
              const foundIdx = cams.findIndex((c) => c.deviceId === activeTrackDeviceId);
              if (foundIdx >= 0) setActiveDeviceIndex(foundIdx);
            }
          }
        } catch {
          // Ignore device enumeration errors
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          setIsStarting(false);
          return;
        }

        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});

        // Wait cleanly until video.readyState >= 2 and video.videoWidth > 0
        await new Promise<void>((resolve) => {
          if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            resolve();
            return;
          }
          let done = false;
          const finish = () => {
            if (done) return;
            if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
              done = true;
              videoEl.removeEventListener('loadeddata', finish);
              videoEl.removeEventListener('canplay', finish);
              resolve();
            }
          };
          videoEl.addEventListener('loadeddata', finish);
          videoEl.addEventListener('canplay', finish);
          const readyPoll = window.setInterval(() => {
            if (cancelled) {
              window.clearInterval(readyPoll);
              resolve();
              return;
            }
            if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
              window.clearInterval(readyPoll);
              finish();
            }
          }, 50);
          window.setTimeout(() => {
            window.clearInterval(readyPoll);
            if (!done) {
              done = true;
              videoEl.removeEventListener('loadeddata', finish);
              videoEl.removeEventListener('canplay', finish);
              resolve();
            }
          }, 3000);
        });

        if (cancelled) return;
        setIsStarting(false);

        // Setup parallel native BarcodeDetector when browser supports it
        nativeDetectorRef.current = null;
        const DetectorCtor = (window as any).BarcodeDetector;
        if (DetectorCtor) {
          try {
            let formats = NATIVE_DETECTOR_FORMATS;
            if (typeof DetectorCtor.getSupportedFormats === 'function') {
              const supported: string[] = await DetectorCtor.getSupportedFormats();
              const valid = NATIVE_DETECTOR_FORMATS.filter((f) => supported.includes(f));
              if (valid.length > 0) formats = valid;
            }
            nativeDetectorRef.current = new DetectorCtor({ formats });
          } catch {
            nativeDetectorRef.current = null;
          }
        }

        if (!loopCanvasRef.current) {
          const c = document.createElement('canvas');
          c.width = 640;
          c.height = 320;
          loopCanvasRef.current = c;
        }

        // Start 150ms cropped-canvas loop guarded by isDecodingRef mutex lock
        intervalIdRef.current = window.setInterval(() => {
          if (cancelled || hasDetectedRef.current || isDecodingRef.current) return;
          const currentVideo = videoRef.current;
          const canvas = loopCanvasRef.current;
          const reader = readerRef.current;

          if (
            !currentVideo ||
            !canvas ||
            !reader ||
            currentVideo.readyState < 2 ||
            currentVideo.videoWidth <= 0 ||
            currentVideo.videoHeight <= 0
          ) {
            return;
          }

          isDecodingRef.current = true;

          void (async () => {
            try {
              const vw = currentVideo.videoWidth;
              const vh = currentVideo.videoHeight;

              // Center teal guide box region: middle 76% width x 46% height onto 640x320 canvas
              const sx = Math.floor(vw * 0.12);
              const sy = Math.floor(vh * 0.27);
              const sw = Math.max(1, Math.floor(vw * 0.76));
              const sh = Math.max(1, Math.floor(vh * 0.46));

              canvas.width = 640;
              canvas.height = 320;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (!ctx) return;

              ctx.drawImage(currentVideo, sx, sy, sw, sh, 0, 0, 640, 320);

              // Parallel native BarcodeDetector on raw cropped canvas if supported
              if (nativeDetectorRef.current) {
                try {
                  const nativeMatches = await nativeDetectorRef.current.detect(canvas);
                  if (nativeMatches && nativeMatches.length > 0 && nativeMatches[0]?.rawValue) {
                    emitScanResult(String(nativeMatches[0].rawValue));
                    return;
                  }
                } catch {
                  // Continue to ZXing processed pass
                }
              }

              // Apply manual pixel-level grayscale + high-contrast thresholding (no ctx.filter)
              processCanvasContrast(ctx, 640, 320, 'high-contrast');

              if (!cancelled) {
                setFrameCount((c) => c + 1);
              }

              try {
                const decoded = reader.decodeFromCanvas(canvas);
                const text = decoded?.getText?.() || '';
                if (text) {
                  emitScanResult(text);
                  return;
                }
              } catch {
                // Expected NotFoundException when frame has no barcode
              }
            } finally {
              isDecodingRef.current = false;
            }
          })();
        }, 150);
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

    void startCameraAndLoop();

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

  /**
   * Grabs a full-resolution 1280x720 center-crop snapshot and attempts 3 contrast passes
   * (`normal`, `high-contrast`, `bright-glare-adjusted`) through `reader.decodeFromCanvas`.
   */
  const handleCaptureAndReadStill = async () => {
    const currentVideo = videoRef.current;
    const reader = readerRef.current || createConfiguredZxingReader();
    readerRef.current = reader;

    if (
      !currentVideo ||
      currentVideo.readyState < 2 ||
      currentVideo.videoWidth <= 0 ||
      currentVideo.videoHeight <= 0
    ) {
      showStillNotice('Camera frame not ready yet — wait a moment and try again');
      return;
    }

    setIsCapturingStill(true);
    setStillNotice(null);

    try {
      if (!stillCanvasRef.current) {
        stillCanvasRef.current = document.createElement('canvas');
      }
      const stillCanvas = stillCanvasRef.current;
      stillCanvas.width = 1280;
      stillCanvas.height = 720;
      const ctx = stillCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const vw = currentVideo.videoWidth;
      const vh = currentVideo.videoHeight;
      const sx = Math.floor(vw * 0.12);
      const sy = Math.floor(vh * 0.27);
      const sw = Math.max(1, Math.floor(vw * 0.76));
      const sh = Math.max(1, Math.floor(vh * 0.46));

      const passes: ContrastMode[] = ['normal', 'high-contrast', 'bright-glare-adjusted'];

      for (const passMode of passes) {
        ctx.drawImage(currentVideo, sx, sy, sw, sh, 0, 0, 1280, 720);

        if (nativeDetectorRef.current && passMode === 'normal') {
          try {
            const nativeRes = await nativeDetectorRef.current.detect(stillCanvas);
            if (nativeRes && nativeRes.length > 0 && nativeRes[0]?.rawValue) {
              emitScanResult(String(nativeRes[0].rawValue));
              return;
            }
          } catch {
            // Continue into ZXing contrast passes
          }
        }

        processCanvasContrast(ctx, 1280, 720, passMode);

        try {
          const result = reader.decodeFromCanvas(stillCanvas);
          const text = result?.getText?.() || '';
          if (text) {
            emitScanResult(text);
            return;
          }
        } catch {
          // Try next contrast pass
        }
      }

      showStillNotice('No barcode detected in still — try adjusting angle');
    } finally {
      setIsCapturingStill(false);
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

        {/* Live Frame Heartbeat + Camera Switch & Torch Controls */}
        <div className="px-4 py-2 bg-white border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#0D9488] truncate">
            <span className="w-2 h-2 rounded-full bg-[#0D9488] animate-pulse shrink-0" />
            <span>Scanning Active ({frameCount} frames)</span>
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

        {/* Body: Video Viewfinder + Center Crop Guide + Capture Still + Manual Fallback */}
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="relative w-full aspect-[4/3] rounded-2xl border border-[#E2E8F0] bg-slate-800 overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />

            {/* Center 76% x 46% Teal Scan Box Guide */}
            {!cameraError && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-[76%] h-[46%] rounded-xl border-2 border-[#0D9488] shadow-[0_0_0_9999px_rgba(15,23,42,0.38)] flex items-center justify-center">
                  <div className="w-11/12 h-[1px] bg-[#0D9488]/80" />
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

          {/* Capture & Read Still Button + Still Feedback Toast */}
          {!cameraError && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={isStarting || isCapturingStill}
                onClick={() => void handleCaptureAndReadStill()}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-50"
              >
                {isCapturingStill ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanLine className="w-4 h-4" />
                )}
                <span>Capture &amp; Read Still</span>
              </button>

              {stillNotice && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[#D97706] text-[11px] font-semibold flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{stillNotice}</span>
                </div>
              )}
            </div>
          )}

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
