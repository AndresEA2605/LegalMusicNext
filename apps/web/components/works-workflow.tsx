"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { workErrorText } from "../lib/work-error";
import { GuidedProgress } from "./guided-progress";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { WorkAudioPanel } from "./work-audio-panel";

type Work = {
  id: string;
  title: string;
  alternative_title: string | null;
  status: string;
  allow_downloads: boolean;
  audio_drive_url: string | null;
  work_type: string | null;
  genre: string | null;
  release_date: string | null;
  language: string | null;
  isrc: string | null;
  iswc: string | null;
  description: string | null;
  notes: string | null;
};

type PersonOption = { id: string; display_name: string };
type ParticipantDraft = {
  person_id: string;
  roles: string;
  composition_percentage: string;
  lyrics_percentage: string;
  publishing_percentage: string;
  master_percentage: string;
};
type WorkDraft = Omit<Work, "id" | "audio_drive_url">;

const emptyWork: WorkDraft = {
  title: "", alternative_title: "", status: "borrador", allow_downloads: false, work_type: "",
  genre: "", release_date: "", language: "", isrc: "", iswc: "",
  description: "", notes: "",
};
const pageSize = 20;
const workSteps = ["Identidad", "Detalles", "Participantes", "Revisión"];
type WorkWorkflowDraft = { draft: WorkDraft; participants: ParticipantDraft[]; step: number };

function isParticipantDraft(value: unknown): value is ParticipantDraft {
  return isRecord(value)
    && ["person_id", "roles", "composition_percentage", "lyrics_percentage", "publishing_percentage", "master_percentage"]
      .every((key) => isString(value[key]));
}

function isWorkWorkflowDraft(value: unknown): value is WorkWorkflowDraft {
  if (!isRecord(value) || !isRecord(value.draft) || !Array.isArray(value.participants)
    || !value.participants.every(isParticipantDraft) || !Number.isInteger(value.step)
    || Number(value.step) < 0 || Number(value.step) >= workSteps.length) return false;
  const draft = value.draft;
  return ["title", "status", "alternative_title", "work_type", "genre", "release_date", "language", "isrc", "iswc", "description", "notes"]
    .every((key) => isString(draft[key]))
    && (draft.allow_downloads === undefined || typeof draft.allow_downloads === "boolean");
}

function isEmptyWorkDraft(value: WorkWorkflowDraft) {
  return value.step === 0
    && !value.draft.title
    && !value.draft.alternative_title
    && value.draft.status === "borrador"
    && !value.draft.allow_downloads
    && !value.draft.work_type
    && !value.draft.genre
    && !value.draft.release_date
    && !value.draft.language
    && !value.draft.isrc
    && !value.draft.iswc
    && !value.draft.description
    && !value.draft.notes
    && value.participants.length === 0;
}

function errorText(error: unknown) {
  return workErrorText(error);
}

