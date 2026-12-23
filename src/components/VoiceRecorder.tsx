import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2, RotateCcw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatLanguage } from './StatusText.tsx';

export interface VoiceResultPayload {
  audioFile: File;
  audioUrl: string;
  transcriptionId: number;
  originalTranscript: string;
  englishTranslation: string;
  detectedLanguage: string;
}

interface VoiceRecorderProps {
  onTranscribed: (result: VoiceResultPayload) => void;
}

export function VoiceRecorder({ onTranscribed }: VoiceRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VoiceResultPayload | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startRecording = async () => {
    setError(null);
    setResult(null);
    chunksRef.current = [];
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (timerRef.current) window.clearInterval(timerRef.current);
        stream.getTracks().forEach((t) => t.stop());
        const finalMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const ext = finalMime.includes('mp4') ? 'm4a' : finalMime.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([blob], `voice-complaint-${Date.now()}.${ext}`, {
          type: finalMime.split(';')[0],
        });
        const audioUrl = URL.createObjectURL(blob);

        setTranscribing(true);
        try {
          const fd = new FormData();
          fd.append('audio', file);
          const data = await apiRequest<{
            transcriptionId: number;
            originalTranscript: string;
            englishTranslation: string;
            detectedLanguage: string;
            status: 'completed' | 'error';
            error?: string;
          }>('/api/ai/transcribe', { method: 'POST', body: fd });

          if (data.status === 'error' || !data.originalTranscript) {
            throw new Error(data.error || 'Could not transcribe recording.');
          }
          const payload: VoiceResultPayload = {
            audioFile: file,
            audioUrl,
            transcriptionId: data.transcriptionId,
            originalTranscript: data.originalTranscript,
            englishTranslation: data.englishTranslation,
            detectedLanguage: data.detectedLanguage,
          };
          setResult(payload);
          onTranscribed(payload);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone permission denied. Please allow audio access or type your complaint.',
      );
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900">Record your grievance</p>
          <p className="text-xs text-slate-600 mt-0.5">
            Speak in Telugu, Hindi, English, Tamil, or another regional language. Audio is transcribed on the server for your review before submitting.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!recording && !transcribing && (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 transition-colors whitespace-nowrap shrink-0"
            >
              {result ? <RotateCcw className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {result ? 'Record Again' : 'Start Recording'}
            </button>
          )}
          {recording && (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-700 text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" />
              Stop & Transcribe ({Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')})
            </button>
          )}
          {transcribing && (
            <span className="inline-flex items-center gap-2 text-xs font-medium text-teal-700">
              <Loader2 className="h-4 w-4 animate-spin" />
              Transcribing audio...
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-3 pt-3 border-t border-slate-200">
          <audio controls src={result.audioUrl} className="w-full h-9" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-semibold text-slate-700 mb-1">
                Original Transcript · {formatLanguage(result.detectedLanguage)}
              </p>
              <p className="text-slate-900 bg-white border border-slate-200 rounded-lg p-3 leading-relaxed">
                {result.originalTranscript}
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-700 mb-1">English Translation</p>
              <p className="text-slate-900 bg-white border border-slate-200 rounded-lg p-3 leading-relaxed">
                {result.englishTranslation}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
