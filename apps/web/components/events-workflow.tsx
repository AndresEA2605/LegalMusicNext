"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { downloadCalendarEvent, icsCalendarProvider } from "../lib/integrations/calendar";
import { whatsappProvider } from "../lib/integrations/messaging";
import { EventRiderEditor, type EventRider } from "./event-rider-editor";
import { GuidedProgress } from "./guided-progress";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";

type EventRecord = {
  id: string;
  name: string;
  venue: string | null;
  event_date: string;
  show_time: string | null;
  notes: string | null;
  person_id: string | null;
  person_name: string | null;
  phone: string | null;
  rider: EventRider | null;
};

type PersonOption = { id: string; display_name: string; whatsapp: string | null; phone: string | null };
const pageSize = 20;
const eventSteps = ["Evento", "Lugar y contacto", "Revisión"];
const eventStepDescriptions = [
  "Nombre, fecha del evento y horario estimado del show.",
  "Ubicación del venue, persona de contacto para avisos y notas internas.",
  "Verifica todos los detalles antes de agregar el evento al calendario.",
];
const emptyDraft = { name: "", venue: "", event_date: "", show_time: "", person_id: "", notes: "" };
type EventWorkflowDraft = { draft: typeof emptyDraft; step: number };

function isEventWorkflowDraft(value: unknown): value is EventWorkflowDraft {
  if (!isRecord(value) || !isRecord(value.draft) || !Number.isInteger(value.step)
    || Number(value.step) < 0 || Number(value.step) >= eventSteps.length) return false;
  const draft = value.draft;
  return ["name", "venue", "event_date", "show_time", "person_id", "notes"].every((key) => isString(draft[key]));
}

function isEmptyEventDraft(value: EventWorkflowDraft) {
  return value.step === 0 && Object.values(value.draft).every((field) => !field);
}

