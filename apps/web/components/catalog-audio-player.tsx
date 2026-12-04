"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

export type CatalogTrack = {
  workId: string;
  title: string;
  fileName: string;
  src: string;
};

type CatalogAudioPlayerValue = {
  track: CatalogTrack | null;
  loading: boolean;
  playing: boolean;
  playTrack: (track: CatalogTrack) => void;
  prepareAudio: () => void;
  toggle: () => void;
  close: () => void;
};

const CatalogAudioPlayerContext = createContext<CatalogAudioPlayerValue | null>(null);

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, "0")}`;
}

function isIOSBrowser() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function VolumeIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z" /><path d="M16 9a5 5 0 0 1 0 6m2.5-8.5a8.5 8.5 0 0 1 0 11" /></svg>;
}

export function CatalogAudioPlayerProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const volumeRef = useRef(0.8);
  const [track, setTrack] = useState<CatalogTrack | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [nativeVolumeOnly, setNativeVolumeOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNativeVolumeOnly(isIOSBrowser());
  }, []);

  const ensureAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || typeof window === "undefined" || !window.AudioContext) return null;
    if (!audioContextRef.current || !gainNodeRef.current) {
      const context = new window.AudioContext();
      const source = context.createMediaElementSource(audio);
      const gain = context.createGain();
      gain.gain.value = volumeRef.current;
      source.connect(gain);
      gain.connect(context.destination);
      audioContextRef.current = context;
      gainNodeRef.current = gain;
    }
    return audioContextRef.current;
  }, []);

  const prepareAudio = useCallback(() => {
    // WebKit may suspend Web Audio when an iPhone locks; keep native media playback intact.
    if (isIOSBrowser()) return;
    try {
      const context = ensureAudioGraph();
      if (context?.state === "suspended") void context.resume().catch(() => undefined);
    } catch {
      // Keep normal HTML audio playback available if Web Audio is unavailable.
    }
  }, [ensureAudioGraph]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track) return;
    setCurrentTime(0);
    setDuration(0);
    setError(null);
    setLoading(true);
    audio.load();
    void audio.play().catch((playError: unknown) => {
      if (playError instanceof DOMException && playError.name === "AbortError") return;
      setLoading(false);
      setPlaying(false);
      setError("No se pudo reproducir este audio. Inténtalo de nuevo.");
    });
  }, [track]);

  useEffect(() => {
    const context = audioContextRef.current;
    const gain = gainNodeRef.current;
    volumeRef.current = volume;
    if (context && gain) {
      gain.gain.setTargetAtTime(volume, context.currentTime, 0.015);
      if (audioRef.current) audioRef.current.volume = 1;
    } else if (audioRef.current && !isIOSBrowser()) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.min(audio.duration || 0, Math.max(0, audio.currentTime + seconds));
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !track) return;
    if (typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: "LegalMusic",
        album: track.fileName,
      });
    }

    const session = navigator.mediaSession;
    const audio = audioRef.current;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => {
        prepareAudio();
        if (audio?.paused) {
          setError(null);
          void audio.play().catch(() => setError("No se pudo reproducir este audio. Inténtalo de nuevo."));
        }
      }],
      ["pause", () => audio?.pause()],
      ["seekbackward", (details) => seek(-(details.seekOffset ?? 10))],
      ["seekforward", (details) => seek(details.seekOffset ?? 10)],
      ["seekto", (details) => {
        if (audio && Number.isFinite(details.seekTime)) {
          audio.currentTime = Math.min(audio.duration || 0, Math.max(0, details.seekTime ?? 0));
        }
      }],
    ];

    for (const [action, handler] of handlers) {
      try { session.setActionHandler(action, handler); } catch { /* Some browsers do not support every action. */ }
    }

    return () => {
      session.metadata = null;
      session.playbackState = "none";
      for (const [action] of handlers) {
        try { session.setActionHandler(action, null); } catch { /* Ignore unsupported actions. */ }
      }
    };
  }, [track, prepareAudio, seek]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = track ? (playing ? "playing" : "paused") : "none";
  }, [track, playing]);

  useEffect(() => {
    const audio = audioRef.current;
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !audio || !Number.isFinite(duration) || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: audio.playbackRate,
        position: Math.min(currentTime, duration),
      });
    } catch { /* Position controls are optional and may be unsupported. */ }
  }, [currentTime, duration]);

  const playTrack = useCallback((nextTrack: CatalogTrack) => {
    prepareAudio();
    const audio = audioRef.current;
    if (track?.workId === nextTrack.workId && track.src === nextTrack.src && audio) {
      if (audio.paused) {
        setError(null);
        void audio.play().catch(() => setError("No se pudo reproducir este audio. Inténtalo de nuevo."));
      } else {
        audio.pause();
      }
      return;
    }
    setTrack(nextTrack);
    setError(null);
    setLoading(true);
  }, [prepareAudio, track]);

  const toggle = useCallback(() => {
    prepareAudio();
    const audio = audioRef.current;
    if (!audio || !track) return;
    if (audio.paused) {
      setError(null);
      void audio.play().catch(() => setError("No se pudo reproducir este audio. Inténtalo de nuevo."));
    } else {
      audio.pause();
    }
  }, [prepareAudio, track]);

  const close = useCallback(() => {
    audioRef.current?.pause();
    setTrack(null);
    setLoading(false);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setError(null);
  }, []);

  const setVolume = useCallback((nextVolume: number) => {
    const normalized = Math.min(1, Math.max(0, nextVolume));
    volumeRef.current = normalized;
    setVolumeState(normalized);
  }, []);

  const contextValue = useMemo(() => ({ track, loading, playing, playTrack, prepareAudio, toggle, close }), [track, loading, playing, playTrack, prepareAudio, toggle, close]);

  return <CatalogAudioPlayerContext.Provider value={contextValue}>
    <div className={track ? "catalog-audio-active" : undefined}>{children}</div>
    <audio
        ref={audioRef}
        className="catalog-player-audio"
        src={track?.src}
        crossOrigin="anonymous"
        preload="metadata"
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        onDurationChange={(event) => setDuration(event.currentTarget.duration)}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onPlay={() => { setPlaying(true); setLoading(false); setError(null); }}
        onPause={() => setPlaying(false)}
        onWaiting={() => setLoading(true)}
        onCanPlay={() => setLoading(false)}
        onEnded={() => { setPlaying(false); setCurrentTime(0); }}
        onError={() => { setLoading(false); setPlaying(false); setError("No se pudo cargar el audio de esta obra."); }}
      />
    {track && <>
      <aside className="catalog-player" aria-label="Reproductor de audio">
        <div className="catalog-player-track">
          <span className="catalog-player-art" aria-hidden="true">♫</span>
          <span className="catalog-player-copy"><b title={track.title}>{track.title}</b><small title={track.fileName}>{track.fileName}</small></span>
          <button type="button" className="catalog-player-close" aria-label="Cerrar reproductor" onClick={close}>×</button>
        </div>
        <div className="catalog-player-controls">
          <button type="button" className="catalog-player-skip" aria-label="Retroceder 10 segundos" onClick={() => seek(-10)}>↶</button>
          <button type="button" className="catalog-player-toggle" aria-label={playing ? "Pausar" : "Reproducir"} onClick={toggle} disabled={loading}>{loading ? "…" : playing ? "Ⅱ" : "▶"}</button>
          <button type="button" className="catalog-player-skip" aria-label="Avanzar 10 segundos" onClick={() => seek(10)}>↷</button>
        </div>
        <div className="catalog-player-timeline">
          <span>{timeLabel(currentTime)}</span>
          <input aria-label="Posición del audio" type="range" min="0" max={duration || 0} step="0.1" value={Math.min(currentTime, duration || 0)} disabled={!duration} onChange={(event) => { if (audioRef.current) audioRef.current.currentTime = Number(event.target.value); }} />
          <span>{timeLabel(duration)}</span>
        </div>
        {nativeVolumeOnly
          ? <div className="catalog-player-volume catalog-player-native-volume"><VolumeIcon /><small>Volumen del teléfono</small></div>
          : <label className="catalog-player-volume"><VolumeIcon /><input aria-label="Volumen" type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></label>}
        {error && <p className="catalog-player-error" role="alert">{error}</p>}
      </aside>
    </>}
  </CatalogAudioPlayerContext.Provider>;
}

export function useCatalogAudioPlayer() {
  const context = useContext(CatalogAudioPlayerContext);
  if (!context) throw new Error("useCatalogAudioPlayer debe usarse dentro de CatalogAudioPlayerProvider.");
  return context;
}
