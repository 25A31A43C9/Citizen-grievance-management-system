import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Check, X } from 'lucide-react';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File, previewUrl: string) => void;
}

export function CameraCaptureModal({ open, onClose, onCapture }: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [starting, setStarting] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const startCamera = async () => {
    setError(null);
    setCapturedUrl(null);
    setCapturedBlob(null);
    setStarting(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera access is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to access camera. Please allow camera permission or upload an image instead.',
      );
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (open) {
      void startCamera();
    } else {
      stopStream();
      setCapturedUrl(null);
      setCapturedBlob(null);
    }
    return () => stopStream();
  }, [open]);

  const handleCapture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        setCapturedBlob(blob);
        setCapturedUrl(url);
        stopStream();
      },
      'image/jpeg',
      0.9,
    );
  };

  const handleConfirm = () => {
    if (!capturedBlob || !capturedUrl) return;
    const file = new File([capturedBlob], `camera-capture-${Date.now()}.jpg`, { type: 'image/jpeg' });
    onCapture(file, capturedUrl);
    onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">Capture Complaint Photograph</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="Close camera modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 bg-slate-950 flex items-center justify-center min-h-[320px]">
          {error ? (
            <div className="max-w-md text-center text-white space-y-3">
              <p className="text-sm text-red-200">{error}</p>
              <button
                type="button"
                onClick={startCamera}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-white text-slate-900 hover:bg-slate-100"
              >
                Retry Camera Permission
              </button>
            </div>
          ) : capturedUrl ? (
            <img
              src={capturedUrl}
              alt="Captured preview"
              className="max-h-[420px] w-full object-contain rounded-lg"
            />
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="max-h-[420px] w-full object-contain rounded-lg"
            />
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <div className="flex items-center justify-between px-5 py-4 bg-white border-t border-slate-200">
          <p className="text-xs text-slate-500">
            {starting
              ? 'Requesting camera stream...'
              : capturedUrl
                ? 'Review captured photo before attaching.'
                : 'Frame the issue clearly in good lighting.'}
          </p>
          <div className="flex items-center gap-2">
            {capturedUrl ? (
              <>
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retake
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                >
                  <Check className="h-3.5 w-3.5" />
                  Attach Photo
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={Boolean(error) || starting}
                onClick={handleCapture}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-navy-900 text-white hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Camera className="h-3.5 w-3.5" />
                Capture Photo
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
