'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Sesli okuma. Tarayıcının bulut sesleri metni dış sunucuya gönderir; tutarlar dışarı çıkmasın
 * diye yalnızca cihazda yüklü (`localService`) sesler kullanılır.
 */
export function useSpeech(locale: string) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[] | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);

  useEffect(() => {
    if (!('speechSynthesis' in window)) {
      setVoices([]);
      return;
    }
    const load = () => setVoices(speechSynthesis.getVoices());
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => {
      speechSynthesis.removeEventListener('voiceschanged', load);
      speechSynthesis.cancel();
    };
  }, []);

  const voice = voices?.find(
    ({ lang, localService }) => localService && lang.toLowerCase().startsWith(locale),
  );

  const stop = useCallback(() => {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    setSpeaking(null);
  }, []);
  const speak = useCallback(
    (id: string, text: string) => {
      if (!voice) return;
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      const finish = () => setSpeaking((current) => (current === id ? null : current));
      utterance.onend = finish;
      utterance.onerror = finish;
      setSpeaking(id);
      speechSynthesis.speak(utterance);
    },
    [voice],
  );
  return { available: voice !== undefined, speaking, speak, stop };
}