function percentValue(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function WorksWorkflow() {
  const { activeStudio, userId } = useStudio();
  const canManageWorks = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const [works, setWorks] = useState<Work[]>([]);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Work | null>(null);
  const [draft, setDraft] = useState<WorkDraft>(emptyWork);
  const [step, setStep] = useState(0);
  const [participants, setParticipants] = useState<ParticipantDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Work | null>(null);
  const workflowDraft = { draft, participants, step };
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft({
    key: activeStudio && userId && !editing ? `legalmusic-wizard-v1:works:${userId}:${activeStudio.id}` : null,
    value: workflowDraft,
    restore: (saved) => {
      setDraft(saved.draft);
      setParticipants(saved.participants);
      setStep(saved.step);
    },
    reset: () => {
      setDraft(emptyWork);
      setParticipants([]);
      setStep(0);
    },
    isValid: isWorkWorkflowDraft,
    isEmpty: isEmptyWorkDraft,
  });

  const loadWorks = useCallback(async () => {
    if (!activeStudio) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      let request = supabase.from("works")
        .select("id, title, alternative_title, status, allow_downloads, audio_drive_url, work_type, genre, release_date, language, isrc, iswc, description, notes", { count: "exact" })
        .eq("studio_id", activeStudio.id);
      if (search.trim()) request = request.ilike("title", `%${search.trim()}%`);
      if (statusFilter) request = request.eq("status", statusFilter);
      const { data, error: queryError, count } = await request
        .order("title", { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (queryError) throw queryError;
      setWorks((data ?? []) as Work[]);
      setTotal(count ?? 0);
    } catch (loadError) {
      setError(errorText(loadError));
      setWorks([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [activeStudio, page, search, statusFilter]);

  useEffect(() => { void loadWorks(); }, [loadWorks]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
  }, [activeStudio?.id]);

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient().from("people")
        .select("id, display_name").eq("studio_id", activeStudio.id).order("display_name").limit(500);
      if (peopleError) throw peopleError;
      setPeople((data ?? []) as PersonOption[]);
      setPeopleLoaded(true);
    } catch (loadError) {
      setError(errorText(loadError));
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

  async function startEdit(work: Work) {
    if (!activeStudio) return;
    setEditing(work);
    setStep(0);
    setDraft({
      title: work.title, alternative_title: work.alternative_title ?? "",
      status: work.status, allow_downloads: work.allow_downloads, work_type: work.work_type ?? "", genre: work.genre ?? "",
      release_date: work.release_date ?? "", language: work.language ?? "",
      isrc: work.isrc ?? "", iswc: work.iswc ?? "",
      description: work.description ?? "", notes: work.notes ?? "",
    });
    setParticipants([]);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
    try {
      const { data, error: participantError } = await createClient().from("work_participants")
        .select("person_id, roles, composition_percentage, lyrics_percentage, publishing_percentage, master_percentage")
        .eq("studio_id", activeStudio.id).eq("work_id", work.id);
      if (participantError) throw participantError;
      setParticipants((data ?? []).map((participant) => ({
        person_id: participant.person_id,
        roles: participant.roles.join(", "),
        composition_percentage: participant.composition_percentage?.toString() ?? "",
        lyrics_percentage: participant.lyrics_percentage?.toString() ?? "",
        publishing_percentage: participant.publishing_percentage?.toString() ?? "",
        master_percentage: participant.master_percentage?.toString() ?? "",
      })));
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }

  async function saveWork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing && step < workSteps.length - 1) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
      setError(null);
      setStep((current) => current + 1);
      return;
    }
    const invalidStep = [0, 1, 2].find((index) => validateStep(index) !== null);
    if (invalidStep !== undefined) {
      setStep(invalidStep);
      setError(validateStep(invalidStep));
      return;
    }
    if (!activeStudio || !userId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const payload = {
      title: draft.title.trim(),
      alternative_title: draft.alternative_title?.trim() || null,
      status: draft.status,
      allow_downloads: draft.allow_downloads,
      work_type: draft.work_type?.trim() || null,
      genre: draft.genre?.trim() || null,
      release_date: draft.release_date || null,
      language: draft.language?.trim() || null,
      isrc: draft.isrc?.trim() || null,
      iswc: draft.iswc?.trim() || null,
      description: draft.description?.trim() || null,
      notes: draft.notes?.trim() || null,
    };
    try {
      const supabase = createClient();
      const result = editing
        ? await supabase.from("works").update(payload).eq("id", editing.id).eq("studio_id", activeStudio.id).select("id").single()
        : await supabase.from("works").insert({ ...payload, studio_id: activeStudio.id, created_by: userId }).select("id").single();
      if (result.error) throw result.error;

      const workId = result.data.id;
      const nextEditing = { ...payload, id: workId } as Work;
      const validParticipants = participants.filter((participant) => participant.person_id);
      if (validParticipants.length) {
        const rows = validParticipants.map((participant) => ({
          studio_id: activeStudio.id,
          work_id: workId,
          person_id: participant.person_id,
          roles: participant.roles.split(",").map((role) => role.trim()).filter(Boolean),
          composition_percentage: percentValue(participant.composition_percentage),
          lyrics_percentage: percentValue(participant.lyrics_percentage),
          publishing_percentage: percentValue(participant.publishing_percentage),
          master_percentage: percentValue(participant.master_percentage),
        }));
        const { error: participantSaveError } = await supabase.from("work_participants")
          .upsert(rows, { onConflict: "studio_id,work_id,person_id" });
        if (participantSaveError) {
          setEditing(nextEditing);
          throw new Error(`La obra se guardó, pero no se pudieron guardar sus participantes: ${participantSaveError.message}`);
        }
      }

      const cleanup = supabase.from("work_participants").delete()
        .eq("studio_id", activeStudio.id).eq("work_id", workId);
      const { error: removeError } = validParticipants.length > 0
        ? await cleanup.not("person_id", "in", `(${validParticipants.map((participant) => participant.person_id).join(",")})`)
        : await cleanup;
      if (removeError) {
        setEditing(nextEditing);
        throw new Error(`La obra se guardó, pero no se pudo actualizar la lista de participantes: ${removeError.message}`);
      }

      setEditorOpen(false);
      if (!editing) {
        clearDraft();
        setDraft(emptyWork);
        setParticipants([]);
        setStep(0);
      }
      setNotice(editing ? "Obra actualizada." : "Obra creada.");
      setPage(0);
      await loadWorks();
    } catch (saveError) {
      setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function deleteWork(work: Work) {
    if (!activeStudio || !window.confirm(`¿Eliminar «${work.title}»? Esta acción no se puede deshacer.`)) return;
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await createClient().from("works")
        .delete().eq("id", work.id).eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      setNotice("Obra eliminada.");
      await loadWorks();
    } catch (deleteError) {
      setError(errorText(deleteError));
    }
  }

  async function setWorkDownloads(work: Work, allowDownloads: boolean) {
    if (!activeStudio || !canManageWorks || work.allow_downloads === allowDownloads) return;
    setError(null);
    setNotice(null);
    const { data, error: updateError } = await createClient().from("works")
      .update({ allow_downloads: allowDownloads })
      .eq("studio_id", activeStudio.id)
      .eq("id", work.id)
      .select("id")
      .maybeSingle();
    if (updateError) {
      setError(errorText(updateError));
      return;
    }
    if (!data) {
      setError("No se pudo actualizar el permiso de descarga. Revisa tu acceso al estudio.");
      return;
    }
    setWorks((current) => current.map((item) => item.id === work.id ? { ...item, allow_downloads: allowDownloads } : item));
    setSelected((current) => current?.id === work.id ? { ...current, allow_downloads: allowDownloads } : current);
    setNotice(allowDownloads ? "Se habilitó la descarga del audio." : "Se deshabilitó la descarga del audio.");
  }

  function setDraftValue<K extends keyof WorkDraft>(key: K, value: WorkDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function addParticipant() {
    const available = people.find((person) => !participants.some((participant) => participant.person_id === person.id));
    if (!available) return;
    setParticipants((current) => [...current, {
      person_id: available.id, roles: "",
      composition_percentage: "", lyrics_percentage: "",
      publishing_percentage: "", master_percentage: "",
    }]);
  }

  function updateParticipant(index: number, patch: Partial<ParticipantDraft>) {
    setParticipants((current) => current.map((participant, position) => position === index ? { ...participant, ...patch } : participant));
  }

  function validateStep(currentStep: number) {
    if (currentStep === 0 && !draft.title.trim()) return "Escribe el título de la obra.";
    if (currentStep === 2) {
      for (const participant of participants) {
        for (const [label, value] of [
          ["composición", participant.composition_percentage],
          ["letra", participant.lyrics_percentage],
          ["publishing", participant.publishing_percentage],
          ["máster", participant.master_percentage],
        ]) {
          if (value && (percentValue(value) === null || Number(value) < 0 || Number(value) > 100)) {
            return `El porcentaje de ${label} debe ser un número entre 0 y 100.`;
          }
        }
      }
    }
    return null;
  }

  function editSection(index: number) {
    setError(null);
    setStep(index);
  }

  return <div className="content module-content">
    <div className="welcome-row">
      <div><p className="eyebrow">CATÁLOGO DEL ESTUDIO</p><h1>Obras<span className="period">.</span></h1><p className="subheading">Canciones, participantes y derechos.</p></div>
      <button className="primary-button" type="button" onClick={startCreate}>{editing || isEmptyWorkDraft(workflowDraft) ? "Agregar obra" : "Continuar borrador"} <span aria-hidden="true">{editing || isEmptyWorkDraft(workflowDraft) ? "＋" : "›"}</span></button>
    </div>
    <section className="workflow-panel">
      <div className="workflow-toolbar">
        <label className="workflow-search"><span aria-hidden="true">⌕</span><input aria-label="Buscar obras" placeholder="Buscar por título" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
        <label className="filter-label">Estado
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(0); }}>
            <option value="">Todos</option><option value="borrador">Borrador</option><option value="en_proceso">En proceso</option><option value="lanzada">Lanzada</option><option value="archivada">Archivada</option>
          </select>
        </label>
        <span className="result-count">{total} {total === 1 ? "obra" : "obras"}</span>
      </div>
      {error && !editorOpen && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading ? <LoadingState label="Cargando obras…" rows={4} />
        : works.length === 0 ? <div className="workflow-state"><span className="module-icon" aria-hidden="true">♫</span><h2>{search || statusFilter ? "No hay coincidencias" : "Tu catálogo empieza aquí"}</h2><p>{search || statusFilter ? "Prueba con otros términos o filtros." : "Registra una obra y vincula a sus participantes y porcentajes."}</p>{!search && !statusFilter && <button className="secondary-button" type="button" onClick={startCreate}>{editing || isEmptyWorkDraft(workflowDraft) ? "Agregar la primera obra" : "Continuar borrador"}</button>}</div>
        : <div className="record-list" aria-live="polite">{works.map((work) => <article className={`record-row ${selected?.id === work.id ? "record-selected" : ""}`} key={work.id}>
          <button type="button" className="record-main" onClick={() => setSelected(selected?.id === work.id ? null : work)} aria-expanded={selected?.id === work.id}>
            <span className="record-avatar work-avatar" aria-hidden="true">♫</span>
            <span className="record-copy"><b>{work.title}</b><small>{work.genre || work.work_type || "Sin género ni tipo"}</small></span>
            <span className={`status-pill status-${work.status}`}>{work.status === "en_proceso" ? "En proceso" : work.status === "lanzada" ? "Lanzada" : work.status === "archivada" ? "Archivada" : "Borrador"}</span>
            <span className="record-contact">{work.isrc || work.iswc || "Sin código"}</span>
            <span className="record-chevron" aria-hidden="true">{selected?.id === work.id ? "⌃" : "›"}</span>
          </button>
          {selected?.id === work.id && <div className="record-detail">
            {work.alternative_title && <p><b>Título alternativo:</b> {work.alternative_title}</p>}
            {work.release_date && <p><b>Lanzamiento:</b> {work.release_date}</p>}
            {work.language && <p><b>Idioma:</b> {work.language}</p>}
            {work.description && <p><b>Descripción:</b> {work.description}</p>}
            <label className="download-setting"><input type="checkbox" checked={work.allow_downloads} disabled={!canManageWorks} onChange={(event) => void setWorkDownloads(work, event.target.checked)} /> Permitir descargar los audios a miembros del estudio</label>
            <WorkAudioPanel
              studioId={activeStudio?.id ?? ""}
              workId={work.id}
              canManage={canManageWorks}
              allowDownloads={work.allow_downloads}
              userId={userId}
              audioDriveUrl={work.audio_drive_url}
              onDriveUrlChange={(audioDriveUrl) => {
                setWorks((current) => current.map((item) => item.id === work.id ? { ...item, audio_drive_url: audioDriveUrl } : item));
                setSelected((current) => current?.id === work.id ? { ...current, audio_drive_url: audioDriveUrl } : current);
              }}
            />
            <div className="record-actions"><button type="button" className="secondary-button" onClick={() => void startEdit(work)}>Editar obra y participantes</button><button type="button" className="danger-button" onClick={() => void deleteWork(work)}>Eliminar</button></div>
          </div>}
        </article>)}</div>}
      {total > pageSize && <nav className="pagination" aria-label="Paginación de obras"><button className="secondary-button" type="button" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Anterior</button><span>Página {page + 1} de {Math.ceil(total / pageSize)}</span><button className="secondary-button" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => setPage((current) => current + 1)}>Siguiente</button></nav>}
    </section>

    {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setEditorOpen(false); }}>
      <section className="workflow-editor workflow-editor-wide" role="dialog" aria-modal="true" aria-labelledby="work-editor-title">
        <div className="editor-heading"><div><p className="eyebrow">{editing ? "EDITAR REGISTRO" : `NUEVA OBRA · PASO ${step + 1} DE ${workSteps.length}`}</p><h2 id="work-editor-title">{editing ? "Editar obra" : "Agregar obra"}</h2></div><button className="close-button" type="button" aria-label="Cerrar" onClick={() => setEditorOpen(false)}>×</button></div>
        {!editing && <GuidedProgress steps={workSteps} currentStep={step} onSelectStep={editSection} />}
        <form className="editor-form" onSubmit={(event) => void saveWork(event)}>
          {(editing || step === 0) && <div className="wizard-content">
            {!editing && <><h3>¿Qué obra vas a registrar?</h3><p>Empieza por el título y la información principal.</p></>}
            <div className="editor-grid">
              <label className="field-wide">Título<input required maxLength={240} value={draft.title} onChange={(event) => setDraftValue("title", event.target.value)} autoFocus /></label>
              <label>Título alternativo<input maxLength={240} value={draft.alternative_title ?? ""} onChange={(event) => setDraftValue("alternative_title", event.target.value)} /></label>
              <label>Estado<select value={draft.status} onChange={(event) => setDraftValue("status", event.target.value)}><option value="borrador">Borrador</option><option value="en_proceso">En proceso</option><option value="lanzada">Lanzada</option><option value="archivada">Archivada</option></select></label>
              <label>Tipo de obra<input maxLength={120} value={draft.work_type ?? ""} onChange={(event) => setDraftValue("work_type", event.target.value)} placeholder="Sencillo, álbum…" /></label>
              <label>Género<input maxLength={120} value={draft.genre ?? ""} onChange={(event) => setDraftValue("genre", event.target.value)} /></label>
            </div>
          </div>}
          {(editing || step === 1) && <div className="wizard-content">
            {!editing && <><h3>¿Qué detalles adicionales tienes?</h3><p>Los metadatos y notas pueden completarse después.</p></>}
            <div className="editor-grid">
              <label>Fecha de lanzamiento<input type="date" value={draft.release_date ?? ""} onChange={(event) => setDraftValue("release_date", event.target.value)} /></label>
              <label>Idioma<input maxLength={80} value={draft.language ?? ""} onChange={(event) => setDraftValue("language", event.target.value)} /></label>
              <label>ISRC<input maxLength={12} value={draft.isrc ?? ""} onChange={(event) => setDraftValue("isrc", event.target.value.toUpperCase())} /></label>
              <label>ISWC<input maxLength={20} value={draft.iswc ?? ""} onChange={(event) => setDraftValue("iswc", event.target.value.toUpperCase())} /></label>
              <label className="field-wide">Descripción<textarea rows={2} maxLength={4000} value={draft.description ?? ""} onChange={(event) => setDraftValue("description", event.target.value)} /></label>
              <label className="field-wide">Notas internas<textarea rows={2} maxLength={4000} value={draft.notes ?? ""} onChange={(event) => setDraftValue("notes", event.target.value)} /></label>
            </div>
          </div>}
          {(editing || step === 2) && <section className="participants-editor">
            {!editing && <div className="wizard-content"><h3>¿Quién participa?</h3><p>Asigna personas y porcentajes por tipo de derecho. Este paso es opcional.</p></div>}
            <div className="participants-heading"><div><h3>Participantes y porcentajes</h3><p>Asigna personas y sus porcentajes por tipo de derecho.</p></div>
              <button type="button" className="secondary-button" disabled={people.length === 0 || participants.length >= people.length} onClick={addParticipant}>Agregar participante</button>
            </div>
            {people.length === 0 ? <p className="inline-hint">Primero agrega personas al directorio. <Link href="/people">Ir a Personas ↗</Link></p>
              : participants.length === 0 ? <p className="inline-hint">Todavía no hay participantes vinculados.</p>
              : <div className="participant-list">{participants.map((participant, index) => <div className="participant-card" key={`${participant.person_id}-${index}`}>
                <div className="participant-top"><label>Persona<select required value={participant.person_id} onChange={(event) => updateParticipant(index, { person_id: event.target.value })}>{people.filter((person) => person.id === participant.person_id || !participants.some((other, otherIndex) => otherIndex !== index && other.person_id === person.id)).map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select></label><label>Roles<input value={participant.roles} onChange={(event) => updateParticipant(index, { roles: event.target.value })} placeholder="Compositor, letra…" /></label><button type="button" className="remove-participant" aria-label="Quitar participante" onClick={() => setParticipants((current) => current.filter((_, position) => position !== index))}>×</button></div>
                <div className="share-grid">{([
                  ["composition_percentage", "Composición"], ["lyrics_percentage", "Letra"],
                  ["publishing_percentage", "Publishing"], ["master_percentage", "Máster"],
                ] as const).map(([key, label]) => <label key={key}>{label} %<input type="number" min="0" max="100" step="0.01" value={participant[key]} onChange={(event) => updateParticipant(index, { [key]: event.target.value })} /></label>)}</div>
              </div>)}</div>}
          </section>}
          {!editing && step === 3 && <div className="wizard-content">
            <h3>Revisa antes de guardar</h3><p>La obra no se creará hasta que confirmes.</p>
            <div className="wizard-review">
              <section><div><h4>Identidad</h4><button type="button" className="text-button" onClick={() => editSection(0)}>Editar</button></div><p><b>{draft.title}</b>{draft.alternative_title ? ` · ${draft.alternative_title}` : ""}</p><p>{draft.work_type || "Tipo sin definir"} · {draft.genre || "Género sin definir"} · {draft.status}</p></section>
              <section><div><h4>Detalles</h4><button type="button" className="text-button" onClick={() => editSection(1)}>Editar</button></div><p>{draft.isrc ? `ISRC ${draft.isrc}` : "Sin ISRC"} · {draft.iswc ? `ISWC ${draft.iswc}` : "Sin ISWC"}</p><p>{draft.release_date || "Sin fecha de lanzamiento"} · {draft.language || "Idioma sin definir"}</p>{draft.description && <p>{draft.description}</p>}{draft.notes && <p>{draft.notes}</p>}</section>
              <section><div><h4>Participantes</h4><button type="button" className="text-button" onClick={() => editSection(2)}>Editar</button></div>{participants.length ? participants.map((participant) => <p key={participant.person_id}>{people.find((person) => person.id === participant.person_id)?.display_name ?? "Persona"} · {participant.roles || "Sin roles definidos"}</p>) : <p>Sin participantes vinculados</p>}</section>
            </div>
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="editor-footer wizard-footer">
            {!editing && step > 0 && <button className="secondary-button" type="button" disabled={busy} onClick={() => { setError(null); setStep((current) => current - 1); }}>Atrás</button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditorOpen(false)}>{editing ? "Cerrar" : "Guardar borrador y salir"}</button>
            {editing || step === workSteps.length - 1
              ? <button className="primary-button" type="submit" disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : "Sí, agregar obra"} <span aria-hidden="true">›</span></button>
              : <button className="primary-button" type="submit" disabled={busy}>Continuar <span aria-hidden="true">›</span></button>}
          </div>
          {draftWarning && !editing && <p className="access-message" role="status">{draftWarning}</p>}
        </form>
      </section>
    </div>}
  </div>;
}
