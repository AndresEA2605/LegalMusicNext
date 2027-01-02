"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { downloadCsv } from "../lib/csv-export";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { consumeCreateIntent } from "../lib/navigation-intent";
import { downloadCalendarEvent, icsCalendarProvider } from "../lib/integrations/calendar";
import { whatsappProvider } from "../lib/integrations/messaging";
import { EventRiderEditor, type EventRider } from "./event-rider-editor";
import { GuidedProgress } from "./guided-progress";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { AccessibleModal, useConfirmDialog } from "./accessible-modal";
import { FilterPills, InlineNotice, WizardFooter } from "./workflow-controls";
import { EmptyState } from "./status-pill";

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
  riderLoaded: boolean;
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

function microphonePlaceholders(value: unknown): EventRider["rider_microphones"] {
  let count = 0;
  if (Array.isArray(value) && value.length > 0) {
    const first = value[0] as { count?: number };
    count = typeof first?.count === "number" ? first.count : value.length;
  }
  return Array.from({ length: count }, (_, index) => ({
    id: `count-${index}`,
    name: "",
    quantity: 1,
    intended_use: null,
    sort_order: index,
  }));
}
type EventWorkflowDraft = { draft: typeof emptyDraft; step: number };

function isEventWorkflowDraft(value: unknown): value is EventWorkflowDraft {
  if (
    !isRecord(value) ||
    !isRecord(value.draft) ||
    !Number.isInteger(value.step) ||
    Number(value.step) < 0 ||
    Number(value.step) >= eventSteps.length
  )
    return false;
  const draft = value.draft;
  return ["name", "venue", "event_date", "show_time", "person_id", "notes"].every((key) => isString(draft[key]));
}