export function EventsWorkflow() {
  const { activeStudio, userId } = useStudio();
  const canWriteEvents = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const canDeleteEvents = Boolean(activeStudio && ["owner", "admin"].includes(activeStudio.role));
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<EventRecord | null>(null);
  const [riderEvent, setRiderEvent] = useState<EventRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [step, setStep] = useState(0);
  const [messageEvent, setMessageEvent] = useState<EventRecord | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const workflowDraft = { draft, step };
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft({
    key: activeStudio && userId && !editing ? `legalmusic-wizard-v1:events:${userId}:${activeStudio.id}` : null,
    value: workflowDraft,
    restore: (saved) => {
      setDraft(saved.draft);
      setStep(saved.step);
    },
    reset: () => {
      setDraft(emptyDraft);
      setStep(0);
    },
    isValid: isEventWorkflowDraft,
    isEmpty: isEmptyEventDraft,
  });

  const loadEvents = useCallback(async () => {
    if (!activeStudio) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data, error: eventError, count } = await supabase.from("events")
        .select("id, name, venue, event_date, show_time, notes, person_id, people(display_name, whatsapp, phone), riders(id, pa, monitoring, backline, production, stage_notes, rider_microphones(id, name, quantity, intended_use, sort_order))", { count: "exact" })
        .eq("studio_id", activeStudio.id)
        .order("event_date", { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (eventError) throw eventError;
      setEvents((data ?? []).map((row) => {
        const contact = Array.isArray(row.people) ? row.people[0] : row.people;
        const riderRelation = Array.isArray(row.riders) ? row.riders[0] : row.riders;
        return {
          id: row.id,
          name: row.name,
          venue: row.venue,
          event_date: row.event_date,
          show_time: row.show_time,
          notes: row.notes,
          person_id: row.person_id,
          person_name: contact?.display_name ?? null,
          phone: contact?.whatsapp || contact?.phone || null,
          rider: riderRelation ? {
            ...riderRelation,
            rider_microphones: riderRelation.rider_microphones ?? [],
          } as EventRider : null,
        };
      }));
      setTotal(count ?? 0);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar los eventos."));
      setEvents([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [activeStudio, page]);

  useEffect(() => { void loadEvents(); }, [loadEvents]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
    setEditorOpen(false);
    setEditing(null);
    setRiderEvent(null);
    setMessageEvent(null);
  }, [activeStudio?.id]);

  useEffect(() => {
    if (!editorOpen && !messageEvent) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (messageEvent) {
        setMessageEvent(null);
        return;
      }
      if (editorOpen && !busy) setEditorOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorOpen, messageEvent, busy]);

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient().from("people")
        .select("id, display_name, whatsapp, phone").eq("studio_id", activeStudio.id)
        .order("display_name").limit(500);
      if (peopleError) throw peopleError;
      setPeople((data ?? []) as PersonOption[]);
      setPeopleLoaded(true);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar las personas."));
    }
  }, [activeStudio?.id, peopleLoaded]);

  useEffect(() => {
    if (editorOpen) void loadPeople();
  }, [editorOpen, loadPeople]);

  function startCreate() {
    setEditing(null);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  function startEdit(event: EventRecord) {
    setEditing(event);
    setDraft({
      name: event.name,
      venue: event.venue ?? "",
      event_date: event.event_date,
      show_time: event.show_time?.slice(0, 5) ?? "",
      person_id: event.person_id ?? "",
      notes: event.notes ?? "",
    });
    setStep(0);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  function validateStep(currentStep: number) {
    if (currentStep === 0) {
      if (!draft.name.trim()) return "Escribe el nombre del evento.";
      if (!draft.event_date) return "Selecciona la fecha del evento.";
    }
    return null;
  }

  function editSection(index: number) {
    setError(null);
    setStep(index);
  }

  function openRiderEditor(event: EventRecord) {
    setError(null);
    setNotice(null);
    setRiderEvent(event);
  }

  async function saveEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < eventSteps.length - 1) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
      setError(null);
      setStep((current) => current + 1);
      return;
    }
    const invalidStep = [0, 1].find((index) => validateStep(index) !== null);
    if (invalidStep !== undefined) {
      setStep(invalidStep);
      setError(validateStep(invalidStep));
      return;
    }
    if (!activeStudio || !userId) {
      setError("No hay una sesión o estudio activo para guardar el evento.");
      return;
    }
    if (!canWriteEvents) {
      setError("Tu rol no permite crear ni editar eventos.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const eventPayload = {
        name: draft.name.trim(),
        venue: draft.venue.trim() || null,
        event_date: draft.event_date,
        show_time: draft.show_time || null,
        person_id: draft.person_id || null,
        notes: draft.notes.trim() || null,
      };
      if (editing) {
        const { data, error: updateError } = await supabase.from("events").update(eventPayload)
          .eq("id", editing.id).eq("studio_id", activeStudio.id).select("id").maybeSingle();
        if (updateError) throw updateError;
        if (!data) throw new Error("No se pudo actualizar el evento. Puede que ya no exista o que tu rol haya cambiado.");
      } else {
        const { error: insertError } = await supabase.from("events").insert({
          ...eventPayload,
          studio_id: activeStudio.id,
          created_by: userId,
        });
        if (insertError) throw insertError;
      }
      setEditorOpen(false);
      setEditing(null);
      clearDraft();
      setDraft(emptyDraft);
      setStep(0);
      setNotice(editing ? "Evento actualizado." : "Evento creado.");
      if (page > 0) setPage(0);
      else await loadEvents();
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar el evento."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteEvent(event: EventRecord) {
    if (!activeStudio || !canDeleteEvents) return;
    const confirmed = window.confirm(
      `¿Eliminar «${event.name}»? También se eliminarán sus relaciones con obras y cualquier rider asociado. Esta acción no se puede deshacer.`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { data, error: deleteError } = await createClient().from("events")
        .delete().eq("id", event.id).eq("studio_id", activeStudio.id).select("id").maybeSingle();
      if (deleteError) throw deleteError;
      if (!data) throw new Error("No se pudo eliminar el evento. Puede que ya no exista o que tu rol haya cambiado.");
      setNotice("Evento eliminado.");
      if (events.length === 1 && page > 0) setPage((current) => current - 1);
      else await loadEvents();
    } catch (deleteError) {
      setError(errorMessage(deleteError, "No se pudo eliminar el evento."));
    } finally {
      setBusy(false);
    }
  }

  function prepareMessage(event: EventRecord) {
    if (!event.phone) {
      setError("Agrega un teléfono con indicativo internacional en la ficha de la persona.");
      return;
    }
    setMessageEvent(event);
    setMessageDraft(`Hola ${event.person_name ?? ""}, te escribo sobre ${event.name} el ${event.event_date}${event.venue ? ` en ${event.venue}` : ""}.`);
    setError(null);
  }

  function openWhatsApp() {
    if (!messageEvent?.phone) return;
    try {
      const url = whatsappProvider.createMessageUrl(
        { phone: messageEvent.phone, displayName: messageEvent.person_name ?? "" },
        messageDraft,
      );
      window.open(url, "_blank", "noopener,noreferrer");
      setMessageEvent(null);
    } catch (messageError) {
      setError(errorMessage(messageError, "No se pudo preparar el mensaje."));
    }
  }

  return <div className="content module-content">
    <div className="welcome-row">
      <div><p className="eyebrow">AGENDA DEL ESTUDIO</p><h1>Eventos<span className="period">.</span></h1><p className="subheading">Fechas, lugares y producción.</p></div>
      {canWriteEvents && <button className="primary-button" type="button" onClick={startCreate}>{editing || isEmptyEventDraft(workflowDraft) ? "Agregar evento" : "Continuar borrador"} <span aria-hidden="true">{editing || isEmptyEventDraft(workflowDraft) ? "＋" : "›"}</span></button>}
    </div>
    <section className="workflow-panel">
      {error && !editorOpen && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {!canWriteEvents && <p className="inline-hint">Tu rol permite consultar los eventos, pero no crear ni editar.</p>}
      {loading ? <LoadingState label="Cargando eventos…" rows={4} />
        : events.length === 0 ? <div className="workflow-state"><span className="module-icon" aria-hidden="true">▦</span><h2>Tu agenda empieza aquí</h2><p>Crea un evento para añadirlo al calendario o preparar un mensaje para el contacto.</p>{canWriteEvents && <button className="secondary-button" type="button" onClick={startCreate}>{editing || isEmptyEventDraft(workflowDraft) ? "Agregar el primer evento" : "Continuar borrador"}</button>}</div>
        : <div className="record-list">{events.map((event) => <article className="event-row" key={event.id}>
          <div className="event-date"><b>{new Date(`${event.event_date}T00:00:00`).toLocaleDateString("es-CO", { day: "2-digit" })}</b><small>{new Date(`${event.event_date}T00:00:00`).toLocaleDateString("es-CO", { month: "short" })}</small></div>
          <div className="event-copy"><b>{event.name}</b><small>{event.venue || "Lugar por confirmar"}{event.show_time ? ` · ${event.show_time.slice(0, 5)}` : ""}</small>{event.person_name && <small>Contacto: {event.person_name}</small>}{event.rider && <small>Rider técnico · {event.rider.rider_microphones.length} {event.rider.rider_microphones.length === 1 ? "micrófono" : "micrófonos"}</small>}</div>
          <div className="event-actions">
            {canWriteEvents && <button className="secondary-button" type="button" disabled={busy} onClick={() => startEdit(event)}>Editar</button>}
            {activeStudio && ["owner", "admin", "production", "technical"].includes(activeStudio.role) && <button className="secondary-button" type="button" disabled={busy} onClick={() => openRiderEditor(event)}>{event.rider ? "Editar rider" : "Crear rider"}</button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => downloadCalendarEvent(icsCalendarProvider, { id: event.id, title: event.name, date: event.event_date, time: event.show_time, venue: event.venue, description: event.notes })}>Calendario</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => prepareMessage(event)}>WhatsApp</button>
            {canDeleteEvents && <button className="danger-button" type="button" disabled={busy} onClick={() => void deleteEvent(event)}>Eliminar</button>}
          </div>
        </article>)}</div>}
      {total > pageSize && <nav className="pagination" aria-label="Paginación de eventos"><button className="secondary-button" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Anterior</button><span>Página {page + 1} de {Math.ceil(total / pageSize)}</span><button className="secondary-button" disabled={(page + 1) * pageSize >= total} onClick={() => setPage((current) => current + 1)}>Siguiente</button></nav>}
    </section>

    {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setEditorOpen(false); }}>
      <section className="workflow-editor" role="dialog" aria-modal="true" aria-labelledby="event-editor-title">
        <div className="editor-heading"><div><p className="eyebrow">{editing ? "EDITAR EVENTO" : "NUEVO EVENTO"}</p><h2 id="event-editor-title">{editing ? "Editar evento" : "Agregar evento"}</h2></div><button className="close-button" type="button" aria-label="Cerrar" disabled={busy} onClick={() => setEditorOpen(false)}>×</button></div>
        <GuidedProgress steps={eventSteps} currentStep={step} onSelectStep={editSection} allowFutureSteps={Boolean(editing)} descriptions={eventStepDescriptions} />
        <form className="editor-form" onSubmit={(event) => void saveEvent(event)}>
          {step === 0 && <div className="wizard-content"><h3>¿Qué evento vas a agendar?</h3><p>Indica el nombre y la fecha. La hora se puede completar después.</p><div className="editor-grid">
            <label className="field-wide">Nombre del evento *<input required maxLength={240} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Ej. Showcase de lanzamiento" autoFocus /></label>
            <label>Fecha<input type="date" required value={draft.event_date} onChange={(event) => setDraft({ ...draft, event_date: event.target.value })} /></label>
            <label>Hora<input type="time" value={draft.show_time} onChange={(event) => setDraft({ ...draft, show_time: event.target.value })} /></label>
          </div></div>}
          {step === 1 && <div className="wizard-content"><h3>¿Dónde y con quién?</h3><p>El lugar, contacto y notas son opcionales.</p><div className="editor-grid">
            <label className="field-wide">Lugar<input autoFocus maxLength={240} value={draft.venue} onChange={(event) => setDraft({ ...draft, venue: event.target.value })} /></label>
            <label className="field-wide">Contacto<select value={draft.person_id} onChange={(event) => setDraft({ ...draft, person_id: event.target.value })}><option value="">Sin contacto</option>{people.map((person) => <option value={person.id} key={person.id}>{person.display_name}</option>)}</select></label>
            <label className="field-wide">Notas<textarea rows={3} maxLength={4000} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
          </div></div>}
          {step === 2 && <div className="wizard-content"><h3>{editing ? "Revisa los cambios" : "Revisa antes de guardar"}</h3><p>{editing ? "Los cambios se aplicarán al evento al confirmar." : "El evento no se creará hasta que confirmes."}</p><div className="wizard-review">
            <section><div><h4>Fecha y evento</h4><button type="button" className="text-button" onClick={() => editSection(0)}>Editar</button></div><p><b>{draft.name}</b></p><p>{draft.event_date}{draft.show_time ? ` · ${draft.show_time}` : " · Hora por confirmar"}</p></section>
            <section><div><h4>Lugar y contacto</h4><button type="button" className="text-button" onClick={() => editSection(1)}>Editar</button></div><p>{draft.venue || "Lugar por confirmar"} · {people.find((person) => person.id === draft.person_id)?.display_name ?? "Sin contacto vinculado"}</p>{draft.notes && <p>{draft.notes}</p>}</section>
          </div></div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="editor-footer wizard-footer">
            {step > 0 && <button className="secondary-button" type="button" disabled={busy} onClick={() => { setError(null); setStep((current) => current - 1); }}>Atrás</button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditorOpen(false)}>Guardar borrador y salir</button>
            {step === eventSteps.length - 1
              ? <button className="primary-button" type="submit" disabled={busy}>{busy ? "Guardando…" : editing ? "Sí, guardar cambios" : "Sí, agregar evento"} <span aria-hidden="true">›</span></button>
              : <button className="primary-button" type="submit" disabled={busy}>Continuar <span aria-hidden="true">›</span></button>}
          </div>
          {draftWarning && !editing && <p className="access-message" role="status">{draftWarning}</p>}
        </form>
      </section>
    </div>}

    {riderEvent && activeStudio && <EventRiderEditor
      studioId={activeStudio.id}
      eventId={riderEvent.id}
      eventName={riderEvent.name}
      rider={riderEvent.rider}
      canDelete={canDeleteEvents}
      onClose={() => setRiderEvent(null)}
      onSaved={(rider) => {
        setEvents((current) => current.map((event) => event.id === riderEvent.id ? { ...event, rider } : event));
        setRiderEvent(null);
        setNotice(rider ? "Rider guardado." : "Rider eliminado.");
        setError(null);
      }}
    />}

    {messageEvent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMessageEvent(null); }}>
      <section className="workflow-editor message-editor" role="dialog" aria-modal="true" aria-labelledby="message-editor-title">
        <div className="editor-heading"><div><p className="eyebrow">MENSAJE SIN ENVIAR</p><h2 id="message-editor-title">Revisa antes de abrir WhatsApp</h2></div><button className="close-button" type="button" aria-label="Cerrar" onClick={() => setMessageEvent(null)}>×</button></div>
        <p className="subheading">El mensaje solo se abrirá en WhatsApp después de que lo revises y pulses el botón.</p>
        <label className="message-field">Mensaje<textarea rows={6} value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} /></label>
        <div className="editor-footer"><button className="secondary-button" type="button" onClick={() => setMessageEvent(null)}>Cancelar</button><button className="primary-button" type="button" onClick={openWhatsApp}>Abrir WhatsApp <span aria-hidden="true">↗</span></button></div>
      </section>
    </div>}
  </div>;
}
