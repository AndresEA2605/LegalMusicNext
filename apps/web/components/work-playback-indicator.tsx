"use client";

import { useEffect, useRef, useState } from "react";

type PlaybackAvailability = "checking" | "available" | "unavailable" | "unknown";
const playbackStatusCache = new Map<string, { status: Exclude<PlaybackAvailability, "checking">; message: string; expiresAt: number }>();

function cachePlaybackStatus(
  key: string,
  value: { status: Exclude<PlaybackAvailability, "checking">; message: string; expiresAt: number },
) {
  playbackStatusCache.set(key, value);
  if (playbackStatusCache.size > 500) {
    const now = Date.now();
    for (const [cachedKey, cachedValue] of playbackStatusCache) {
      if (cachedValue.expiresAt <= now) playbackStatusCache.delete(cachedKey);
    }
    while (playbackStatusCache.size > 500) {
      const oldestKey = playbackStatusCache.keys().next().value;
      if (!oldestKey) break;
      playbackStatusCache.delete(oldestKey);
    }
  }
}

/** Displays a live green/red/amber LED dot verifying whether a work's audio is actually playable. */
export function WorkPlaybackIndicator({
  studioId,
  workId,
  audioDriveUrl,
}: Readonly<{
  studioId: string;
  workId: string;
  audioDriveUrl: string | null;
}>) {
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const [availability, setAvailability] = useState<PlaybackAvailability>("checking");
  const [message, setMessage] = useState("Comprobando acceso al audio…");

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const check = async () => {
      const cacheKey = `${studioId}:${workId}:${audioDriveUrl ?? ""}`;
      const cached = playbackStatusCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        setAvailability(cached.status);
        setMessage(cached.message);
        return;
      }
      setAvailability("checking");
      setMessage("Comprobando acceso al audio…");
      try {
        const query = new URLSearchParams({ studioId });
        const response = await fetch(`/api/works/${encodeURIComponent(workId)}/playback-status?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = await response.json() as { status?: PlaybackAvailability; message?: string };
        if (!active) return;
        const nextStatus = result.status === "available" || result.status === "unavailable" ? result.status : "unknown";
        cachePlaybackStatus(cacheKey, {
          status: nextStatus,
          message: result.message ?? "No se pudo confirmar el acceso al audio.",
          expiresAt: Date.now() + (nextStatus === "unknown" ? 15_000 : 120_000),
        });
        setAvailability(nextStatus);
        setMessage(result.message ?? "No se pudo confirmar el acceso al audio.");
      } catch {
        if (!active || controller.signal.aborted) return;
        cachePlaybackStatus(cacheKey, {
          status: "unknown",
          message: "No se pudo confirmar el acceso al audio. Inténtalo de nuevo.",
          expiresAt: Date.now() + 15_000,
        });
        setAvailability("unknown");
        setMessage("No se pudo confirmar el acceso al audio. Inténtalo de nuevo.");
      }
    };

    const target = indicatorRef.current;
    if (target && "IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void check();
        }
      }, { rootMargin: "120px" });
      observer.observe(target);
      return () => {
        active = false;
        controller.abort();
        observer.disconnect();
      };
    }

    void check();
    return () => {
      active = false;
      controller.abort();
    };
  }, [studioId, workId, audioDriveUrl]);

  const label = availability === "available"
    ? "Audio listo para reproducir"
    : availability === "unavailable"
      ? message
      : availability === "checking" ? "Comprobando si se puede reproducir" : message;

  return <span ref={indicatorRef} className={`work-playability-led is-${availability}`} role="img" aria-label={label} title={label} />;
}
