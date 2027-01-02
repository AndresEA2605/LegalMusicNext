"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { useConfirmDialog } from "./accessible-modal";

const bucket = "legalmusic-private";
const maxFileSize = 25 * 1024 * 1024;
const allowedTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);
const extensionTypes: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

type SupportFile = {
  id: string;
  storage_path: string;
  file_name: string;
  size_bytes: number;
};

function safeFileName(fileName: string) {
  return fileName.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(-120) || "comprobante";
}

function readableSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PaymentSupport({ studioId, userId, paymentId, paymentConcept, canManage, onClose }: {
  studioId: string;
  userId: string;
  paymentId: string;
  paymentConcept: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const [files, setFiles] = useState<SupportFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await createClient().from("file_payments")
        .select("file_id, files(id, storage_path, file_name, size_bytes)")
        .eq("studio_id", studioId)
        .eq("payment_id", paymentId);
      if (queryError) throw queryError;
      const rows = (data ?? []).map((row) => {
        const relation = Array.isArray(row.files) ? row.files[0] : row.files;
        return relation ? {
          id: relation.id,
          storage_path: relation.storage_path,
          file_name: relation.file_name,
          size_bytes: relation.size_bytes,
        } : null;
      }).filter((file): file is SupportFile => file !== null);
      setFiles(rows);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar los comprobantes."));
    } finally {
      setLoading(false);
    }
  }, [studioId, paymentId]);

  useEffect(() => { void load(); }, [load]);

  async function uploadFile(file?: File) {
    if (!file || !canManage) return;
    setError(null);
    setNotice(null);
    if (file.size <= 0 || file.size > maxFileSize) {
      setError("El comprobante debe tener un tamaño mayor que 0 y no superar 25 MB.");
      return;
    }
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const mediaType = file.type || extensionTypes[extension] || "";
    if (!allowedTypes.has(mediaType)) {
      setError("Formato no permitido. Usa PDF, JPG o PNG.");
      return;
    }

    setBusy(true);
    const supabase = createClient();
    const fileId = crypto.randomUUID();
    const storagePath = `${studioId}/${fileId}/${safeFileName(file.name)}`;
    let uploaded = false;
    let metadataCreated = false;
    try {
      const { error: uploadError } = await supabase.storage.from(bucket).upload(storagePath, file, {
        contentType: mediaType,
        upsert: false,
      });
      if (uploadError) throw uploadError;
      uploaded = true;

      const { error: metadataError } = await supabase.from("files").insert({
        id: fileId,
        studio_id: studioId,
        storage_path: storagePath,
        file_name: file.name.slice(0, 255),
        media_type: mediaType,
        size_bytes: file.size,
        uploaded_by: userId,
      });
      if (metadataError) throw metadataError;
      metadataCreated = true;

      const { error: linkError } = await supabase.from("file_payments").insert({
        studio_id: studioId,
        file_id: fileId,
        payment_id: paymentId,
      });
      if (linkError) throw linkError;

      setFiles((current) => [{
        id: fileId,
        storage_path: storagePath,
        file_name: file.name.slice(0, 255),
        size_bytes: file.size,
      }, ...current]);
      setNotice("Comprobante cargado de forma privada.");
    } catch (uploadError) {
      const rollbackErrors: string[] = [];
      if (metadataCreated) {
        const { error: rollbackMetadataError } = await supabase.from("files").delete().eq("id", fileId).eq("studio_id", studioId);
        if (rollbackMetadataError) rollbackErrors.push(`No se pudo limpiar el registro: ${rollbackMetadataError.message}`);
      }
      if (uploaded) {
        const { error: rollbackStorageError } = await supabase.storage.from(bucket).remove([storagePath]);
        if (rollbackStorageError) rollbackErrors.push(`No se pudo limpiar el archivo privado: ${rollbackStorageError.message}`);
      }
      setError([errorMessage(uploadError, "No se pudo subir el comprobante."), ...rollbackErrors].join(" "));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function openFile(file: SupportFile) {
    setError(null);
    try {
      const { data, error: signedUrlError } = await createClient().storage.from(bucket)
        .createSignedUrl(file.storage_path, 60);
      if (signedUrlError) throw signedUrlError;
      setSignedUrls((current) => ({ ...current, [file.id]: data.signedUrl }));
    } catch (openError) {
      setError(errorMessage(openError, "No se pudo abrir el comprobante."));
    }
  }

  async function unlinkFile(file: SupportFile) {
    if (!canManage) return;
    const confirmed = await requestConfirm({
      title: "Quitar comprobante",
      description: `¿Quitar «${file.file_name}» de esta cuota? El archivo sigue disponible en Documentos privados.`,
      confirmLabel: "Quitar",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const { error: unlinkError } = await createClient().from("file_payments").delete()
        .eq("studio_id", studioId)
        .eq("payment_id", paymentId)
        .eq("file_id", file.id);
      if (unlinkError) throw unlinkError;
      setFiles((current) => current.filter((item) => item.id !== file.id));
      setNotice("Comprobante desvinculado de la cuota.");
    } catch (unlinkError) {
      setError(errorMessage(unlinkError, "No se pudo quitar el comprobante."));
    } finally {
      setBusy(false);
    }
  }

  return <div className="payment-support-box" aria-label={`Comprobantes de ${paymentConcept}`}>
    <div className="payment-support-heading">
      <b>Comprobantes de pago</b>
      <button type="button" className="text-button" onClick={onClose}>Cerrar</button>
    </div>
    {canManage && <label className="file-picker">Adjuntar comprobante (PDF, JPG o PNG · máx. 25 MB)
      <input ref={inputRef} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={busy} onChange={(event) => void uploadFile(event.target.files?.[0])} />
    </label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {loading ? <p className="inline-hint">Cargando comprobantes…</p>
      : files.length === 0 ? <p className="inline-hint">Esta cuota aún no tiene comprobantes adjuntos.</p>
      : <ul className="payment-support-list">
        {files.map((file) => <li key={file.id}>
          <span className="document-copy"><b>{file.file_name}</b><small>{readableSize(file.size_bytes)}</small></span>
          {signedUrls[file.id]
            ? <a className="text-button" href={signedUrls[file.id]} target="_blank" rel="noopener noreferrer">Abrir</a>
            : <button type="button" className="text-button" disabled={busy} onClick={() => void openFile(file)}>Preparar acceso</button>}
          {canManage && <button type="button" className="text-button" disabled={busy} onClick={() => void unlinkFile(file)}>Quitar</button>}
        </li>)}
      </ul>}
    {confirmDialog}
  </div>;
}
