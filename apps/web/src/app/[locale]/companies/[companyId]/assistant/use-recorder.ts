'use client';

import { MAX_AUDIO_SECONDS } from '@on-muhasebe/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderError = 'micDenied' | 'micMissing';

/**
 * Mikrofon kaydı. Ses yalnızca bellekte birikir; kayıt bitince, sayfadan çıkınca veya süre
 * dolunca mikrofon kapanır.
 */
export function useRecorder(onRecorded: (audio: Blob) => void) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [error, setError] = useState<RecorderError | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const starting = useRef(false);
  const mounted = useRef(true);
  const deliver = useRef(onRecorded);
  useEffect(() => {
    deliver.current = onRecorded;
  });
  const recording = seconds !== null;

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
    };
  }, [stop]);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(
      () => setSeconds((value) => (value === null ? null : value + 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if (seconds !== null && seconds >= MAX_AUDIO_SECONDS) stop();
  }, [seconds, stop]);

  const start = async () => {
    if (starting.current || recorder.current) return;
    starting.current = true;
    setError(null);
    let stream: MediaStream | undefined;
    try {
      // Güvenli olmayan adreste (http) `mediaDevices` hiç yoktur; hata aşağıda yakalanır.
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const microphone = stream;
      const release = () => microphone.getTracks().forEach((track) => track.stop());
      if (!mounted.current) return release();
      const chunks: Blob[] = [];
      const current = new MediaRecorder(microphone, { audioBitsPerSecond: 32_000 });
      current.ondataavailable = ({ data }) => chunks.push(data);
      current.onstop = () => {
        release();
        recorder.current = null;
        if (!mounted.current) return;
        setSeconds(null);
        deliver.current(new Blob(chunks, { type: current.mimeType }));
      };
      current.start();
      recorder.current = current;
      setSeconds(0);
    } catch (cause) {
      stream?.getTracks().forEach((track) => track.stop());
      const denied = cause instanceof DOMException && cause.name === 'NotAllowedError';
      setError(denied ? 'micDenied' : 'micMissing');
    } finally {
      starting.current = false;
    }
  };
  return { seconds, error, start, stop };
}