function isEmptyEventDraft(value: EventWorkflowDraft) {
  return value.step === 0 && Object.values(value.draft).every((field) => !field);
}

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function EventsWorkflow() {
  const { activeStudio, userId } = useStudio();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const activeStudioId = activeStudio?.id;
  const canWriteEvents = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const canDeleteEvents = Boolean(activeStudio && ["owner", "admin"].includes(activeStudio.role));
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState("");
  const [dateScope, setDateScope] = useState<"upcoming" | "past">("upcoming");
  const [viewFilter, setViewFilter] = useState<"all" | "rider">("all");
  const loadRequestId = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const today = localDateKey();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<EventRecord | null>(null);
  const [riderEvent, setRiderEvent] = useState<EventRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [step, setStep] = useState(0);
  const stepChangedAt = useRef(0);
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
    if (!activeStudioId) return;
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    const requestId = ++loadRequestId.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      let request = supabase
        .from("events")
        .select(
          "id, name, venue, event_date, show_time, notes, person_id, people(display_name, whatsapp, phone), riders(id, rider_microphones(count))",
        )
        .eq("studio_id", activeStudioId);
      request = dateScope === "upcoming" ? request.gte("event_date", today) : request.lt("event_date", today);
      const { data, error: eventError } = await request
        .order("event_date", { ascending: dateScope === "upcoming" })
        .range(page * pageSize, page * pageSize + pageSize)
        .abortSignal(controller.signal);
      if (eventError) throw eventError;
      if (requestId !== loadRequestId.current) return;
      const rows = data ?? [];
      setHasMore(rows.length > pageSize);
      setEvents(
        rows.slice(0, pageSize).map((row) => {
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
            rider: riderRelation
              ? ({
                  id: riderRelation.id,
                  pa: "",
                  monitoring: "",
                  backline: "",
                  production: "",
                  stage_notes: "",
                  rider_microphones: microphonePlaceholders(riderRelation.rider_microphones),
                } as EventRider)
              : null,
            riderLoaded: false,
          };
        }),
      );
      setError(null);
    } catch (loadError) {
      if (controller.signal.aborted || requestId !== loadRequestId.current) return;
      setError(errorMessage(loadError, "No se pudieron cargar los eventos."));
      setEvents([]);
      setHasMore(false);
    } finally {
      if (requestId === loadRequestId.current) setLoading(false);
    }
  }, [activeStudioId, dateScope, page, today]);

  useEffect(() => {
    void loadEvents();
    return () => loadAbort.current?.abort();
  }, [loadEvents]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
    setEditorOpen(false);
    setEditing(null);
    setRiderEvent(null);
    setMessageEvent(null);
  }, [activeStudio?.id]);

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient()
        .from("people")
        .select("id, display_name, whatsapp, phone")
        .eq("studio_id", activeStudio.id)
        .order("display_name")
        .limit(500);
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

  const filteredEvents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es");
    return events.filter((event) => {
      const matchesSearch =
        !query ||
        [event.name, event.venue, event.person_name, event.notes].some((value) =>
          value?.toLocaleLowerCase("es").includes(query),
        );
      const matchesFilter = viewFilter === "all" || Boolean(event.rider);
      return matchesSearch && matchesFilter;
    });
  }, [events, search, viewFilter]);
  const riderCount = events.filter((event) => Boolean(event.rider)).length;

  function startCreate() {
    setEditing(null);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  useEffect(() => {
    if (canWriteEvents && consumeCreateIntent()) {
      startCreate();
    }
  }, [canWriteEvents]);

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
    stepChangedAt.current = Date.now();
    setStep(index);
  }

  async function openRiderEditor(event: EventRecord) {
    setError(null);
    setNotice(null);
    if (!event.rider || event.riderLoaded || !activeStudio) {
      setRiderEvent(event);
      return;
    }
    setBusy(true);
    try {
      const { data, error: riderError } = await createClient()
        .from("riders")
        .select(
          "id, pa, monitoring, backline, production, stage_notes, rider_microphones(id, name, quantity, intended_use, sort_order)",
        )
        .eq("studio_id", activeStudio.id)
        .eq("id", event.rider.id)
        .maybeSingle();
      if (riderError) throw riderError;
      if (!data) throw new Error("No se pudo cargar el rider técnico.");
      setRiderEvent({
        ...event,
        rider: { ...data, rider_microphones: data.rider_microphones ?? [] } as EventRider,
        riderLoaded: true,
      });
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudo cargar el rider técnico."));
    } finally {
      setBusy(false);
    }
  }

  function exportEventsCsv() {
    downloadCsv(
      `eventos-${activeStudio?.name ?? "studio"}.csv`,
      ["Nombre", "Fecha", "Hora", "Venue", "Contacto", "Teléfono", "Notas"],
      events.map((e) => [
        e.name,
        e.event_date,
        e.show_time ?? "",
        e.venue ?? "",
        e.person_name ?? "",
        e.phone ?? "",
        e.notes ?? "",
      ]),
    );
  }

  async function saveEvent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === eventSteps.length - 1 && Date.now() - stepChangedAt.current < 700) return;
    if (step < eventSteps.length - 1) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
      setError(null);
      stepChangedAt.current = Date.now();
      setStep((current) => current + 1);
      return;
    }
    const invalidStep = [0, 1].find((index) => validateStep(index) !== null);
    if (invalidStep !== undefined) {
      stepChangedAt.current = Date.now();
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
      let savedId = editing?.id ?? "";
      if (editing) {
        const { data, error: updateError } = await supabase
          .from("events")
          .update(eventPayload)
          .eq("id", editing.id)
          .eq("studio_id", activeStudio.id)
          .select("id")
          .maybeSingle();
        if (updateError) throw updateError;
        if (!data)
          throw new Error("No se pudo actualizar el evento. Puede que ya no exista o que tu rol haya cambiado.");
      } else {
        const { data, error: insertError } = await supabase
          .from("events")
          .insert({
            ...eventPayload,
            studio_id: activeStudio.id,
            created_by: userId,
          })
          .select("id")
          .single();
        if (insertError) throw insertError;
        savedId = data.id;
      }
      const person = people.find((item) => item.id === eventPayload.person_id);
      const savedEvent: EventRecord = {
        id: savedId,
        ...eventPayload,
        person_name: person?.display_name ?? null,
        phone: person?.whatsapp || person?.phone || null,
        rider: editing?.rider ?? null,
        riderLoaded: editing?.riderLoaded ?? false,
      };
      const inCurrentScope = dateScope === "upcoming" ? savedEvent.event_date >= today : savedEvent.event_date < today;
      if (editing) {
        setEvents((current) =>
          current
            .filter((item) => item.id !== editing.id || inCurrentScope)
            .map((item) => (item.id === editing.id ? savedEvent : item))
            .sort(
              (left, right) => (dateScope === "upcoming" ? 1 : -1) * left.event_date.localeCompare(right.event_date),
            ),
        );
      } else if (!inCurrentScope) {
        setPage(0);
        setDateScope(savedEvent.event_date >= today ? "upcoming" : "past");
      } else if (page > 0) {
        setPage(0);
      } else {
        setEvents((current) =>
          [savedEvent, ...current]
            .sort(
              (left, right) => (dateScope === "upcoming" ? 1 : -1) * left.event_date.localeCompare(right.event_date),
            )
            .slice(0, pageSize),
        );
        setHasMore((current) => current || events.length >= pageSize);
      }
      setEditorOpen(false);
      setEditing(null);
      clearDraft();
      setDraft(emptyDraft);
      setStep(0);
      setNotice(editing ? "Evento actualizado." : "Evento creado.");
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar el evento."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteEvent(event: EventRecord) {
    if (!activeStudio || !canDeleteEvents) return;
    const confirmed = await requestConfirm({
      title: "Eliminar evento",
      description: `¿Eliminar «${event.name}»? También se eliminarán sus relaciones con obras y cualquier rider asociado. Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar evento",
      tone: "danger",
    });
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { data, error: deleteError } = await createClient()
        .from("events")
        .delete()
        .eq("id", event.id)
        .eq("studio_id", activeStudio.id)
        .select("id")
        .maybeSingle();
      if (deleteError) throw deleteError;
      if (!data) throw new Error("No se pudo eliminar el evento. Puede que ya no exista o que tu rol haya cambiado.");
      setEvents((current) => current.filter((item) => item.id !== event.id));
      setNotice("Evento eliminado.");
      if (events.length === 1 && page > 0) setPage((current) => current - 1);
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
    setMessageDraft(
      `Hola ${event.person_name ?? ""}, te escribo sobre ${event.name} el ${event.event_date}${event.venue ? ` en ${event.venue}` : ""}.`,
    );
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

  return (
    <div className="content module-content events-page">
      <header className="events-hero">
        <div className="events-hero-copy">
          <p className="eyebrow">AGENDA DEL ESTUDIO</p>
          <h1>
            Eventos<span className="period">.</span>
          </h1>
          <p className="subheading">Tu agenda, el equipo y la producci&oacute;n de cada fecha en un solo lugar.</p>
        </div>
        {canWriteEvents && (
          <div className="quick-action-group">
            <div className="quick-action-group">
              <button
                className="secondary-button"
                type="button"
                onClick={exportEventsCsv}
                disabled={events.length === 0}
              >
                Exportar CSV
              </button>
              <button className="primary-button events-create-button" type="button" onClick={startCreate}>
                <span className="events-create-icon" aria-hidden="true">
                  +
                </span>
                <span>{editing || isEmptyEventDraft(workflowDraft) ? "Agregar evento" : "Continuar borrador"}</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {error && !editorOpen && (
        <div className="events-alert form-error" role="alert">
          <span>{error}</span>
          <button className="secondary-button" type="button" onClick={() => void loadEvents()}>
            Reintentar
          </button>
        </div>
      )}
      {notice && (
        <p className="form-success events-notice" role="status">
          {notice}
        </p>
      )}
      {!canWriteEvents && (
        <p className="events-permission-note">
          Tu rol permite consultar la agenda; un administrador o productor puede crear y editar eventos.
        </p>
      )}

      <section className="events-workspace" aria-label="Agenda de eventos">
        <div className="events-overview" aria-label="Resumen de la p&aacute;gina cargada">
          <article className="events-overview-card events-overview-featured">
            <span className="events-overview-icon" aria-hidden="true">
              &#9719;
            </span>
            <div>
              <small>
                {dateScope === "upcoming" ? "PR\u00d3XIMOS EN ESTA P\u00c1GINA" : "HISTORIAL EN ESTA P\u00c1GINA"}
              </small>
              <strong>{events.length}</strong>
            </div>
            <span className="events-overview-caption">de {events.length} eventos</span>
          </article>
          <article className="events-overview-card">
            <span className="events-overview-icon" aria-hidden="true">
              &#9835;
            </span>
            <div>
              <small>CON RIDER</small>
              <strong>{riderCount}</strong>
            </div>
            <span className="events-overview-caption">listos para producci&oacute;n</span>
          </article>
        </div>

        <div className="events-panel">
          <div className="events-panel-heading">
            <div>
              <p className="eyebrow">PLANIFICACI&Oacute;N</p>
              <h2>Agenda del estudio</h2>
              <p>La búsqueda es local; el historial se consulta al abrir esa vista.</p>
            </div>
            <span className="events-loaded-count">
              <b>{filteredEvents.length}</b>
              <small>{filteredEvents.length === 1 ? "visible" : "visibles"}</small>
            </span>
          </div>
          <div className="events-controls">
            <label className="events-search">
              <span aria-hidden="true">&#8981;</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar en estos eventos"
                aria-label="Buscar eventos cargados"
              />
            </label>
            <div className="events-filter-list" role="group" aria-label="Filtrar eventos cargados">
              {(
                [
                  ["upcoming", "Pr\u00f3ximos", dateScope === "upcoming" ? events.length : null],
                  ["past", "Historial", dateScope === "past" ? events.length : null],
                  ["rider", "Con rider", riderCount],
                ] as const
              ).map(([filter, label, count]) => (
                <button
                  type="button"
                  className={`events-filter ${(filter === "rider" ? viewFilter === "rider" : dateScope === filter && viewFilter === "all") ? "is-active" : ""}`}
                  aria-pressed={
                    filter === "rider" ? viewFilter === "rider" : dateScope === filter && viewFilter === "all"
                  }
                  key={filter}
                  onClick={() => {
                    if (filter === "rider") setViewFilter((current) => (current === "rider" ? "all" : "rider"));
                    else {
                      setViewFilter("all");
                      if (dateScope !== filter) {
                        setPage(0);
                        setDateScope(filter);
                      }
                    }
                  }}
                >
                  {label}
                  {count !== null && <span>{count}</span>}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="events-loading">
              <LoadingState label="Cargando agenda..." rows={3} />
            </div>
          ) : events.length === 0 ? (
            <div className="events-empty">
              <span className="events-empty-icon" aria-hidden="true">
                &#9719;
              </span>
              <p className="eyebrow">
                {dateScope === "upcoming" ? "TU PR\u00d3XIMA FECHA EMPIEZA AQU\u00cd" : "SIN EVENTOS ANTERIORES"}
              </p>
              <h2>
                {dateScope === "upcoming"
                  ? "Organiza el pr\u00f3ximo evento del estudio"
                  : "El historial aparecer\u00e1 aqu\u00ed"}
              </h2>
              <p>
                {dateScope === "upcoming"
                  ? "Guarda fecha, lugar, contacto y requerimientos t\u00e9cnicos. El equipo tendr\u00e1 todo preparado."
                  : "Cuando termine un evento, podr\u00e1s encontrarlo en este historial."}
              </p>
              {dateScope === "upcoming" && canWriteEvents && (
                <button className="primary-button" type="button" onClick={startCreate}>
                  Crear primer evento <span aria-hidden="true">+</span>
                </button>
              )}
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="events-filter-empty">
              <b>No hay eventos que coincidan.</b>
              <span>Prueba otro texto o cambia el filtro.</span>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setSearch("");
                  setViewFilter("all");
                }}
              >
                Limpiar b&uacute;squeda y filtros
              </button>
            </div>
          ) : (
            <div className="events-grid" aria-live="polite">
              {filteredEvents.map((event) => {
                const eventDate = new Date(`${event.event_date}T12:00:00`);
                const isUpcoming = event.event_date >= today;
                const riderMicrophoneCount = event.rider?.rider_microphones.length ?? 0;
                const canManageRider = Boolean(
                  activeStudio && ["owner", "admin", "production", "technical"].includes(activeStudio.role),
                );
                return (
                  <article className={`event-card ${isUpcoming ? "is-upcoming" : "is-past"}`} key={event.id}>
                    <div className="event-card-main">
                      <time className="event-date-block" dateTime={event.event_date}>
                        <b>{eventDate.toLocaleDateString("es-CO", { day: "2-digit" })}</b>
                        <span>{eventDate.toLocaleDateString("es-CO", { month: "short" }).replace(".", "")}</span>
                        <small>{eventDate.getFullYear()}</small>
                      </time>
                      <div className="event-card-copy">
                        <div className="event-card-kicker">
                          <span className={`event-state ${isUpcoming ? "is-upcoming" : "is-past"}`}>
                            {isUpcoming ? "Pr\u00f3ximo" : "Realizado"}
                          </span>
                          <span className="event-card-time">
                            {event.show_time ? event.show_time.slice(0, 5) : "Hora por definir"}
                          </span>
                        </div>
                        <h3>{event.name}</h3>
                        <p className="event-card-venue">
                          <span aria-hidden="true">&#8982;</span>
                          {event.venue || "Lugar por confirmar"}
                        </p>
                        {event.person_name && (
                          <p className="event-card-contact">
                            Contacto &middot; <b>{event.person_name}</b>
                          </p>
                        )}
                      </div>
                    </div>
                    {(event.notes || event.rider) && (
                      <div className="event-card-context">
                        {event.rider && (
                          <span className="event-rider-badge">
                            Rider listo &middot; {riderMicrophoneCount}{" "}
                            {riderMicrophoneCount === 1 ? "micr&oacute;fono" : "micr&oacute;fonos"}
                          </span>
                        )}
                        {event.notes && <p>{event.notes}</p>}
                      </div>
                    )}
                    <footer className="event-card-actions">
                      {canManageRider && (
                        <button
                          className="event-action-primary"
                          type="button"
                          disabled={busy}
                          onClick={() => void openRiderEditor(event)}
                        >
                          {event.rider ? "Abrir rider t\u00e9cnico" : "Preparar rider"}
                          <span aria-hidden="true">&#8250;</span>
                        </button>
                      )}
                      <button
                        className="event-action-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          downloadCalendarEvent(icsCalendarProvider, {
                            id: event.id,
                            title: event.name,
                            date: event.event_date,
                            time: event.show_time,
                            venue: event.venue,
                            description: event.notes,
                          })
                        }
                      >
                        Calendario
                      </button>
                      <details className="event-more-actions">
                        <summary aria-label={`M\u00e1s acciones para ${event.name}`} title="M&aacute;s acciones">
                          &bull;&bull;&bull;
                        </summary>
                        <div className="event-more-menu">
                          {canWriteEvents && (
                            <button type="button" disabled={busy} onClick={() => startEdit(event)}>
                              Editar evento
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || !event.phone}
                            title={!event.phone ? "Agrega un tel\u00e9fono al contacto" : undefined}
                            onClick={() => prepareMessage(event)}
                          >
                            Preparar WhatsApp
                          </button>
                          {canDeleteEvents && (
                            <button
                              className="is-danger"
                              type="button"
                              disabled={busy}
                              onClick={() => void deleteEvent(event)}
                            >
                              Eliminar evento
                            </button>
                          )}
                        </div>
                      </details>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
          {(page > 0 || hasMore) && (
            <nav className="events-pagination" aria-label="Paginaci&oacute;n de eventos">
              <button
                type="button"
                className="secondary-button"
                disabled={page === 0 || loading}
                onClick={() => setPage((current) => current - 1)}
              >
                &#8592; Anterior
              </button>
              <span>
                P&aacute;gina {page + 1} &middot; {events.length} eventos cargados
              </span>
              <button
                type="button"
                className="secondary-button"
                disabled={!hasMore || loading}
                onClick={() => setPage((current) => current + 1)}
              >
                Siguiente &#8594;
              </button>
            </nav>
          )}
        </div>
      </section>

      <AccessibleModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        closeDisabled={busy}
        dialogClassName="workflow-editor"
        labelledBy="event-editor-title"
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">{editing ? "EDITAR EVENTO" : "NUEVO EVENTO"}</p>
            <h2 id="event-editor-title">{editing ? "Editar evento" : "Agregar evento"}</h2>
          </div>
          <button
            className="close-button"
            type="button"
            aria-label="Cerrar"
            disabled={busy}
            onClick={() => setEditorOpen(false)}
          >
            ×
          </button>
        </div>
        <GuidedProgress
          steps={eventSteps}
          currentStep={step}
          onSelectStep={editSection}
          allowFutureSteps={Boolean(editing)}
          descriptions={eventStepDescriptions}
        />
        <form className="editor-form" onSubmit={(event) => void saveEvent(event)}>
          {step === 0 && (
            <div className="wizard-content">
              <>
                <h3>¿Qué evento vas a agendar?</h3>
                <p>Indica el nombre y la fecha. La hora se puede completar después.</p>
              </>
              <div className="editor-grid">
                <label className="field-wide">
                  Nombre del evento *
                  <input
                    required
                    maxLength={240}
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    placeholder="Ej. Showcase de lanzamiento"
                  />
                </label>
                <label>
                  Fecha
                  <input
                    type="date"
                    required
                    value={draft.event_date}
                    onChange={(event) => setDraft({ ...draft, event_date: event.target.value })}
                  />
                </label>
                <label>
                  Hora
                  <input
                    type="time"
                    value={draft.show_time}
                    onChange={(event) => setDraft({ ...draft, show_time: event.target.value })}
                  />
                </label>
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="wizard-content">
              <h3>¿Dónde y con quién?</h3>
              <p>El lugar, contacto y notas son opcionales.</p>
              <div className="editor-grid">
                <label className="field-wide">
                  Lugar
                  <input
                    maxLength={240}
                    value={draft.venue}
                    onChange={(event) => setDraft({ ...draft, venue: event.target.value })}
                  />
                </label>
                <label className="field-wide">
                  Contacto
                  <select
                    value={draft.person_id}
                    onChange={(event) => setDraft({ ...draft, person_id: event.target.value })}
                  >
                    <option value="">Sin contacto</option>
                    {people.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.display_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-wide">
                  Notas
                  <textarea
                    rows={3}
                    maxLength={4000}
                    value={draft.notes}
                    onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                  />
                </label>
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="wizard-content">
              <h3>{editing ? "Revisa los cambios" : "Revisa antes de guardar"}</h3>
              <p>
                {editing
                  ? "Los cambios se aplicarán al evento al confirmar."
                  : "El evento no se creará hasta que confirmes."}
              </p>
              <div className="wizard-review">
                <section>
                  <div>
                    <h4>Fecha y evento</h4>
                    <button type="button" className="text-button" onClick={() => editSection(0)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    <b>{draft.name}</b>
                  </p>
                  <p>
                    {draft.event_date}
                    {draft.show_time ? ` · ${draft.show_time}` : " · Hora por confirmar"}
                  </p>
                </section>
                <section>
                  <div>
                    <h4>Lugar y contacto</h4>
                    <button type="button" className="text-button" onClick={() => editSection(1)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    {draft.venue || "Lugar por confirmar"} ·{" "}
                    {people.find((person) => person.id === draft.person_id)?.display_name ?? "Sin contacto vinculado"}
                  </p>
                  {draft.notes && <p>{draft.notes}</p>}
                </section>
              </div>
            </div>
          )}

          <InlineNotice>{error}</InlineNotice>
          <InlineNotice tone="hint">{draftWarning && !editing ? draftWarning : null}</InlineNotice>
          <WizardFooter
            step={step}
            totalSteps={eventSteps.length}
            busy={busy}
            onBack={() => {
              setError(null);
              setStep((current) => current - 1);
            }}
            onSaveDraft={() => setEditorOpen(false)}
            nextIsSubmit
            submitLabel={editing ? "Sí, guardar cambios" : "Sí, agregar evento"}
          />
        </form>
      </AccessibleModal>

      {riderEvent && activeStudio && (
        <EventRiderEditor
          studioId={activeStudio.id}
          eventId={riderEvent.id}
          eventName={riderEvent.name}
          rider={riderEvent.rider}
          canDelete={canDeleteEvents}
          onClose={() => setRiderEvent(null)}
          onSaved={(rider) => {
            setEvents((current) =>
              current.map((event) => (event.id === riderEvent.id ? { ...event, rider, riderLoaded: true } : event)),
            );
            setRiderEvent(null);
            setNotice(rider ? "Rider guardado." : "Rider eliminado.");
            setError(null);
          }}
        />
      )}

      <AccessibleModal
        open={Boolean(messageEvent)}
        onClose={() => setMessageEvent(null)}
        dialogClassName="workflow-editor message-editor"
        labelledBy="message-editor-title"
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">MENSAJE SIN ENVIAR</p>
            <h2 id="message-editor-title">Revisa antes de abrir WhatsApp</h2>
          </div>
          <button className="close-button" type="button" aria-label="Cerrar" onClick={() => setMessageEvent(null)}>
            ×
          </button>
        </div>
        <p className="subheading">El mensaje solo se abrirá en WhatsApp después de que lo revises y pulses el botón.</p>
        <label className="message-field">
          Mensaje
          <textarea rows={6} value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} />
        </label>
        <div className="editor-footer">
          <button className="secondary-button" type="button" onClick={() => setMessageEvent(null)}>
            Cancelar
          </button>
          <button className="primary-button" type="button" onClick={openWhatsApp}>
            Abrir WhatsApp <span aria-hidden="true">↗</span>
          </button>
        </div>
      </AccessibleModal>
      {confirmDialog}
    </div>
  );
}
