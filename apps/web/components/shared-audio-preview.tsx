"use client";

import { useCallback, useEffect, useRef, useState } from "react";

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds)) return "0:00";
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;
}

export function SharedAudioPreview() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "invalid" | "error" | "rate_limited">("loading");
  const [allowDownloads, setAllowDownloads] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [playing, setPlaying] = useState(false);

  const initSession = useCallback(async () => {
    const token = window.location.hash.slice(1);
    if (!token) {
      setStatus("invalid");
      return;
    }

    setStatus("loading");
    try {
      const response = await fetch("/api/audio-share/session", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) {
        if (response.status === 404) setStatus("invalid");
        else if (response.status === 429) setStatus("rate_limited");
        else setStatus("error");
        return;
      }
      const session = (await response.json()) as { allowDownloads?: boolean };
      setAllowDownloads(session.allowDownloads === true);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void initSession();
  }, [initSession]);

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

  return (
    <main className="shared-audio-page">
      <section className="shared-audio-card" aria-labelledby="shared-audio-title">
        <div className="shared-audio-mark" aria-hidden="true">
          ♫
        </div>
        <p className="eyebrow">LEGALMUSIC · VISTA PREVIA</p>
        <h1 id="shared-audio-title">Escucha compartida</h1>
        {status === "loading" && <p role="status">Validando el enlace…</p>}
        {status === "invalid" && (
          <p className="form-error" role="alert">
            Este enlace no es válido o ya fue revocado. Pide un enlace nuevo al estudio.
          </p>
        )}
        {status === "rate_limited" && (
          <div role="alert">
            <p className="form-error">
              Demasiados intentos seguidos al abrir este enlace. Espera un minuto y vuelve a intentarlo.
            </p>
            <button type="button" className="secondary-button" onClick={() => void initSession()}>
              Reintentar
            </button>
          </div>
        )}
        {status === "error" && (
          <div role="alert">
            <p className="form-error">
              No se pudo cargar el audio. Comprueba tu conexión e intenta abrir el enlace otra vez.
            </p>
            <button type="button" className="secondary-button" onClick={() => void initSession()}>
              Reintentar
            </button>
          </div>
        )}
        {status === "ready" && (
          <>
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
              <button
                type="button"
                className="audio-skip-button"
                aria-label="Retroceder 5 segundos"
                onClick={() => seek(-5)}
              >
                ↶<small>5</small>
              </button>
              <button
                type="button"
                className="audio-play-button"
                aria-label={playing ? "Pausar canción" : "Reproducir canción"}
                onClick={() => void togglePlayback()}
              >
                {playing ? "Ⅱ" : "▶"}
              </button>
              <button
                type="button"
                className="audio-skip-button"
                aria-label="Avanzar 5 segundos"
                onClick={() => seek(5)}
              >
                ↷<small>5</small>
              </button>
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
            {allowDownloads && (
              <a
                className="secondary-button work-audio-download shared-audio-download"
                href="/api/audio-share/audio?download=1"
              >
                Descargar canción
              </a>
            )}
          </>
        )}
        <p className="shared-audio-footnote">
          {allowDownloads
            ? "El responsable de la obra habilitó la descarga para este enlace."
            : "Este enlace permite escuchar la canción, pero no descargarla."}
        </p>
      </section>
    </main>
  );
}
