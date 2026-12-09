"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";

type ThreadMessage = { id: string; sender_id: string; message: string; created_at: string };

export function CollaboratorRequestThread({
  requestId,
  initialMessage,
  legacyResponse,
  currentUserId,
  viewer,
}: Readonly<{
  requestId: string;
  initialMessage: string;
  legacyResponse: string;
  currentUserId: string;
  viewer: "artist" | "studio";
}>) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggleThread() {
    const shouldOpen = !open;
    setOpen(shouldOpen);
    if (!shouldOpen || loaded || loading) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: loadError } = await createClient().from("collaborator_request_messages")
        .select("id, sender_id, message, created_at")
        .eq("request_id", requestId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .limit(200);
      if (loadError) throw loadError;
      setMessages((data ?? []) as ThreadMessage[]);
      setLoaded(true);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudo cargar la conversación."));
    } finally {
      setLoading(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message) return;
    setSending(true);
    setError(null);
    try {
      const { data, error: sendError } = await createClient().from("collaborator_request_messages")
        .insert({ request_id: requestId, sender_id: currentUserId, message })
        .select("id, sender_id, message, created_at")
        .single();
      if (sendError) throw sendError;
      setMessages((current) => [...current, data as ThreadMessage]);
      setDraft("");
    } catch (sendError) {
      setError(errorMessage(sendError, "No se pudo enviar el mensaje."));
    } finally {
      setSending(false);
    }
  }

  return <div className="collaborator-thread">
    <button className="text-button collaborator-thread-toggle" type="button" aria-expanded={open} onClick={() => void toggleThread()}>
      {open ? "Ocultar conversación" : "Abrir conversación"}
      <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
    </button>
    {open && <div className="collaborator-thread-body">
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? <p className="personal-muted">Cargando mensajes…</p> : <>
        <div className="collaborator-thread-messages" aria-live="polite">
          <article className={`collaborator-thread-message ${viewer === "artist" ? "is-own" : ""}`}>
            <small>Solicitud original</small><p>{initialMessage}</p>
          </article>
          {legacyResponse && <article className={`collaborator-thread-message ${viewer === "studio" ? "is-own" : ""}`}>
            <small>Respuesta anterior del estudio</small><p>{legacyResponse}</p>
          </article>}
          {messages.map((message) => {
            const isOwnMessage = message.sender_id === currentUserId;
            const author = isOwnMessage
              ? "Tú"
              : viewer === "artist" ? "Estudio" : "Artista";
            return <article className={`collaborator-thread-message ${isOwnMessage ? "is-own" : ""}`} key={message.id}>
              <small>{author} · {new Date(message.created_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}</small>
              <p>{message.message}</p>
            </article>;
          })}
        </div>
        <form className="collaborator-thread-form" onSubmit={(event) => void sendMessage(event)}>
          <label>Mensaje<textarea aria-label="Escribe un mensaje" required minLength={1} maxLength={4000} rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={viewer === "artist" ? "Describe el cambio o responde al estudio…" : "Escribe una respuesta para el artista…"} /></label>
          <button className="primary-button" type="submit" disabled={sending || !draft.trim()}>{sending ? "Enviando…" : "Enviar mensaje"} <span aria-hidden="true">›</span></button>
        </form>
      </>}
    </div>}
  </div>;
}
