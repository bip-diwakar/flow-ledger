"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

type SpeechRecognitionResultEvent = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [alt: number]: { transcript: string };
    };
  };
};

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noopSubscribe = () => () => {};

export function useVoiceInput(onTranscript: (text: string, isFinal: boolean) => void, language: string) {
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => Boolean(getSpeechCtor()),
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const wantListeningRef = useRef(false);
  const restart = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [interimTranscript, setInterim] = useState("");
  const cbRef = useRef(onTranscript);
  useEffect(() => {
    cbRef.current = onTranscript;
  }, [onTranscript]);

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    clearTimeout(restart.current);
    setInterim("");
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
    setListening(false);
  }, []);

  const toggle = useCallback(() => {
    if (listening) {
      stop();
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setError("Voice input is not supported in this browser.");
      return;
    }
    setError(null);
    const rec = new Ctor();
    rec.lang = language;
    wantListeningRef.current = true;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (event) => {
      if (!wantListeningRef.current || recRef.current !== rec) return;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const part = event.results[i][0]?.transcript?.trim();
        if (!part) continue;
        if (event.results[i].isFinal) cbRef.current(part, true);
        else interim += " " + part;
      }
      setInterim(interim.trim());
    };
    rec.onerror = event => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(event.error ?? "")) {
        stop();
        setError("Microphone unavailable. You can still type.");
      }
    };
    rec.onend = () => {
      if (!wantListeningRef.current || recRef.current !== rec) return;
      setInterim("");
      restart.current = setTimeout(() => {
        if (!wantListeningRef.current || recRef.current !== rec) return;
        try { rec.start(); } catch { stop(); setError("Tap the microphone to resume."); }
      }, 150);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      stop();
      setError("Could not start microphone.");
      setListening(false);
    }
  }, [listening, stop, language]);

  useEffect(() => {
    return () => {
      try {
        wantListeningRef.current = false;
        clearTimeout(restart.current);
        recRef.current?.abort();
      } catch {
        // ignore
      }
    };
  }, []);

  return { supported, listening, interimTranscript, error, toggle, stop };
}

export function useVoicePlayback(language: string) {
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false,
  );
  const [speaking, setSpeaking] = useState(false);

  const stop = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);

  const speak = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = 1.0;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }, [language]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  return { supported, speaking, speak, stop };
}
