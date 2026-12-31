"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "../lib/supabase/client";
import { listenForCollaboratorContact } from "../lib/collaborator-contact-events";
import { errorMessage } from "../lib/error-message";
import { useStudio } from "./studio-context";

export const collaboratorRequestTypes = [
  ["obra", "Obra o créditos"],
  ["pago", "Pago o regalías"],
  ["contrato", "Contrato"],
  ["evento", "Evento"],
  ["perfil", "Datos de perfil"],
  ["otro", "Otro"],
] as const;

export function CollaboratorContactButton() {
  const { userId, studios, activeStudio } = useStudio();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [requestStudio, setRequestStudio] = useState("");
  const [requestType, setRequestType] = useState<string>("obra");
  const [requestMessage, setRequestMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => listenForCollaboratorContact((intent) => {
    if (intent.studioId && studios.some((studio) => studio.id === intent.studioId)) {
      setRequestStudio(intent.studioId);
    }
    setRequestType(intent.requestType);
    setRequestMessage(intent.initialMessage);
    setError(null);
    setNotice(null);
    setOpen(true);
  }), [studios]);

  useEffect(() => {
    if (studios.some((studio) => studio.id === requestStudio)) return;
    setRequestStudio(activeStudio?.id ?? studios[0]?.id ?? "");
  }, [activeStudio?.id, requestStudio, studios]);

  function closeDialog() {
    setOpen(false);
    setError(null);
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !requestStudio) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const { error: insertError } = await createClient().from("collaborator_requests").insert({
        studio_id: requestStudio,
        user_id: userId,
        request_type: requestType,
        message: requestMessage.trim(),
      });
      if (insertError) throw insertError;
      setRequestMessage("");
      setNotice("Solicitud enviada. Puedes continuar la conversación desde Mi perfil.");
    } catch (requestError) {
      setError(errorMessage(requestError, "No se pudo enviar la solicitud."));
    } finally {
      setSending(false);
    }
  }

  return <>
    <button
      className="collaborator-contact-trigger"
      type="button"
      aria-label="Habla con tu estudio"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="collaborator-contact-dialog"
      title="Habla con tu estudio"
      onClick={() => { setError(null); setNotice(null); setOpen(true); }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M5 4.75h14A2.25 2.25 0 0 1 21.25 7v9A2.25 2.25 0 0 1 19 18.25h-7.5L5 21v-2.75A2.25 2.25 0 0 1 2.75 16V7A2.25 2.25 0 0 1 5 4.75Z" />
        <path d="M7 9h10M7 12.5h7" />
      </svg>
    </button>
    <dialog
      ref={dialogRef}
      id="collaborator-contact-dialog"
      className="collaborator-contact-dialog"
      aria-labelledby="collaborator-contact-title"
      onCancel={() => setOpen(false)}
      onClose={() => setOpen(false)}
      onClick={(event) => { if (event.target === event.currentTarget) closeDialog(); }}
    >
      <div className="collaborator-contact-heading">
        <div>
          <p className="eyebrow">MENSAJES</p>
          <h2 id="collaborator-contact-title">Habla con tu estudio</h2>
          <p>Envía una consulta sobre tus obras, pagos, contratos o eventos.</p>
        </div>
        <button className="icon-button" type="button" aria-label="Cerrar" onClick={closeDialog}>×</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="access-message" role="status">{notice}</p>}
      {studios.length === 0
        ? <div className="collaborator-contact-empty">
          <p className="personal-muted">Cuando aceptes una invitación a un estudio, podrás enviarle mensajes desde aquí.</p>
          <Link className="secondary-button" href="/my-profile#requests" onClick={closeDialog}>Ver mi perfil <span aria-hidden="true">↗</span></Link>
        </div>
        : <form className="collaborator-contact-form" onSubmit={(event) => void submitRequest(event)}>
          <label>Estudio
            <select required value={requestStudio} onChange={(event) => setRequestStudio(event.target.value)}>
              {studios.map((studio) => <option value={studio.id} key={studio.id}>{studio.name}</option>)}
            </select>
          </label>
          <label>Asunto
            <select value={requestType} onChange={(event) => setRequestType(event.target.value)}>
              {collaboratorRequestTypes.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          <label>Mensaje
            <textarea required minLength={5} maxLength={2000} rows={4} value={requestMessage} onChange={(event) => setRequestMessage(event.target.value)} placeholder="¿En qué te puede ayudar el estudio?" />
          </label>
          <div className="collaborator-contact-actions">
            <Link className="text-button" href="/my-profile#requests" onClick={closeDialog}>Ver mis conversaciones</Link>
            <button className="primary-button" type="submit" disabled={sending || !userId || !requestStudio}>{sending ? "Enviando…" : "Enviar mensaje"} <span aria-hidden="true">›</span></button>
          </div>
        </form>}
    </dialog>
  </>;
}
