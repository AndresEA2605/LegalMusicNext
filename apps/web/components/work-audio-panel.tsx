"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { isGoogleDriveFolderLink, parseDriveAudioLink } from "../lib/drive-audio";

const bucket = "legalmusic-private";
const maxAudioBytes = 25 * 1024 * 1024;
const allowedAudioTypes = new Set([
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/aac",
  "audio/ogg",
  "audio/webm",
  "audio/flac",
]);

type WorkAudioFile = {
  id: string;
  storage_path: string;
  file_name: string;
  media_type: string;
  size_bytes: number;
  url: string;
};

type AudioShareLink = {
  id: string;
  created_at: string;
  revoked_at: string | null;
  allow_downloads: boolean;
};

const audioShareMigration = "20261203201500_work_audio_share_links.sql";
const audioShareDownloadsMigration = "20261203203000_work_audio_share_downloads.sql";
const audioShareRecoveryMigration = "20261203204500_recoverable_audio_share_links.sql";

function shareErrorText(error: unknown) {
  const record = typeof error === "object" && error !== null ? (error as Record<string, unknown>) : {};
  const code = typeof record.code === "string" ? record.code : "";
  const message = errorMessage(error, "No se pudo administrar el enlace de escucha.");
  if (message.includes("AUDIO_SHARE_ENCRYPTION_KEY")) {
    return "Falta configurar AUDIO_SHARE_ENCRYPTION_KEY en el servidor. Configúrala y reinicia la aplicación para guardar y recuperar enlaces de forma segura.";
  }
  if (message.includes("token_ciphertext") || message.includes(audioShareRecoveryMigration)) {
    return `Falta habilitar la recuperación segura de enlaces. Aplica la migración ${audioShareRecoveryMigration}.`;
  }
  if (message.includes("allow_downloads")) {
    return `Falta habilitar el permiso de descarga por enlace. Aplica la migración ${audioShareDownloadsMigration}.`;
  }
  if (code === "42P01" || code === "PGRST205" || message.includes("work_audio_share_links")) {
    return `Falta habilitar los enlaces de escucha en Supabase. Aplica la migración ${audioShareMigration}.`;
  }
  return message;
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkAudioPanel({
  studioId,
  workId,
  canManage,
  allowDownloads,
  userId,
  audioDriveUrl,
  onDriveUrlChange,
}: {
  studioId: string;
  workId: string;
  canManage: boolean;
  allowDownloads: boolean;
  userId: string | null;
  audioDriveUrl: string | null;
  onDriveUrlChange: (url: string | null) => void;
}) {
  const [files, setFiles] = useState<WorkAudioFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [driveUrlDraft, setDriveUrlDraft] = useState(audioDriveUrl ?? "");
  const [savingDriveUrl, setSavingDriveUrl] = useState(false);
  const [shareLinks, setShareLinks] = useState<AudioShareLink[]>([]);
  const [shareUrl, setShareUrl] = useState<{ id: string; url: string } | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const shareUrlInputRef = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);

  useEffect(() => setDriveUrlDraft(audioDriveUrl ?? ""), [audioDriveUrl]);

  const loadFiles = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data: links, error: linksError } = await supabase
        .from("file_works")
        .select("file_id")
        .eq("studio_id", studioId)
        .eq("work_id", workId);
      if (linksError) throw linksError;
      const fileIds = (links ?? []).map((link) => link.file_id);
      if (fileIds.length === 0) {
        setFiles([]);
        return;
      }

      const { data: rows, error: filesError } = await supabase
        .from("files")
        .select("id, storage_path, file_name, media_type, size_bytes")
        .eq("studio_id", studioId)
        .in("id", fileIds)
        .like("media_type", "audio/%")
        .order("created_at", { ascending: false })
        .limit(12);
      if (filesError) throw filesError;
      const audioRows = rows ?? [];
      if (audioRows.length === 0) {
        setFiles([]);
        return;
      }
      const { data: signed, error: signedError } = await supabase.storage.from(bucket).createSignedUrls(
        audioRows.map((file) => file.storage_path),
        3600,
      );
      if (signedError) throw signedError;
      const nextFiles = audioRows.map((file, index) => {
        const url = signed[index]?.signedUrl;
        if (!url) throw new Error("No se pudo generar la vista previa de un archivo de audio.");
        return { ...file, url };
      });
      if (request === requestId.current) setFiles(nextFiles);
    } catch (loadError) {
      if (request === requestId.current) {
        setFiles([]);
        setError(errorMessage(loadError, "No se pudo cargar el audio."));
      }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [studioId, workId]);

  useEffect(() => {
    void loadFiles();
    return () => {
      requestId.current += 1;
    };
  }, [loadFiles]);

  const loadShareLinks = useCallback(async () => {
    try {
      const { data, error: queryError } = await createClient()
        .from("work_audio_share_links")
        .select("id, created_at, revoked_at, allow_downloads")
        .eq("studio_id", studioId)
        .eq("work_id", workId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (queryError) throw queryError;
      setShareLinks(data ?? []);
      setShareError(null);
    } catch (loadError) {
      setShareError(shareErrorText(loadError));
    }
  }, [studioId, workId]);

  useEffect(() => {
    setShareUrl(null);
    setShareNotice(null);
    if (canManage && audioDriveUrl) void loadShareLinks();
    else setShareLinks([]);
  }, [audioDriveUrl, canManage, loadShareLinks]);

  async function createShareLink() {
    if (!canManage || !userId || shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    setShareNotice(null);
    try {
      const response = await fetch("/api/audio-share/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studioId, workId }),
        cache: "no-store",
      });
      const data = (await response.json()) as AudioShareLink & { token?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "No se pudo crear el enlace de escucha.");
      if (!data.token) throw new Error("El servidor no devolvió el enlace de escucha.");
      setShareLinks((current) => [data, ...current]);
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || window.location.origin;
      const link = new URL("/listen", appUrl);
      link.hash = data.token;
      setShareUrl({ id: data.id, url: link.toString() });
      setShareNotice("Enlace creado. Puedes volver a mostrarlo con «Ver link» mientras siga activo.");
    } catch (createError) {
      setShareError(shareErrorText(createError));
    } finally {
      setShareBusy(false);
    }
  }

  async function viewShareLink(share: AudioShareLink) {
    if (!canManage || shareBusy || share.revoked_at) return;
    setShareBusy(true);
    setShareError(null);
    setShareNotice(null);
    try {
      let token: string | undefined;
      if (shareUrl?.id === share.id) {
        token = new URL(shareUrl.url).hash.slice(1);
      } else {
        const query = new URLSearchParams({ studioId, workId, shareId: share.id });
        const response = await fetch(`/api/audio-share/links?${query}`, { cache: "no-store" });
        const result = (await response.json()) as { token?: string; error?: string };
        if (!response.ok) throw new Error(result.error || "No se pudo recuperar el enlace.");
        token = result.token;
      }
      if (!token) throw new Error("No se pudo recuperar el enlace de escucha.");
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || window.location.origin;
      const link = new URL("/listen", appUrl);
      link.hash = token;
      setShareUrl({ id: share.id, url: link.toString() });
      setShareNotice("Enlace recuperado. Puedes copiarlo para volver a compartirlo.");
    } catch (viewError) {
      setShareError(shareErrorText(viewError));
    } finally {
      setShareBusy(false);
    }
  }

  async function copyShareLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl.url);
      setShareNotice("Enlace copiado.");
    } catch (copyError) {
      setShareNotice("No se pudo copiar automáticamente. Selecciona el enlace y cópialo manualmente.");
      shareUrlInputRef.current?.focus();
      shareUrlInputRef.current?.select();
      console.error("Could not copy audio preview link:", copyError);
    }
  }

  async function revokeShareLink(share: AudioShareLink) {
    if (!canManage || shareBusy || share.revoked_at) return;
    setShareBusy(true);
    setShareError(null);
    setShareNotice(null);
    try {
      const revokedAt = new Date().toISOString();
      const { data, error: updateError } = await createClient()
        .from("work_audio_share_links")
        .update({ revoked_at: revokedAt })
        .eq("studio_id", studioId)
        .eq("work_id", workId)
        .eq("id", share.id)
        .is("revoked_at", null)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error("Este enlace ya se había revocado.");
      setShareLinks((current) =>
        current.map((item) => (item.id === share.id ? { ...item, revoked_at: revokedAt } : item)),
      );
      if (shareUrl?.id === share.id) setShareUrl(null);
      setShareNotice("Enlace revocado. Ya no se puede escuchar desde ese enlace.");
    } catch (revokeError) {
      setShareError(shareErrorText(revokeError));
    } finally {
      setShareBusy(false);
    }
  }

  async function setShareDownloads(share: AudioShareLink, allowDownloads: boolean) {
    if (!canManage || shareBusy || share.revoked_at || share.allow_downloads === allowDownloads) return;
    setShareBusy(true);
    setShareError(null);
    setShareNotice(null);
    try {
      const { data, error: updateError } = await createClient()
        .from("work_audio_share_links")
        .update({ allow_downloads: allowDownloads })
        .eq("studio_id", studioId)
        .eq("work_id", workId)
        .eq("id", share.id)
        .is("revoked_at", null)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error("Este enlace ya no está activo.");
      setShareLinks((current) =>
        current.map((item) => (item.id === share.id ? { ...item, allow_downloads: allowDownloads } : item)),
      );
      setShareNotice(
        allowDownloads
          ? "La descarga quedó habilitada para este enlace."
          : "La descarga quedó deshabilitada para este enlace.",
      );
    } catch (updateError) {
      setShareError(shareErrorText(updateError));
    } finally {
      setShareBusy(false);
    }
  }

  async function uploadAudio(file?: File) {
    if (!file || busy || !userId) return;
    setError(null);
    if (file.size <= 0 || file.size > maxAudioBytes) {
      setError("El audio debe tener un tamaño mayor que 0 y no superar 25 MB.");
      return;
    }
    if (!allowedAudioTypes.has(file.type)) {
      setError("Formato de audio no compatible. Usa MP3, WAV, M4A, AAC, OGG, WEBM o FLAC.");
      return;
    }

    setBusy(true);
    const supabase = createClient();
    const fileId = crypto.randomUUID();
    const safeName =
      file.name
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(-120) || "audio";
    const storagePath = `${studioId}/${fileId}/${safeName}`;
    let uploaded = false;
    let metadataCreated = false;
    let linkCreated = false;
    try {
      const { error: uploadError } = await supabase.storage.from(bucket).upload(storagePath, file, {
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw uploadError;
      uploaded = true;

      const { error: metadataError } = await supabase.from("files").insert({
        id: fileId,
        studio_id: studioId,
        storage_path: storagePath,
        file_name: file.name.slice(0, 255),
        media_type: file.type,
        size_bytes: file.size,
        uploaded_by: userId,
      });
      if (metadataError) throw metadataError;
      metadataCreated = true;

      const { error: linkError } = await supabase.from("file_works").insert({
        studio_id: studioId,
        file_id: fileId,
        work_id: workId,
      });
      if (linkError) throw linkError;
      linkCreated = true;

      const { data: signedFile, error: signedUrlError } = await supabase.storage
        .from(bucket)
        .createSignedUrl(storagePath, 3600);
      if (signedUrlError || !signedFile?.signedUrl)
        throw signedUrlError ?? new Error("No se pudo preparar la vista previa del audio.");
      setFiles((current) =>
        [
          {
            id: fileId,
            storage_path: storagePath,
            file_name: file.name.slice(0, 255),
            media_type: file.type,
            size_bytes: file.size,
            url: signedFile.signedUrl,
          },
          ...current,
        ].slice(0, 12),
      );
    } catch (uploadError) {
      const rollbackErrors: string[] = [];
      if (linkCreated) {
        const { error: linkRollbackError } = await supabase
          .from("file_works")
          .delete()
          .eq("studio_id", studioId)
          .eq("file_id", fileId)
          .eq("work_id", workId);
        if (linkRollbackError)
          rollbackErrors.push(`No se pudo limpiar el vínculo del audio: ${linkRollbackError.message}`);
      }
      if (metadataCreated) {
        const { error: metadataRollbackError } = await supabase
          .from("files")
          .delete()
          .eq("id", fileId)
          .eq("studio_id", studioId);
        if (metadataRollbackError)
          rollbackErrors.push(`No se pudo limpiar el registro del audio: ${metadataRollbackError.message}`);
      }
      if (uploaded) {
        const { error: storageRollbackError } = await supabase.storage.from(bucket).remove([storagePath]);
        if (storageRollbackError)
          rollbackErrors.push(`No se pudo limpiar el archivo cargado: ${storageRollbackError.message}`);
      }
      setError([errorMessage(uploadError, "No se pudo subir el audio."), ...rollbackErrors].join(" "));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function saveDriveLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || savingDriveUrl) return;
    const normalized = driveUrlDraft.trim();
    const parsed = normalized ? parseDriveAudioLink(normalized) : null;
    if (normalized && !parsed) {
      setError(
        isGoogleDriveFolderLink(normalized)
          ? "Ese enlace es de una carpeta, no de una canción. Abre la carpeta en Drive, selecciona el archivo de audio y copia el enlace de ese archivo."
          : "Pega un enlace válido de Google Drive al archivo de audio.",
      );
      return;
    }

    setSavingDriveUrl(true);
    setError(null);
    try {
      const { data, error: saveError } = await createClient()
        .from("works")
        .update({ audio_drive_url: normalized || null })
        .eq("studio_id", studioId)
        .eq("id", workId)
        .select("id")
        .maybeSingle();
      if (saveError) throw saveError;
      if (!data) throw new Error("No se pudo guardar el enlace. Comprueba tu acceso al estudio.");
      onDriveUrlChange(normalized || null);
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar el enlace de audio."));
    } finally {
      setSavingDriveUrl(false);
    }
  }

  const driveLink = audioDriveUrl ? parseDriveAudioLink(audioDriveUrl) : null;

  return (
    <section className="work-audio-panel" aria-label="Audio de la obra">
      <div className="work-audio-heading">
        <div>
          <b>Canción y vista previa</b>
          <small>Escucha aquí o agrega un audio guardado en el estudio.</small>
        </div>
        {canManage && (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? "Cargando…" : "Agregar audio"}
          </button>
        )}
        <input
          ref={inputRef}
          className="visually-hidden-file"
          type="file"
          accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/aac,audio/ogg,audio/webm,audio/flac"
          onChange={(event) => void uploadAudio(event.target.files?.[0])}
        />
      </div>
      {canManage && (
        <form className="drive-link-form" onSubmit={(event) => void saveDriveLink(event)}>
          <label htmlFor={`drive-audio-${workId}`}>Enlace de la canción en Google Drive</label>
          <div className="drive-link-input-row">
            <input
              id={`drive-audio-${workId}`}
              type="url"
              inputMode="url"
              placeholder="https://drive.google.com/file/d/…"
              value={driveUrlDraft}
              onChange={(event) => setDriveUrlDraft(event.target.value)}
            />
            <button className="secondary-button" type="submit" disabled={savingDriveUrl}>
              {savingDriveUrl ? "Guardando…" : audioDriveUrl ? "Actualizar enlace" : "Guardar enlace"}
            </button>
          </div>
          <small>
            El enlace solo identifica el audio. Para mantenerlo privado, comparte su carpeta con la cuenta tecnica de
            LegalMusic como Lector.
          </small>
        </form>
      )}
      {error && (
        <div className="form-error" role="alert">
          <span>{error}</span>
          {!loading && files.length === 0 && (
            <button type="button" className="text-button" onClick={() => void loadFiles()}>
              Reintentar
            </button>
          )}
        </div>
      )}
      {driveLink && canManage && (
        <article className="work-audio-item drive-audio-item">
          <div className="audio-share-panel">
            <div className="audio-share-heading">
              <div>
                <b>Enlace de escucha</b>
                <small>Permite reproducir solo esta canción, sin entrar al estudio.</small>
              </div>
              <button
                className="secondary-button"
                type="button"
                disabled={shareBusy}
                onClick={() => void createShareLink()}
              >
                {shareBusy ? "Procesando…" : "Crear enlace"}
              </button>
            </div>
            {shareNotice && (
              <p className="form-success" role="status">
                {shareNotice}
              </p>
            )}
            {shareError && (
              <p className="form-error" role="alert">
                {shareError}
              </p>
            )}
            {shareUrl && (
              <div className="audio-share-link">
                <input
                  ref={shareUrlInputRef}
                  aria-label="Enlace de escucha"
                  readOnly
                  value={shareUrl.url}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button className="secondary-button" type="button" onClick={() => void copyShareLink()}>
                  Copiar
                </button>
              </div>
            )}
            {shareLinks.some((share) => !share.revoked_at) && (
              <ul className="audio-share-list" aria-label="Enlaces de escucha activos">
                {shareLinks
                  .filter((share) => !share.revoked_at)
                  .map((share) => (
                    <li key={share.id}>
                      <span>
                        Activo · creado{" "}
                        {new Intl.DateTimeFormat("es-CO", { dateStyle: "medium" }).format(new Date(share.created_at))}
                      </span>
                      <label className="audio-share-download-setting">
                        <input
                          type="checkbox"
                          checked={share.allow_downloads}
                          disabled={shareBusy}
                          onChange={(event) => void setShareDownloads(share, event.target.checked)}
                        />
                        Descargar
                      </label>
                      <div className="audio-share-link-actions">
                        <button
                          type="button"
                          className="text-button"
                          disabled={shareBusy}
                          onClick={() => void viewShareLink(share)}
                        >
                          Ver link
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          disabled={shareBusy}
                          onClick={() => void revokeShareLink(share)}
                        >
                          Revocar
                        </button>
                      </div>
                    </li>
                  ))}
              </ul>
            )}
            <small className="audio-share-note">
              El permiso de descarga se configura por enlace. Aun deshabilitado, no se puede impedir que alguien grabe
              el audio mientras lo escucha.
            </small>
          </div>
        </article>
      )}
      {loading ? (
        <p className="work-audio-empty">Cargando audios…</p>
      ) : files.length === 0 && !driveLink ? (
        <p className="work-audio-empty">
          {canManage
            ? "Pega un enlace de Drive o agrega un audio para escuchar la canción desde el catálogo."
            : "Esta obra todavía no tiene audio de vista previa."}
        </p>
      ) : (
        <div className="work-audio-list">
          {files.map((file) => (
            <article className="work-audio-item" key={file.id}>
              <div className="work-audio-file">
                <b>{file.file_name}</b>
                <small>{formatSize(file.size_bytes)}</small>
              </div>
              {allowDownloads && (
                <a className="secondary-button work-audio-download" href={file.url} target="_blank" rel="noreferrer">
                  Descargar audio
                </a>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
