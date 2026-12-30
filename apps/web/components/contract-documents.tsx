"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { useConfirmDialog } from "./accessible-modal";

const bucket = "legalmusic-private";
const maxFileSize = 25 * 1024 * 1024;
const allowedTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
]);
const extensionTypes: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

type ContractOption = { id: string; title: string };
type DocumentRecord = {
  id: string;
  storage_path: string;
  file_name: string;
  media_type: string;
  size_bytes: number;
  created_at: string;
  contract_title: string | null;
};

function safeFileName(fileName: string) {
  return fileName.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(-120) || "documento";
}

function readableSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ContractDocuments() {
  const { activeStudio, userId } = useStudio();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const [contracts, setContracts] = useState<ContractOption[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [contractId, setContractId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!activeStudio) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const [{ data: contractRows, error: contractError }, { data: fileRows, error: fileError }] = await Promise.all([
        supabase.from("contracts").select("id, title").eq("studio_id", activeStudio.id).order("title").limit(500),
        supabase.from("files").select("id, storage_path, file_name, media_type, size_bytes, created_at, file_contracts(contract_id, contracts(title))")
          .eq("studio_id", activeStudio.id).order("created_at", { ascending: false }).limit(100),
      ]);
      if (contractError) throw contractError;
      if (fileError) throw fileError;
      const nextContracts = (contractRows ?? []) as ContractOption[];
      const nextFiles = fileRows ?? [];
      setContracts(nextContracts);
      setDocuments(nextFiles.map((file) => ({
        ...file,
        contract_title: (() => {
          const links = Array.isArray(file.file_contracts) ? file.file_contracts : file.file_contracts ? [file.file_contracts] : [];
          const contract = links[0]?.contracts;
          const relation = Array.isArray(contract) ? contract[0] : contract;
          return relation?.title ?? null;
        })(),
      })));
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar los documentos."));
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  }, [activeStudio]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setSignedUrls({}); }, [activeStudio?.id]);

  async function uploadFile(file?: File) {
    if (!file || !activeStudio || !userId) return;
    setError(null);
    setNotice(null);
    if (file.size <= 0 || file.size > maxFileSize) {
      setError("El archivo debe tener un tamaño mayor que 0 y no superar 25 MB.");
      return;
    }
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const mediaType = file.type || extensionTypes[extension] || "";
    if (!allowedTypes.has(mediaType)) {
      setError("Formato no permitido. Usa PDF, DOC, DOCX, JPG o PNG.");
      return;
    }

    setBusy(true);
    const supabase = createClient();
    const fileId = crypto.randomUUID();
    const storagePath = `${activeStudio.id}/${fileId}/${safeFileName(file.name)}`;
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
        studio_id: activeStudio.id,
        storage_path: storagePath,
        file_name: file.name.slice(0, 255),
        media_type: mediaType,
        size_bytes: file.size,
        uploaded_by: userId,
      });
      if (metadataError) throw metadataError;
      metadataCreated = true;

      if (contractId) {
        const { error: linkError } = await supabase.from("file_contracts").insert({
          studio_id: activeStudio.id,
          file_id: fileId,
          contract_id: contractId,
        });
        if (linkError) throw linkError;
      }

      setNotice("Documento cargado de forma privada.");
      setDocuments((current) => [{
        id: fileId,
        storage_path: storagePath,
        file_name: file.name.slice(0, 255),
        media_type: mediaType,
        size_bytes: file.size,
        created_at: new Date().toISOString(),
        contract_title: contracts.find((contract) => contract.id === contractId)?.title ?? null,
      }, ...current].slice(0, 100));
    } catch (uploadError) {
      const rollbackErrors: string[] = [];
      if (metadataCreated) {
        const { error: rollbackMetadataError } = await supabase.from("files").delete().eq("id", fileId).eq("studio_id", activeStudio.id);
        if (rollbackMetadataError) rollbackErrors.push(`No se pudo limpiar el registro: ${rollbackMetadataError.message}`);
      }
      if (uploaded) {
        const { error: rollbackStorageError } = await supabase.storage.from(bucket).remove([storagePath]);
        if (rollbackStorageError) rollbackErrors.push(`No se pudo limpiar el archivo privado: ${rollbackStorageError.message}`);
      }
      setError([errorMessage(uploadError, "No se pudo subir el documento."), ...rollbackErrors].join(" "));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function openDocument(document: DocumentRecord) {
    setError(null);
    try {
      const { data, error: signedUrlError } = await createClient().storage.from(bucket)
        .createSignedUrl(document.storage_path, 60);
      if (signedUrlError) throw signedUrlError;
      setSignedUrls((current) => ({ ...current, [document.id]: data.signedUrl }));
    } catch (openError) {
      setError(errorMessage(openError, "No se pudo abrir el documento."));
    }
  }

  async function deleteDocument(document: DocumentRecord) {
    if (!activeStudio) return;
    const confirmed = await requestConfirm({
      title: "Eliminar documento",
      description: `¿Eliminar «${document.file_name}»? Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar",
      tone: "danger",
    });
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: storageError } = await supabase.storage.from(bucket).remove([document.storage_path]);
      if (storageError) throw storageError;
      const { error: metadataError } = await supabase.from("files").delete()
        .eq("id", document.id).eq("studio_id", activeStudio.id);
      if (metadataError) throw new Error(`El archivo se quitó del almacenamiento, pero su registro no se pudo borrar: ${metadataError.message}`);
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setSignedUrls((current) => {
        const next = { ...current };
        delete next[document.id];
        return next;
      });
      setNotice("Documento eliminado.");
    } catch (deleteError) {
      setError(errorMessage(deleteError, "No se pudo eliminar el documento."));
    } finally {
      setBusy(false);
    }
  }

  return <section className="settings-section documents-section">
    <div className="settings-title"><span className="settings-icon" aria-hidden="true">▧</span><div><h2>Documentos privados</h2><p>PDF, Word o imagen · máximo 25 MB por archivo.</p></div></div>
    <div className="document-upload">
      <label>Vincular al contrato <select value={contractId} onChange={(event) => setContractId(event.target.value)}><option value="">Sin vincular</option>{contracts.map((contract) => <option value={contract.id} key={contract.id}>{contract.title}</option>)}</select></label>
      <label className="file-picker">Elegir documento<input ref={inputRef} type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png" disabled={busy} onChange={(event) => void uploadFile(event.target.files?.[0])} /></label>
      <small>Los archivos son privados y se abren mediante enlaces que caducan en 1 minuto.</small>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {loading ? <LoadingState label="Cargando documentos…" rows={2} />
      : documents.length === 0 ? <p className="document-empty">Aún no hay documentos en este estudio.</p>
      : <div className="document-list">{documents.map((document) => <article className="document-row" key={document.id}>
        <span className="document-icon" aria-hidden="true">▧</span>
        <span className="document-copy"><b>{document.file_name}</b><small>{document.contract_title ?? "Sin contrato"} · {readableSize(document.size_bytes)}</small></span>
        {signedUrls[document.id]
          ? <a className="secondary-button document-open-link" href={signedUrls[document.id]} target="_blank" rel="noopener noreferrer">Abrir documento</a>
          : <button className="secondary-button" type="button" disabled={busy} onClick={() => void openDocument(document)}>Preparar acceso</button>}
        {(activeStudio?.role === "owner" || activeStudio?.role === "admin") && <button className="danger-button" type="button" disabled={busy} onClick={() => void deleteDocument(document)}>Eliminar</button>}
      </article>)}</div>}
    {confirmDialog}
  </section>;
}
