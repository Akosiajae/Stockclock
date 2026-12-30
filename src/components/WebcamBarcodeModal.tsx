import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Camera, Check, RefreshCw, X } from 'lucide-react';

interface WebcamBarcodeModalProps {
  mode: 'barcode' | 'photo';
  title: string;
  subtitle: string;
  onClose: () => void;
  onBarcodeDetected?: (code: string) => void;
  onPhotoCaptured?: (base64: string, mimeType: string) => void;
}

export function WebcamBarcodeModal({
  mode,
  title,
  subtitle,
  onClose,
  onBarcodeDetected,
  onPhotoCaptured,
}: WebcamBarcodeModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    let active = true;
    let controlsStop: (() => void) | null = null;

    async function initCamera() {
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Webcam API is unavailable in this browser environment. You can still upload a file or enter the barcode manually.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
        }

        if (mode === 'barcode' && videoRef.current && onBarcodeDetected) {
          const reader = new BrowserMultiFormatReader();
          const controls = await reader.decodeFromVideoElement(
            videoRef.current,
            (result) => {
              if (result && active) {
                const text = result.getText().trim();
                if (text) {
                  active = false;
                  controls.stop();
                  stream.getTracks().forEach((t) => t.stop());
                  onBarcodeDetected(text);
                }
              }
            }
          );
          controlsStop = () => controls.stop();
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? `Could not access webcam (${err.message}). Connect a camera or use manual/file entry.`
            : 'Could not access webcam.'
        );
      }
    }

    initCamera();

    return () => {
      active = false;
      controlsStop?.();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [mode, onBarcodeDetected]);

  function handleCaptureFrame() {
    if (!videoRef.current || !canvasRef.current || !onPhotoCaptured) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const base64 = dataUrl.split(',')[1] || '';
    onPhotoCaptured(base64, 'image/jpeg');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
    >
      <div className="glass-modal rounded-2xl w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close webcam scanner"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className="w-full h-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />
            {mode === 'barcode' && cameraReady && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-3/4 h-28 border-2 border-sky-400/90 rounded-lg shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] flex items-center justify-center">
                  <div className="w-full h-0.5 bg-sky-400/80" />
                </div>
              </div>
            )}
            {!cameraReady && !error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                <RefreshCw className="w-5 h-5 animate-spin text-sky-400" />
                <span>Initializing Windows webcam…</span>
              </div>
            )}
            {error && (
              <div className="absolute inset-0 p-6 flex flex-col items-center justify-center text-center bg-slate-950/90">
                <Camera className="w-7 h-7 text-slate-400 mb-2" />
                <p className="text-sm font-medium text-slate-100">Camera Unavailable</p>
                <p className="text-xs text-slate-400 mt-1 max-w-sm">{error}</p>
              </div>
            )}
          </div>

          {mode === 'photo' ? (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!cameraReady}
                onClick={handleCaptureFrame}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 transition-colors"
              >
                <Camera className="w-4 h-4" />
                Capture Frame
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualInput.trim() && onBarcodeDetected) {
                  onBarcodeDetected(manualInput.trim());
                }
              }}
              className="flex items-center gap-2 pt-1"
            >
              <label htmlFor="webcam-manual-code" className="sr-only">
                Manual or USB scanner barcode entry
              </label>
              <input
                id="webcam-manual-code"
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Or scan with USB handheld / type barcode + Enter…"
                className="glass-input font-mono"
              />
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
              >
                <Check className="w-4 h-4" />
                Use Code
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
