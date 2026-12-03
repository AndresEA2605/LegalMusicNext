"use client";

import { useEffect, useRef, useState } from "react";

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, "0")}`;
}

export function SharedAudioPreview() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "invalid" | "error">("loading");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const token = window.location.hash.slice(1);
    if (!token) {
      setStatus("invalid");
      return;
    }

    let active = true;
    void fetch("/api/audio-share/session", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }).then((response) => {
      if (active) setStatus(response.ok ? "ready" : response.status === 404 ? "invalid" : "error");
    }).catch(() => {
      if (active) setStatus("error");
    });

    return () => { active = false; };
  }, []);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        setStatus("error");
      }
    } else {
      audio.pause();
    }
  }

  function seek(seconds: number) {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + seconds));
  }

  return <main className="shared-audio-page">
    <section className="shared-audio-card" aria-labelledby="shared-audio-title">
      <div className="shared-audio-mark" aria-hidden="true">♫</div>
      <p className="eyebrow">LEGALMUSIC · VISTA PREVIA</p>
      <h1 id="shared-audio-title">Escucha compartida</h1>
      {status === "loading" && <p role="status">Validando el enlace…</p>}
      {status === "invalid" && <p className="form-error" role="alert">Este enlace no es válido o ya fue revocado.</p>}
      {status === "error" && <p className="form-error" role="alert">No se pudo cargar el audio. Comprueba tu conexión e intenta abrir el enlace otra vez.</p>}
      {status === "ready" && <>
        <p className="shared-audio-description">Este enlace permite escuchar únicamente esta vista previa.</p>
        <audio
          ref={audioRef}
          src="/api/audio-share/audio"
          preload="metadata"
          controlsList="nodownload noplaybackrate"
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
          onDurationChange={(event) => setDuration(event.currentTarget.duration)}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => setStatus("error")}
        />
        <div className="shared-audio-controls">
          <button type="button" className="audio-skip-button" aria-label="Retroceder 5 segundos" onClick={() => seek(-5)}>↶<small>5</small></button>
          <button type="button" className="audio-play-button" aria-label={playing ? "Pausar canción" : "Reproducir canción"} onClick={() => void togglePlayback()}>{playing ? "Ⅱ" : "▶"}</button>
          <button type="button" className="audio-skip-button" aria-label="Avanzar 5 segundos" onClick={() => seek(5)}>↷<small>5</small></button>
          <span className="audio-time">{timeLabel(currentTime)}</span>
          <input
            type="range"
            aria-label="Posición de la canción"
            min="0"
            max={duration || 0}
            step="0.1"
            value={Math.min(currentTime, duration || 0)}
            disabled={!duration}
            onChange={(event) => {
              const audio = audioRef.current;
              if (audio) audio.currentTime = Number(event.target.value);
            }}
          />
          <span className="audio-time">{timeLabel(duration)}</span>
        </div>
        <label className="drive-audio-volume shared-audio-volume">
          <span>Volumen</span>
          <input
            type="range"
            aria-label="Volumen de la canción"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(event) => {
              const nextVolume = Number(event.target.value);
              setVolume(nextVolume);
              if (audioRef.current) audioRef.current.volume = nextVolume;
            }}
          />
          <span className="audio-volume-value">{Math.round(volume * 100)}%</span>
        </label>
      </>}
      <p className="shared-audio-footnote">La reproducción es solo para escucha; no se ofrecen opciones de descarga en esta página.</p>
    </section>
  </main>;
}
